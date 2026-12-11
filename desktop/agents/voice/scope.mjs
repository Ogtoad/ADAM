import { drawEye, eyeMachine, fade, prepare, pupilToward, tokenNumber, tokenRgb } from './voice-eye.mjs'

// The voice widget's oscilloscope: one line through the centre of the circle. It dissolves
// towards both ends, so it reads as part of the page rather than as an instrument in a box.
// When the agent speaks the waveform swells from the middle and tapers to nothing at the edges;
// `amp` (0..1) scales it down as it settles back to the flat line. Without samples it is the
// flat line with its centre dot, which is the listening eye shut (voice-eye.mjs).
export function drawScope(canvas, samples, amp = 1) {
  if (!samples || amp <= 0) { drawEye(canvas); return }
  const w = canvas.clientWidth, h = canvas.clientHeight
  if (!w || !h) return
  const ctx = prepare(canvas, w, h)
  const mid = h / 2
  // Trigger near a rising zero crossing so a sustained vowel holds its shape.
  let start = 0
  for (let i = 1; i < samples.length / 4; i++) {
    if (samples[i - 1] <= 0 && samples[i] > 0) { start = i; break }
  }
  const count = Math.floor(samples.length * .75)
  // The envelope pins both ends to the centre line.
  const at = (t) => mid - Math.tanh((samples[start + Math.round(t * (count - 1))] ?? 0) * 4) * h * .44 * Math.sin(Math.PI * t) ** .7 * amp
  const cells = tokenNumber(canvas, '--voice-cells', 0)
  ctx.beginPath()
  if (cells > 0) {
    // In character cells (--voice-cells): one level a cell, on rows, stepping from cell to cell,
    // as a terminal or a logic analyser would plot it.
    const cell = w / cells, row = Math.max(2, h / 13)
    ctx.moveTo(0, mid)
    for (let c = 0; c < cells; c++) {
      const y = mid + Math.round((at((c + .5) / cells) - mid) / row) * row
      ctx.lineTo(c * cell, y)
      ctx.lineTo((c + 1) * cell, y)
    }
  } else {
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1)
      if (i === 0) ctx.moveTo(0, at(t))
      else ctx.lineTo(w * t, at(t))
    }
  }
  const wave = tokenRgb(canvas, '--voice-wave', '244,244,242')
  const glow = tokenNumber(canvas, '--voice-glow', .35)
  ctx.strokeStyle = fade(ctx, w, wave)
  ctx.lineWidth = tokenNumber(canvas, '--voice-line-width', 1.4)
  ctx.lineJoin = cells > 0 ? 'miter' : 'round'
  ctx.lineCap = cells > 0 ? 'square' : 'round'
  ctx.shadowColor = 'rgba(' + wave + ',' + glow + ')'
  ctx.shadowBlur = glow > 0 ? 7 : 0
  ctx.stroke()
  ctx.shadowBlur = 0
}

// Runs the line on `canvas`: the waveform while the voice speaks and the eye between, through
// eyeMachine. It draws only when something changes: on each frame of speech, every animation
// frame while lids or pupil move, and otherwise at the next scheduled blink or glance (a timer),
// never in a loop while all is still. `glance(from)` picks a point on the page for a random
// glance. The eye's state is written on `marks` (data-eye, data-eye-look, data-eye-call, data-pupil) so it can
// be read from outside.
export function lineDriver(canvas, { marks = canvas, glance } = {}) {
  const query = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  const now = () => performance.now()
  const centre = () => { const r = canvas.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }
  const make = () => eyeMachine({ reduced: !!query?.matches, glance: () => { const point = glance?.(centre()); return point ? pupilToward(point, centre()) : null } })
  let machine = make()
  let raf = null, timer = null
  function paint() {
    if (raf) cancelAnimationFrame(raf)
    clearTimeout(timer)
    raf = timer = null
    const t = now()
    const frame = machine.frame(t)
    if (frame.mode === 'wave') drawScope(canvas, frame.samples, frame.amp)
    else drawEye(canvas, frame)
    marks.dataset.eye = frame.phase
    marks.dataset.eyeLook = machine.looking ?? ''
    marks.dataset.eyeCall = machine.call
    marks.dataset.eyeMood = machine.mood ?? ''
    marks.dataset.pupil = frame.pupil.x.toFixed(2) + ',' + frame.pupil.y.toFixed(2)
    if (frame.moving) raf = requestAnimationFrame(paint)
    else if (frame.wake !== null) timer = setTimeout(paint, Math.max(0, frame.wake - t) + 1)
  }
  const soon = () => { if (!raf) { clearTimeout(timer); timer = null; raf = requestAnimationFrame(paint) } }
  query?.addEventListener?.('change', () => { const call = machine.call; machine = make(); machine.setCall(call, now()); soon() })
  const resize = new ResizeObserver(() => paint())
  resize.observe(canvas)
  paint()
  return {
    get phase() { return machine.phase },
    // A frame of the assistant's audio (null while it is silent).
    audio(frame) {
      const before = machine.phase
      machine.audio(frame, now())
      if (frame && machine.phase === 'speaking') { if (!document.hidden) paint() }
      else if (machine.phase !== before) soon()
    },
    // The microphone's level while the call samples it (the user speaking or not).
    hear(level) { const before = machine.mood; machine.hear(level, now()); if (machine.mood !== before) soon() },
    // ... or hears something that is not known to be speech.
    sound(level) { const before = machine.mood; machine.sound(level, now()); if (machine.mood !== before) soon() },
    // What the user said was understood: a blink.
    nod() { if (machine.nod(now())) soon() },
    call(state) { const before = machine.call; machine.setCall(state, now()); if (machine.call !== before) soon() },
    // Look at a point on the page (viewport px): 'click' or 'work'.
    look(point, kind) { if (machine.look(pupilToward(point, centre()), kind, now())) soon() },
    redraw: paint,
    dispose() { resize.disconnect(); if (raf) cancelAnimationFrame(raf); clearTimeout(timer) },
  }
}
