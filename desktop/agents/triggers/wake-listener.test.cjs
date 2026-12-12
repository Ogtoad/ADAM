const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { LiveSources } = require('../../sources/store.js');
const { createTriggers } = require('./triggers.cjs');
const { createWakeListener, wakeEvents } = require('./wake-listener.cjs');

const { MountRegistry } = require('../../extensions/registry.cjs');
const { extension } = require('../../extensions/session-attention/index.cjs');

const scope = { workspaceId: 'workspace' };
const user = { id: 'local-owner', kind: 'user' };
const host = { id: 'host', kind: 'host' };

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-wake-'));
  const sources = new LiveSources(path.join(dir, 'live.sqlite'), { authorize: () => true });
  t.after(() => { sources.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  for (const type of ['session.tool', 'session.ended', 'session.started']) sources.registerSignal(type, () => true);
  const turns = [], notes = [], finish = [];
  let voiceActive = false;
  const triggers = createTriggers({ file: path.join(dir, 'triggers.json'), sources, user, scope, approved: () => [], delayMs: 5,
    startTurn: (prompt, id) => new Promise((resolve) => { turns.push({ prompt, id }); finish.push(resolve); }),
    voice: { active: () => voiceActive, note: (text) => notes.push(text) } });
  const listener = createWakeListener({ sources, user, scope, delayMs: 10, deliver: (signal, options) => triggers.signal(signal, options) });
  const registry = new MountRegistry();
  registry.mount('book', { id: 'book', activate(ctx) {
    ctx.provide('wake', { ...wakeEvents, value: listener.listen });
  } });
  const mount = registry.mount('session-attention', extension, { from: { mountId: 'book', name: 'wake' } });
  t.after(() => { registry.close(); listener.close(); triggers.close(); });
  const say = (type, payload) => sources.publish(host, { type, scope, subject: { kind: 'run', id: payload.runId }, payload });
  return { mount, sources, triggers, listener, turns, notes, say, done: () => finish.shift()({ output: 'Noted.' }), setVoice: (value) => { voiceActive = value; } };
}

test('a flagged signal wakes the orchestrator through its listener; an unflagged one, or one it does not listen for, wakes nobody', async (t) => {
  const { say, turns, triggers, done } = setup(t);
  say('session.tool', { runId: 'lab:a', host: 'lab', event: 'waiting', title: 'Run make check' });
  say('session.started', { runId: 'lab:a', host: 'lab', wake: true });
  say('session.tool', { runId: 'lab:a', host: 'lab', event: 'finished', wake: true });
  await sleep(40);
  assert.equal(turns.length, 0);
  say('session.tool', { runId: 'lab:a', host: 'lab', event: 'waiting', title: 'Run make check', wake: true });
  await sleep(40);
  assert.equal(turns.length, 1);
  assert.match(turns[0].prompt, /Trigger: Sessions that need attention \(sessions\)/);
  assert.match(turns[0].prompt, /Source: host lab/);
  assert.match(turns[0].prompt, /waiting for the user to approve a tool call/);
  assert(turns[0].prompt.includes('Run make check'));
  // While that turn runs, the session's end reaches it, not a second turn.
  say('session.ended', { runId: 'lab:a', host: 'lab', outcome: 'completed', wake: true });
  await sleep(40);
  assert.equal(turns.length, 1);
  const { signals } = triggers.inbox(turns[0].id);
  assert.equal(signals.length, 1);
  assert.match(signals[0].instruction, /ended \(completed\)/);
  done();
  await sleep(10);
  assert.equal(triggers.list().history[0].outcome, 'finished');
});

test('a burst about one session is one waking, and a call in progress is not woken for sessions', async (t) => {
  const { say, turns, notes, triggers, setVoice } = setup(t);
  say('session.tool', { runId: 'lab:b', host: 'lab', event: 'waiting', wake: true });
  say('session.ended', { runId: 'lab:b', host: 'lab', outcome: 'failed', wake: true });
  await sleep(40);
  assert.equal(turns.length, 1);
  assert.match(turns[0].prompt, /Events \(2\)/);
  assert.match(turns[0].prompt, /ended \(failed\)/);
  setVoice(true);
  say('session.ended', { runId: 'lab:c', host: 'lab', outcome: 'completed', wake: true });
  await sleep(40);
  assert.equal(turns.length, 1);
  assert.equal(notes.length, 0, 'the call is told by ADAM_SESSION, not here');
  assert.equal(triggers.list().history[0].outcome, 'skipped');
});

test('another subscriber brings its own rule, and the same event wakes once', async (t) => {
  const { say, turns, listener, triggers } = setup(t);
  const stop = listener.listen({ id: 'starts', name: 'Sessions starting', types: ['session.started'], instruction: () => 'Greet it.' });
  assert.deepEqual(listener.listening().map((item) => item.id), ['sessions', 'starts']);
  const event = say('session.started', { runId: 'lab:d', host: 'lab', wake: true });
  await sleep(40);
  assert.equal(turns.length, 1);
  assert.match(turns[0].prompt, /What to do: Greet it\./);
  assert.deepEqual(triggers.signal({ id: 'starts', name: 'Sessions starting', from: 'x', instruction: 'Greet it.', events: [{ eventId: event.eventId, type: event.type }] }), { delivered: false });
  stop();
  assert.deepEqual(listener.listening().map((item) => item.id), ['sessions']);
});

test('removing the session attention mount cancels a buffered wake', async t => {
  const { say, listener, mount, turns } = setup(t);
  say('session.ended', { runId: 'remote:1', host: 'remote', wake: true });
  assert.equal(listener.pending(), 1);
  mount.dispose();
  assert.equal(listener.pending(), 0);
  say('session.ended', { runId: 'remote:2', host: 'remote', wake: true });
  await sleep(30);
  assert.deepEqual(turns, []);
});
