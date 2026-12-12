// A call whose audio travels through the host as PCM (voice/port/port-server.cjs): the same surface as
// AudioCall and PipelineCall in media.mjs, but with no peer connection. What the microphone
// hears is handed to the host as 16-bit PCM, a chunk at a time, while the microphone is open;
// what the service says arrives as PCM chunks (feed) and is played one after the other without
// a gap. A new turn of the user's drops what is still to be played (hush).
export const RATE = 24000

// Float samples to 16-bit little-endian PCM.
export function toPcm16(samples) {
  const out = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]))
    out[i] = value < 0 ? value * 0x8000 : value * 0x7fff
  }
  return out
}
// Base64 16-bit PCM to float samples.
export function fromPcm16(base64) {
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0))
  const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1)
  const out = new Float32Array(pcm.length)
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / 0x8000
  return out
}
const rms = data => { let sum = 0; for (const sample of data) sum += sample * sample; return data.length ? Math.sqrt(sum / data.length) : 0 }

export class StreamCall {
  muted = false
  constructor(audio, mark, state, waveform, observe, stage) {
    Object.assign(this, { audio, mark, state, waveform, observe, stage })
    this.ctx = new AudioContext({ sampleRate: RATE })
    // What is played goes through the page's audio element, as a WebRTC call's does, so the
    // output device and the echo canceller treat it the same.
    this.out = this.ctx.createMediaStreamDestination()
    this.meter = this.ctx.createAnalyser()
    this.meter.fftSize = 1024
    this.meter.connect(this.out)
    this.meterData = new Float32Array(this.meter.fftSize)
    this.playing = new Set()
    this.until = 0
  }
  get speaking() { return !this.closed && this.until > this.ctx.currentTime + 0.02 }
  async offer() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 }, video: false })
    if (this.closed) { stream.getTracks().forEach(track => track.stop()); throw new Error('Call ended.') }
    this.stream = stream
    await this.ctx.resume()
    this.audio.srcObject = this.out.stream
    this.audio.play().catch(() => { if (!this.closed) this.state('playback failed') })
    const source = this.ctx.createMediaStreamSource(stream)
    // About 43 ms of the microphone at a time.
    const tap = this.tap = this.ctx.createScriptProcessor(1024, 1, 1)
    tap.onaudioprocess = ({ inputBuffer }) => {
      if (this.closed) return
      const samples = inputBuffer.getChannelData(0)
      this.level = rms(samples)
      this.peak = Math.max(this.peak ?? 0, this.level)
      if (this.muted || !this.live) return
      this.observe?.({ kind: 'pcm', data: toPcm16(samples).buffer })
    }
    // A processor only runs while it leads somewhere; this leads to silence.
    const silent = this.ctx.createGain()
    silent.gain.value = 0
    source.connect(tap)
    tap.connect(silent)
    silent.connect(this.ctx.destination)
    this.timer = setInterval(() => {
      const speaking = this.speaking
      if (speaking) this.meter.getFloatTimeDomainData(this.meterData)
      this.waveform?.(speaking ? this.meterData : null, speaking ? 'Speaking' : this.muted ? 'Muted' : 'Listening',
        speaking ? 'playback' : this.muted ? 'none' : 'microphone', speaking || this.muted ? 0 : this.level ?? 0)
    }, 25)
    return 'v=0\r\ns=adam-xai'
  }
  // Nothing to negotiate: the host has the connection when it says so.
  async answer() {
    this.live = true
    this.state('connected')
    this.observe?.({ kind: 'ready', at: performance.now() })
  }
  mute(muted) {
    this.muted = muted
    for (const track of this.stream?.getAudioTracks() ?? []) track.enabled = !muted
  }
  // From the host: a chunk of what the service says, or what it reports of the user's turn.
  feed(event) {
    if (this.closed) return
    if (event.kind === 'stage' && typeof event.stage === 'string') { this.stage?.(event.stage); return }
    if (event.kind !== 'pcm' || typeof event.audio !== 'string') return
    const samples = fromPcm16(event.audio)
    if (!samples.length) return
    const buffer = this.ctx.createBuffer(1, samples.length, Number(event.rate) || RATE)
    buffer.copyToChannel(samples, 0)
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.connect(this.meter)
    // Each chunk starts where the one before ends; after a pause, a moment from now.
    const at = Math.max(this.until, this.ctx.currentTime + 0.03)
    source.start(at)
    this.until = at + buffer.duration
    this.playing.add(source)
    source.onended = () => this.playing.delete(source)
    this.played = (this.played ?? 0) + 1
  }
  hush() {
    for (const source of this.playing) { try { source.stop() } catch {} }
    this.playing.clear()
    this.until = 0
  }
  // What the page would send on a session's channel (the talk key ending and starting turns) is
  // the host's to send here; stopping the playback is this side's own.
  send(event) {
    if (this.closed || typeof event?.type !== 'string') return
    if (event.type === 'output_audio_buffer.clear') return this.hush()
    this.observe?.({ kind: 'client', type: event.type })
  }
  close() {
    this.closed = true
    clearInterval(this.timer)
    this.hush()
    if (this.tap) { this.tap.onaudioprocess = null; try { this.tap.disconnect() } catch {} }
    this.stream?.getTracks().forEach(track => track.stop())
    this.audio.srcObject = null
    this.ctx.close().catch(() => {})
  }
}
