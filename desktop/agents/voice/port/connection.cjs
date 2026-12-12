// One call to a realtime voice service, whichever it is and however it is reached. This is the
// voice port: the same few things asked of every service, and the same few things heard back.
//
//   openVoice({ provider, auth, offer, session, on, page, ... }) -> a connection:
//     answer                 the SDP answer for the page ('' where nothing is negotiated)
//     say(text)              the voice says this now, in its own words
//     context(text)          the voice knows this and does not say it
//     userText(text)         a turn of the user's, typed instead of spoken
//     toolResult(id, output) / respond()   a function call answered; an answer asked for
//     greet()
//     audio(buffer)          what the microphone hears (16-bit PCM), where Adam carries the audio
//     turn('open'|'close')   the talk key, with turn detection off
//     pageEvent(event)       what the page saw of the call (WebRTC: its data channel, decoded there)
//     close()
//   on(event), in the port's words:
//     ready { latencyMs }
//     user-speech { phase: 'started' | 'stopped' }
//     text { role: 'user' | 'assistant', final, text, delta?, itemId?, cut? }   as it is said, then whole
//     audio { audio (base64 PCM), rate }    where Adam carries the audio
//     tool-call { id, name, arguments }
//     delegation { id, text }               the voice asks for something to be done
//     usage { usage }   error { message }   ended { reason }
//
// session: { instructions, tools, voice, model, target, turnDetection, transcriptionModel, history, ackFiller }
// Transports (the provider's description says which): 'websocket' (Adam holds the socket and the
// audio), 'webrtc' (the page holds the peer; Adam exchanges the offer and sends through the
// page), 'native' (Adam's own module makes the ChatGPT sign-in call).
const { addressOf } = require('./providers.cjs')
const openai = require('./dialect-openai.cjs')

const MAX_CHUNK = 256 * 1024
// Node's own WebSocket takes the headers of the opening request as an option.
const openSocket = (url, headers, protocols) => new WebSocket(url, { headers, ...(protocols?.length ? { protocols } : {}) })

async function overSocket({ provider, auth, session, on, connect = openSocket, url, now = Date.now, openTimeout = 15000 }) {
  const started = now()
  const words = openai.encode(provider), decode = openai.decoder(provider)
  const address = addressOf({ ...provider, endpoint: { ...provider.endpoint, url: url || provider.endpoint.url } }, { value: session.target })
  // The injected opener of old takes (url, headers); a token that travels as a subprotocol is a third argument.
  const socket = auth.protocols?.length ? connect(address, auth.headers, auth.protocols) : connect(address, auth.headers)
  let closed = false, configured = false, ready = false, timer
  const send = events => { if (closed || socket.readyState !== 1) return false; try { for (const event of events) socket.send(JSON.stringify(event)); return true } catch { return false } }
  const end = () => { closed = true; clearTimeout(timer); try { socket.close(1000) } catch {} }
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(provider.name + ' did not answer in ' + Math.round(openTimeout / 1000) + ' seconds.')), openTimeout)
      socket.addEventListener('open', () => resolve(), { once: true })
      // Before it is open, an error or a close is a refusal: a wrong key, an unknown agent, no network.
      socket.addEventListener('error', () => reject(new Error(provider.name + ' refused the connection. Check the key' + (provider.target ? ' and the ' + provider.target.param.replace(/_/g, ' ') + ' (' + session.target + ')' : '') + '.')), { once: true })
      socket.addEventListener('close', event => reject(new Error(provider.name + ' closed the connection' + (event?.reason ? ': ' + String(event.reason).slice(0, 200) : event?.code ? ' (' + event.code + ').' : '.'))), { once: true })
    }).finally(() => clearTimeout(timer))
  } catch (error) { end(); throw error }
  const lost = reason => { if (closed) return; end(); on({ type: 'ended', reason }) }
  socket.addEventListener('message', ({ data }) => {
    if (closed || typeof data !== 'string') return
    let raw
    try { raw = JSON.parse(data) } catch { return }
    for (const event of decode(raw)) {
      // Written once, when the service says the session is there.
      if (event.type === 'open') { if (!configured) { configured = true; send(words.configure(session)) } continue }
      if (event.type === 'configured') { if (!ready) { ready = true; on({ type: 'ready', latencyMs: Math.round(now() - started) }) } continue }
      try { on(event) } catch {}
    }
  })
  socket.addEventListener('close', event => lost(provider.name + ' ended the call' + (event?.reason ? ': ' + String(event.reason).slice(0, 160) : '')))
  socket.addEventListener('error', () => lost('The connection to ' + provider.name + ' broke'))
  return {
    answer: '', carriesAudio: true,
    say: text => send(words.say(text)), greet: () => send(words.greet()), context: text => send(words.context(text)), userText: text => send(words.userText(text)),
    toolResult: (id, output) => send(words.toolResult(id, output)), respond: () => send(words.respond()),
    audio: buffer => { if (configured && buffer?.length && buffer.length <= MAX_CHUNK) send(words.audio(buffer)) },
    turn: phase => send(words.turn(phase)),
    pageEvent: event => { if (event?.kind === 'client' && openai.PAGE_EVENTS.has(event.type)) send(words.raw(event.type)) },
    close: () => { end(); return Promise.resolve() },
  }
}

// The page holds the peer connection and its data channel; it reports what it sees there,
// decoded (media.mjs), and sends what it is asked to.
async function overPeer({ provider, auth, offer, session, on, page, fetch: fetchImpl = globalThis.fetch, signal }) {
  const words = openai.encode(provider)
  const baseUrl = String(auth.baseUrl ?? '').replace(/\/+$/, '')
  const address = provider.endpoint.url ?? baseUrl + provider.endpoint.path
  const [config] = openai.sessionConfig(provider, session)
  const body = new FormData()
  body.set('sdp', offer)
  body.set('session', JSON.stringify(config))
  const lower = Object.fromEntries(Object.entries(auth.headers).map(([key, value]) => [key.toLowerCase(), value]))
  const response = await fetchImpl(address, { method: 'POST', headers: { ...lower, accept: 'application/sdp' }, body, signal })
  const text = await response.text()
  if (!response.ok) {
    let reason = text.slice(0, 300)
    try { reason = JSON.parse(text).error?.message ?? reason } catch {}
    throw new Error('The endpoint refused the call (' + response.status + '): ' + reason)
  }
  const callId = (response.headers?.get?.('location') ?? '').split('/').filter(Boolean).pop() ?? null
  let closed = false, begin = null, ready = false
  const send = events => { if (!closed) page.send(events); return !closed }
  return {
    answer: text, carriesAudio: false,
    say: t => send(words.say(t)), greet: () => send(words.greet()), context: t => send(words.context(t)), userText: t => send(words.userText(t)),
    toolResult: (id, output) => send(words.toolResult(id, output)), respond: () => send(words.respond()),
    audio: () => {}, turn: phase => send(words.turn(phase)),
    pageEvent(event) {
      if (closed || !event) return
      if (event.kind === 'begin' && Number.isFinite(event.at)) begin ??= event.at
      if (event.kind === 'ready' && !ready) { ready = true; on({ type: 'ready', latencyMs: begin != null && Number.isFinite(event.at) ? Math.round(event.at - begin) : null }) }
      if (event.kind === 'speech-started') on({ type: 'user-speech', phase: 'started' })
      if (event.kind === 'said' && ['user', 'assistant'].includes(event.role) && typeof event.text === 'string') on({ type: 'text', role: event.role, final: true, text: event.text })
      if (event.kind === 'said-delta' && ['user', 'assistant'].includes(event.role) && typeof event.delta === 'string') on({ type: 'text', role: event.role, final: false, delta: event.delta, itemId: event.itemId })
      if (event.kind === 'tool-call' && typeof event.callId === 'string' && typeof event.name === 'string') on({ type: 'tool-call', id: event.callId, name: event.name, arguments: event.arguments })
      if (event.kind === 'usage') on({ type: 'usage', usage: event.usage })
      if (event.kind === 'wire-error' && !openai.NOISE.test(String(event.message ?? ''))) on({ type: 'error', message: String(event.message ?? '') })
    },
    close() {
      if (closed) return Promise.resolve()
      closed = true
      // Asked to hang up; the page closing its connection ends the call all the same.
      if (callId && provider.endpoint.hangup)
        Promise.resolve(fetchImpl(baseUrl + provider.endpoint.hangup.replace('{id}', encodeURIComponent(callId)), { method: 'POST', headers: lower })).catch(() => {})
      return Promise.resolve()
    },
  }
}

// The ChatGPT sign-in call, made by Adam's own module (native/adam-realtime): configured once,
// in the request that opens it, with no list of tools. The voice acts by asking (delegation).
async function overModule({ provider, offer, session, on, addon, home }) {
  const options = { sdp: offer, auth: { kind: 'codex', home },
    ...(typeof session.instructions === 'string' ? { instructions: session.instructions } : {}),
    ...(session.model ? { model: session.model } : {}), ...(session.voice ? { voice: session.voice } : {}),
    ...(Array.isArray(session.history) && session.history.length ? { initialItems: session.history.map(item => ({ role: item.role, text: item.text })) } : {}),
    ...(typeof session.ackFiller === 'boolean' ? { delegationAckFiller: session.ackFiller } : {}) }
  const call = await addon().openCall(JSON.stringify(options))
  let closed = false
  const said = { user: '', assistant: '' }
  ;(async () => {
    for (;;) {
      let event
      try { const raw = await call.nextEvent(); event = raw == null ? { type: 'closed' } : JSON.parse(raw) }
      catch (error) { event = { type: 'closed', error: String(error?.message ?? error) } }
      if (closed) return
      const role = event.role === 'user' ? 'user' : 'assistant'
      if (event.type === 'session.updated') on({ type: 'ready', latencyMs: null })
      if (event.type === 'transcript.delta' && typeof event.delta === 'string') { said[role] = (said[role] + event.delta).slice(0, 8000); on({ type: 'text', role, final: false, delta: event.delta, text: said[role] }) }
      if (event.type === 'transcript.done') { said[role] = ''; on({ type: 'text', role, final: true, text: String(event.text ?? '') }) }
      if (event.type === 'delegation.created') on({ type: 'delegation', id: event.handoffId, itemId: event.itemId, text: String(event.inputTranscript ?? '') })
      if (event.type === 'error') on({ type: 'error', message: String(event.message ?? '').slice(0, 300) })
      if (event.type === 'closed') { closed = true; on({ type: 'ended', reason: event.error ? provider.name + ' ended the call: ' + String(event.error).slice(0, 160) : provider.name + ' ended the call' }); return }
    }
  })()
  const quiet = promise => { Promise.resolve(promise).catch(() => {}); return !closed }
  return {
    answer: call.sdp, carriesAudio: false,
    say: text => !closed && quiet(call.appendSpeech(String(text).slice(0, 8192))),
    greet: () => !closed && quiet(call.appendText('developer', 'Please greet the user briefly.')),
    context: text => !closed && quiet(call.appendText('developer', String(text).slice(0, 12000))),
    userText: text => !closed && quiet(call.appendText('user', String(text).slice(0, 12000))),
    toolResult: () => false, respond: () => false, audio: () => {}, turn: () => false, pageEvent: () => {},
    close: () => { if (closed) return Promise.resolve(); closed = true; return Promise.resolve(call.stop()).catch(() => {}) },
  }
}

function openVoice(options) {
  const transport = options.provider.transport
  if (transport === 'websocket') return overSocket(options)
  if (transport === 'webrtc') return overPeer(options)
  if (transport === 'native') return overModule(options)
  return Promise.reject(new Error('Unknown transport ' + transport + '.'))
}

module.exports = { openVoice, MAX_CHUNK }
