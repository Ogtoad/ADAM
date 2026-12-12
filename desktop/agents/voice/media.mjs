export function wireLabel(type, role) {
  if (type === 'turn.created' && role === 'user') return 'User turn created'
  return ({
    'input_audio_buffer.speech_stopped': 'Server speech stopped',
    'input_audio_buffer.committed': 'Server input committed',
    'conversation.item.input_audio_transcription.completed': 'User transcript final',
    'conversation.handoff.requested': 'Backend handoff requested',
    'delegation.created': 'Delegation created',
    'session.updated': 'Session updated',
    error: 'Session error',
    turnInputAccepted: 'Backend turn input accepted'
  })[type]
}

// What an event on the call's data channel says of the user's turn, as voice-state.mjs names it
// (STAGES): the service's voice detection starting and stopping, its transcription arriving and
// finishing, and the turn itself. Anything else: null.
export function wireStage(event) {
  const type = event?.type
  if (event?.turn?.role === 'user' && type === 'turn.created') return 'turn-started'
  if (event?.turn?.role === 'user' && type === 'turn.done') return 'turn-done'
  return ({
    'input_audio_buffer.speech_started': 'speech-started',
    'input_audio_buffer.speech_stopped': 'speech-stopped',
    'conversation.item.input_audio_transcription.delta': 'transcribing',
    'conversation.item.input_audio_transcription.completed': 'transcribed',
  })[type] ?? null
}

// Sampled RMS, with a quiet hold to keep short dips inside words out of the log.
class Timing {
  talking = false
  quietSince = null
  remoteActive = false
  waitingAudio = true
  sample(mic, remote, now, mark) {
    if (mic >= 0.015) {
      if (!this.talking) {
        this.waitingAudio = true
        mark('Microphone active', now)
      }
      this.talking = true
      this.quietSince = null
    } else if (this.talking) {
      this.quietSince ??= now
      if (now - this.quietSince >= 180) {
        this.talking = false
        mark('Microphone quiet', this.quietSince)
      }
    }
    if (remote >= 0.006 && !this.remoteActive && this.waitingAudio) {
      mark('First incoming audio above threshold', now)
      this.waitingAudio = false
    }
    this.remoteActive = remote >= 0.006
  }
}

function meter(ctx, stream) {
  const source = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 1024
  source.connect(analyser)
  const data = new Float32Array(analyser.fftSize)
  function read() {
    analyser.getFloatTimeDomainData(data)
    let sum = 0
    for (const sample of data) sum += sample * sample
    return Math.sqrt(sum / data.length)
  }
  return { data, read }
}

// A usage report without anything but its counts, before it leaves the page.
function numbersOnly(value, depth = 0) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (!value || typeof value !== 'object' || depth > 3) return undefined
  const out = Array.isArray(value) ? [] : {}
  for (const [key, item] of Object.entries(value)) {
    const kept = numbersOnly(item, depth + 1)
    if (kept !== undefined) out[key] = kept
  }
  return out
}

export class AudioCall {
  // stage(name): what the service reports of the user's turn, as it arrives (wireStage).
  constructor(audio, mark, state, waveform, observe, stage) {
    this.audio = audio
    this.mark = mark
    this.waveform = waveform
    this.peer = new RTCPeerConnection()
    this.ctx = new AudioContext()
    this.channel = this.peer.createDataChannel('oai-events')
    this.channel.onmessage = ({ data }) => {
      let event
      try { event = JSON.parse(data) } catch { return }
      const at = performance.now()
      // The kinds of event this session has sent, and its last error, for whoever asks what it speaks.
      if (typeof event?.type === 'string') { (this.seen ??= new Set()).add(event.type); if (event.type === 'error') { this.errors = (this.errors ?? 0) + 1; this.lastError = String(event.error?.message ?? event.message ?? '').slice(0, 300) } if (event.type === 'session.updated') this.updates = (this.updates ?? 0) + 1 }
      // Every event of the channel by its type, for the call's record (codex-backend.cjs keep):
      // this side is not parsed by Codex, so a type nobody handles shows here too. Not the audio,
      // nor the pieces of a transcript.
      if (typeof event?.type === 'string' && !/audio\.delta$|^turn\.delta$|transcript\.added$|transcript\.delta$|transcription\.delta$/.test(event.type))
        observe?.({ kind: 'wire', type: event.type.slice(0, 120), at, id: String(event.item?.id ?? event.turn?.id ?? event.response?.id ?? '').slice(0, 80), role: String(event.turn?.role ?? event.item?.role ?? '').slice(0, 20) })
      const reported = wireStage(event)
      if (reported) stage?.(reported)
      if (reported === 'speech-started') observe?.({ kind: 'speech-started', at })
      // The voice session is up; and what it reports of its usage, as numbers only.
      if (event?.type === 'session.started' || event?.type === 'session.created') observe?.({ kind: 'ready', at })
      const usage = event?.type === 'response.done' ? event.response?.usage : event?.type === 'session.usage.updated' ? event.usage : null
      if (usage) observe?.({ kind: 'usage', at, usage: numbersOnly(usage) })
      if (event?.turn?.role === 'user' && ['turn.created', 'turn.done'].includes(event.type)) {
        const identity = { turnId: event.turn.id, startMs: event.turn.start_ms, at }
        observe?.({ kind: 'user', ...identity })
        observe?.(event.type === 'turn.done'
          ? { kind: 'user-final', ...identity, text: event.turn.transcript }
          : { kind: 'user-start', ...identity })
      }
      if (event?.type === 'delegation.created' || event?.type === 'conversation.handoff.requested') {
        const item = event.item ?? event
        // Codex v3 normalizes the delegation item ID to its handoff_id.
        const requestId = event.type === 'delegation.created' ? item.id : item.handoff_id
        observe?.({ kind: 'delegated', requestId, turnId: item.user_bidi_turn_id, at })
      }
      // A session Adam opened itself speaks the Realtime API as it is: what was said, the
      // function calls its model makes (told once per call id by the host), and errors.
      if (event?.type === 'conversation.item.input_audio_transcription.completed' && typeof event.transcript === 'string')
        observe?.({ kind: 'said', role: 'user', text: event.transcript.slice(0, 8000), at })
      if (event?.type === 'response.output_audio_transcript.done' && typeof event.transcript === 'string')
        observe?.({ kind: 'said', role: 'assistant', text: event.transcript.slice(0, 8000), at })
      // The words as they come, for whoever follows the call as text (the host's voice port).
      if (event?.type === 'response.output_audio_transcript.delta' && typeof event.delta === 'string')
        observe?.({ kind: 'said-delta', role: 'assistant', delta: event.delta.slice(0, 2000), itemId: String(event.item_id ?? '').slice(0, 80), at })
      if (event?.type === 'conversation.item.input_audio_transcription.delta' && typeof event.delta === 'string')
        observe?.({ kind: 'said-delta', role: 'user', delta: event.delta.slice(0, 2000), itemId: String(event.item_id ?? '').slice(0, 80), at })
      const calls = event?.type === 'response.function_call_arguments.done' ? [event]
        : event?.type === 'response.done' ? (event.response?.output ?? []).filter(item => item?.type === 'function_call') : []
      for (const made of calls) {
        if (typeof made.call_id === 'string' && typeof made.name === 'string')
          observe?.({ kind: 'tool-call', callId: made.call_id, name: made.name, arguments: typeof made.arguments === 'string' ? made.arguments.slice(0, 200000) : '', at })
      }
      if (event?.type === 'error') observe?.({ kind: 'wire-error', message: String(event.error?.message ?? '').slice(0, 300), at })
      const label = wireLabel(event?.type, event?.turn?.role)
      if (typeof label === 'string') mark(label + ' · WebRTC', performance.now())
    }
    // What the host asks to be sent on the session's channel waits until the channel is open.
    this.outbox = []
    this.channel.onopen = () => { for (const event of this.outbox.splice(0)) this.send(event) }
    this.peer.onconnectionstatechange = () => state(this.peer.connectionState)
    this.peer.ontrack = ({ track }) => {
      const stream = new MediaStream([track])
      this.remoteMeter = meter(this.ctx, stream)
      audio.srcObject = stream
      audio.play().catch(() => { if (!this.closed) state('playback failed') })
    }
  }
  async offer() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true }, video: false })
    if (this.closed) { stream.getTracks().forEach(track => track.stop()); throw new Error('Call ended.') }
    this.stream = stream
    this.peer.addTrack(stream.getAudioTracks()[0], stream)
    await this.ctx.resume()
    const mic = meter(this.ctx, stream)
    const timing = new Timing()
    this.timer = setInterval(() => {
      const input = mic.read()
      const output = this.remoteMeter?.read() ?? 0
      timing.sample(input, output, performance.now(), this.mark)
      const speaking = output >= 0.006
      // Only the agent's speech moves the scope; the user's own voice leaves the line flat.
      this.waveform?.(speaking ? this.remoteMeter.data : null,
        speaking ? 'Speaking' : this.muted ? 'Muted' : 'Listening',
        speaking ? 'playback' : this.muted ? 'none' : 'microphone',
        // What the microphone hears, for the listening eye; nothing while muted or while the
        // assistant's own voice could be what it picks up.
        speaking || this.muted ? 0 : input)
    }, 25)
    await this.peer.setLocalDescription(await this.peer.createOffer())
    return this.peer.localDescription.sdp
  }
  mute(muted) {
    this.muted = muted
    for (const track of this.stream?.getAudioTracks() ?? []) track.enabled = !muted
  }
  answer(sdp) { return this.peer.setRemoteDescription({ type: 'answer', sdp }) }
  // A session event from this side (the host's, or a turn's end when the talk key ends turns).
  send(event) {
    if (this.closed || !event || typeof event.type !== 'string') return
    if (this.channel.readyState !== 'open') { if (this.outbox.length < 64) this.outbox.push(event); return }
    try { this.channel.send(JSON.stringify(event)) } catch {}
  }
  close() {
    this.closed = true
    clearInterval(this.timer)
    this.peer.close()
    this.stream?.getTracks().forEach(track => track.stop())
    this.audio.srcObject = null
    this.ctx.close().catch(() => {})
  }
}

// When a turn starts and ends, heard on the microphone's level (sampled every 25 ms): speech is
// a level held above `open` for `openTicks` samples, and the turn is over once it has stayed
// under `close` for `closeTicks`. While the assistant's own voice is playing, more is needed to
// start one (what the echo canceller lets through should not interrupt it).
export const DETECT = { open: 0.02, openWhileSpeaking: 0.05, close: 0.012, openTicks: 3, closeTicks: 28, maxTicks: 2400 }
export class TurnDetector {
  loud = 0
  quiet = 0
  length = 0
  inTurn = false
  // level: the microphone's RMS now. Answers 'start', 'end' or null.
  sample(level, speaking = false, limits = DETECT) {
    if (!this.inTurn) {
      this.loud = level >= (speaking ? limits.openWhileSpeaking : limits.open) ? this.loud + 1 : 0
      if (this.loud < limits.openTicks) return null
      Object.assign(this, { inTurn: true, loud: 0, quiet: 0, length: 0 })
      return 'start'
    }
    this.length++
    this.quiet = level >= limits.close ? 0 : this.quiet + 1
    if (this.quiet < limits.closeTicks && this.length < limits.maxTicks) return null
    this.inTurn = false
    return 'end'
  }
  reset() { Object.assign(this, { loud: 0, quiet: 0, length: 0, inTurn: false }) }
}

// A call without a realtime session (voice/pipeline-backend.cjs): the same surface as AudioCall,
// but nothing is connected. A turn is recorded and handed to the host; what the host answers
// arrives as audio to play. How a turn ends is the session's (configure): by a pause, heard here
// on the microphone (TurnDetector), or only by the microphone closing (the talk key). A new
// turn stops the playback.
export class PipelineCall {
  muted = true
  detect = false
  constructor(audio, mark, state, waveform, observe) {
    Object.assign(this, { audio, mark, state, waveform, observe })
    this.ctx = new AudioContext()
    this.detector = new TurnDetector()
    this.ended = () => { this.speaking = false; this.paint() }
    audio.addEventListener('ended', this.ended)
  }
  // What the host says of the session: whether a pause ends a turn.
  configure({ detect = false } = {}) { this.detect = detect === true; this.detector.reset() }
  // Other limits for the detector than DETECT (a check's made-up microphone; a room that needs them).
  tune(limits) { this.limits = { ...DETECT, ...limits } }
  paint(heard = 0) {
    this.waveform?.(null, this.speaking ? 'Speaking' : this.muted ? 'Muted' : 'Listening', this.speaking ? 'playback' : this.muted ? 'none' : 'microphone', this.speaking || this.muted ? 0 : heard)
  }
  async offer() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true }, video: false })
    if (this.closed) { stream.getTracks().forEach(track => track.stop()); throw new Error('Call ended.') }
    this.stream = stream
    for (const track of stream.getAudioTracks()) track.enabled = false
    await this.ctx.resume()
    const mic = meter(this.ctx, stream)
    this.timer = setInterval(() => {
      const level = mic.read()
      this.peak = Math.max(this.peak ?? 0, level)
      this.paint(level)
      if (!this.detect || this.muted) return
      const heard = this.detector.sample(level, this.speaking === true, this.limits ?? DETECT)
      if (heard === 'start') this.begin()
      if (heard === 'end') this.finish()
    }, 25)
    return 'v=0\r\ns=adam-pipeline'
  }
  // Nothing to negotiate: the session is up as soon as the host says so.
  async answer() {
    this.state('connected')
    this.observe?.({ kind: 'ready', at: performance.now() })
  }
  // A turn begins: what was being said or thought is cut off, and recording starts.
  begin() {
    if (this.closed || this.recorder?.state === 'recording') return
    this.hush()
    this.observe?.({ kind: 'interrupt', at: performance.now() })
    this.turns = (this.turns ?? 0) + 1
    const chunks = []
    const recorder = this.recorder = new MediaRecorder(this.stream)
    recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data) }
    recorder.onstop = async () => {
      if (this.closed || recorder.discard) return
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
      // A tap of the key, or a click of noise, records next to nothing: not a turn.
      if (blob.size < 1200) return
      this.observe?.({ kind: 'audio', data: await blob.arrayBuffer(), mime: blob.type.split(';')[0], at: performance.now() })
    }
    recorder.start()
  }
  finish() { if (this.recorder?.state === 'recording') this.recorder.stop() }
  mute(muted) {
    if (this.closed || !this.stream || this.muted === muted) { this.muted = muted; return }
    this.muted = muted
    this.detector.reset()
    for (const track of this.stream.getAudioTracks()) track.enabled = !muted
    // Without detection the open microphone is the turn; with it, closing still ends one under way.
    if (!muted && !this.detect) this.begin()
    if (muted) this.finish()
  }
  play({ audio, mime }) {
    if (this.closed || typeof audio !== 'string') return
    this.hush()
    const bytes = Uint8Array.from(atob(audio), char => char.charCodeAt(0))
    this.url = URL.createObjectURL(new Blob([bytes], { type: mime || 'audio/mpeg' }))
    this.audio.srcObject = null
    this.audio.src = this.url
    this.speaking = true
    this.played = (this.played ?? 0) + 1
    this.audio.play().catch(() => { this.speaking = false; if (!this.closed) this.state('playback failed') })
  }
  hush() {
    this.speaking = false
    try { this.audio.pause() } catch {}
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; this.audio.removeAttribute('src') }
  }
  send() {}
  close() {
    this.closed = true
    clearInterval(this.timer)
    if (this.recorder) { this.recorder.discard = true; if (this.recorder.state === 'recording') this.recorder.stop() }
    this.hush()
    this.audio.removeEventListener('ended', this.ended)
    this.stream?.getTracks().forEach(track => track.stop())
    this.ctx.close().catch(() => {})
  }
}
