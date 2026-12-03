import test from 'node:test';
import assert from 'node:assert/strict';
import { pointingMachine, TIMING } from './pointing.mjs';

test('pointed at with nothing said, a thing is held for a while and then let go', () => {
  const m = pointingMachine();
  m.point('a', 0);
  assert.deepEqual(m.held, ['a']);
  assert.equal(m.wake(), TIMING.alone);
  assert.deepEqual(m.advance(TIMING.alone - 1), []);
  assert.deepEqual(m.advance(TIMING.alone), ['a']);
  assert.deepEqual(m.held, []);
  assert.equal(m.wake(), null);
});

test('it is held while the voice speaks about it and a moment after, through the gaps between words', () => {
  const m = pointingMachine();
  m.point('a', 0);
  m.speech(true, 500);
  assert.deepEqual(m.advance(15000), [], 'held while it is spoken about, past the time it would have alone');
  m.speech(false, 15000);
  m.speech(true, 15300);   // a gap between words
  assert.deepEqual(m.advance(15300 + TIMING.linger), []);
  m.speech(false, 17000);
  assert.deepEqual(m.advance(17000 + TIMING.linger - 1), []);
  assert.deepEqual(m.advance(17000 + TIMING.linger), ['a']);
});

test('pointed at mid-sentence, it stays at least a moment after a short remark', () => {
  const m = pointingMachine();
  m.speech(true, 0);
  m.point('a', 1000);
  m.speech(false, 1100);
  assert.deepEqual(m.advance(1100 + TIMING.linger), [], 'the remark ended at once; the mark does not blink');
  assert.deepEqual(m.advance(1000 + TIMING.least), ['a']);
});

test('nothing is held for ever, even if the voice never stops', () => {
  const m = pointingMachine();
  m.speech(true, 0);
  m.point('a', 0);
  assert.deepEqual(m.advance(TIMING.most - 1), []);
  assert.deepEqual(m.advance(TIMING.most), ['a']);
});

test('a few things at once; one more lets the oldest go; the same again starts its time again', () => {
  const m = pointingMachine();
  assert.deepEqual(m.point('a', 0), []);
  assert.deepEqual(m.point('b', 10), []);
  assert.deepEqual(m.point('c', 20), []);
  assert.deepEqual(m.point('d', 30), ['a']);
  assert.deepEqual(m.held, ['b', 'c', 'd']);
  m.point('b', 4000);
  assert.deepEqual(m.held, ['c', 'd', 'b']);
  assert.deepEqual(m.advance(30 + TIMING.alone), ['c', 'd']);
  assert.deepEqual(m.held, ['b']);
});
