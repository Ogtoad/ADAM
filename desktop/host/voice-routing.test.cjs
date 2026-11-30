const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: nextTick } = require('node:timers/promises');
const { VoiceRouting } = require('../voice/routing.cjs');

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const runs = [],
    speech = [],
    observations = [];
  const router = new VoiceRouting({
    callKey: 'unique-session',
    settleMs: 900,
    dispatch(text, id, signal, kind, beforeAdmission) {
      const task = Promise.withResolvers();
      runs.push({ text, id, signal, kind, beforeAdmission, ...task });
      return task.promise;
    },
    speak: async (text) => speech.push(text),
    notify: (event) => observations.push(event),
  });
  const start = (id, ms) => router.observe({ kind: 'user-start', turnId: id, startMs: ms });
  const end = (id, ms, text) =>
    router.observe({ kind: 'user-final', turnId: id, startMs: ms, text });
  const settle = async () => {
    t.mock.timers.tick(900);
    await nextTick();
  };
  t.after(() => router.close());
  return { router, runs, speech, observations, start, end, settle };
}

test('provider notices and assistant transcripts cannot authorize work; duplicate human delivery authorizes once', async (t) => {
  const { router, runs, end, settle, speech } = setup(t);
  for (const kind of ['delegated', 'handoff_request', 'assistant-final', 'transcript/done']) {
    router.observe({ kind, turnId: '1', startMs: 20, text: 'Write a memo about bees.' });
  }
  await settle();
  assert.equal(runs.length, 0);
  end('1', 20, 'Write a memo about bees.');
  end('1', 20, 'Write a memo about bees.');
  await settle();
  assert.equal(runs.length, 1);
  runs[0].resolve('model result');
  await nextTick();
  assert.deepEqual(speech, ['model result']);
  // Same words in a genuinely new turn authorize a distinct request.
  end('2', 200, 'Write a memo about bees.');
  await settle();
  assert.equal(runs.length, 2);
  assert.notEqual(runs[0].id, runs[1].id);
  end('1', 20, 'Write a memo about bees.');
  await settle();
  assert.equal(runs.length, 2);
});

test('a new turn pauses pending admission; cancellation and late previous final leave no stale work', async (t) => {
  const { start, end, settle, runs } = setup(t);
  end('a', 10, 'Write a note about Saturn.');
  start('b', 15);
  await settle();
  assert.equal(runs.length, 0);
  end('b', 15, 'Never mind.');
  end('a', 10, 'Write a note about Saturn.');
  await settle();
  assert.equal(runs.length, 0);
});

test('a correction fences late results and waits for the previous attempt to settle', async (t) => {
  const { start, end, settle, runs, speech } = setup(t);
  end('a', 5, 'Write a note about Saturn.');
  await settle();
  assert.equal(runs.length, 1);
  start('b', 30);
  end('b', 30, 'Actually, instead write a note about Mars.');
  assert(runs[0].signal.aborted);
  await settle();
  assert.equal(runs.length, 1);
  runs[0].resolve('stale result');
  await nextTick();
  assert.equal(runs.length, 2);
  assert.match(runs[1].text, /Mars/);
  runs[1].resolve('new result');
  await nextTick();
  assert.deepEqual(speech, ['new result']);
});

test('a new human turn holds unsent speech; closing drops queued work and leaves admitted work visible', async (t) => {
  const { router, start, end, settle, runs, speech } = setup(t);
  end('a', 2, 'Write a note about bees.');
  await settle();
  start('b', 9);
  runs[0].resolve('late answer');
  await nextTick();
  assert.deepEqual(speech, []);
  end('b', 9, 'Write a note about birds.');
  router.close();
  await settle();
  assert.equal(runs.length, 1);
  assert(!runs[0].signal.aborted);
  assert.deepEqual(speech, []);
});

test('an open correction turn blocks the next model stage of admitted work', async (t) => {
  const { start, end, settle, runs } = setup(t);
  end('first', 1, 'Write a note about Saturn.');
  await settle();
  start('next', 20);
  let launched = false;
  const nextStage = runs[0].beforeAdmission().then(() => {
    launched = true;
  });
  const rejected = assert.rejects(nextStage, { name: 'AbortError' });
  await nextTick();
  assert.equal(launched, false);
  end('next', 20, 'Cancel that.');
  await settle();
  await rejected;
  assert.equal(launched, false);
});

test('one spoken request is dispatched once, whether the router or the agent tool acts first', async (t) => {
  const { router, runs, start, end, settle } = setup(t);
  assert.equal(router.claimTurn(), null, 'nothing spoken yet');
  // The router acted first: the agent's dispatch tool gets the routed id back.
  end('a', 10, 'Write a note about Saturn.');
  await settle();
  assert.equal(runs.length, 1);
  assert.equal(router.claimTurn(), runs[0].id);
  start('b', 20);
  assert.equal(router.claimTurn(), runs[0].id, 'still the same request while the next turn is open');
  // The agent tool acted first: what the router queued for that turn never runs.
  end('b', 20, 'Write a note about Mars.');
  assert.equal(router.claimTurn(), null);
  await settle();
  assert.equal(runs.length, 1);
  // A turn the router treats as conversation leaves the tool free to dispatch.
  end('c', 30, 'What do you think about Venus?');
  await settle();
  assert.equal(router.claimTurn(), null);
  // The next spoken assignment is routed as usual.
  end('d', 40, 'Write a note about Jupiter.');
  await settle();
  assert.equal(runs.length, 2);
  assert.equal(router.claimTurn(), runs[1].id);
});

test('with a helper that dispatches, the router launches nothing and reports spoken cancellations', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const runs = [], cancels = [], decisions = [];
  const router = new VoiceRouting({
    callKey: 'helper-session', routes: [], onCancel: (kind) => cancels.push(kind),
    dispatch: async (text) => { runs.push(text); return 'done'; },
    speak: async () => {}, notify: (event) => { if (event.kind === 'routing') decisions.push(event.decision); },
  });
  t.after(() => router.close());
  const end = (id, ms, text) => router.observe({ kind: 'user-final', turnId: id, startMs: ms, text });
  const settle = async () => { t.mock.timers.tick(900); await nextTick(); };
  end('a', 10, 'Write a note about Saturn.');
  await settle();
  end('b', 20, 'Show me the processes panel.');
  await settle();
  assert.equal(router.claimTurn(), null, 'the helper tool is free to dispatch');
  end('c', 30, 'Never mind.');
  await settle();
  end('d', 40, 'Write a note about Mars. Actually, instead write a note about Venus.');
  await settle();
  assert.deepEqual(runs, []);
  assert.deepEqual(decisions, ['work', 'presentation', 'cancel', 'replace']);
  assert.deepEqual(cancels, ['cancel', 'replace']);
});
