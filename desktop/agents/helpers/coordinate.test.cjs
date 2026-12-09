const test = require('node:test');
const assert = require('node:assert/strict');
const { coordinate } = require('./coordinate.cjs');

function fixture() {
  const dispatched = [];
  const panels = [];
  const stopped = [];
  const byId = new Map();
  const agents = {
    dispatch: async ({ commandId, prompt, role }) => {
      const run = {
        runId: commandId,
        turnId: commandId + '-turn',
        prompt,
        role,
        state: 'running',
      };
      dispatched.push(run);
      byId.set(run.runId, run);
      return run;
    },
    get: (id) => byId.get(id),
    cancel: async (address, recursive) => {
      stopped.push({ address, recursive });
    },
  };
  return { agents, dispatched, panels, stopped, send: (event) => panels.push(event) };
}

test('pre-aborted coordination admits no run', async () => {
  const f = fixture();
  await assert.rejects(coordinate(f, 'Draft a note', 'before-plan', AbortSignal.abort()), {
    name: 'AbortError',
  });
  assert.equal(f.dispatched.length, 0);
});

test('an abort racing the worker registration acknowledgement requests recursive cancel and avoids a panel', async () => {
  const f = fixture();
  const controller = new AbortController();
  const dispatch = f.agents.dispatch;
  f.agents.dispatch = async (assignment) => {
    const run = await dispatch(assignment);
    controller.abort();
    return run;
  };
  f.waitResult = async (id) => {
    const run = f.agents.get(id);
    Object.assign(run, { state: 'complete', output: 'Write one sentence.' });
    return run;
  };

  await assert.rejects(coordinate(f, 'Draft a note', 'racing-start', controller.signal), {
    name: 'AbortError',
  });
  assert.deepEqual(
    f.dispatched.map((run) => run.runId),
    ['work-racing-start'],
  );
  assert.deepEqual(f.panels, []);
  assert.deepEqual(f.stopped, [
    { address: { runId: 'work-racing-start', turnId: 'work-racing-start-turn' }, recursive: true },
  ]);
});

test('explicit cancellation stops the active worker and waits for the stop request to settle', async () => {
  const f = fixture();
  const controller = new AbortController();
  const waiting = Promise.withResolvers();
  const stop = Promise.withResolvers();
  f.waitResult = (_id, signal) => {
    const wait = new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    );
    waiting.resolve();
    return wait;
  };
  const cancel = f.agents.cancel;
  f.agents.cancel = async (...args) => {
    await cancel(...args);
    return stop.promise;
  };
  const result = coordinate(f, 'Draft a note', 'planner', controller.signal);
  const rejected = assert.rejects(result, { name: 'AbortError' });
  await waiting.promise;
  controller.abort();
  assert.equal(f.stopped[0].address.runId, 'work-planner');
  assert.equal(f.stopped[0].recursive, true);
  stop.reject(Error('Cancellation could not be recorded'));
  await rejected;
  assert.equal(f.dispatched.length, 1);
});

test('a result arriving with cancellation cannot become a reply', async () => {
  const f = fixture();
  const controller = new AbortController();
  f.waitResult = async (id) => {
    controller.abort();
    return { output: 'A late result' };
  };

  await assert.rejects(coordinate(f, 'Draft a note', 'late-result', controller.signal), {
    name: 'AbortError',
  });
  assert.equal(f.panels[0].payload.runId, 'work-late-result');
  assert.equal(f.stopped[0].address.runId, 'work-late-result');
  assert.equal(f.stopped.length, 1);
});
