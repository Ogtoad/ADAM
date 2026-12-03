export function wireLabel(type, role) {
  if (type === 'turn.created' && role === 'user') return 'User turn created'
  return ({
    'input_audio_buffer.speech_stopped': 'Server speech stopped',
    'input_audio_buffer.committed': 'Server input committed',
    'conversation.item.input_audio_transcription.completed': 'User transcript final',
    'conversation.handoff.requested': 'Backend handoff requested',
    'delegation.created': 'Delegation created',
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
export class Timing {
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
export function numbersOnly(value, depth = 0) {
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
      const reported = wireStage(event)
      if (reported) stage?.(reported)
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
      const label = wireLabel(event?.type, event?.turn?.role)
      if (typeof label === 'string') mark(label + ' · WebRTC', performance.now())
    }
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
  close() {
    this.closed = true
    clearInterval(this.timer)
    this.peer.close()
    this.stream?.getTracks().forEach(track => track.stop())
    this.audio.srcObject = null
    this.ctx.close().catch(() => {})
  }
}
