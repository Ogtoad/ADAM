// The listening eye: what the voice widget's line does between the assistant's words.
//
// While the voice speaks the line is its waveform. When it stops, the waveform settles into the
// flat line, and once it has been quiet for a moment the line splits into two eyelids that open
// into an almond-shaped eye; the line's centre dot is the pupil (there is no iris). While the
// call listens the eye now and then blinks, and the pupil glances at something on the page and
// comes back to rest. A click anywhere makes it look briefly towards the click; Adam working
// on a block or panel that is on screen makes it look there. When the voice speaks again the lids
// close back into the line and the line becomes the waveform.
//
// The call decides whether there is an eye at all:
//   none        no call (idle, signed out, ended): the flat line and its dot, as at rest.
//   connecting  opening the mic, connecting: still the flat line; nothing is listening yet.
//   listening   the eye is open and blinks now and then. What it does follows what it hears:
//               a sound that is not known to be speech lifts the lids a little, and they sink
//               back if nothing comes of it; while the user speaks it is wide open and looks
//               straight ahead, attending; when they stop the lids lower a little; when what
//               they said has been understood it blinks once, a nod; after a longer quiet it
//               idles, glancing about the page until someone speaks again.
//   thinking    a helper is working on what was asked: the eye stays open and still, looking
//               only where the work is (no random glances), and still blinks.
//   muted       the user muted the microphone: the lids drop to a third open, no blinks and no
//               glances, so the eye reads as not taking anything in.
//
// This file has two halves: eyeMachine() is the timing alone, driven by an explicit clock so it
// can be tested without a canvas; the geometry functions say where the lids and the pupil are on
// the canvas; drawEye() draws one frame of it. voice.mjs runs them together (see eyeDriver).

export const TIMING = {
  settle: 260,      // the waveform's last shape sinking to the flat line
  quiet: 650,       // how long the voice must be silent before the eye opens (gaps between words are shorter)
  open: 380,        // the lids parting
  close: 150,       // the lids closing again when the voice speaks
  blinkDown: 80, blinkHold: 40, blinkUp: 150,
  blinkEvery: [4500, 10000],   // ms between blinks, picked at random in this range
  glanceEvery: [5000, 11000],  // ms between glances while listening
  glanceMove: 300, glanceHold: [900, 1700], back: 340,
  clickMove: 170, clickHold: 800,
  workMove: 260, workHold: 1600,
  workMemory: 2500, // a work target this recent is looked at as soon as the eye opens
  heardLevel: .015, // microphone level (RMS) above which the user counts as speaking
  heardHold: 700,   // how long after the last such level the eye still attends (gaps between words)
  idleAfter: 6000,  // quiet for this long: the eye starts to look around
  attend: 160,      // the lids widening and the pupil coming forward when the user speaks
  relax: 520,       // the lids lowering when they stop
  restOpen: .72,    // how open the lids are when nobody is speaking
  soundOpen: .86,   // ... and when the microphone hears something that may or may not be speech
  soundHold: 400,   // how long after the last such sound the lids stay lifted
};

const curves = {
  out: (u) => 1 - (1 - u) ** 3,
  inOut: (u) => (u < .5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2),
};
const tween = (from, to, start, duration, curve = 'inOut') => ({ from, to, start, duration, curve });
const valueAt = (tw, t) => {
  if (!tw.duration || t >= tw.start + tw.duration) return tw.to;
  if (t <= tw.start) return tw.from;
  const u = curves[tw.curve]((t - tw.start) / tw.duration);
  if (typeof tw.to === 'number') return tw.from + (tw.to - tw.from) * u;
  return { x: tw.from.x + (tw.to.x - tw.from.x) * u, y: tw.from.y + (tw.to.y - tw.from.y) * u };
};
const moving = (tw, t) => tw.duration > 0 && t < tw.start + tw.duration;
const REST = Object.freeze({ x: 0, y: 0 });

// The eye's timing. Inputs carry the time `t` (ms) at which they happen; frame(t) says what to
// draw at `t` and when anything will next change. `glance()` picks where a random glance goes, as
// a pupil offset (see pupilToward). `reduced` is prefers-reduced-motion: every change is then
// instant, and the pupil never wanders on its own (it still looks at a click or at work).
export function eyeMachine({ random = Math.random, reduced = false, glance = null, timing = TIMING } = {}) {
  const T = timing;
  const span = ([low, high]) => low + random() * (high - low);
  const time = (ms) => (reduced ? 0 : ms);
  let phase = 'flat';        // flat | speaking | settling | opening | open | closing
  let call = 'none';
  let after = 'flat';        // what a closing eye becomes
  let samples = null;        // the last waveform frame
  let lids = tween(0, 0, 0, 0);
  let amplitude = tween(0, 0, 0, 0);
  let pupil = tween(REST, REST, 0, 0);
  let looking = null;        // what the pupil is looking at: 'glance' | 'click' | 'work' | null
  let work = null;           // the last work target, kept a moment for an eye that is not open yet
  const timers = new Map();  // name -> due time
  let mood = 'quiet';        // while listening: heard | sound | quiet | idle
  const openness = () => (call === 'muted' ? .34 : call !== 'listening' || mood === 'heard' ? 1 : mood === 'sound' ? T.soundOpen : T.restOpen);
  const wantsEye = () => call === 'listening' || call === 'thinking' || call === 'muted';
  const blinks = () => !reduced && (call === 'listening' || call === 'thinking');
  const wanders = () => !reduced && call === 'listening' && mood === 'idle';
  const isOpen = () => phase === 'open' || phase === 'opening';

  function schedule(t) {
    timers.delete('blink');
    timers.delete('glance');
    if (blinks()) timers.set('blink', t + span(T.blinkEvery));
    if (wanders() && !looking) timers.set('glance', t + span(T.glanceEvery));
  }
  function startOpening(t) {
    phase = 'opening';
    lids = tween(valueAt(lids, t), openness(), t, time(T.open), 'out');
    timers.set('opened', t + time(T.open));
    if (work && t - work.at <= T.workMemory) look(work.offset, 'work', t);
  }
  function startClosing(t, then) {
    after = then;
    if (phase === 'closing') return;
    phase = 'closing';
    for (const name of ['open', 'opened', 'blink', 'unblink', 'glance', 'back']) timers.delete(name);
    lids = tween(valueAt(lids, t), 0, t, time(T.close), 'inOut');
    pupil = tween(valueAt(pupil, t), REST, t, time(T.close), 'inOut');
    looking = null;
    timers.set('closed', t + time(T.close));
  }
  // The lids follow the mood (without cutting a blink short), and the pupil comes forward.
  function settleLids(t, ms) {
    if (phase === 'open' && !timers.has('unblink')) lids = tween(valueAt(lids, t), openness(), t, time(ms), 'out');
  }
  function forward(t, ms) {
    if (looking || moving(pupil, t)) { pupil = tween(valueAt(pupil, t), REST, t, time(ms), 'inOut'); looking = null; }
    timers.delete('back');
    timers.delete('glance');
  }
  const run = {
    // The user stopped speaking: the lids lower a little.
    hush: (t) => { if (mood !== 'heard') return; mood = 'quiet'; settleLids(t, T.relax); if (!reduced) timers.set('idle', t + T.idleAfter); },
    // The sound came to nothing: the lids sink back, and the quiet goes on from here.
    unsound: (t) => { if (mood !== 'sound') return; mood = 'quiet'; settleLids(t, T.relax); if (!reduced) timers.set('idle', t + T.idleAfter); },
    // Quiet for a while: the eye starts to look around.
    idle: (t) => { if (mood !== 'quiet') return; mood = 'idle'; if (phase === 'open' && wanders() && !looking) timers.set('glance', t + span(T.glanceHold)); },
    open: (t) => { if (phase === 'settling' || phase === 'flat') startOpening(t); },
    opened: (t) => { if (phase === 'opening') { phase = 'open'; schedule(t); } },
    closed: (t) => {
      phase = after === 'speaking' && samples ? 'speaking' : 'flat';
      if (phase === 'flat' && wantsEye()) timers.set('open', t + T.quiet);
    },
    blink: (t) => {
      if (phase !== 'open') return;
      lids = tween(valueAt(lids, t), 0, t, T.blinkDown, 'inOut');
      timers.set('unblink', t + T.blinkDown + T.blinkHold);
    },
    unblink: (t) => {
      if (phase !== 'open') return;
      lids = tween(valueAt(lids, t), openness(), t, T.blinkUp, 'out');
      timers.set('blink', t + T.blinkUp + span(T.blinkEvery));
    },
    glance: (t) => {
      if (phase !== 'open' || !wanders() || looking) return;
      const target = glance?.() ?? (() => { const a = random() * Math.PI * 2, r = .45 + random() * .45; return { x: Math.cos(a) * r, y: Math.sin(a) * r * .6 }; })();
      look(target, 'glance', t);
    },
    back: (t) => {
      pupil = tween(valueAt(pupil, t), REST, t, time(T.back), 'inOut');
      looking = null;
      if (phase === 'open' && wanders()) timers.set('glance', t + time(T.back) + span(T.glanceEvery));
    },
  };
  function advance(t) {
    for (;;) {
      let next = null;
      for (const [name, due] of timers) if (due <= t && (!next || due < next[1])) next = [name, due];
      if (!next) return;
      timers.delete(next[0]);
      run[next[0]](next[1]);
    }
  }
  // Look at a pupil offset (x and y in -1..1, see pupilToward), for a while, then back to rest.
  // A glance gives way to anything else, and never interrupts a look at a click or at work.
  function look(offset, kind, t) {
    if (kind === 'work') work = { offset, at: t };
    if (!isOpen()) return false;
    if (kind === 'glance' && looking && looking !== 'glance') return false;
    // While the user speaks the eye attends to them: it looks nowhere else.
    if (call === 'listening' && mood === 'heard') return false;
    if (!offset) return false;
    const move = { glance: T.glanceMove, click: T.clickMove, work: T.workMove }[kind];
    const hold = kind === 'glance' ? span(T.glanceHold) : kind === 'click' ? T.clickHold : T.workHold;
    pupil = tween(valueAt(pupil, t), clampUnit(offset), t, time(move), 'inOut');
    looking = kind;
    timers.delete('glance');
    timers.set('back', t + time(move) + hold);
    return true;
  }

  return {
    get phase() { return phase; },
    get call() { return call; },
    get looking() { return looking; },
    get mood() { return call === 'listening' ? mood : null; },
    // The microphone's level (RMS, 0 when muted) as the call samples it: the user speaking or not.
    hear(level, t) {
      advance(t);
      if (call !== 'listening' || !(level >= T.heardLevel)) return;
      timers.set('hush', t + T.heardHold);
      timers.delete('idle');
      timers.delete('unsound');
      if (mood === 'heard') return;
      mood = 'heard';
      forward(t, T.attend);
      settleLids(t, T.attend);
    },
    // The microphone hears something, not known to be speech: the lids lift a little, and no
    // new glance starts; a look already under way (at work, at a click) goes on.
    sound(level, t) {
      advance(t);
      if (call !== 'listening' || mood === 'heard' || !(level >= T.heardLevel)) return;
      timers.set('unsound', t + T.soundHold);
      timers.delete('idle');
      timers.delete('glance');
      if (mood === 'sound') return;
      mood = 'sound';
      settleLids(t, T.attend);
    },
    // What the user said has been understood: one blink, now, as a nod.
    nod(t) {
      advance(t);
      if (phase !== 'open' || !blinks() || timers.has('unblink')) return false;
      timers.delete('blink');
      run.blink(t);
      return true;
    },
    // The call's state: none | connecting | listening | thinking | muted.
    setCall(next, t) {
      advance(t);
      if (next === call) return;
      call = next;
      // Listening starts quiet: nobody has spoken yet, and the idle clock starts now.
      timers.delete('hush');
      timers.delete('idle');
      timers.delete('unsound');
      mood = 'quiet';
      if (call === 'listening' && !reduced) timers.set('idle', t + T.idleAfter);
      if (!wantsEye()) {
        timers.delete('open');
        if (isOpen()) startClosing(t, 'flat');
        return;
      }
      // A call that starts listening opens the eye at once; one that was speaking waits for quiet.
      if (phase === 'flat') timers.set('open', t);
      else if (phase === 'settling' && !timers.has('open')) timers.set('open', t + T.quiet);
      else if (isOpen()) {
        lids = tween(valueAt(lids, t), openness(), t, time(T.open), 'out');
        if (looking === 'glance' && !wanders()) run.back(t);
        schedule(t);
      }
    },
    // One frame of the assistant's audio: its samples while it speaks, null while it is silent.
    audio(frame, t) {
      advance(t);
      if (frame) {
        samples = frame;
        timers.delete('open');
        if (phase === 'flat' || phase === 'settling') phase = 'speaking';
        else if (isOpen()) startClosing(t, 'speaking');
        else if (phase === 'closing') after = 'speaking';
        return;
      }
      if (phase !== 'speaking') return;
      phase = 'settling';
      amplitude = tween(1, 0, t, time(T.settle), 'out');
      if (wantsEye()) timers.set('open', t + T.quiet);
    },
    look,
    // What to draw at `t`: the waveform (with its amplitude while it settles) or the eye (lids
    // open 0..1, 0 being the flat line; the pupil's offset), whether anything is moving (draw
    // again next frame) and when the next scheduled change is due (null: nothing until an input).
    frame(t) {
      advance(t);
      const wave = phase === 'speaking' || phase === 'settling';
      const amp = phase === 'speaking' ? 1 : phase === 'settling' ? valueAt(amplitude, t) : 0;
      if (phase === 'settling' && amp === 0 && !timers.has('open')) phase = 'flat';
      const busy = (phase === 'settling' && moving(amplitude, t)) || moving(lids, t) || moving(pupil, t);
      const due = [...timers.values()];
      return {
        phase,
        mode: wave && amp > 0 ? 'wave' : 'eye',
        samples: wave ? samples : null,
        amp,
        open: wave ? 0 : valueAt(lids, t),
        pupil: wave ? REST : valueAt(pupil, t),
        moving: busy,
        wake: due.length ? Math.min(...due) : null,
      };
    },
  };
}
const clampUnit = ({ x, y }) => { const d = Math.hypot(x, y); return d > 1 ? { x: x / d, y: y / d } : { x, y }; };

// ---- geometry, in the canvas's CSS px ----

// The eye on a canvas w by h: centred, spanning the middle half of the line (where the line is
// at full strength; it fades out towards both ends), almond-shaped, the upper lid a little
// fuller than the lower.
export function eyeGeometry(w, h) {
  const half = w * .25;
  const lift = Math.min(h * .22, half * .3);
  return { cx: w / 2, cy: h / 2, half, lift, lower: .8, reach: { x: half * .6, y: lift * .62 } };
}
// How far each lid stands off the line at `dx` px from the eye's centre, fully open.
export function lidAt(geometry, dx) {
  const u = (dx + geometry.half) / (2 * geometry.half);
  if (u <= 0 || u >= 1) return { upper: 0, lower: 0 };
  const shape = Math.sin(Math.PI * u) ** 1.2;
  return { upper: geometry.lift * shape, lower: geometry.lift * geometry.lower * shape };
}
const pupilRadius = (open) => 1.6 + .7 * Math.max(0, Math.min(1, open));

// Where the pupil should look for a point on the page: an offset in -1..1 on each axis, pointing
// from the eye's centre (`from`, page px) towards `target`. Near things move it a little, far
// things up to the edge of its range; it never leaves the unit circle. No target, or one right on
// the eye: rest.
export function pupilToward(target, from, falloff = 240) {
  if (!target || !from) return { x: 0, y: 0 };
  const dx = target.x - from.x, dy = target.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 2) return { x: 0, y: 0 };
  const k = Math.tanh(distance / falloff);
  return { x: dx / distance * k, y: dy / distance * k };
}

// The pupil's centre in canvas px for an offset, kept inside the open eye: never past the
// corners, never through a lid, whatever the offset or how far the lids are open.
export function pupilAt(geometry, offset, open) {
  const r = pupilRadius(open);
  let x = geometry.cx + Math.max(-1, Math.min(1, offset.x)) * geometry.reach.x;
  let y = geometry.cy + Math.max(-1, Math.min(1, offset.y)) * geometry.reach.y;
  const lid = lidAt(geometry, x - geometry.cx);
  const above = Math.max(0, lid.upper * open - r - 1.2);
  const below = Math.max(0, lid.lower * open - r - 1.2);
  y = Math.max(geometry.cy - above, Math.min(geometry.cy + below, y));
  x = Math.max(geometry.cx - geometry.half + r + 2, Math.min(geometry.cx + geometry.half - r - 2, x));
  return { x, y, r };
}

// ---- drawing ----

// The flat line, or the eye opened `open` (0..1) with its pupil at `offset`. At open 0 this is
// exactly the line at rest with its centre dot.
export function drawEye(canvas, { open = 0, pupil = { x: 0, y: 0 } } = {}) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const ctx = prepare(canvas, w, h);
  const g = eyeGeometry(w, h);
  ctx.lineWidth = tokenNumber(canvas, '--voice-line-width', 1);
  ctx.lineJoin = ctx.lineCap = 'round';
  // In character cells (--voice-cells), the line is a row of dashes, one to a cell.
  const cells = tokenNumber(canvas, '--voice-cells', 0);
  if (cells > 0) { ctx.lineCap = 'butt'; ctx.setLineDash([w / cells * .6, w / cells * .4]); }
  ctx.strokeStyle = fade(ctx, w, tokenRgb(canvas, '--voice-line', '122,122,119'));
  const steps = 40;
  const lid = (sign) => {
    for (let i = 0; i <= steps; i++) {
      const dx = -g.half + (2 * g.half * i) / steps;
      const l = lidAt(g, dx);
      ctx.lineTo(g.cx + dx, g.cy + sign * (sign < 0 ? l.upper : l.lower) * open);
    }
  };
  // The upper lid carries the whole line; the lower lid leaves it at one corner and rejoins it
  // at the other.
  ctx.beginPath();
  ctx.moveTo(0, g.cy);
  lid(-1);
  ctx.lineTo(w, g.cy);
  ctx.stroke();
  if (open > .01) {
    ctx.beginPath();
    ctx.moveTo(g.cx - g.half, g.cy);
    lid(1);
    ctx.stroke();
  }
  const p = pupilAt(g, pupil, open);
  ctx.fillStyle = 'rgb(' + (open > .01 ? tokenRgb(canvas, '--voice-pupil-open', '185,185,181') : tokenRgb(canvas, '--voice-pupil', '156,156,153')) + ')';
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
  ctx.fill();
}

export function prepare(canvas, w, h) {
  const scale = globalThis.devicePixelRatio || 1;
  const width = Math.round(w * scale), height = Math.round(h * scale);
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}
// A colour token (tokens.css, or the theme's) as "r,g,b", for drawing on a canvas; fallback where
// there is no style to read (tests).
const probe = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
export function tokenRgb(node, name, fallback) {
  const value = probe && typeof getComputedStyle === 'function' ? getComputedStyle(node).getPropertyValue(name).trim() : '';
  if (!value) return fallback;
  probe.fillStyle = '#000';
  probe.fillStyle = value;
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(probe.fillStyle);
  if (hex) return hex.slice(1).map(part => parseInt(part, 16)).join(',');
  const rgb = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(probe.fillStyle);
  return rgb ? rgb.slice(1, 4).join(',') : fallback;
}
// A number token (the theme's, or tokens.css), such as a line width; fallback where it is unset or
// there is no style to read (tests).
export function tokenNumber(node, name, fallback) {
  const value = typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(node).getPropertyValue(name)) : NaN;
  return Number.isFinite(value) ? value : fallback;
}
// A stroke that dissolves towards both ends of the line.
export function fade(ctx, w, ink) {
  const gradient = ctx.createLinearGradient(0, 0, w, 0);
  gradient.addColorStop(0, 'rgba(' + ink + ',0)');
  gradient.addColorStop(.22, 'rgba(' + ink + ',1)');
  gradient.addColorStop(.78, 'rgba(' + ink + ',1)');
  gradient.addColorStop(1, 'rgba(' + ink + ',0)');
  return gradient;
}
