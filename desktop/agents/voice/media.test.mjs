import test from 'node:test';
import assert from 'node:assert/strict';
import { TurnDetector, DETECT } from './media.mjs';

const run = (detector, levels, speaking = false) => levels.map(level => detector.sample(level, speaking)).filter(Boolean);
const of = (level, ticks) => Array(ticks).fill(level);

test('a turn starts on speech that lasts and ends on a pause, not on a click or a breath between words', () => {
  const detector = new TurnDetector();
  assert.deepEqual(run(detector, [...of(0.001, 40), 0.3, 0.3, ...of(0.001, 40)]), [], 'two loud samples are a click, not speech');
  assert.deepEqual(run(detector, of(0.1, DETECT.openTicks)), ['start']);
  // A gap shorter than the pause, inside a sentence, keeps the turn.
  assert.deepEqual(run(detector, [...of(0.1, 20), ...of(0.001, DETECT.closeTicks - 1), ...of(0.1, 10)]), []);
  assert.deepEqual(run(detector, of(0.001, DETECT.closeTicks)), ['end']);
  assert.equal(detector.inTurn, false);
  assert.deepEqual(run(detector, [...of(0.1, DETECT.openTicks), ...of(0.001, DETECT.closeTicks)]), ['start', 'end'], 'and the next turn is heard the same way');
});

test('while the assistant speaks it takes more to start a turn, and a turn with no pause still ends', () => {
  const detector = new TurnDetector();
  assert.deepEqual(run(detector, of(0.03, 40), true), [], 'what leaks of its own voice does not interrupt it');
  assert.deepEqual(run(detector, of(0.08, DETECT.openTicks), true), ['start'], 'speaking over it does');
  assert.deepEqual(run(detector, of(0.1, DETECT.maxTicks)), ['end'], 'a minute without a pause is handed over');
  detector.sample(0.1); detector.sample(0.1);
  detector.reset();
  assert.deepEqual(run(detector, [0.1]), [], 'a closed microphone forgets what it was hearing');
});
