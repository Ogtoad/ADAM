// A call on any service of the voice port, answering as the Codex app-server does, so that the
// helper coordination (codex-backend.cjs) runs above it unchanged: the voice talks, and the
// call's sessions on the Models route do the work. It is to those services what
// codex-embedded.cjs is to the ChatGPT sign-in: the same requests and notices, and no Codex
// thread behind them (`threads` says so).
//
// What the coordination asks of a voice is little, and all of it is text beside the audio:
//   heard   every finished thing said, by the user and by the voice (transcript/done), and the
//           words as they come (transcript/delta)
//   asked   the voice handing something over. A service that takes tools is given one, HANDOVER,
//           and no other: its call is the handoff; the coordination reads every turn anyway, so a service
//           without it still works, with nothing said automatically when the work ends.
//   say     appendSpeech: said now, in the voice's own words
//   know    appendText as developer: kept, not said; a note that itself asks to be told to the
//           user is followed by a request to answer
//   typed   appendText as user: a turn of the user's in text
const { EventEmitter } = require('node:events')
const { randomUUID } = require('node:crypto')
const { openVoice } = require('./connection.cjs')
const { targetOf } = require('./providers.cjs')

// The voice's only tool. Everything in the workspace is done by the helpers behind it.
const HANDOVER = 'handover'
const handoverTool = { type: 'function', name: HANDOVER,
  description: 'Hand a request over to the backend, which does all the work in the workspace: this is how you delegate. Call it for anything the user asks to have done, written, changed, looked up or shown, and for every correction or addition to work under way. It returns at once; you are told the result later, to say.',
  parameters: { type: 'object', properties: { request: { type: 'string', description: 'What the user asked for, in full and in their own terms.' } }, required: ['request'] } }
const TAKEN = 'The backend has the request and is working on it. Tell the user in a few words that you are on it. Do not say it is done: you will be told the result.'
// They act on a Codex thread, and there is none.
const THREAD_ONLY = new Set(['turn/interrupt', 'thread/inject_items', 'thread/delete', 'thread/memoryMode/set'])

// provider: a description (providers.cjs). auth(): what the opening request carries, or null.
// readSettings(): the voice settings. choose(saved): { voice, model, transcriptionModel } for this service.
class PortServer extends EventEmitter {
  threads = false
  port = true
  closed = false
  constructor({ provider, auth, readSettings = () => ({}), choose = () => ({}), notify = () => {}, login = null, voices = [], transport = {}, now = Date.now }) {
    super()
    Object.assign(this, { provider, auth, readSettings, choose, notify, login, voices, transport, now })
    this.call = null
  }
  async initialize() {}
  async request(method, params = {}) {
    if (this.closed) throw new Error('The voice connection is closed.')
    if (THREAD_ONLY.has(method)) return {}
    switch (method) {
      case 'account/read': { let proof = null; try { proof = await this.auth() } catch {} return { account: proof ? { type: this.provider.auth.kind, provider: this.provider.id } : null } }
      case 'account/login/start': {
        if (!this.login) throw new Error(this.provider.noKey)
        const started = await this.login()
        started.done.then(() => this.emit('notice', 'account/login/completed', { success: true }), () => this.emit('notice', 'account/login/completed', { success: false }))
        return { type: this.provider.auth.kind, authUrl: started.url }
      }
      case 'thread/realtime/listVoices': return { voices: { v3: [...this.voices] } }
      case 'thread/start': return { thread: { id: randomUUID(), model: null } }
      case 'thread/resume': throw new Error('thread/resume: there is no Codex thread on this voice connection.')
      case 'thread/realtime/start': return this.startCall(params)
      case 'thread/realtime/appendSpeech': return this.withCall(method, voice => voice.say(String(params.text ?? '')))
      case 'thread/realtime/appendText': return this.withCall(method, voice => this.append(voice, params.role, String(params.text ?? '')))
      case 'thread/realtime/stop': return this.stopCall()
      default: throw new Error(method + ' is not available on this voice connection.')
    }
  }
  append(voice, role, text) {
    if (role === 'user') return voice.userText(text)
    if (/^Please greet the user/.test(text)) return voice.greet()
    voice.context(text)
    // Told to pass it on: the service is asked to answer, which a note alone does not make it do.
    if (/Tell the user (this|that) now/.test(text)) voice.respond()
  }
  async withCall(method, act) {
    if (!this.call?.voice) throw new Error(method + ': there is no call.')
    act(this.call.voice)
    return {}
  }
  async startCall(params) {
    if (this.call) throw new Error('thread/realtime/start: a call is already open.')
    if (params.transport?.type !== 'webrtc' || typeof params.transport.sdp !== 'string') throw new Error('thread/realtime/start: Invalid request field: transport')
    const { provider } = this
    const threadId = params.threadId
    const call = this.call = { threadId, voice: null, key: null, handed: new Set() }
    const tell = (method, more) => { if (this.call === call && !this.closed) this.emit('notice', method, { threadId, ...more }) }
    try {
      const proof = await this.auth()
      if (!proof) throw new Error(provider.noKey)
      const saved = this.readSettings()
      const chosen = this.choose(saved) ?? {}
      const target = targetOf(provider, saved)
      const tools = provider.can.tools ? [handoverTool] : []
      // With turn detection off the talk key ends a turn; the page is told so.
      const manual = saved.turnDetection === 'none' && provider.can.manualTurns
      // What the voice is told, then what it should already know of the workspace and earlier calls.
      const instructions = [params.prompt, params.realtimeStartInstructions].filter(text => typeof text === 'string' && text.trim()).join('\n\n')
      const voice = await openVoice({
        provider, auth: proof, offer: params.transport.sdp, now: this.now, ...this.transport,
        session: { instructions, tools, target, model: chosen.model || (provider.target?.param === 'model' ? target : ''), voice: chosen.voice ?? '', transcriptionModel: chosen.transcriptionModel ?? '',
          turnDetection: manual ? 'none' : saved.turnDetection === 'semantic' ? 'semantic' : 'server', history: params.initialItems, ackFiller: params.delegationAckFiller },
        on: event => this.heard(call, event, tell),
        page: { send: events => { if (this.call === call) this.notify({ kind: 'send', events, callKey: call.key }) } },
      })
      if (this.call !== call || this.closed) { Promise.resolve(voice.close()).catch(() => {}); throw new Error('The voice connection is closed.') }
      call.voice = voice
      call.manual = manual
      call.history = Array.isArray(params.initialItems) ? params.initialItems : []
      tell('thread/realtime/sdp', { sdp: voice.answer })
    } catch (error) { if (this.call === call) this.call = null; throw new Error('thread/realtime/start: ' + String(error?.message ?? error)) }
    return {}
  }
  // The call's events, as the app-server's notices of them.
  heard(call, event, tell) {
    if (this.call !== call || this.closed) return
    const carried = call.voice?.carriesAudio === true
    if (event.type === 'ready' && !call.ready) {
      call.ready = true
      // What was said in earlier calls, given once as something to know (the service takes no history of its own here).
      if (call.history.length) call.voice.context('Earlier in this conversation, for your knowledge only:\n' + call.history.map(item => (item.role === 'assistant' ? 'You: ' : 'User: ') + item.text).join('\n').slice(0, 11000))
      tell('thread/realtime/started', { realtimeSessionId: null, version: this.provider.protocol })
    }
    if (event.type === 'user-speech' && carried) {
      if (event.phase === 'started') this.notify({ kind: 'hush', callKey: call.key })
      this.notify({ kind: 'stage', stage: 'speech-' + event.phase, callKey: call.key })
    }
    if (event.type === 'text' && event.final) tell('thread/realtime/transcript/done', { role: event.role, text: event.text, ...(event.itemId ? { itemId: event.itemId } : {}) })
    if (event.type === 'text' && !event.final && typeof event.delta === 'string') tell('thread/realtime/transcript/delta', { role: event.role, delta: event.delta })
    if (event.type === 'audio') this.notify({ kind: 'pcm', audio: event.audio, rate: event.rate, callKey: call.key })
    if (event.type === 'tool-call' && !call.handed.has(event.id)) {
      call.handed.add(event.id)
      let asked = ''
      try { asked = String(JSON.parse(event.arguments || '{}').request ?? '') } catch {}
      // Answered at once, so the voice says it is on it; what comes of it is said when it is there.
      call.voice.toolResult(event.id, event.name === HANDOVER ? TAKEN : 'Unknown tool ' + event.name + '; nothing was done.')
      call.voice.respond()
      if (event.name === HANDOVER) this.handoff(tell, event.id, asked)
    }
    if (event.type === 'delegation') this.handoff(tell, event.id || randomUUID(), event.text, event.itemId)
    if (event.type === 'error') this.notify({ kind: 'mark', label: 'Session error · ' + String(event.message ?? '').slice(0, 160), callKey: call.key })
    if (event.type === 'ended') { this.call = null; this.emit('notice', 'thread/realtime/closed', { threadId: call.threadId, reason: 'transport_closed' }) }
  }
  // Reported as the app-server reports a handoff: the item, then a turn starting.
  handoff(tell, id, text, itemId) {
    tell('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: id, item_id: itemId ?? id, input_transcript: text, active_transcript: [] } })
    tell('turn/started', { turn: { id: 'delegation-' + id } })
  }
  // What the page saw or recorded of the call (codex-backend.cjs passes it on).
  observe(key, event) {
    const call = this.call
    if (!call?.voice || !event) return
    if (!call.key) { call.key = key; this.notify({ kind: 'session', adapter: this.provider.id, manualTurns: call.manual === true, callKey: key }) }
    if (event.kind === 'pcm') {
      const data = event.data instanceof ArrayBuffer ? Buffer.from(event.data) : ArrayBuffer.isView(event.data) ? Buffer.from(event.data.buffer, event.data.byteOffset, event.data.byteLength) : null
      if (data) call.voice.audio(data)
      return
    }
    call.voice.pageEvent(event)
  }
  async stopCall() {
    const call = this.call
    this.call = null
    if (call?.voice) await Promise.resolve(call.voice.close()).catch(() => {})
    return {}
  }
  close() {
    if (this.closed) return Promise.resolve()
    this.closed = true
    const call = this.call
    this.call = null
    this.emit('disconnect')
    return call?.voice ? Promise.resolve(call.voice.close()).catch(() => {}) : Promise.resolve()
  }
}

module.exports = { PortServer, HANDOVER, handoverTool }
