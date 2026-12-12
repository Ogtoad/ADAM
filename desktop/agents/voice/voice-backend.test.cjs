const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { setImmediate: nextTick } = require('node:timers/promises');
const { localHost } = require('./call-session.cjs');
const { createCodexBackend } = require('./codex-backend.cjs');

class FakeCodex extends EventEmitter {
  requests = [];
  async initialize() {}
  async request(method, params = {}) {
    this.requests.push({ method, params });
    if (method === 'account/read') return { account: { type: 'chatgpt' } };
    if (method === 'thread/start') return { thread: { id: 'thread-' + (this.threads = (this.threads ?? 0) + 1), model: 'gpt-helper' } };
    if (method === 'thread/resume') {
      if (this.refuseResume) throw new Error('thread/resume (-32600): no rollout found');
      return { thread: { id: params.threadId, model: 'gpt-helper' } };
    }
    if (method === 'thread/realtime/listVoices') return { voices: { v3: [] } };
    return {};
  }
  close() { this.closed = true; }
  notice(method, params = {}) { this.emit('notice', method, { threadId: 'thread-1', ...params }); }
  spoken() { return this.requests.filter((r) => r.method === 'thread/realtime/appendSpeech').map((r) => r.params.text); }
}

async function call(t, extra = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-voice-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const servers = [], handlers = {}, marks = [], tools = [];
  const { saved, ...options } = extra;
  if (saved) fs.writeFileSync(path.join(userData, 'voice-settings.json'), JSON.stringify(saved));
  let relay = null;
  const backend = createCodexBackend({
    userData, followDelayMs: 0, stepBriefMs: 0,
    bind: (name, fn) => { handlers[name] = fn; },
    notify: (event) => { if (event.kind === 'mark') marks.push(event.label); },
    connect: () => { const server = new FakeCodex(); server.refuseResume = extra.refuseResume === true; servers.push(server); return server; },
    workspaceTools: [{ name: 'dispatch_work' }, { name: 'cancel_dispatch' }, { name: 'write_canvas' }],
    callWorkspaceTool: async (name, args) => { tools.push({ name, args }); return { ok: true }; },
    attachVoice: (value) => { relay = value; },
    canEmbed: () => false,
    ...options,
  });
  t.after(() => backend.close());
  await handlers.start('v=0\r\n', 'call-1');
  const server = servers.at(-1);
  return { server, servers, handlers, marks, tools, relay: () => relay };
}

test('the helper gets the role instructions and its reply to a handoff is spoken by the voice', async (t) => {
  const { server, marks, tools } = await call(t);
  const start = server.requests.find((r) => r.method === 'thread/realtime/start').params;
  assert.equal(start.clientManagedHandoffs, true);
  // The role and tool guide are the helper thread's own instructions, its stable prefix.
  const { developerInstructions } = server.requests.find((r) => r.method === 'thread/start').params;
  assert.match(developerInstructions, /^You are the helper behind the voice/);
  assert.match(developerInstructions, /final message.*spoken aloud/);
  assert.match(developerInstructions, /write_canvas/);
  assert.doesNotMatch(developerInstructions, /READ_ALOUD/);
  assert.equal(start.realtimeStartInstructions, undefined, 'nothing to say after the prefix without a memory');

  // A handoff: the helper works, calls a tool, narrates, then answers.
  server.notice('turn/started', { turn: { id: 't1' } });
  const result = await server.onToolCall({ threadId: 'thread-1', tool: 'write_canvas', arguments: { markdown: '# Rome' } });
  assert.equal(result.success, true);
  assert.deepEqual(tools, [{ name: 'write_canvas', args: { markdown: '# Rome' } }]);
  server.notice('item/completed', { item: { type: 'agentMessage', text: 'Checking the canvas.' } });
  server.notice('item/completed', { item: { type: 'agentMessage', text: ' Augustus took the title in 27 BCE.\n' } });
  assert.deepEqual(server.spoken(), [], 'nothing is spoken until the turn ends');
  server.notice('turn/completed', { turn: { id: 't1', status: 'completed' } });
  assert.deepEqual(server.spoken(), ['Augustus took the title in 27 BCE.']);
  assert.ok(marks.includes('Helper is working'));
  assert.ok(marks.some((label) => label.startsWith('Helper answered · Augustus')));

  // A turn the user cut off stays silent; one that ends without words still closes the loop.
  server.notice('turn/started', { turn: { id: 't2' } });
  server.notice('item/completed', { item: { type: 'agentMessage', text: 'Half an answer' } });
  server.notice('turn/completed', { turn: { id: 't2', status: 'interrupted' } });
  assert.equal(server.spoken().length, 1);
  server.notice('turn/started', { turn: { id: 't3' } });
  server.notice('turn/completed', { turn: { id: 't3', status: 'completed' } });
  server.notice('turn/started', { turn: { id: 't4' } });
  server.notice('turn/completed', { turn: { id: 't4', status: 'failed' } });
  assert.deepEqual(server.spoken().slice(1), ['That is done.', 'Sorry, I could not work that out just now.']);
  // Notices for another thread are ignored.
  server.emit('notice', 'turn/completed', { threadId: 'other', turn: { status: 'completed' } });
  assert.equal(server.spoken().length, 3);
});

// What is said reaches the helper after a moment (followDelayMs), so a handoff and its transcript arrive together.
// What a turn was given: its handover_context.
const ctx = (turn) => JSON.parse(turn.request ?? turn).handover_context;
const roles = require('../helpers/call-roles.cjs');
const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 25)); for (let i = 0; i < 6; i++) await nextTick(); };

test('with the thinking route on another provider the helper follows the call: what the user says is a turn of it from the first thing said, handed over or not, what the voice says is read with the next, and only what was handed over is spoken', async (t) => {
  const asked = [];
  let answer = { text: 'NOTHING', runId: 'run-0' };
  const { server, marks, handlers } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    think: async (turn) => { asked.push(turn); if (answer instanceof Error) throw answer; return answer; },
  });
  // The first thing said is a turn already, before the voice has handed anything over: a
  // greeting has nothing in it, and nothing is said for it. What the voice says alone starts none.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Hello there' });
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(ctx(asked[0]), { turn: 'turn-1', transcript: ['User: Hello there'] });
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Hi! What can I do?' });
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Still here.' });
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(server.spoken(), []);
  asked.length = 0;
  answer = { text: 'The page is written.', runId: 'run-1' };
  // A handoff: Codex's own turn is cut off as it starts, and the helper reads the handoff in
  // the session with what was said before it, and the call's opening the first time. The user
  // was told it is on it, so when it hands nothing over itself, its final message is said.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page' });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a page' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.ok(server.requests.some((r) => r.method === 'turn/interrupt' && r.params.turnId === 't1'));
  assert.equal(asked.length, 1);
  assert.equal(asked[0].continues, undefined);
  // Its role is its system prompt, not part of the record.
  assert.match(roles.MITOSIS, /^You are a session of a voice call[\s\S]*handover_context[\s\S]*sessions\.dispatch[\s\S]*sessions\.steer[\s\S]*call\.pass[\s\S]*sessions\.list[\s\S]*call\.report/);
  assert.doesNotMatch(asked[0].record[0], /You are a session/);
  // What is new is in the request, not also in the record: the record is the call before this turn.
  assert.deepEqual(asked[0].record.slice(1), ['On the call:\nUser: Hello there', 'turn-1 ended. What it did: NOTHING']);
  assert.deepEqual(ctx(asked[0]), { turn: 'turn-2', transcript: ['Voice: Hi! What can I do?', 'Voice: Still here.', 'User: Write a page'], owed: true });
  assert.equal(asked[0].base, 'call-call-1');
  assert.deepEqual(server.spoken(), ['The page is written.']);
  // The voice saying it is not news to the helper, and what the voice says alone starts no turn.
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'The page is written.' });
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Anything else?' });
  await settle();
  assert.equal(asked.length, 1);
  // What the user says next is a turn of the helper as well, handed over or not. A turn
  // continues no conversation: it is given the call so far and what its earlier turns did.
  // Its failure is not said when nobody waits for it.
  answer = new Error('No model');
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Make it shorter' });
  await settle();
  assert.equal(asked.length, 2);
  assert.equal(asked[1].continues, undefined);
  // The record only grows: what the turn before was given is its beginning, unchanged.
  assert.deepEqual(asked[1].record.slice(0, 3), asked[0].record);
  assert.deepEqual(asked[1].record.slice(3), ['On the call:\nVoice: Hi! What can I do?\nVoice: Still here.\nUser: Write a page\nVoice handed that to you, and told the user you are on it.', 'turn-2 ended. What it did: The page is written.', 'On the call:\nVoice: The page is written.']);
  assert.deepEqual(ctx(asked[1]).transcript, ['Voice: Anything else?', 'User: Make it shorter']);
  assert.equal(server.spoken().length, 1);
  // A failure is said when the user was told the helper is on it.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'And another' });
  server.notice('turn/started', { turn: { id: 't2' } });
  await settle();
  assert.equal(asked.length, 3);
  assert.equal(server.spoken().at(-1), 'Sorry, I could not work that out just now.');
  assert.ok(marks.some((label) => label.startsWith('Helper failed · No model')));
  assert.equal(typeof handlers['turn:observe'], 'function');
});

test('what arrives while the helper is in a turn does not wait and does not cut it off: another turn of it starts beside it, told what the first was given; beyond four at once it is the next when one ends', async (t) => {
  const asked = [], release = [];
  const { server, relay } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    think: (turn) => { asked.push(turn); const id = 'r' + asked.length; turn.onRun(id); return new Promise((resolve) => { release.push((text) => resolve({ text, runId: id })); }); },
  });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page about owls' });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.equal(asked.length, 1);
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'and keep it short' });
  await settle();
  assert.equal(asked[0].signal.aborted, false);
  assert.equal(asked.length, 2);
  assert.equal(asked[1].continues, undefined);
  assert.deepEqual(ctx(asked[1]), { turn: 'turn-2', transcript: ['User: and keep it short'], at_work_beside_you: [{ id: 'turn-1', given: 'User: Write a page about owls / Voice handed this to you, and told the user you are on it: Write a page about owls' }] });
  assert.deepEqual(asked[1].record.slice(0, asked[0].record.length), asked[0].record);
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Also add a table of sizes' });
  server.notice('turn/started', { turn: { id: 't2' } });
  await settle();
  assert.equal(asked.length, 3);
  assert.deepEqual(ctx(asked[2]).at_work_beside_you.map((one) => one.id), ['turn-1', 'turn-2']);
  assert.equal(ctx(asked[2]).at_work_beside_you[1].given, 'User: and keep it short');
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'in green' });
  await settle();
  assert.equal(asked.length, 4);
  relay().sessionUpdate({ id: 'worker-A', seq: 101, type: 'tool.waiting' });
  // A fifth waits for one to end.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'and a title' });
  await settle();
  assert.equal(asked.length, 4);
  release[1]('Told the session to keep it short.');
  await settle();
  assert.equal(asked.length, 5);
  assert.ok(asked[4].record.includes('turn-2 ended. What it did: Told the session to keep it short.'));
  assert.match(ctx(asked[4]).transcript.join('\n'), /Subscribed session activity:[^\n]*worker-A[^\n]*\nUser: and a title/);
  assert.match(asked[4].request, /worker-A.*tool.waiting/);
  assert.ok(asked.slice(0, 4).every(r => !r.request.includes('worker-A') && !r.signal.aborted));
  for (const end of [release[0], release[2], release[3], release[4]]) end('Done.');
  await settle();
  assert.equal(asked.length, 5);
});

test('the call is an AHP session the voice and the helper both subscribe to: the voice is told what the helper does, and speaks what the helper hands it', async (t) => {
  const host = localHost();
  const stream = [];
  host.on(({ channel, action }) => stream.push([channel.replace(/^ahp-/, ''), action.type.split('/')[1], action._meta?.['adam.by'], action._meta?.['adam.kind']].filter(Boolean).join(' ')));
  let release, first, clock = 5000;
  const measurements = [];
  const { server, marks, relay } = await call(t, {
    sessions: () => host, followDelayMs: 5, now: () => clock, metrics: { record: s => measurements.push(s) },
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }),
    think: (turn) => { first ??= turn; turn.onRun('r1'); return new Promise((resolve) => { release = () => resolve({ text: 'Wrote page 1 about kestrels.', runId: 'r1' }); }); },
  });
  const texts = () => server.requests.filter((r) => r.method === 'thread/realtime/appendText' && r.params.role === 'developer').map((r) => r.params.text);
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page' });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a page' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.deepEqual([ctx(first).transcript.at(-1), ctx(first).owed], ['User: Write a page', true]);
  assert.deepEqual(stream.slice(0, 3), ['chat:/call-call-1 turnStarted user said', 'chat:/call-call-1 toolCallStart voice handoff', 'session:/call-call-1 childAdded']);
  // The run is a child of the call's session: its status lines and tool calls are its own
  // session's actions, which the voice's subscription reads.
  host.emit('ahp-chat:/r1', { type: 'chat/responsePart', part: { content: 'Reading the page.' }, _meta: { 'adam.kind': 'status' } });
  host.emit('ahp-chat:/r1', { type: 'chat/toolCallStart', toolCallId: 'c1', displayName: 'canvas' });
  host.emit('ahp-chat:/r1', { type: 'chat/toolCallComplete', toolCallId: 'c1', result: { success: true, pastTenseMessage: 'Wrote page 1' } });
  // The helper hands the voice something to keep, and then its answer to say.
  await relay().tell({ text: 'The door code is 4417.', speak: false });
  assert.match(texts().at(-1), /Do not say anything now\.\nThe door code is 4417\.$/);
  assert.ok(!measurements.some(s => s.kind === 'first-answer'));
  clock += 675;
  await relay().tell({ text: 'The page about kestrels is written.', speak: true });
  assert.match(texts().at(-1), /says: The page about kestrels is written\.\nTell the user this now/);
  assert.ok(marks.includes('Helper tells you · The page about kestrels is written.'));
  release();
  await settle();
  // What it did reaches the voice as context it keeps; its final message is not spoken again.
  assert.match(texts().at(-1), /^Context from the helper[\s\S]*Do not say anything now\.\nThe helper did:\n- Reading the page\.\n- Wrote page 1$/);
  assert.deepEqual(server.spoken(), []);
  assert.deepEqual(measurements.filter(s => s.kind === 'first-answer'), [{ route: 'claude', model: 'sonnet', callId: relay().callId, kind: 'first-answer', latencyMs: 675 }]);
  assert.equal(stream.at(-1), 'chat:/call-call-1 toolCallComplete helper answer');
});

test('a handoff reported before its transcript is still part of the user\'s turn in the session', async (t) => {
  const host = localHost();
  const turns = [];
  const stream = [];
  host.on(({ action }) => stream.push([action.type.split('/')[1], action._meta?.['adam.kind'], action.message?.text].filter(Boolean).join(' ')));
  const { server } = await call(t, { sessions: () => host, assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), think: async (turn) => { turns.push(turn.request); return { text: 'Done.', runId: 'run-1' }; } });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a page, please' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: ' Write a page please.' });
  await nextTick(); await nextTick(); await nextTick();
  assert.deepEqual(stream, ['turnStarted said Write a page, please', 'toolCallStart handoff', 'toolCallComplete answer']);
  // What the voice says after it is the helper's to read with the next thing the user says,
  // though no transcript opened the turn.
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Done.' });
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Anything else?' });
  await settle();
  assert.equal(turns.length, 1);
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Yes' });
  await settle();
  assert.equal(turns.length, 2);
  assert.deepEqual(ctx(turns[1]).transcript.slice(-2), ['Voice: Anything else?', 'User: Yes']);
});

test('a Codex model on the thinking route is a helper run like any other: the Codex program\'s own thread does not answer', async (t) => {
  const asked = [];
  const { server } = await call(t, { assistantRoute: () => ({ provider: 'codex', model: 'gpt-x' }), think: async (turn) => { asked.push(turn); return { text: 'NOTHING', runId: 'r1' }; } });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page' });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.equal(server.requests.some((r) => r.method === 'turn/interrupt' && r.params.turnId === 't1'), true);
  assert.equal(asked.length, 1);
});

test('the helper alone dispatches and cancels work, by its tools; results are spoken as plain text', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { server, handlers, relay, tools } = await call(t);
  const say = (id, ms, text) => handlers['turn:observe']('call-1', { kind: 'user-final', turnId: id, startMs: ms, at: ms, text });
  say('a', 10, 'Write a report about bees.');
  t.mock.timers.tick(900);
  await nextTick();
  await server.onToolCall({ threadId: 'thread-1', tool: 'dispatch_work', arguments: { assignment: 'Write a report about bees.' } });
  assert.equal(tools.at(-1).name, 'dispatch_work');
  // What the user says is no trigger: taking a request back is the helper's decision and tool call.
  say('b', 20, 'Never mind.');
  assert.equal(tools.length, 1);
  await server.onToolCall({ threadId: 'thread-1', tool: 'cancel_dispatch', arguments: {} });
  assert.equal(tools.at(-1).name, 'cancel_dispatch');
  await relay().say('The report is on the canvas.');
  assert.deepEqual(server.spoken(), ['The report is on the canvas.']);
});

test('the helper thread works in the workspace folder with write access there, and only reads without one', async (t) => {
  const thread = (server) => server.requests.find((r) => r.method === 'thread/start').params;
  const inside = await call(t, { workspaceRoot: '/work/space' });
  assert.equal(thread(inside.server).cwd, '/work/space');
  assert.equal(thread(inside.server).sandbox, 'workspace-write');
  assert.equal(thread(inside.server).approvalPolicy, 'never');
  assert.match(thread(inside.server).developerInstructions, /workspace folder/);
  const without = await call(t);
  assert.equal(thread(without.server).sandbox, 'read-only');
  assert.equal(thread(without.server).cwd, undefined);
});

test('starting the voice at launch is on by default, can be switched off, and can be ruled out by the host', async (t) => {
  const { handlers } = await call(t);
  assert.equal((await handlers['settings:read']()).autoStart, true);
  await handlers['settings:save']({ autoStart: false, greetingEnabled: true });
  const off = await handlers['settings:read']();
  assert.equal(off.autoStart, false);
  assert.equal(off.saved.autoStart, false);
  await handlers['settings:save']({ greetingEnabled: true });
  assert.equal((await handlers['settings:read']()).autoStart, true);
  const checks = await call(t, { autoStart: false });
  assert.equal((await checks.handlers['settings:read']()).autoStart, false);
});

test('a call starts from the workspace memory and adds to it; switching memory off does neither', async (t) => {
  const recorded = [], asked = [];
  const memory = {
    record: (turn) => recorded.push(turn),
    seed: () => [{ role: 'user', text: 'Call me Ada.' }, { role: 'assistant', text: 'Hello Ada.' }],
    briefing: async (options) => { asked.push(options); return 'This is not your first conversation here. Notes you saved: the user is Ada.'; },
  };
  const servers = [];
  const { handlers } = await call(t, { memory, connect: () => { const made = new FakeCodex(); servers.push(made); return made; } });
  const server = servers.at(-1);
  const thread = server.requests.find((r) => r.method === 'thread/start').params;
  assert.match(server.requests.find((r) => r.method === 'thread/realtime/start').params.realtimeStartInstructions, /not your first conversation here/, 'the helper is briefed after its prefix');
  assert.doesNotMatch(thread.developerInstructions, /not your first conversation here/);
  assert.equal(thread.ephemeral, true);
  assert.deepEqual(asked, [{ turns: 30, chars: 6000 }], 'the default briefing size');
  assert.deepEqual((await handlers['settings:read']()).memoryLimits.map(([key, fallback]) => [key, fallback]), [['historyItems', 12], ['historyChars', 1200], ['briefingTurns', 30], ['briefingChars', 6000]]);
  await assert.rejects(handlers['settings:save']({ historyItems: 99 }), /historyItems must be between 1 and 40/);
  const realtime = server.requests.find((r) => r.method === 'thread/realtime/start').params;
  assert.deepEqual(realtime.initialItems, [{ role: 'user', text: 'Call me Ada.' }, { role: 'assistant', text: 'Hello Ada.' }], 'the voice gets the recent turns');
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Put the plan on the canvas.' });
  await server.onToolCall({ threadId: 'thread-1', tool: 'write_canvas', arguments: { markdown: '# Plan' } });
  await server.onToolCall({ threadId: 'thread-1', tool: 'workspace_layout', arguments: {} }).catch(() => {});
  assert.deepEqual(recorded.map((turn) => [turn.call, turn.role, turn.text]), [
    ['call-1', 'user', 'Put the plan on the canvas.'], ['call-1', 'action', 'write_canvas {"markdown":"# Plan"}']], 'said and done are kept; lookups are not');

  // The amounts are kept with memory off (switching it on again brings them back); a setting
  // nothing reads is not stored.
  await handlers['settings:save']({ memory: false, historyItems: 20, continuityEnabled: true });
  assert.deepEqual((await handlers['settings:read']()).saved, { memory: false, historyItems: 20 });
  await handlers['settings:save']({
    memory: false, prompt: 'Use my saved speaking style.',
  });
  await handlers.stop();
  await handlers.start('v=0\r\n', 'call-2');
  const second = servers.at(-1);
  assert.notEqual(second, server);
  const secondThread = second.requests.find((r) => r.method === 'thread/start').params;
  const secondCall = second.requests.find((r) => r.method === 'thread/realtime/start').params;
  assert.match(secondThread.developerInstructions, /^You are the helper/);
  assert.equal(secondCall.prompt, 'Use my saved speaking style.');
  assert.doesNotMatch(secondThread.developerInstructions, /saved speaking style/);
  assert.equal(second.requests.find((r) => r.method === 'thread/realtime/start').params.realtimeStartInstructions, undefined, 'no briefing');
  assert.equal(second.requests.find((r) => r.method === 'thread/realtime/start').params.initialItems, undefined);
  second.notice('thread/realtime/transcript/done', { role: 'user', text: 'Off the record.' });
  assert.equal(recorded.length, 2, 'nothing more is stored');
});


// A memory with a book behind it: the recap and snapshot, and the book's helper thread record.
function bookMemory({ recap = 'Your memory of this workspace: the user is Ada.', isProtected = false } = {}) {
  const memory = {
    recap, snapshot: 'The workspace right now:\n- 2 pages', thread: null, turns: [],
    record: (turn) => memory.turns.push(turn),
    seed: () => [{ role: 'user', text: 'Call me Ada.' }],
    briefing: async () => ({ recap: memory.recap, snapshot: memory.snapshot }),
    helperThread: () => memory.thread,
    saveHelperThread: (value) => { memory.thread = value; },
    protected: () => isProtected,
  };
  return memory;
}
const startParams = (server) => server.requests.find((r) => r.method === 'thread/start')?.params;
const realtimeParams = (server) => server.requests.find((r) => r.method === 'thread/realtime/start').params;
const sent = (server, method) => server.requests.filter((r) => r.method === method).map((r) => r.params);

test('two starts with the same settings and nothing new send byte-identical prefixes; new activity changes only what follows', async (t) => {
  const memory = bookMemory();
  // Without a record store every start is fresh, which is what is compared here.
  const plain = { ...memory, helperThread: undefined, saveHelperThread: undefined };
  const tools = [{ name: 'write_canvas', description: 'Write.', inputSchema: { type: 'object', properties: { b: {}, a: {} } } }, { name: 'dispatch_work', description: 'Dispatch.' }];
  const first = await call(t, { memory: plain, workspaceTools: tools });
  // The same tools, listed in another order and with their keys in another order.
  const reordered = [{ description: 'Dispatch.', name: 'dispatch_work' }, { inputSchema: { properties: { a: {}, b: {} }, type: 'object' }, description: 'Write.', name: 'write_canvas' }];
  const second = await call(t, { memory: plain, workspaceTools: reordered });
  assert.equal(JSON.stringify(startParams(second.server)), JSON.stringify(startParams(first.server)), 'the stable prefix is the same bytes');
  assert.deepEqual(startParams(first.server).dynamicTools.map((tool) => tool.name), ['dispatch_work', 'get_turn_timing', 'get_turn_trace', 'get_voice_session_config', 'write_canvas']);
  assert.equal(realtimeParams(second.server).realtimeStartInstructions, realtimeParams(first.server).realtimeStartInstructions, 'and the recap is the same');
  assert.equal(realtimeParams(first.server).realtimeStartInstructions, memory.recap + '\n\n' + memory.snapshot, 'recap first, then the workspace');
  assert.deepEqual(realtimeParams(second.server).initialItems, realtimeParams(first.server).initialItems, 'the voice gets the same recap too');
  // Something new was said: the recap grows; the prefix does not change.
  const third = await call(t, { memory: { ...plain, briefing: async () => ({ recap: memory.recap + '\n10:05 User: And Rome?', snapshot: 'The workspace right now:\n- 3 pages' }) },
    workspaceTools: tools, contextBriefing: () => 'Context linked to this conversation: /plan.md' });
  assert.equal(JSON.stringify(startParams(third.server)), JSON.stringify(startParams(first.server)));
  assert.equal(realtimeParams(third.server).realtimeStartInstructions,
    memory.recap + '\n10:05 User: And Rome?\n\nThe workspace right now:\n- 3 pages\n\nContext linked to this conversation: /plan.md');
});

test('a reconnect starts an ephemeral helper and reads updated book memory even with a legacy thread', async (t) => {
  const memory = bookMemory();
  memory.thread = { threadId: 'legacy' };
  const { server, servers, handlers } = await call(t, { memory });
  await handlers.stop();
  memory.recap = 'The previous call chose Rome.';
  await handlers.start('v=0\r\n', 'call-2');
  for (const started of [server, servers.at(-1)]) {
    assert.equal(startParams(started).ephemeral, true);
    assert.deepEqual(sent(started, 'thread/resume'), []);
  }
  assert.equal(realtimeParams(servers.at(-1)).realtimeStartInstructions, memory.recap + '\n\n' + memory.snapshot);
  assert.deepEqual(memory.thread, { threadId: 'legacy' });
  await handlers.stop();
  memory.thread.discard = true;
  await handlers.start('v=0\r\n', 'call-3');
  assert.deepEqual(sent(servers.at(-1), 'thread/delete'), [{ threadId: 'legacy' }]);
  assert.equal(memory.thread, null);
});


test('a password-protected book keeps no helper thread', async (t) => {
  const memory = bookMemory({ isProtected: true });
  memory.thread = { threadId: 'old', fingerprint: 'x', created: 0, lastActive: 0, ended: 'user' };
  const { server, marks } = await call(t, { memory, now: () => 1000 });
  assert.equal(startParams(server).ephemeral, true);
  assert.equal(sent(server, 'thread/resume').length, 0);
  assert.deepEqual(sent(server, 'thread/delete'), [{ threadId: 'old' }]);
  assert.equal(memory.thread, null);
  assert.ok(marks.includes('Helper started on an ephemeral thread'));
});

test('the voice records its startup latency and the usage it reports', async (t) => {
  const samples = [];
  const { handlers } = await call(t, { metrics: { record: (value) => samples.push(value) } });
  const observe = (event) => handlers['turn:observe']('call-1', event);
  observe({ kind: 'begin', at: 100 });
  observe({ kind: 'ready', at: 1550 });
  observe({ kind: 'ready', at: 1700 });
  assert.equal(samples.length, 1, 'once per call');
  assert.equal(samples[0].route, 'realtime');
  assert.equal(samples[0].kind, 'startup');
  assert.equal(samples[0].latencyMs, 1450);
  assert.equal(samples[0].countersMissing, true, 'the app-server reports no realtime token counts');
  // Realtime v3 reports audio duration only: kept, and recorded once when the call ends.
  observe({ kind: 'usage', at: 2000, usage: { audio_duration_ms: 14400, backend_model_usage: [] } });
  observe({ kind: 'usage', at: 3000, usage: { audio_duration_ms: 29400, backend_model_usage: [] } });
  assert.equal(samples.length, 1);
  handlers.stop('user');
  assert.deepEqual(samples[1], { route: 'realtime', model: 'default', kind: 'control', countersMissing: true, audioDurationMs: 29400 });
});

test('a Realtime response usage is read with its text and audio breakdown', async (t) => {
  const samples = [];
  const { handlers } = await call(t, { metrics: { record: (value) => samples.push(value) } });
  handlers['turn:observe']('call-1', { kind: 'usage', at: 1, usage: { input_tokens: 1200, output_tokens: 80,
    input_token_details: { cached_tokens: 1024, text_tokens: 1000, audio_tokens: 200, cached_tokens_details: { text_tokens: 960, audio_tokens: 64 } } } });
  assert.deepEqual(samples[0], { route: 'realtime', model: 'default', kind: 'control', step: 1, inputTokens: 1200, cachedInputTokens: 1024, outputTokens: 80,
    textInputTokens: 1000, audioInputTokens: 200, cachedTextTokens: 960, cachedAudioTokens: 64, audioDurationMs: null, countersMissing: false });
  handlers.stop('user');
  assert.equal(samples.length, 1, 'counted usage needs no end-of-call sample');
});

test('a turn of the helper is given what is new once: the request the voice handed over is not repeated, the record does not hold it too, and the page in view comes with it', async (t) => {
  const asked = [];
  const { server } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    callWorkspaceTool: async (name, args) => (name === 'page_context' ? { revision: 7, page: 1, pages: 2, open: [{ id: 'b1', kind: 'paragraph', text: 'An owl.' }], elsewhere: [], asked: args } : []),
    think: async (turn) => { asked.push(turn); return { text: 'NOTHING', runId: 'r1' }; },
  });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write about owls' });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.equal(asked.length, 1);
  // With it, the page in view in full and the book in outline, within a budget (page.context).
  assert.deepEqual(ctx(asked[0]), { turn: 'turn-1', transcript: ['User: Write about owls'], owed: true,
    book: { revision: 7, page: 1, pages: 2, open: [{ id: 'b1', kind: 'paragraph', text: 'An owl.' }], elsewhere: [], asked: { room: 12000 } } });
  assert.equal(asked[0].record.some((part) => /Write about owls/.test(part)), false, 'what the request holds is not in the record as well');
});

test('the helper confirms it read a turn that has nothing for it with a call of its own (call.pass), not with a word in its answer', async (t) => {
  const asked = [], release = [];
  const { server, marks, relay } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    think: (turn) => { asked.push(turn); const id = 'r' + asked.length; turn.onRun(id); return new Promise((resolve) => { release.push((text) => resolve({ text, runId: id })); }); },
  });
  assert.equal(relay().pass({ reason: 'no turn' }), false, 'nothing to pass outside a turn');
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page' });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  release[0]('The page is written.');
  await settle();
  assert.deepEqual(server.spoken(), ['The page is written.']);
  // A turn that was not handed over: passed, and its answer is not taken as work or speech.
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'The page is written.' });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Thanks' });
  await settle();
  assert.equal(asked.length, 2);
  assert.equal(relay().pass({ reason: 'only thanks' }), true);
  release[1]('I read it.');
  await settle();
  assert.ok(marks.includes('Helper read it · nothing for it to do · only thanks'));
  assert.ok(marks.includes('Helper had nothing to add'));
  assert.deepEqual(server.spoken(), ['The page is written.']);
});

test('the helper only manages the work: handing a request to a worker ends the user\'s wait on the helper, and a worker\'s end is a turn of the helper', async (t) => {
  const asked = [], release = [];
  const { server, relay } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    think: (turn) => { asked.push(turn); const id = 'r' + asked.length; turn.onRun(id); return new Promise((resolve) => { release.push((text) => resolve({ text, runId: id })); }); },
  });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page about owls' });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.match(roles.MITOSIS, /all of one kind[\s\S]*sessions\.dispatch/);
  // It dispatched: its own record is not said, though the user was told it is on it.
  relay().dispatched({ dispatchId: 'd1', assignment: 'Write a page about owls' });
  release[0]('Dispatched the owl page.');
  await settle();
  assert.deepEqual(server.spoken(), []);
  // The worker ends: the helper is given that as a turn, with what its earlier turn did.
  relay().finished({ dispatchId: 'd1', assignment: 'Write a page about owls', output: 'The owl page is written.' });
  await settle();
  assert.equal(asked.length, 2);
  assert.equal(asked[1].continues, undefined);
  assert.ok(asked[1].record.includes('turn-1 ended. What it did: Dispatched the owl page.'));
  assert.deepEqual(ctx(asked[1]).transcript, ['A worker ended. Assignment: Write a page about owls Its result: The owl page is written.']);
});

test('a turn that handed its part on does not end the wait on a turn at work beside it: that one\'s answer is still said', async (t) => {
  const asked = [], release = [];
  const { server, relay } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    think: (turn) => { asked.push(turn); const id = 'r' + asked.length; turn.onRun(id); return new Promise((resolve) => { release.push((text) => resolve({ text, runId: id })); }); },
  });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page about owls' });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'What is the largest owl' });
  server.notice('turn/started', { turn: { id: 't2' } });
  await settle();
  assert.equal(asked.length, 2);
  // The first hands its page on and ends: its record is not said.
  relay().dispatched({ dispatchId: 'd1', assignment: 'Write a page about owls', runId: 'r1' });
  release[0]('Dispatched the owl page.');
  await settle();
  assert.deepEqual(server.spoken(), []);
  // The second was handed a question of its own, and the user still waits for its answer.
  release[1]('The largest owl is Blakiston\'s fish owl.');
  await settle();
  assert.deepEqual(server.spoken(), ['The largest owl is Blakiston\'s fish owl.']);
});

test('a turn that says its answer itself (call.report) does not end the wait on a turn at work beside it', async (t) => {
  const asked = [], release = [];
  const { server, relay } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    think: (turn) => { asked.push(turn); const id = 'r' + asked.length; turn.onRun(id); return new Promise((resolve) => { release.push((text) => resolve({ text, runId: id })); }); },
  });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page about owls' });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'What is the largest owl' });
  server.notice('turn/started', { turn: { id: 't2' } });
  await settle();
  assert.equal(asked.length, 2);
  await relay().tell({ text: 'The owl page is written.', speak: true, runId: 'r1' });
  release[0]('Wrote the owl page and said so.');
  await settle();
  const before = server.spoken().length;
  release[1]('The largest owl is Blakiston\'s fish owl.');
  await settle();
  assert.deepEqual(server.spoken().slice(before), ['The largest owl is Blakiston\'s fish owl.']);
});

test('a burst of queued speech is delivered in bounded batches without skipping earlier messages', async (t) => {
  const asked = [];
  const long = 'x'.repeat(30000);
  const { server } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    callWorkspaceTool: async (name, args) => name === 'workspace_layout' ? { revision: 1, pageId: 'p1', pages: [{ id: 'p1', current: true, blocks: [{ id: 'b', text: long.slice(0, (args.preview || 1) * 40) }] }] } : [],
    think: async (turn) => { asked.push(turn); return { text: 'Dispatched.', runId: 'r' + asked.length }; },
  });
  for (let i = 0; i < 40; i++) server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Said ' + i + ' ' + 'y'.repeat(900) });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page' });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.ok(asked.every(turn => Buffer.byteLength(turn.request) <= 40000));
  const delivered = asked.flatMap(turn => [...(ctx(turn).transcript ?? []).join('\n').matchAll(/User: Said (\d+) /g)].map(match => Number(match[1])));
  assert.deepEqual(delivered, Array.from({length: 40}, (_, i) => i));
  assert.ok(asked.some(turn => ctx(turn).owed && ctx(turn).transcript.includes('User: Write a page')));
});

test('one thing said is one turn of the helper: a handoff that comes after the transcript of the same words joins the turn already on them, and a handed-over fragment can be passed without a word', async (t) => {
  const asked = [], release = [];
  const { server, marks, relay } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    think: (turn) => { asked.push(turn); const id = 'r' + asked.length; turn.onRun(id); return new Promise((resolve) => { release.push((text) => resolve({ text, runId: id })); }); },
  });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page' });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  release[0]('Dispatched.');
  await settle();
  const spoken = server.spoken().length;
  // The transcript first: a turn. Its handoff a moment later: the same turn.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'I\'ve' });
  await settle();
  assert.equal(asked.length, 2);
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h2', input_transcript: 'I\'ve' } });
  server.notice('turn/started', { turn: { id: 't2' } });
  await settle();
  assert.equal(asked.length, 2, 'no second turn for the same words');
  assert.ok(marks.includes('Handed to the helper · it is on it already (turn 2)'));
  // A fragment is no request: passed, and nothing is said for it.
  assert.equal(relay().pass({ reason: 'half a sentence', runId: 'r2' }), true);
  release[1]('Nothing to do.');
  await settle();
  assert.equal(server.spoken().length, spoken);
  // The voice handed it over and waits: it is told where the work stands, to keep to itself,
  // so that it does not speak of work that is not going on.
  const quiet = server.requests.filter((r) => r.method === 'thread/realtime/appendText' && r.params.role === 'developer').map((r) => r.params.text);
  assert.match(quiet.at(-1), /Do not say anything now\.\nThe backend read what you delegated and found nothing in it to do\. No work is under way now\./);
  // The next thing said is a turn again.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'I\'ve changed my mind, make it two pages' });
  await settle();
  assert.equal(asked.length, 3);
});

test('the helper follows the session\'s own turns: a turn and its handoff are one by the turn\'s id, in either order and whatever the words, and the sideband\'s transcript of the same turn adds nothing', async (t) => {
  const asked = [], release = [];
  const { server, marks, handlers } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    think: (turn) => { asked.push(turn); const id = 'r' + asked.length; turn.onRun(id); return new Promise((resolve) => { release.push((text) => resolve({ text, runId: id })); }); },
  });
  const page = (event) => handlers['turn:observe']('call-1', { at: 1, ...event });
  // The handoff first, as it usually comes: the turn is told from it, under its id.
  page({ kind: 'user-start', turnId: 'u1', startMs: 1 });
  page({ kind: 'delegated', requestId: 'h1', turnId: 'u1' });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a page' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.equal(asked.length, 1);
  // The turn ends, on both channels, worded a little differently: nothing new.
  page({ kind: 'user-final', turnId: 'u1', text: 'Write a page, please.' });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page, please.' });
  await settle();
  assert.equal(asked.length, 1, 'the end of a turn already handed over starts nothing');
  release[0]('Dispatched.');
  await settle();
  // The turn first, and its handoff a second later with other words: the same turn.
  page({ kind: 'user-start', turnId: 'u2', startMs: 2 });
  page({ kind: 'user-final', turnId: 'u2', text: 'I\'ve' });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'I\'ve' });
  await settle();
  assert.equal(asked.length, 2);
  assert.equal(ctx(asked[1]).transcript.at(-1), "User: I've");
  page({ kind: 'delegated', requestId: 'h2', turnId: 'u2' });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h2', input_transcript: 'I have' } });
  server.notice('turn/started', { turn: { id: 't2' } });
  await settle();
  assert.equal(asked.length, 2, 'no second turn of the helper for the same turn of the user');
  assert.ok(marks.includes('Handed to the helper · it is on it already (turn 2)'));
});

test('a session a turn of the call started is steered and stopped by its id, as one that was handed work is', async (t) => {
  const asked = [], release = [], steered = [];
  const { server, relay } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    steer: (runId, text) => { steered.push([runId, text]); return true; },
    think: (turn) => { asked.push(turn); const id = 'r' + asked.length; turn.onRun(id); return new Promise((resolve) => { release.push((text) => resolve({ text, runId: id })); }); },
  });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page about owls' });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.deepEqual(relay().turns(), [{ id: 'turn-1', runId: 'r1', state: 'running', given: 'User: Write a page about owls\nVoice handed this to you, and told the user you are on it: Write a page about owls' }]);
  assert.equal(relay().steerTurn({ id: 'turn-1', text: 'In Swedish.' }), true);
  assert.deepEqual(steered, [['r1', 'From the call, while you work: In Swedish.']]);
  assert.equal(relay().steerTurn({ id: 'turn-9', text: 'x' }), false);
  assert.equal(relay().steerTurn({ id: 'turn-1', text: 'x', runId: 'r1' }), false, 'a session does not steer itself');
  assert.equal(asked[0].signal.aborted, false);
  assert.equal(relay().cancelTurn({ id: 'turn-1', runId: 'r1' }), false, 'nor stop itself');
  assert.equal(relay().cancelTurn({ id: 'turn-1' }), true);
  assert.equal(asked[0].signal.aborted, true);
  assert.equal(relay().cancelTurn({ id: 'turn-9' }), false);
  // It is listed as stopped, the record says so, and deleting it takes it off the list.
  assert.deepEqual(relay().turns().map((turn) => [turn.id, turn.state]), [['turn-1', 'stopped']]);
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Never mind' });
  await settle();
  assert.ok(asked[1].record.includes('turn-1 was stopped before it ended.'));
  assert.deepEqual(relay().deleteTurn({ id: 'turn-1' }), { stopped: false });
  assert.equal(relay().deleteTurn({ id: 'turn-1' }), null);
  assert.equal(relay().deleteTurn({ id: 'turn-2', runId: 'r2' }), null, 'a session does not delete itself');
  assert.deepEqual(relay().deleteTurn({ id: 'turn-2' }), { stopped: true });
  assert.equal(asked[1].signal.aborted, true);
  assert.deepEqual(relay().turns(), []);
});

test('a session that cannot be told more while it works is stopped and started again knowing the change, what it was given and what it had done', async (t) => {
  const asked = [], release = [];
  const { server, relay } = await call(t, {
    assistantRoute: () => ({ provider: 'endpoint', model: 'other' }), followDelayMs: 5,
    // This provider takes nothing while it works.
    steer: () => false,
    think: (turn) => { asked.push(turn); const id = 'r' + asked.length; turn.onRun(id); return new Promise((resolve) => { release.push((text) => resolve({ text, runId: id })); }); },
  });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page about owls' });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a page about owls' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.equal(asked.length, 1);
  assert.equal(relay().steerTurn({ id: 'turn-1', text: 'In Swedish.', done: '- canvas.write {"markdown":"# Owls"}' }), 'turn-2');
  await settle();
  assert.equal(asked[0].signal.aborted, true);
  assert.equal(asked.length, 2);
  assert.deepEqual(ctx(asked[1]), { turn: 'turn-2', take_over: { from: 'turn-1', change: 'In Swedish.', was_given: 'User: Write a page about owls\nVoice handed this to you, and told the user you are on it: Write a page about owls', had_done: '- canvas.write {"markdown":"# Owls"}' } });
  assert.deepEqual(relay().turns().map((turn) => [turn.id, turn.state]), [['turn-1', 'stopped, goes on as turn-2'], ['turn-2', 'running']]);
  // The user still waits for what was handed over: the session that took over answers it.
  release[1]('The page is written, in Swedish.');
  await settle();
  assert.deepEqual(server.spoken(), ['The page is written, in Swedish.']);
  // Later turns read it in the record.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Thanks' });
  await settle();
  assert.ok(asked[2].record.includes('turn-1 could not be told more while it worked. It was stopped and goes on as turn-2, knowing this: In Swedish.'));
});

test('orchestrator serializes decisions and is given the whole queue with its next turn, in order', async t => {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const store = require('../helpers/orchestrator.cjs').createOrchestrationStore(db);
  const requests = [], releases = [];
  const { server, relay } = await call(t, { saved: { helperMode: 'orchestrator' },
    coordinatorInbox: key => store.open(key), assistantRoute: () => ({ provider: 'claude', model: 'haiku' }),
    think: turn => { requests.push(turn); return new Promise(resolve => releases.push(resolve)); } });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Start A' });
  await settle();
  assert.equal(relay().orchestrator, true);
  relay().sessionUpdate({ id: 'worker-B', seq: 22, type: 'tool.started' });
  for (let i = 0; i < 12; i++) server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Correction ' + i });
  assert.equal(requests.length, 1);
  releases.shift()({ text: 'Started A' });
  await settle();
  assert.equal(requests.length, 2);
  assert.match(requests[1].request, /Started A/);
  assert.match(requests[1].request, /worker-B.*tool.started/);
  // The whole queue is the next turn's: all twelve at once, in order, and nothing left for a third.
  assert.deepEqual([...requests[1].request.matchAll(/\bCorrection (\d+)/g)].map(m => Number(m[1])), Array.from({length: 12}, (_, i) => i));
  releases.shift()({ text: 'Updated A' });
  await settle();
  assert.equal(requests.length, 2);
});

test('the request filter, when switched on, lets what the user says start a turn only when it asks for something; a handoff is a request already, and no answer lets it through', async (t) => {
  const asked = [], gated = [], voiced = [];
  let verdict = false, warmed = 0;
  const { server, marks } = await call(t, {
    saved: { requestGate: true }, assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 0,
    gate: async (ask) => { if (ask.warm) { warmed++; return false; } if (ask.by === 'voice') { voiced.push(ask.text); return false; } gated.push(ask); if (verdict instanceof Error) throw verdict; return verdict; },
    think: async (turn) => { asked.push(turn); return { text: 'NOTHING', runId: 'run-' + asked.length }; },
  });
  // Small talk: the filter says NO, and no session starts.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Hmm, okay, yeah.' });
  await settle();
  assert.equal(gated.length, 1);
  assert.equal(gated[0].text, 'Hmm, okay, yeah.');
  assert.equal(warmed, 1, 'its process is started with the call');
  assert.equal(asked.length, 0);
  assert.ok(marks.some((mark) => /^Request filter · NO · \d+ ms$/.test(mark)), marks.join(' | '));
  // A request: YES, and it goes to the next in line, which also reads what was held back before it.
  verdict = true;
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Move the table to the right' });
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(ctx(asked[0]).transcript, ['User: Move the table to the right']);
  assert.match(asked[0].record.join('\n'), /User: Hmm, okay, yeah\./);
  assert.deepEqual(gated[1].before.at(-1), 'user: Hmm, okay, yeah.');
  // The filter fails: what was said goes through as if there were none.
  verdict = Error('Claude is signed out');
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'And make it wider' });
  await settle();
  assert.equal(asked.length, 2);
  assert.ok(marks.some((mark) => /Request filter · no answer, let through/.test(mark)));
  // What the voice hands over is not asked of the filter.
  verdict = false;
  const before = gated.length;
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a summary' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.equal(asked.length, 3, 'the handoff starts a turn whatever the filter says of the words');
  assert.ok(gated.length - before <= 1);
});

test('a request filter nobody can answer is off for the call: what the user says starts a turn at once, and it is not asked again', async (t) => {
  const gated = [], asked = [];
  const { server, marks } = await call(t, { saved: { requestGate: true }, assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 0,
    gate: async (ask) => { gated.push(ask); return 'off'; },
    think: async (turn) => { asked.push(turn); return { text: 'NOTHING', runId: 'run-' + asked.length }; } });
  await settle();
  assert.deepEqual(gated.map((ask) => ask.warm), [true], 'asked once, as the call begins');
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Hmm, okay, yeah.' });
  await settle();
  assert.deepEqual([gated.length, asked.length], [1, 1]);
  assert.ok(!marks.some((mark) => /^Request filter/.test(mark)), marks.join(' | '));
});

test('with the request filter off nothing is asked of it', async (t) => {
  const gated = [], asked = [];
  const { server } = await call(t, { assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), gate: async (ask) => { gated.push(ask); return false; },
    think: async (turn) => { asked.push(turn); return { text: 'NOTHING', runId: 'run-1' }; } });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Hello there' });
  await settle();
  assert.deepEqual([gated.length, asked.length], [0, 1]);
});

test('the coordinator takes a turn for a request, not for what the voice says, a worker\'s progress or what the filter held back: those are read with the next turn, and a handed-over request reaches it once', async (t) => {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const store = require('../helpers/orchestrator.cjs').createOrchestrationStore(db);
  const requests = [];
  let verdict = false;
  const { server, relay } = await call(t, { saved: { helperMode: 'orchestrator', requestGate: true },
    coordinatorInbox: key => store.open(key), assistantRoute: () => ({ provider: 'claude', model: 'haiku' }),
    gate: async () => verdict,
    think: async (turn) => { requests.push(turn); return { text: 'Decided ' + requests.length }; } });
  const events = (turn) => ctx(turn).events.map((event) => event.kind + ': ' + event.text);
  // Small talk, the voice's answer to it and a worker's progress: no turn.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'So, yeah, just chatting' });
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Mm-hmm.' });
  relay().sessionUpdate({ id: 'worker-B', seq: 22, type: 'tool.started' });
  await settle();
  assert.equal(requests.length, 0);
  // A request: one turn, which reads what waited, in order, with what was held back as heard.
  verdict = true;
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write me a poem' });
  await settle();
  assert.equal(requests.length, 1);
  assert.deepEqual(events(requests[0]).map((line) => line.replace(/\{.*\}/, '{…}')), ['heard: So, yeah, just chatting', 'voice: Mm-hmm.', 'session: {…}', 'user: Write me a poem']);
  // The handoff of the same words, a moment later: not a second request.
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write me a poem' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Sure, on it.' });
  await settle();
  assert.equal(requests.length, 1);
  // The other order: the handoff first starts the turn, and the words the filter then lets through add none.
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h2', input_transcript: 'Now put it on the page' } });
  server.notice('turn/started', { turn: { id: 't2' } });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Now put it on the page' });
  await settle();
  assert.equal(requests.length, 2);
  assert.deepEqual(events(requests[1]), ['voice: Sure, on it.', 'handoff: Now put it on the page']);
});

test('the filter is asked at the end of the voice\'s turns too: a promise of work nobody has starts a turn, small talk does not, and a promise that follows a handoff adds nothing', async (t) => {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const store = require('../helpers/orchestrator.cjs').createOrchestrationStore(db);
  const requests = [], judged = [];
  const { server } = await call(t, { saved: { helperMode: 'orchestrator', requestGate: true },
    coordinatorInbox: key => store.open(key), assistantRoute: () => ({ provider: 'claude', model: 'haiku' }),
    gate: async (ask) => { if (ask.warm) return false; judged.push(ask.by + ': ' + ask.text); return ask.by === 'voice' ? /I'll|I will/.test(ask.text) : /\?$|please/i.test(ask.text); },
    think: async (turn) => { requests.push(turn); return { text: 'Decided ' + requests.length }; } });
  const events = (turn) => ctx(turn).events.map((event) => event.kind + ': ' + event.text);
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'The table looks a bit off' });
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Mm-hmm.' });
  await settle();
  assert.equal(requests.length, 0);
  // The voice says it will see to it, and handed nothing over: that is work for the coordinator.
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'I\'ll straighten that table for you.' });
  await settle();
  assert.equal(requests.length, 1);
  assert.deepEqual(events(requests[0]), ['heard: The table looks a bit off', 'voice: Mm-hmm.', 'promised: I\'ll straighten that table for you.']);
  assert.deepEqual(judged, ['user: The table looks a bit off', 'voice: Mm-hmm.', 'voice: I\'ll straighten that table for you.']);
  // A promise that goes with a handoff is that handoff's work: one turn, not two.
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Add a row' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Sure, I\'ll add it.' });
  await settle();
  assert.equal(requests.length, 2);
  assert.deepEqual(events(requests[1]), ['handoff: Add a row']);
});

test('a note from Adam goes to the session that has the tools and not to the voice: it starts a helper session, what was put on the page waits for the next, and a result stays the voice\'s', async (t) => {
  const asked = [];
  const { server, relay } = await call(t, { assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }),
    think: async (turn) => { asked.push(turn); return { text: 'Summarised the failed run on the page.', runId: 'r' + asked.length }; } });
  const toVoice = () => server.requests.filter((r) => r.method === 'thread/realtime/appendText').map((r) => r.params.text);
  assert.equal(await relay().note('ADAM_PAGE {"added":{"blocks":[{"id":"b1"}]}}'), true);
  await settle();
  assert.equal(asked.length, 0, 'what was put on the page starts nothing');
  assert.equal(await relay().note('ADAM_TRIGGER {"trigger":"CI failed","instruction":"Summarise it"}'), true);
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(ctx(asked[0]).transcript, ['Note from Adam: ADAM_PAGE {"added":{"blocks":[{"id":"b1"}]}}', 'Note from Adam: ADAM_TRIGGER {"trigger":"CI failed","instruction":"Summarise it"}']);
  assert.equal(ctx(asked[0]).owed, undefined);
  assert.deepEqual(toVoice().filter((text) => text.includes('ADAM_')), [], 'the voice is given no note');
  assert.deepEqual(server.spoken(), [], 'a note makes the voice say nothing');
  // The end of dispatched work is the voice's to say.
  await relay().note('ADAM_RESULT {"dispatchId":"d1","error":"It failed."}');
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(toVoice().filter((text) => text.includes('ADAM_')), ['ADAM_RESULT {"dispatchId":"d1","error":"It failed."}']);
});

test('the coordinator is given a note from Adam as an event and takes a turn for it', async (t) => {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const store = require('../helpers/orchestrator.cjs').createOrchestrationStore(db);
  const requests = [];
  const { server, relay } = await call(t, { saved: { helperMode: 'orchestrator' },
    coordinatorInbox: key => store.open(key), assistantRoute: () => ({ provider: 'claude', model: 'haiku' }),
    think: async (turn) => { requests.push(turn); return { text: 'Decided' }; } });
  await relay().note('ADAM_PAGE {}');
  await settle();
  assert.equal(requests.length, 0);
  await relay().note('ADAM_SIGNAL {"sourceId":"feed"}');
  await settle();
  assert.equal(requests.length, 1);
  assert.deepEqual(ctx(requests[0]).events.map((event) => event.kind + ': ' + event.text), ['page: ADAM_PAGE {}', 'note: ADAM_SIGNAL {"sourceId":"feed"}']);
  assert.equal(server.requests.some((r) => r.method === 'thread/realtime/appendText' && r.params.text.includes('ADAM_')), false);
  assert.deepEqual(server.spoken(), []);
});

test('where the voice model has the tools itself, a note from Adam goes to it', async (t) => {
  const { server, relay } = await call(t);
  await relay().note('ADAM_TRIGGER {"trigger":"CI failed"}');
  assert.deepEqual(server.requests.filter((r) => r.method === 'thread/realtime/appendText').map((r) => [r.params.role, r.params.text]), [['developer', 'ADAM_TRIGGER {"trigger":"CI failed"}']]);
});

test('in Mitosis the steps of a session that was handed work start no session of the call: its waiting for the user and its end do', async (t) => {
  const asked = [];
  const { relay } = await call(t, { assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }),
    think: async (turn) => { asked.push(turn); return { text: 'NOTHING', runId: 'r' + asked.length }; } });
  for (const [seq, type] of [[1, 'started'], [2, 'text'], [3, 'tool.started'], [4, 'tool.finished'], [5, 'progress']]) relay().sessionUpdate({ id: 'worker-A', seq, type, text: 'step' });
  await settle();
  assert.equal(asked.length, 0);
  relay().sessionUpdate({ id: 'worker-A', seq: 6, type: 'tool.waiting', title: 'Run make' });
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(ctx(asked[0]).transcript, ['Subscribed session activity: {"id":"worker-A","seq":6,"type":"tool.waiting","title":"Run make"}'], 'the steps before it are in its log, not in the turn');
  relay().sessionUpdate({ id: 'worker-A', seq: 7, type: 'completed' });
  await settle();
  assert.equal(asked.length, 2);
});
