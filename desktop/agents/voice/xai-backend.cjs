// The call's session on xAI's realtime voice API, opened by Adam itself over a WebSocket (the
// session contract is in session.cjs).
//
// Nothing is negotiated with the page: there is no WebRTC here. The socket is this file's, so the
// key never reaches the page. The page (xai-call.mjs) hands over what the microphone hears as
// 16-bit PCM (turn:observe { kind: 'pcm' }) and plays what the service says, which this file
// passes on as it arrives (notify { kind: 'pcm' }).
//
// What is spoken to the service, from xAI's realtime reference (docs.x.ai, Voice Agent API):
//   wss://api.x.ai/v1/realtime?agent_id=<id>     Authorization: Bearer <key>
//   client   session.update, input_audio_buffer.append / commit / clear, conversation.item.create
//            (a message, a function_call_output), response.create, response.cancel
//   server   session.created, conversation.created, session.updated,
//            input_audio_buffer.speech_started / speech_stopped,
//            conversation.item.input_audio_transcription.completed,
//            response.output_audio.delta, response.output_audio_transcript.delta / done,
//            response.function_call_arguments.done, response.done, error
// The audio is audio/pcm at 24 kHz both ways (session.audio.input.format / output.format).
//
// Not in that reference, so held loosely here: the agent_id parameter itself (it is the form
// xAI's console hands out for a saved agent), whether a saved agent takes a session.update that
// replaces its instructions and tools (it is sent apart from the audio configuration, so a
// refusal of one leaves the other), the name of the field that carries a transcript (transcript,
// else text), and the role of a note (sent as a user message marked as Adam's).
// What does not map: output_audio_buffer.clear (WebRTC only at xAI; the page stops its own
// playback), semantic turn detection (xAI has server_vad or none), and conversation.item.truncate
// (its fields are not documented, so what the service thinks was heard is not cut back when the
// user interrupts).
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { startupNote } = require('./startup.cjs')
const { memoryLimits } = require('./settings.cjs')
const { instructions } = require('./realtime-backend.cjs')
const { XAI } = require('./xai-settings.cjs')

const QUIET_TOOLS = /^(workspace_layout|canvas_layout|read_|list_|recall$|my_access$|wallet_names$|workspace_settings$|guide_topics$|read_guide$)/
const MAX_CHUNK = 256 * 1024
const OPEN_TIMEOUT = 15000
// What the page may ask to be sent as it is (the talk key ending and starting turns).
const PAGE_EVENTS = new Set(['response.cancel', 'input_audio_buffer.clear', 'input_audio_buffer.commit', 'response.create'])

const functionTool = tool => ({ type: 'function', name: tool.name, description: String(tool.description ?? '').slice(0, 4000),
  parameters: tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object', properties: {} } })
// Node's own WebSocket takes the headers of the opening request as an option.
const openSocket = (url, headers) => new WebSocket(url, { headers })

// key(): the API key, or '' when there is none. keySource(): where it comes from, for Settings.
function createXaiBackend({ userData, bind, notify, key = () => '', keySource = () => null, url = () => undefined, connect = openSocket, workspaceTools = [], callWorkspaceTool,
  memory = null, onUserTurn = () => {}, contextBriefing = () => '', attachVoice = () => {}, now = Date.now, openTimeout = OPEN_TIMEOUT }) {
  let call = null
  const settingsFile = join(userData, 'voice-settings.json')
  const readSettings = () => { try { return JSON.parse(readFileSync(settingsFile, 'utf8')) } catch { return {} } }
  const NO_KEY = 'Set XAI_API_KEY in the environment Adam starts in, or save the key under Settings, Voice, to open a call on xAI.'
  const send = (session, event) => {
    if (call !== session || session.socket?.readyState !== 1) return false
    try { session.socket.send(JSON.stringify(event)); return true } catch { return false }
  }
  const mark = (session, label) => notify({ kind: 'mark', label, callKey: session.key })

  function stop() {
    const session = call
    call = null
    if (!session) return Promise.resolve()
    attachVoice(null)
    clearTimeout(session.opening)
    try { session.socket?.close(1000) } catch {}
    return Promise.resolve()
  }
  // The service ended it, or the connection broke: the page is told, once.
  function lost(session, label) {
    if (call !== session) return
    stop()
    notify({ kind: 'ended', label, callKey: session.key })
  }

  function said(session, role, text) {
    const clean = String(text ?? '').trim().slice(0, 8000)
    if (!clean) return
    if (role === 'user') {
      if (!session.viewCaptured) onUserTurn()
      session.viewCaptured = false
    }
    session.record.push((role === 'user' ? 'User: ' : 'Assistant: ') + clean)
    if (session.remember && memory) try { memory.record({ call: session.key, role, text: clean }) } catch {}
    mark(session, (role === 'user' ? 'User transcript final' : 'Assistant transcript final') + (session.showTranscripts ? ' · ' + clean : ''))
  }

  async function toolCall(session, { call_id: callId, name, arguments: raw }) {
    session.pending++
    notify({ kind: 'work', working: true, callKey: session.key })
    let output
    try {
      let args
      try { args = raw ? JSON.parse(raw) : {} } catch { args = null }
      if (!args || typeof args !== 'object') output = 'The arguments were not valid JSON; nothing was done.'
      else if (!session.tools.has(name)) output = 'Unknown tool ' + name + '; nothing was done.'
      else {
        mark(session, 'Tool · ' + name)
        if (session.remember && memory && !QUIET_TOOLS.test(name))
          try { memory.record({ call: session.key, role: 'action', text: name + ' ' + JSON.stringify(args).slice(0, 400) }) } catch {}
        try { output = JSON.stringify(await callWorkspaceTool(name, args)) }
        catch (error) {
          mark(session, 'Tool failed · ' + name + ' · ' + String(error?.message ?? error).slice(0, 120))
          output = 'Failed: ' + String(error?.message ?? 'Tool failed').slice(0, 2000)
        }
      }
    } finally { session.pending-- }
    send(session, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: String(output).slice(0, 12000) } })
    // Calls made together are answered together: one response for all their results.
    if (session.pending === 0) {
      send(session, { type: 'response.create' })
      if (call === session) notify({ kind: 'work', working: false, callKey: session.key })
    }
  }

  function heard(session, event) {
    const type = event?.type
    if (typeof type !== 'string') return
    if (type === 'session.created' || type === 'conversation.created') return configure(session)
    if (type === 'session.updated' && !session.ready) {
      session.ready = true
      mark(session, 'Voice ready · ' + Math.round(now() - session.started) + ' ms after start')
      if (session.greet) send(session, { type: 'response.create', response: { instructions: 'Greet the user briefly.' } })
      return
    }
    if (type === 'input_audio_buffer.speech_started') {
      // The service stops its own answer when the user speaks; what the page has still to play is dropped.
      onUserTurn(); session.viewCaptured = true
      notify({ kind: 'hush', callKey: session.key })
      notify({ kind: 'stage', stage: 'speech-started', callKey: session.key })
    }
    if (type === 'input_audio_buffer.speech_stopped') notify({ kind: 'stage', stage: 'speech-stopped', callKey: session.key })
    if (type === 'conversation.item.input_audio_transcription.completed') {
      notify({ kind: 'stage', stage: 'transcribed', callKey: session.key })
      said(session, 'user', event.transcript ?? event.text)
    }
    if (type === 'response.created') session.speech = ''
    if (type === 'response.output_audio.delta' && typeof event.delta === 'string' && event.delta.length <= MAX_CHUNK * 2)
      notify({ kind: 'pcm', audio: event.delta, rate: XAI.rate, callKey: session.key })
    if (type === 'response.output_audio_transcript.delta' && typeof event.delta === 'string') session.speech = ((session.speech ?? '') + event.delta).slice(0, 8000)
    if (type === 'response.output_audio_transcript.done') { said(session, 'assistant', event.transcript ?? session.speech); session.speech = '' }
    const calls = type === 'response.function_call_arguments.done' ? [event]
      : type === 'response.done' ? (event.response?.output ?? []).filter(item => item?.type === 'function_call') : []
    for (const made of calls) {
      if (typeof made.call_id !== 'string' || typeof made.name !== 'string' || session.answered.has(made.call_id)) continue
      session.answered.add(made.call_id)
      toolCall(session, made).catch(() => {})
    }
    // A response that ended with words nobody marked as finished (cut off, or no .done sent).
    if (type === 'response.done' && session.speech) { said(session, 'assistant', session.speech); session.speech = '' }
    if (type === 'error') {
      const message = String(event.error?.message ?? event.message ?? event.error?.code ?? '').slice(0, 300)
      // Cancelling when nothing is being said, or handing over a turn in which nothing was, is not an error to show.
      if (/no active response|buffer (is )?(too small|empty)|cancellation failed/i.test(message)) return
      mark(session, 'Session error · ' + message.slice(0, 160))
    }
  }

  // Written once, when the service says the session is there: how the audio travels and how a
  // turn ends first, then what the agent is told and may do, so a refusal of the second leaves
  // the first standing.
  function configure(session) {
    if (session.configured) return
    session.configured = true
    send(session, { type: 'session.update', session: {
      ...(session.voice ? { voice: session.voice } : {}),
      turn_detection: session.manualTurns ? null : { type: 'server_vad' },
      audio: { input: { format: { type: 'audio/pcm', rate: XAI.rate } }, output: { format: { type: 'audio/pcm', rate: XAI.rate } } },
    } })
    send(session, { type: 'session.update', session: { instructions: session.instructions, tools: session.offered } })
  }

  bind('turn:observe', (key, event) => {
    const session = call
    if (!session || session.key !== key || !event) return
    if (event.kind === 'pcm') {
      const data = event.data instanceof ArrayBuffer ? Buffer.from(event.data) : ArrayBuffer.isView(event.data) ? Buffer.from(event.data.buffer, event.data.byteOffset, event.data.byteLength) : null
      if (data?.length && data.length <= MAX_CHUNK && session.configured) send(session, { type: 'input_audio_buffer.append', audio: data.toString('base64') })
    }
    // The talk key, with turn detection off: the page says where a turn starts and ends.
    if (event.kind === 'client' && PAGE_EVENTS.has(event.type)) send(session, { type: event.type })
  })

  bind('start', async (offer, key) => {
    if (call || typeof offer !== 'string' || !offer.startsWith('v=0')) throw new Error('Invalid or overlapping call.')
    const saved = readSettings()
    const session = call = { key, answered: new Set(), pending: 0, started: now(), speech: '' }
    try {
      const apiKey = String(key_() ?? '').trim()
      if (!apiKey) throw new Error(NO_KEY)
      session.agent = XAI.agentId.test(saved.xaiAgentId ?? '') ? saved.xaiAgentId : XAI.defaultAgent
      session.voice = XAI.voices.includes(saved.xaiVoice) ? saved.xaiVoice : ''
      session.showTranscripts = saved.showTranscripts === true
      session.greet = saved.greetingEnabled === true
      session.remember = saved.memory !== false
      session.manualTurns = saved.turnDetection === 'none'
      session.offered = workspaceTools.map(functionTool)
      session.tools = new Set(session.offered.map(tool => tool.name))
      let brief = null
      if (session.remember && memory) { const limits = memoryLimits(saved); brief = await memory.briefing({ turns: limits.briefingTurns, chars: limits.briefingChars }) }
      let linked = ''
      try { linked = contextBriefing() } catch {}
      const recap = typeof brief === 'string' ? brief : brief?.recap ?? ''
      const snapshot = typeof brief === 'string' ? '' : brief?.snapshot ?? ''
      const opening = startupNote({ recap, snapshot, linked })
      session.record = [saved.prompt, opening].filter(Boolean)
      session.instructions = instructions({ prompt: saved.prompt, thinking: 'speaker', note: opening })
      if (call !== session) throw new Error('The call was stopped while it was starting.')
      try { memory?.recordCall?.({ call: key, tools: session.offered.map(tool => tool.name) }) } catch {}
      const socket = session.socket = connect((url() || XAI.url) + '?agent_id=' + encodeURIComponent(session.agent), { Authorization: 'Bearer ' + apiKey })
      await new Promise((resolve, reject) => {
        session.opening = setTimeout(() => reject(new Error('xAI did not answer in ' + Math.round(openTimeout / 1000) + ' seconds.')), openTimeout)
        socket.addEventListener('open', () => resolve(), { once: true })
        // Before it is open, an error or a close is a refusal: a wrong key, an unknown agent, no network.
        socket.addEventListener('error', () => reject(new Error('xAI refused the connection. Check the key and the agent id (' + session.agent + ').')), { once: true })
        socket.addEventListener('close', event => reject(new Error('xAI closed the connection' + (event?.reason ? ': ' + String(event.reason).slice(0, 200) : event?.code ? ' (' + event.code + ').' : '.'))), { once: true })
      }).finally(() => clearTimeout(session.opening))
      if (call !== session) throw new Error('The call was stopped while it was starting.')
      socket.addEventListener('message', ({ data }) => {
        if (call !== session || typeof data !== 'string') return
        let event
        try { event = JSON.parse(data) } catch { return }
        try { heard(session, event) } catch {}
      })
      socket.addEventListener('close', event => lost(session, 'xAI ended the call' + (event?.reason ? ': ' + String(event.reason).slice(0, 160) : '')))
      socket.addEventListener('error', () => lost(session, 'The connection to xAI broke'))
      mark(session, 'Session opened by Adam · xAI ' + session.agent + ' · with ' + session.offered.length + ' tools')
      notify({ kind: 'session', adapter: 'xai', manualTurns: session.manualTurns, callKey: key })
      notify({ kind: 'answer', sdp: '' })
      attachVoice({
        callId: 'call-' + key,
        say: value => { mark(session, 'Speaking a result'); send(session, { type: 'response.create', response: { instructions: 'Tell the user this now, briefly and in your own words, adding nothing that is not in it: ' + String(value).slice(0, 8192) } }); return Promise.resolve() },
        note: value => {
          session.record.push('Note from Adam: ' + value)
          mark(session, 'Note to voice · ' + String(value).split(' — ').at(-1).slice(0, 90))
          send(session, { type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Note from Adam, the app, not said by the user; do not answer it aloud: ' + String(value).slice(0, 12000) }] } })
          return Promise.resolve()
        },
      })
    } catch (error) { if (call === session) stop(); throw error }
  })
  const key_ = () => { try { return key() } catch { return '' } }
  bind('stop', () => stop())
  bind('account', async () => Boolean(String(key_() ?? '').trim()))
  bind('login', async () => { throw new Error(NO_KEY) })
  // For Settings: what can be chosen, and where the key comes from (never the key).
  bind('settings:extra', async () => ({ xai: { voices: XAI.voices, defaultAgent: XAI.defaultAgent, keyName: XAI.keyName, keyUse: XAI.keyUse, keyFrom: (() => { try { return keySource() } catch { return null } })() } }))
  return { stop, close: () => stop().then(() => undefined) }
}

module.exports = { createXaiBackend, XAI }
