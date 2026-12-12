// The Codex call without the Codex program: the same sign-in and the same realtime call, made
// by Adam's own module (native/adam-realtime, Codex's own crates behind N-API) instead of a
// spawned `codex app-server`. See docs/plan-embed-codex-realtime.md.
//
// It answers as the app-server client does (codex.cjs: request, 'notice', 'disconnect',
// close), for the requests the voice backend makes, so the backend is the same above it. What
// it has not got is a Codex thread: nothing here thinks. `threads` says so, and the backend
// then has the Models route "Thinking in a call" think for the call. A delegation the voice
// model makes is reported as the app-server reports it: the handoff item, then a turn starting.
const { EventEmitter } = require('node:events')
const { randomUUID } = require('node:crypto')
const { existsSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { safeFailure } = require('./codex.cjs')

// The built module. In a checkout: cargo build in native/adam-realtime, then the library copied
// to this name (docs/plan-embed-codex-realtime.md, step 2). Packaged builds come with step 4.
const ADDON = process.env.ADAM_REALTIME_ADDON || path.join(__dirname, '../..', 'native', 'adam-realtime', 'adam-realtime.node')
let loaded = null
const native = () => (loaded ??= require(ADDON))
// There, and loadable on this system (a build for a newer C library than this one is not).
let usable = null
const available = () => {
  if (usable === null) { try { usable = existsSync(ADDON) && Boolean(native()) } catch { usable = false } }
  return usable
}

// Answered with nothing: they act on a Codex thread, and there is none.
const THREAD_ONLY = new Set(['turn/interrupt', 'thread/inject_items', 'thread/delete', 'thread/memoryMode/set'])
const firstName = () => { try { return os.userInfo().username.split(/\s+/)[0] || undefined } catch { return undefined } }
// What the module says went wrong may quote the service; the user is shown the kind of failure.
const failure = (method, error) => new Error(method + ': ' + safeFailure(String(error?.message ?? error)))

class EmbeddedCodex extends EventEmitter {
  threads = false
  closed = false
  constructor(profile, { addon = native } = {}) {
    super()
    this.profile = profile
    this.addon = addon
    this.call = null
    this.login = null
  }
  async initialize() { this.addon() }
  async request(method, params = {}) {
    if (this.closed) throw new Error('The Codex call module is closed.')
    if (THREAD_ONLY.has(method)) return {}
    switch (method) {
      case 'account/read': {
        const account = JSON.parse(await this.addon().account(this.profile))
        return { account: account.signedIn ? { type: account.type, email: account.email ?? null } : null }
      }
      case 'account/login/start': return this.startLogin()
      case 'thread/realtime/listVoices': return { voices: JSON.parse(this.addon().voices()) }
      case 'thread/start': return { thread: { id: randomUUID(), model: null } }
      case 'thread/resume': throw new Error('thread/resume: No rollout found: there is no Codex thread without the Codex program.')
      case 'thread/realtime/start': return this.startCall(params)
      case 'thread/realtime/appendText': return this.withCall(method, call => call.appendText(params.role, String(params.text ?? '')))
      case 'thread/realtime/appendSpeech': return this.withCall(method, call => call.appendSpeech(String(params.text ?? '')))
      case 'thread/realtime/stop': return this.stopCall()
      default: throw new Error(method + ' is not available without the Codex program.')
    }
  }
  async withCall(method, act) {
    if (!this.call) throw new Error(method + ': there is no call.')
    try { await act(this.call.native) } catch (error) { throw failure(method, error) }
    return {}
  }
  // Codex's own browser sign-in, on its loopback port. The URL is opened by the caller.
  async startLogin() {
    this.login?.cancel()
    let login
    try { login = this.login = await this.addon().startLogin(false, this.profile) }
    catch (error) { throw failure('account/login/start', error) }
    const done = success => {
      if (this.login !== login) return
      this.login = null
      if (!this.closed) this.emit('notice', 'account/login/completed', { success })
    }
    login.wait().then(() => done(true), () => done(false))
    return { type: 'chatgpt', authUrl: login.url }
  }
  async startCall(params) {
    if (this.call) throw new Error('thread/realtime/start: a call is already open.')
    if (params.transport?.type !== 'webrtc' || typeof params.transport.sdp !== 'string') throw new Error('thread/realtime/start: Invalid request field: transport')
    const threadId = params.threadId
    const options = {
      sdp: params.transport.sdp, auth: { kind: 'codex', home: this.profile },
      // No prompt: Codex's own, as the app-server gives it. An empty one is the user's choice.
      // After a prompt, what the voice should already know of the workspace and earlier calls.
      ...(typeof params.prompt === 'string'
        ? { instructions: [params.prompt, params.realtimeStartInstructions].filter(text => typeof text === 'string' && text.trim()).join('\n\n') }
        : { userFirstName: firstName() }),
      ...(params.model ? { model: params.model } : {}),
      ...(params.voice ? { voice: params.voice } : {}),
      ...(Array.isArray(params.initialItems) ? { initialItems: params.initialItems.map(item => ({ role: item.role, text: item.text })) } : {}),
      ...(typeof params.delegationAckFiller === 'boolean' ? { delegationAckFiller: params.delegationAckFiller } : {}),
    }
    let opened
    try { opened = await this.addon().openCall(JSON.stringify(options)) }
    catch (error) { throw failure('thread/realtime/start', error) }
    // Closed while it was opening: the call is ended, and nobody is told of it.
    if (this.closed) { opened.stop().catch(() => {}); throw new Error('The Codex call module is closed.') }
    const call = this.call = { native: opened, threadId }
    this.emit('notice', 'thread/realtime/sdp', { threadId, sdp: opened.sdp })
    this.emit('notice', 'thread/realtime/started', { threadId, realtimeSessionId: null, version: 'v3' })
    this.pump(call)
    return {}
  }
  // The call's events, as the app-server's notifications of them (bespoke_event_handling.rs).
  async pump(call) {
    const { threadId } = call
    const tell = (method, params) => { if (this.call === call && !this.closed) this.emit('notice', method, { threadId, ...params }) }
    for (;;) {
      let event
      try { const raw = await call.native.nextEvent(); event = raw == null ? { type: 'closed' } : JSON.parse(raw) }
      catch (error) { event = { type: 'closed', error: String(error?.message ?? error) } }
      if (this.call !== call) return
      switch (event.type) {
        case 'transcript.delta': tell('thread/realtime/transcript/delta', { role: event.role, delta: event.delta }); break
        case 'transcript.done': tell('thread/realtime/transcript/done', { role: event.role, text: event.text }); break
        case 'item.added': tell('thread/realtime/itemAdded', { item: event.item }); break
        case 'response.cancelled': tell('thread/realtime/itemAdded', { item: { type: 'response.cancelled', response_id: event.responseId ?? null } }); break
        case 'delegation.created':
          tell('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: event.handoffId, item_id: event.itemId,
            input_transcript: event.inputTranscript, active_transcript: event.activeTranscript } })
          // Codex starts a turn of the paired thread with it; here that is only the report.
          tell('turn/started', { turn: { id: 'delegation-' + (event.handoffId || randomUUID()) } })
          break
        case 'error': tell('thread/realtime/error', { message: String(event.message ?? '') }); break
        case 'closed':
          tell(event.error ? 'thread/realtime/error' : 'thread/realtime/closed', event.error ? { message: event.error } : { reason: 'transport_closed' })
          this.call = null
          return
      }
    }
  }
  async stopCall() {
    const call = this.call
    this.call = null
    if (call) await call.native.stop().catch(() => {})
    return {}
  }
  // As the app-server client: resolves once nothing of it is left.
  close() {
    if (this.closed) return Promise.resolve()
    this.closed = true
    this.login?.cancel()
    this.login = null
    const call = this.call
    this.call = null
    this.emit('disconnect')
    return call ? call.native.stop().catch(() => {}) : Promise.resolve()
  }
}

module.exports = { EmbeddedCodex, available}
