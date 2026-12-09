const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createConnection } = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const { LocalAPI } = require('../../integrations/local-api.cjs');
const { ManagedAgents, ROOT } = require('./agents.cjs');
const { createSessionView } = require('./session-view.cjs');

// A stand-in provider for each run, by prompt: it waits for the test's go-ahead, then does what
// the script says, and otherwise waits until the run's signal aborts it.
function scripted(agents, scripts) {
  const gates = new Map();
  const gate = (prompt) => { if (!gates.has(prompt)) { let open; const promise = new Promise((resolve) => { open = resolve; }); gates.set(prompt, { promise, open }); } return gates.get(prompt); };
  agents.workerTools = { grants: () => ['canvas.write'], route: () => 'test-provider', invoke: async () => ({ written: true }),
    complete: async (run, options) => {
      await gate(run.prompt).promise;
      const result = await scripts[run.prompt]?.(run, options);
      if (result) return result;
      return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
    } };
  return { go: (prompt) => gate(prompt).open() };
}

async function until(read, what = 'condition') {
  for (let i = 0; i < 300; i += 1) {
    const value = await read();
    if (value) return value;
    await delay(10);
  }
  assert.fail('Timed out waiting for ' + what);
}

async function socketClient(socketPath) {
  const socket = createConnection(socketPath);
  await once(socket, 'connect');
  socket.setEncoding('utf8');
  const received = [];
  let buffer = '';
  let id = 0;
  socket.on('data', (chunk) => {
    buffer += chunk;
    for (let end; (end = buffer.indexOf('\n')) >= 0;) { received.push(JSON.parse(buffer.slice(0, end))); buffer = buffer.slice(end + 1); }
  });
  return {
    socket, received,
    async call(method, params = {}) {
      const n = ++id;
      socket.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
      return until(() => received.find((m) => m.id === n), method);
    },
  };
}

test('AHP: an orchestrator sees the session tree, tool calls, streamed output and completion live, in order, and the same again on replay', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-ahp-live-'));
  const agents = new ManagedAgents({ stateDir: dir, modelEnabled: true });
  const work = scripted(agents, {
    'Write the notes': async (run, { onText }) => {
      assert.deepEqual(await agents.broker({ attemptId: run.runId, operation: 'canvas.write', args: { markdown: 'x' } }), { written: true });
      onText('Hello ');
      onText('world');
      return { text: 'Hello world' };
    },
    'Plan the release': async (_run, { onText }) => { onText('Done.'); },
  });
  const api = new LocalAPI({ dir: path.join(dir, 'ipc'), agents, tools: {}, invoke: async () => null });
  await api.start();
  t.after(async () => { api.close(); await agents.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const view = createSessionView({ agents });

  const client = await socketClient(api.socket);
  await client.call('adam/attach', { token: api.grant({ allSessions: true, control: true }), protocol: 'ahp' });
  const start = await client.call('initialize', { channel: ROOT, clientId: 'orchestrator', protocolVersions: ['1.0.0'], initialSubscriptions: [ROOT] });
  const fromSeq = start.result.serverSeq;

  const parent = await agents.dispatch({ prompt: 'Plan the release', origin: 'voice-tool-1' });
  const added = await until(() => client.received.find((m) => m.method === 'root/sessionAdded' && m.params.summary.resource === parent.sessionUri), 'the parent');
  assert.equal(added.params.summary._meta['adam.origin'], 'voice-tool-1');
  assert.equal(added.params.summary._meta['adam.role'], 'worker');
  await client.call('subscribe', { channel: parent.sessionUri });
  await until(() => agents.get(parent.runId).inferenceActive, 'parent at work');

  const child = await agents.dispatch({ prompt: 'Write the notes', parentRunId: parent.runId });
  const childAdded = await until(() => client.received.find((m) => m.method === 'root/sessionAdded' && m.params.summary.resource === child.sessionUri), 'the child');
  assert.equal(childAdded.params.summary._meta['adam.parentSession'], parent.sessionUri);
  await until(() => client.received.find((m) => m.method === 'action' && m.params.action.type === 'session/childAdded'), 'session/childAdded on the parent');
  await client.call('subscribe', { channel: child.chatUri });
  await until(() => agents.get(child.runId).inferenceActive, 'child at work');
  const listed = await client.call('listSessions', { channel: ROOT, _meta: { 'adam.parentSession': parent.sessionUri } });
  assert.deepEqual(listed.result.items.map((item) => item.resource), [child.sessionUri]);
  const byOrigin = await client.call('listSessions', { channel: ROOT, _meta: { 'adam.origin': 'voice-tool-1' } });
  assert.deepEqual(byOrigin.result.items.map((item) => item.resource), [parent.sessionUri]);

  // The child works: a tool call, streamed text, the end.
  work.go('Write the notes');
  await until(() => client.received.find((m) => m.method === 'action' && m.params.action.type === 'chat/turnComplete'), 'completion');
  await until(() => client.received.find((m) => m.method === 'action' && m.params.action.type === 'session/childUpdated'), 'the parent hearing of it');

  const live = client.received.filter((m) => m.method === 'action' && m.params.channel === child.chatUri);
  const types = live.map((m) => m.params.action.type);
  assert.deepEqual(types, ['chat/toolCallStart', 'chat/toolCallReady', 'chat/toolCallComplete', 'chat/responsePart', 'chat/delta', 'chat/delta', 'chat/turnComplete']);
  const seqs = client.received.filter((m) => m.method === 'action').map((m) => m.params.serverSeq);
  assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b), 'actions arrive in server order');
  const update = client.received.find((m) => m.params?.action?.type === 'session/childUpdated').params.action;
  assert.deepEqual(update, { type: 'session/childUpdated', child: child.sessionUri, changes: { status: 1, state: 'complete' } });
  // Followers of the root learn what the child was doing as it changed.
  const activities = client.received.filter((m) => m.method === 'root/sessionSummaryChanged' && m.params.summary.resource === child.sessionUri)
    .map((m) => m.params.summary._meta['adam.activity']);
  assert.deepEqual(activities.filter((value, index) => value !== activities[index - 1]).slice(-5), ['thinking', 'calling canvas.write', 'thinking', 'writing its answer', 'finished']);

  // Reconnecting from before it all replays the same actions in the same order.
  client.socket.destroy();
  const again = await socketClient(api.socket);
  await again.call('adam/attach', { token: api.grant({ allSessions: true }), protocol: 'ahp' });
  const replay = (await again.call('reconnect', { channel: ROOT, clientId: 'orchestrator', lastSeenServerSeq: fromSeq, subscriptions: [child.chatUri, parent.sessionUri] })).result;
  assert.equal(replay.type, 'replay');
  const replayed = replay.actions.filter((item) => item.channel === child.chatUri);
  // Before the subscription: the turn and the run's own read of the evidence.
  const evidence = ['chat/toolCallStart', 'chat/toolCallReady', 'chat/toolCallComplete'];
  assert.deepEqual(replayed.map((item) => item.action.type), ['chat/turnStarted', ...evidence, ...types]);
  assert.deepEqual(replayed.slice(4).map((item) => item.serverSeq), live.map((m) => m.params.serverSeq));
  const parentSide = replay.actions.filter((item) => item.channel === parent.sessionUri).map((item) => item.action.type);
  assert.ok(parentSide.indexOf('session/childAdded') < parentSide.indexOf('session/childUpdated'));
  const snapshot = (await again.call('subscribe', { channel: parent.sessionUri })).result.snapshot;
  assert.deepEqual(snapshot.state._meta['adam.children'], [child.sessionUri]);

  // The tool-call face of the same records: the tree, and following one session.
  const tree = view.tree();
  assert.equal(tree.groups[0].origin, 'voice-tool-1');
  assert.deepEqual(tree.groups[0].sessions[0].children.map((item) => [item.runId, item.state, item.activity]), [[child.runId, 'complete', 'finished']]);
  const followed = await view.follow({ runId: child.runId });
  assert.deepEqual(followed.events.map((event) => event.type), ['started', 'tool.started', 'tool.finished', 'tool.started', 'tool.finished', 'text', 'completed']);
  assert.equal(followed.events.find((event) => event.type === 'text').text, 'Hello world');
  assert.equal(followed.done, true);
  assert.equal(followed.result, 'Hello world');
  assert.deepEqual((await view.follow({ runId: child.runId, after: followed.cursor, waitSeconds: 5 })).events, [], 'a finished session does not wait');
  const parentFollow = await view.follow({ runId: parent.runId });
  assert.deepEqual(parentFollow.events.filter((event) => event.type.startsWith('child.')).map((event) => [event.type, event.child]), [['child.added', child.runId], ['child.complete', child.runId]]);

  // Following a running session waits for its next step.
  const waiting = view.follow({ runId: parent.runId, after: parentFollow.cursor, waitSeconds: 5 });
  await delay(50);
  work.go('Plan the release');
  const next = await waiting;
  assert.deepEqual(next.events.map((event) => [event.type, event.text]), [['text', 'Done.']]);
  assert.equal(next.activity, 'writing its answer');
  // A worker sees only itself and its own helpers.
  assert.deepEqual(view.tree({}, { kind: 'worker', runId: child.runId }).groups.map((group) => group.sessions[0].runId), [child.runId]);
  await assert.rejects(view.follow({ runId: parent.runId }, { kind: 'worker', runId: child.runId }), /Unknown session/);
});

test('AHP cancellation is seen by followers as it happens', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-ahp-cancel-'));
  const agents = new ManagedAgents({ stateDir: dir, modelEnabled: true });
  scripted(agents, {});
  const api = new LocalAPI({ dir: path.join(dir, 'ipc'), agents, tools: {}, invoke: async () => null });
  await api.start();
  t.after(async () => { api.close(); await agents.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const run = await agents.dispatch({ prompt: 'Long job' });
  await until(() => agents.get(run.runId).admission === 'started', 'start');
  const client = await socketClient(api.socket);
  await client.call('adam/attach', { token: api.grant({ allSessions: true, control: true }), protocol: 'ahp' });
  await client.call('initialize', { channel: ROOT, clientId: 'c', protocolVersions: ['1.0.0'], initialSubscriptions: [ROOT, run.chatUri] });
  const stopped = await client.call('adam/cancelHandoff', { channel: run.chatUri, turnId: run.turnId });
  assert.equal(stopped.result.state, 'cancelled');
  await until(() => client.received.find((m) => m.params?.action?.type === 'chat/turnCancelled'), 'turnCancelled');
  const summary = await until(() => client.received.find((m) => m.method === 'root/sessionSummaryChanged' && m.params.summary._meta['adam.state'] === 'cancelled'), 'summary');
  assert.equal(summary.params.summary._meta['adam.activity'], 'cancelled');
});
