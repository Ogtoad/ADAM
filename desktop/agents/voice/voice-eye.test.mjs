import test from 'node:test';
import assert from 'node:assert/strict';
import { TIMING, eyeGeometry, eyeMachine, lidAt, pupilAt, pupilToward } from './voice-eye.mjs';

const speech = new Float32Array(64).map((_, i) => Math.sin(i / 3) * .2);
// A machine with no randomness: blinks and glances at the low end of their ranges.
const machine = (options = {}) => eyeMachine({ random: () => 0, ...options });
// Feed silence every 25 ms (as a call does) until `until`, returning the last frame.
function silence(eye, from, until) {
  let frame;
  for (let t = from; t <= until; t += 25) { eye.audio(null, t); frame = eye.frame(t); }
  return frame;
}

test('no call: the line lies flat with its dot, and stays still', () => {
  const eye = machine();
  const frame = eye.frame(0);
  assert.deepEqual([frame.phase, frame.mode, frame.open, frame.moving, frame.wake], ['flat', 'eye', 0, false, null]);
  assert.deepEqual(frame.pupil, { x: 0, y: 0 });
  // Silence without a call never opens it.
  assert.equal(silence(eye, 0, 3000).phase, 'flat');
});

test('speaking, settling to the flat line, then the lids part into the eye', () => {
  const eye = machine();
  eye.setCall('listening', 0);
  assert.equal(eye.frame(0).phase, 'opening', 'a call that starts listening opens the eye at once');
  eye.frame(1000);
  eye.audio(speech, 1000);
  let frame = eye.frame(1000);
  assert.equal(frame.phase, 'closing', 'speech closes an open eye first');
  frame = eye.frame(1000 + TIMING.close);
  assert.deepEqual([frame.phase, frame.mode, frame.amp], ['speaking', 'wave', 1]);
  // The voice stops: the waveform sinks to the line...
  eye.audio(null, 2000);
  frame = eye.frame(2000 + TIMING.settle / 2);
  assert.equal(frame.mode, 'wave');
  assert(frame.amp > 0 && frame.amp < 1 && frame.moving, 'settling: the waveform shrinks');
  frame = eye.frame(2000 + TIMING.settle + 10);
  assert.deepEqual([frame.mode, frame.open, frame.moving], ['eye', 0, false], 'settled: flat, nothing moves');
  assert.equal(frame.wake, 2000 + TIMING.quiet, 'and the next change is when the quiet has lasted');
  // ...and once it has been quiet long enough, the eye opens.
  frame = eye.frame(2000 + TIMING.quiet + TIMING.open / 2);
  assert.equal(frame.phase, 'opening');
  assert(frame.open > 0 && frame.open < 1 && frame.moving);
  frame = eye.frame(2000 + TIMING.quiet + TIMING.open + 1);
  assert.deepEqual([frame.phase, frame.open, frame.moving], ['open', TIMING.restOpen, false], 'open, lids a little lowered: nobody is speaking');
  assert.notEqual(frame.wake, null, 'a blink is scheduled, not drawn in a loop');
});

test('a gap between words is not long enough to open the eye', () => {
  const eye = machine();
  eye.setCall('listening', 0);
  eye.audio(speech, 0);
  eye.frame(0);
  eye.audio(null, 25);
  assert.equal(silence(eye, 50, 400).phase, 'settling');
  eye.audio(speech, 425);
  assert.equal(eye.frame(425).phase, 'speaking', 'speech again before the quiet ends: straight back to the waveform');
});

test('listening: occasional blinks close and reopen the lids', () => {
  const eye = machine();
  eye.setCall('listening', 0);
  let frame = eye.frame(TIMING.open + 1);
  assert.equal(frame.phase, 'open');
  const blinkAt = frame.wake;
  assert(blinkAt - TIMING.open >= TIMING.blinkEvery[0] - 1, 'not before the shortest interval');
  frame = eye.frame(blinkAt + TIMING.blinkDown);
  assert.equal(frame.open, 0, 'shut at the bottom of the blink');
  frame = eye.frame(blinkAt + TIMING.blinkDown + TIMING.blinkHold + TIMING.blinkUp + 1);
  assert.equal(frame.open, TIMING.restOpen, 'and open again, as far as a quiet eye is');
});

test('listening: the pupil glances away and returns to rest', () => {
  const eye = machine({ glance: () => ({ x: .8, y: -.3 }) });
  eye.setCall('listening', 0);
  eye.frame(TIMING.open + 1);
  // It does not look around at once: only after the quiet has lasted.
  assert.equal(eye.frame(TIMING.idleAfter - 1).pupil.x, 0);
  assert.equal(eye.looking, null);
  const at = TIMING.idleAfter + TIMING.glanceHold[0];
  let frame = eye.frame(at + TIMING.glanceMove + 1);
  assert.equal(eye.looking, 'glance');
  assert.deepEqual(frame.pupil, { x: .8, y: -.3 });
  frame = eye.frame(at + TIMING.glanceMove + TIMING.glanceHold[0] + TIMING.back + 2);
  assert.deepEqual(frame.pupil, { x: 0, y: 0 }, 'back at rest');
  assert.equal(eye.looking, null);
});

test('a click is looked at briefly; work wins over a glance; the pupil comes back', () => {
  const eye = machine();
  eye.setCall('listening', 0);
  eye.frame(500);
  assert(eye.look({ x: -.5, y: .5 }, 'click', 500));
  let frame = eye.frame(500 + TIMING.clickMove);
  assert.deepEqual(frame.pupil, { x: -.5, y: .5 });
  assert.equal(eye.look({ x: .9, y: 0 }, 'glance', 600), false, 'a glance never interrupts a look at a click');
  assert(eye.look({ x: .4, y: -.2 }, 'work', 700), 'work does');
  frame = eye.frame(700 + TIMING.workMove);
  assert.deepEqual(frame.pupil, { x: .4, y: -.2 });
  frame = eye.frame(700 + TIMING.workMove + TIMING.workHold + TIMING.back + 1);
  assert.deepEqual(frame.pupil, { x: 0, y: 0 });
  // An offset beyond the unit circle is brought inside it.
  eye.look({ x: 3, y: 4 }, 'click', 9000);
  frame = eye.frame(9000 + TIMING.clickMove);
  assert(Math.abs(Math.hypot(frame.pupil.x, frame.pupil.y) - 1) < 1e-9);
});

test('work seen while the voice speaks is looked at as soon as the eye opens', () => {
  const eye = machine();
  eye.setCall('listening', 0);
  eye.audio(speech, 0);
  assert.equal(eye.look({ x: .6, y: 0 }, 'work', 100), false, 'no eye to look with yet');
  eye.audio(null, 200);
  const frame = eye.frame(200 + TIMING.quiet + TIMING.workMove + 1);
  assert.equal(eye.looking, 'work');
  assert.deepEqual(frame.pupil, { x: .6, y: 0 });
});

test('the call state: thinking does not wander, muted half-closes, ending the call shuts the eye', () => {
  const eye = machine();
  eye.setCall('thinking', 0);
  let frame = eye.frame(TIMING.open + 1);
  assert.equal(frame.open, 1);
  frame = eye.frame(TIMING.open + TIMING.glanceEvery[1] + 1);
  assert.equal(eye.looking, null, 'no random glance while a helper works');
  eye.setCall('muted', 20000);
  frame = eye.frame(20000 + TIMING.open + 1);
  assert(frame.open > .2 && frame.open < .5, 'muted: the lids drop');
  assert.equal(frame.wake, null, 'and nothing is scheduled: no blinks, no glances');
  eye.setCall('none', 30000);
  frame = eye.frame(30000 + TIMING.close + 1);
  assert.deepEqual([frame.phase, frame.open], ['flat', 0]);
  eye.setCall('connecting', 31000);
  assert.equal(eye.frame(32000).phase, 'flat', 'connecting: nothing listens yet');
});

test('reduced motion: every change is instant and the pupil does not wander', () => {
  const eye = machine({ reduced: true });
  eye.setCall('listening', 0);
  let frame = eye.frame(0);
  assert.deepEqual([frame.phase, frame.open, frame.moving], ['open', TIMING.restOpen, false]);
  assert.equal(frame.wake, null, 'no blinks, no glances');
  eye.look({ x: .5, y: 0 }, 'click', 10);
  frame = eye.frame(10);
  assert.deepEqual([frame.pupil.x, frame.moving], [.5, false], 'a click is still looked at, without moving there');
  eye.audio(speech, 50);
  assert.equal(eye.frame(50).phase, 'speaking');
  eye.audio(null, 60);
  assert.equal(eye.frame(60).mode, 'eye', 'the waveform drops to the line at once');
});

test('pupil geometry: towards the target, bounded inside the eye, at rest without one', () => {
  const g = eyeGeometry(180, 68);
  const from = { x: 500, y: 300 };
  assert.deepEqual(pupilToward(null, from), { x: 0, y: 0 });
  assert.deepEqual(pupilToward({ x: 501, y: 300 }, from), { x: 0, y: 0 });
  const right = pupilToward({ x: 900, y: 300 }, from);
  assert(right.x > .9 && right.y === 0, 'far to the right: nearly the edge of its range');
  const near = pupilToward({ x: 560, y: 300 }, from);
  assert(near.x > 0 && near.x < right.x, 'near things move it less');
  const up = pupilToward({ x: 500, y: 100 }, from);
  assert(up.y < 0 && up.x === 0);
  assert(Math.hypot(...Object.values(pupilToward({ x: -4000, y: 9000 }, from))) <= 1);
  // At rest the pupil is the line's centre dot.
  const rest = pupilAt(g, { x: 0, y: 0 }, 1);
  assert.deepEqual([rest.x, rest.y], [g.cx, g.cy]);
  // Whatever the offset and however open, the pupil stays between the lids and the corners.
  for (let open = 0; open <= 1; open += .25) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const p = pupilAt(g, { x: Math.cos(a) * 1.5, y: Math.sin(a) * 1.5 }, open);
      const lid = lidAt(g, p.x - g.cx);
      assert(p.x - p.r > g.cx - g.half && p.x + p.r < g.cx + g.half, 'inside the corners');
      assert(p.y >= g.cy - Math.max(0, lid.upper * open - p.r) - 1e-9 && p.y <= g.cy + Math.max(0, lid.lower * open - p.r) + 1e-9, 'between the lids');
    }
  }
  // Shut, it can only slide along the line.
  assert.equal(pupilAt(g, { x: .7, y: .9 }, 0).y, g.cy);
});

test('listening follows what is heard: forward and wide while the user speaks, lids lower when they stop, glances once idle', () => {
  const eye = machine({ glance: () => ({ x: .8, y: -.3 }) });
  eye.setCall('listening', 0);
  assert.equal(eye.frame(TIMING.open + 1).open, TIMING.restOpen);
  assert.equal(eye.mood, 'quiet');
  // Left alone it idles and looks around.
  let t = TIMING.idleAfter + TIMING.glanceHold[0] + TIMING.glanceMove + 1;
  assert.deepEqual([eye.frame(t).pupil, eye.mood, eye.looking], [{ x: .8, y: -.3 }, 'idle', 'glance']);
  // The user speaks: the pupil comes forward, the lids open wide, and it looks nowhere else.
  t += 50;
  eye.hear(.05, t);
  assert.equal(eye.mood, 'heard');
  let frame = eye.frame(t + TIMING.attend + 1);
  assert.deepEqual([frame.pupil, frame.open, eye.looking], [{ x: 0, y: 0 }, 1, null]);
  assert.equal(eye.look({ x: .5, y: 0 }, 'click', t + 200), false, 'no look at a click while attending');
  assert.equal(eye.look({ x: .5, y: 0 }, 'work', t + 210), false, 'nor at work');
  // Words keep it attending across their gaps; a level under the threshold is not speech.
  for (let at = t; at <= t + 3000; at += 300) eye.hear(.04, at);
  eye.hear(.004, t + 3100);
  assert.equal(eye.frame(t + 3000 + TIMING.heardHold - 1).open, 1);
  assert.equal(eye.mood, 'heard');
  // They stop: the lids lower a little, the pupil stays forward, no glance yet.
  const stopped = t + 3000 + TIMING.heardHold;
  frame = eye.frame(stopped + TIMING.relax + 1);
  assert.deepEqual([eye.mood, frame.open, frame.pupil], ['quiet', TIMING.restOpen, { x: 0, y: 0 }]);
  assert.equal(eye.frame(stopped + TIMING.idleAfter - 1).pupil.x, 0);
  // Quiet for long enough: it looks around again.
  frame = eye.frame(stopped + TIMING.idleAfter + TIMING.glanceHold[0] + TIMING.glanceMove + 1);
  assert.deepEqual([eye.mood, eye.looking, frame.pupil.x], ['idle', 'glance', .8]);
  // Hearing is for a listening call only; a helper at work keeps the eye open and still.
  eye.setCall('thinking', stopped + 20000);
  eye.hear(.2, stopped + 20001);
  assert.equal(eye.mood, null);
  assert.equal(eye.frame(stopped + 20000 + TIMING.open + 1).open, 1);
});

test('a sound that may not be speech lifts the lids a little and comes to nothing; speech takes over from it', () => {
  const eye = eyeMachine({ random: () => .5 });
  eye.setCall('listening', 0);
  let t = TIMING.open + 10;
  assert.deepEqual([eye.frame(t).open, eye.mood], [TIMING.restOpen, 'quiet']);
  eye.sound(.05, t);
  assert.equal(eye.mood, 'sound');
  assert.equal(eye.frame(t + TIMING.attend).open, TIMING.soundOpen);
  // Nothing comes of it: back to rest.
  const gone = t + TIMING.soundHold;
  assert.equal(eye.frame(gone + TIMING.relax).open, TIMING.restOpen);
  assert.equal(eye.mood, 'quiet');
  // A sound that turns out to be speech: wide open, and it does not sink back when the sound's time is up.
  t = gone + 1000;
  eye.sound(.05, t);
  eye.hear(.05, t + 100);
  assert.equal(eye.mood, 'heard');
  eye.sound(.05, t + 150);
  assert.equal(eye.mood, 'heard', 'sound does not lower an eye that attends');
  assert.equal(eye.frame(t + 100 + TIMING.soundHold + 50).open, 1);
  // While muted or with no call there is no mood to change.
  eye.setCall('muted', t + 5000);
  eye.sound(.2, t + 5001);
  assert.equal(eye.mood, null);
});

test('a nod is one blink, only from an open eye, and not on top of another', () => {
  const eye = eyeMachine({ random: () => .5 });
  assert.equal(eye.nod(0), false, 'no eye yet');
  eye.setCall('listening', 0);
  const t = TIMING.open + 10;
  eye.frame(t);
  assert.equal(eye.nod(t), true);
  assert.equal(eye.nod(t + 10), false, 'already blinking');
  assert.equal(eye.frame(t + TIMING.blinkDown).open, 0);
  assert.equal(eye.frame(t + TIMING.blinkDown + TIMING.blinkHold + TIMING.blinkUp).open, TIMING.restOpen);
  const still = eyeMachine({ random: () => .5, reduced: true });
  still.setCall('listening', 0);
  still.frame(10);
  assert.equal(still.nod(10), false, 'no blinking under reduced motion');
});
