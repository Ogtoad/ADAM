import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceState, published, sessionWork, TIMING as T } from './voice-state.mjs';

const live = () => { const s = voiceState(); s.status('Listening', 0); return s; };
const input = s => s.snapshot().input;

test('no call: nothing is heard, and a call that ends forgets everything', () => {
  const s = voiceState();
  s.level(.2, 0);
  s.wire('speech-started', 10);
  assert.deepEqual(s.snapshot(), { call: 'none', input: 'silent', output: 'silent', work: 'idle' });
  s.status('Connecting', 20);
  assert.equal(s.snapshot().call, 'connecting');
  s.status('Listening', 30);
  s.wire('speech-started', 40);
  s.working(true, 50);
  s.status('Idle', 60);
  assert.deepEqual(s.snapshot(), { call: 'none', input: 'silent', output: 'silent', work: 'idle' });
});

test('once the service reports speech, sound alone is only sound: a cough is let go', () => {
  const s = live();
  s.wire('speech-started', 0); s.wire('speech-stopped', 500); s.wire('transcribed', 800);
  s.advance(800 + T.settle);
  assert.equal(input(s), 'silent');
  const from = 5000;
  for (let t = from; t <= from + 300; t += 25) s.level(.05, t);
  assert.equal(input(s), 'sound');
  for (let t = from + 300; t <= from + 2000; t += 25) s.level(.05, t);
  assert.equal(input(s), 'sound', 'however long it lasts, it is not speech until the service says so');
  s.advance(from + 2000 + T.soundHold);
  assert.equal(input(s), 'silent');
});

test('speech, then recognising, then recognised, then routed, then silent again', () => {
  const s = live();
  s.level(.05, 100);
  assert.equal(input(s), 'sound');
  s.wire('speech-started', 150);
  assert.equal(input(s), 'speech');
  s.advance(150 + T.soundHold + 5000);
  assert.equal(input(s), 'speech', 'speech is not let go like sound');
  s.wire('transcribing', 3000);
  assert.equal(input(s), 'speech', 'words arriving while they still speak change nothing');
  s.wire('speech-stopped', 6000);
  assert.equal(input(s), 'recognising');
  s.wire('transcribing', 6100);
  assert.equal(input(s), 'recognising');
  s.wire('transcribed', 6400);
  assert.equal(input(s), 'recognised');
  s.wire('turn-done', 6450);
  assert.equal(input(s), 'recognised');
  s.routed('work', 6500);
  assert.deepEqual(s.snapshot(), { call: 'live', input: 'routed', output: 'silent', work: 'idle', decision: 'work' });
  s.wire('turn-done', 6600);
  assert.equal(input(s), 'routed', 'a late report does not undo the routing');
  assert.equal(s.wake(), 6500 + T.settle);
  s.advance(6500 + T.settle);
  assert.deepEqual(s.snapshot(), { call: 'live', input: 'silent', output: 'silent', work: 'idle' });
});

test('a turn the service creates only when it is over does not start speech again', () => {
  const s = live();
  s.wire('speech-started', 0); s.wire('speech-stopped', 900);
  s.wire('turn-started', 950);
  assert.equal(input(s), 'recognising');
  // With no speech-started at all, the turn's creation is the speech.
  const other = live();
  other.wire('turn-started', 0);
  assert.equal(input(other), 'speech');
  other.wire('turn-done', 2000);
  assert.equal(input(other), 'recognised');
});

test('a service that reports nothing: sound that lasts is speech, and ends after the last of it', () => {
  const s = live();
  for (let t = 0; t < T.sustain; t += 25) s.level(.05, t);
  assert.equal(input(s), 'sound');
  s.level(.05, T.sustain);
  assert.equal(input(s), 'speech');
  // A dip inside a word does not end it.
  s.level(.001, T.sustain + 100);
  s.level(.05, T.sustain + 200);
  assert.equal(input(s), 'speech');
  s.advance(T.sustain + 200 + T.speechHold);
  assert.equal(input(s), 'silent');
  // A short noise is never speech.
  s.level(.05, 5000); s.level(.05, 5100);
  s.level(.001, 5150);
  s.advance(5100 + T.soundHold);
  assert.equal(input(s), 'silent');
});

test('the assistant\'s voice is speaking through the gaps between its words', () => {
  const s = live();
  s.status('Speaking', 0);
  s.status('Listening', 100);
  assert.equal(s.snapshot().output, 'speaking');
  s.status('Speaking', 300);
  s.status('Listening', 1000);
  s.advance(1000 + T.quiet - 1);
  assert.equal(s.snapshot().output, 'speaking');
  s.advance(1000 + T.quiet);
  assert.equal(s.snapshot().output, 'silent');
});

test('transcription that never finishes is given up; muting is a state of the call', () => {
  const s = live();
  s.wire('speech-started', 0); s.wire('speech-stopped', 1000);
  s.advance(1000 + T.stall);
  assert.equal(input(s), 'silent');
  s.status('Muted', 20000);
  assert.equal(s.snapshot().call, 'muted');
  s.level(.3, 20010);
  assert.equal(input(s), 'silent', 'a muted microphone hears no sound');
});

test('a helper working is its own thing; what is published leaves sound out', () => {
  const s = live();
  s.working(true, 0);
  s.level(.05, 10);
  assert.deepEqual(s.snapshot(), { call: 'live', input: 'sound', output: 'silent', work: 'thinking' });
  assert.deepEqual(published(s.snapshot()), { call: 'live', input: 'silent', output: 'silent', work: 'thinking' });
  s.working(false, 20);
  assert.equal(s.snapshot().work, 'idle');
});

test('the sessions the voice asked for give the work its level: the most pressing of them', () => {
  const w = sessionWork({ forget: 1000 });
  const say = (type, payload, t) => w.seen({ type, payload }, t);
  assert.equal(say('session.started', { runId: 'other' }, 0), 'idle', 'a session nobody dispatched is not the voice\'s work');
  assert.equal(say('session.started', { runId: 'a', origin: 'd1' }, 0), 'thinking');
  assert.equal(say('session.tool', { runId: 'a', event: 'started' }, 10), 'tool');
  assert.equal(say('session.started', { runId: 'b', parentRunId: 'a' }, 20), 'tool', 'a helper\'s helper counts');
  assert.equal(say('session.tool', { runId: 'b', event: 'waiting' }, 30), 'waiting');
  assert.equal(say('session.tool', { runId: 'a', event: 'finished' }, 40), 'waiting');
  assert.equal(say('session.tool', { runId: 'b', event: 'approved' }, 50), 'thinking');
  assert.equal(say('session.ended', { runId: 'b', outcome: 'completed' }, 60), 'thinking');
  assert.equal(say('session.output', { runId: 'a' }, 900), 'thinking');
  assert.equal(w.level(1500), 'thinking', 'still writing: still here');
  assert.equal(w.level(2000), 'idle', 'one whose end was missed is forgotten');
});

test('session work shows only in a call, and outranks the plain working flag', () => {
  const s = voiceState();
  s.sessions('tool', 0);
  assert.equal(s.snapshot().work, 'idle');
  s.status('Listening', 10);
  assert.equal(s.snapshot().work, 'tool');
  s.working(true, 20); s.sessions('idle', 30);
  assert.equal(s.snapshot().work, 'thinking');
  s.sessions('waiting', 40);
  assert.equal(s.snapshot().work, 'waiting');
});

test('a session\'s shell command waiting for approval is the voice\'s work waiting', () => {
  const w = sessionWork();
  const say = (type, payload, t) => w.seen({ type, payload }, t);
  say('session.started', { runId: 'a', origin: 'd1' }, 0);
  assert.equal(say('session.command', { runId: 'a', event: 'waiting', processId: 'p' }, 10), 'waiting');
  assert.equal(say('session.command', { runId: 'a', event: 'approved', processId: 'p' }, 20), 'tool');
  assert.equal(say('session.command', { runId: 'a', event: 'ended', processId: 'p', state: 'exited' }, 30), 'thinking');
});
