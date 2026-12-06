const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { setImmediate: nextTick } = require('node:timers/promises');
const { localHost } = require('../voice/call-session.cjs');
const { createCodexBackend } = require('../voice/codex-backend.cjs');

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
  const servers = [], handlers = {}, marks = [], tools = [], dispatched = [];
  const { saved, ...options } = extra;
  if (saved) fs.writeFileSync(path.join(userData, 'voice-settings.json'), JSON.stringify(saved));
  let cancelled = 0, relay = null;
  const backend = createCodexBackend({
    userData, bridged: true, manualHandoffs: true, followDelayMs: 0, stepBriefMs: 0,
    bind: (name, fn) => { handlers[name] = fn; },
    notify: (event) => { if (event.kind === 'mark') marks.push(event.label); },
    connect: () => { const server = new FakeCodex(); server.refuseResume = extra.refuseResume === true; servers.push(server); return server; },
    workspaceTools: [{ name: 'dispatch_work' }, { name: 'write_canvas' }],
    callWorkspaceTool: async (name, args) => { tools.push({ name, args }); return { ok: true }; },
    dispatchVoice: async (text) => { dispatched.push(text); return 'result'; },
    cancelDispatches: () => ++cancelled,
    attachVoice: (value) => { relay = value; },
    ...options,
  });
  t.after(() => backend.close());
  await handlers.start('v=0\r\n', 'call-1');
  const server = servers.at(-1);
  return { server, servers, handlers, marks, tools, dispatched, cancelled: () => cancelled, relay: () => relay };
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
const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 25)); for (let i = 0; i < 6; i++) await nextTick(); };

test('with the thinking route on another provider the helper follows the call: each thing said is a turn of it, and only what it hands over is spoken', async (t) => {
  const asked = [];
  let answer = { text: 'NOTHING', runId: 'run-1' };
  const { server, marks, handlers } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), followDelayMs: 5,
    think: async (turn) => { asked.push(turn); if (answer instanceof Error) throw answer; return answer; },
  });
  // What the user says starts a turn of the helper, with the call's opening the first time.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Hello there' });
  await settle();
  assert.equal(asked.length, 1);
  assert.match(asked[0].request, /^You follow a voice call[\s\S]*call\.tell[\s\S]*Said on the call since you last heard of it:\nUser: Hello there$/);
  assert.equal(asked[0].continues, undefined);
  assert.deepEqual(server.spoken(), [], 'its final message is a record, not speech');
  assert.ok(marks.includes('Helper had nothing to add'));
  // So does what the voice says; the turn continues the one before, without the opening.
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Hi! What can I do?' });
  await settle();
  assert.equal(asked.length, 2);
  assert.equal(asked[1].request, 'Said on the call since you last heard of it:\nVoice: Hi! What can I do?');
  assert.equal(asked[1].continues, 'run-1');
  // More from the voice with nothing new from the user does not wake it again: it waits for the next thing said.
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Still here.' });
  await settle();
  assert.equal(asked.length, 2);
  // A handoff: Codex's own turn is cut off as it starts, and the helper reads the handoff in
  // the session. The user was told it is on it, so when it hands nothing over itself, its
  // final message is said.
  answer = { text: 'The page is written.', runId: 'run-2' };
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page' });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a page' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.ok(server.requests.some((r) => r.method === 'turn/interrupt' && r.params.turnId === 't1'));
  assert.equal(asked.length, 3);
  assert.equal(asked[2].request, 'Said on the call since you last heard of it:\nVoice: Still here.\nUser: Write a page\nVoice handed this to you, and told the user you are on it: Write a page');
  assert.deepEqual(server.spoken(), ['The page is written.']);
  // The voice saying it is not news to the helper.
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'The page is written.' });
  await settle();
  assert.equal(asked.length, 3);
  // A failure is said only when the user is waiting for an answer.
  answer = new Error('No model');
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Hm' });
  await settle();
  assert.equal(server.spoken().length, 1);
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'And another' });
  server.notice('turn/started', { turn: { id: 't2' } });
  await settle();
  assert.equal(server.spoken().at(-1), 'Sorry, I could not work that out just now.');
  assert.ok(marks.some((label) => label.startsWith('Helper failed · No model')));
  assert.equal(typeof handlers['turn:observe'], 'function');
});

test('what is said while the helper works is handed to its run, which is not cut off; a route that cannot take it is given it when the run ends', async (t) => {
  const asked = [], steered = [];
  let release, takes = true;
  const { server, marks, handlers } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }),
    steer: (runId, text) => { steered.push([runId, text]); return takes; },
    think: (turn) => { asked.push(turn); turn.onRun('r' + asked.length); return new Promise((resolve) => { release = () => resolve({ text: 'NOTHING', runId: 'r' + asked.length }); }); },
  });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page about owls' });
  await settle();
  assert.equal(asked.length, 1);
  // The user goes on speaking: the run is not stopped, and is told at its next step.
  handlers['turn:observe']('call-1', { kind: 'user-start', turnId: 'u2', startMs: 5, at: 5 });
  assert.equal(asked[0].signal.aborted, false);
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'and keep it short' });
  await settle();
  assert.deepEqual(steered, [['r1', 'Said on the call while you work:\nUser: and keep it short']]);
  assert.ok(marks.includes('Helper told while it works · 1'));
  assert.equal(asked.length, 1);
  // A route that cannot be told: what was said waits, and is a turn of its own when the run ends.
  takes = false;
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'with a picture' });
  await settle();
  assert.equal(asked.length, 1);
  release();
  await settle();
  assert.equal(asked.length, 2);
  assert.equal(asked[1].request, 'Said on the call since you last heard of it:\nUser: with a picture');
  assert.equal(asked[1].continues, 'r1');
  release();
  await settle();
  assert.equal(asked.length, 2);
});

test('the call is an AHP session the voice and the helper both subscribe to: the voice is told what the helper does, and speaks what the helper hands it', async (t) => {
  const host = localHost();
  const stream = [];
  host.on(({ channel, action }) => stream.push([channel.replace(/^ahp-/, ''), action.type.split('/')[1], action._meta?.['adam.by'], action._meta?.['adam.kind']].filter(Boolean).join(' ')));
  let release, first;
  const { server, marks, relay } = await call(t, {
    sessions: () => host, followDelayMs: 5,
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }),
    think: (turn) => { first ??= turn; turn.onRun('r1'); return new Promise((resolve) => { release = () => resolve({ text: 'Wrote page 1 about kestrels.', runId: 'r1' }); }); },
  });
  const texts = () => server.requests.filter((r) => r.method === 'thread/realtime/appendText' && r.params.role === 'developer').map((r) => r.params.text);
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page' });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a page' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  await settle();
  assert.match(first.request, /User: Write a page\nVoice handed this to you/);
  assert.deepEqual(stream.slice(0, 3), ['chat:/call-call-1 turnStarted user said', 'chat:/call-call-1 toolCallStart voice handoff', 'session:/call-call-1 childAdded']);
  // The run is a child of the call's session: its status lines and tool calls are its own
  // session's actions, which the voice's subscription reads.
  host.emit('ahp-chat:/r1', { type: 'chat/responsePart', part: { content: 'Reading the page.' }, _meta: { 'adam.kind': 'status' } });
  host.emit('ahp-chat:/r1', { type: 'chat/toolCallStart', toolCallId: 'c1', displayName: 'canvas' });
  host.emit('ahp-chat:/r1', { type: 'chat/toolCallComplete', toolCallId: 'c1', result: { success: true, pastTenseMessage: 'Wrote page 1' } });
  // The helper hands the voice something to keep, and then its answer to say.
  await relay().tell({ text: 'The door code is 4417.', speak: false });
  assert.match(texts().at(-1), /Do not say anything now\.\nThe door code is 4417\.$/);
  await relay().tell({ text: 'The page about kestrels is written.', speak: true });
  assert.match(texts().at(-1), /says: The page about kestrels is written\.\nTell the user this now/);
  assert.ok(marks.includes('Helper tells you · The page about kestrels is written.'));
  release();
  await settle();
  // What it did reaches the voice as context it keeps; its final message is not spoken again.
  assert.match(texts().at(-1), /^Context from the helper[\s\S]*Do not say anything now\.\nThe helper did:\n- Reading the page\.\n- Wrote page 1$/);
  assert.deepEqual(server.spoken(), []);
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
  // What the voice says after it is the helper's to read, though no transcript opened the turn.
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Done.' });
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Anything else?' });
  await settle();
  assert.equal(turns.length, 2);
  assert.match(turns[1], /Voice: Anything else\?$/);
});

test('a Codex thinking route keeps the turn with the Codex thread', async (t) => {
  const { server } = await call(t, { assistantRoute: () => ({ provider: 'codex', model: 'gpt-x' }), think: async () => { throw new Error('not used'); } });
  server.notice('turn/started', { turn: { id: 't1' } });
  assert.equal(server.requests.some((r) => r.method === 'turn/interrupt'), false);
});

test('the helper alone dispatches work; a spoken cancellation ends it; results are spoken as plain text', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { server, handlers, dispatched, cancelled, relay, tools } = await call(t);
  const say = (id, ms, text) => handlers['turn:observe']('call-1', { kind: 'user-final', turnId: id, startMs: ms, at: ms, text });
  say('a', 10, 'Write a report about bees.');
  t.mock.timers.tick(900);
  await nextTick();
  assert.deepEqual(dispatched, [], 'the transcript router launches nothing');
  await server.onToolCall({ threadId: 'thread-1', tool: 'dispatch_work', arguments: { assignment: 'Write a report about bees.' } });
  assert.equal(tools.at(-1).name, 'dispatch_work');
  say('b', 20, 'Never mind.');
  assert.equal(cancelled(), 1);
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
  assert.deepEqual((await handlers['settings:read']()).saved, { includeStartupContext: false, memory: false, historyItems: 20 });
  await handlers['settings:save']({ memory: false, developerInstructions: 'Be brief.' });
  await handlers.stop();
  await handlers.start('v=0\r\n', 'call-2');
  const second = servers.at(-1);
  assert.notEqual(second, server);
  assert.match(second.requests.find((r) => r.method === 'thread/start').params.developerInstructions, /^Be brief\.\n\nYou are the helper/, 'the saved instructions come first');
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

test('a quick reconnect resumes the helper thread and measures its reuse; a later restart starts fresh and deletes the old one', async (t) => {
  let clock = 1_000_000;
  const memory = bookMemory();
  const samples = [];
  const { server, servers, handlers, marks } = await call(t, { memory, metrics: { record: (value) => samples.push(value) }, now: () => clock });
  assert.equal(startParams(server).ephemeral, false, 'kept, so the next call can continue it');
  assert.deepEqual(sent(server, 'thread/memoryMode/set'), [{ threadId: 'thread-1', mode: 'disabled' }], 'Codex makes no memory of its own from it');
  assert.equal(memory.thread.threadId, 'thread-1');
  assert.equal(memory.thread.ended, null);
  assert.ok(marks.includes('Helper thread new · no earlier helper thread'));
  // The helper's first turn: cold.
  clock += 1000;
  server.notice('turn/started', { turn: { id: 't1' } });
  server.notice('thread/tokenUsage/updated', { turnId: 't1', tokenUsage: { last: { inputTokens: 20000, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 9 } } });
  assert.deepEqual(samples.at(-1), { route: 'codex', model: 'gpt-helper', kind: 'startup', step: 1, inputTokens: 20000, cachedInputTokens: 0, cacheWriteTokens: 0,
    outputTokens: 9, latencyMs: 0, resumed: false, countersMissing: false });
  clock += 4000;
  await handlers.stop('user');
  assert.equal(memory.thread.ended, 'user');
  assert.equal(memory.thread.lastActive, clock);

  // A quick reconnect, three minutes later.
  clock += 3 * 60_000;
  await handlers.start('v=0\r\n', 'call-2');
  const resumed = servers.at(-1);
  assert.equal(startParams(resumed), undefined, 'no new thread');
  assert.equal(sent(resumed, 'thread/resume')[0].threadId, 'thread-1');
  const [injected] = sent(resumed, 'thread/inject_items');
  assert.match(injected.items[0].content[0].text, /^The voice call was reconnected[\s\S]*The workspace right now/, 'told what is new, after its history');
  assert.equal(realtimeParams(resumed).realtimeStartInstructions, undefined, 'no recap: the thread holds the conversation');
  assert.ok(marks.includes('Helper thread resumed · quick reconnect'));
  // The resumed thread replays its last turn's usage first; that is not this call's.
  resumed.notice('thread/tokenUsage/updated', { turnId: 't1', tokenUsage: { last: { inputTokens: 20000, cachedInputTokens: 0 } } });
  assert.equal(samples.length, 1);
  resumed.notice('turn/started', { turn: { id: 't2' } });
  resumed.notice('thread/tokenUsage/updated', { turnId: 't2', tokenUsage: { last: { inputTokens: 20030, cachedInputTokens: 19968, outputTokens: 4 } } });
  assert.equal(samples.at(-1).resumed, true);
  assert.equal(samples.at(-1).cachedInputTokens, 19968);
  assert.ok(marks.includes('Helper cache · 19968 of 20030 input tokens reused (resumed thread)'));
  resumed.notice('turn/completed', { turn: { id: 't2', status: 'completed' } });
  resumed.notice('turn/started', { turn: { id: 't3' } });
  clock += 700;
  resumed.notice('thread/tokenUsage/updated', { turnId: 't3', tokenUsage: { last: { inputTokens: 20100, cachedInputTokens: 20096 } } });
  assert.deepEqual([samples.at(-1).kind, samples.at(-1).step, samples.at(-1).latencyMs], ['control', 2, 700], 'later turns are control samples');
  await handlers.stop('user');

  // Twenty minutes later the user starts again: a new task, a new thread; the old one is deleted.
  clock += 20 * 60_000;
  await handlers.start('v=0\r\n', 'call-3');
  const later = servers.at(-1);
  assert.equal(sent(later, 'thread/resume').length, 0);
  assert.deepEqual(sent(later, 'thread/delete'), [{ threadId: 'thread-1' }]);
  assert.equal(memory.thread.threadId, 'thread-1', 'the fake server numbers threads per process');
  assert.ok(marks.includes('Helper thread new · the last call ended 20 min ago'));
  assert.equal(realtimeParams(later).realtimeStartInstructions, memory.recap + '\n\n' + memory.snapshot);
});

test('a call cut off continues for longer; changed tools, a failed resume and a cleared memory start fresh', async (t) => {
  let clock = 0;
  const memory = bookMemory();
  const { servers, handlers, marks } = await call(t, { memory, now: () => clock });
  handlers.stop('lost');
  assert.equal(memory.thread.ended, 'interrupted');
  clock += 40 * 60_000;
  await handlers.start('v=0\r\n', 'call-2');
  assert.equal(sent(servers.at(-1), 'thread/resume').length, 1, 'cut off 40 minutes ago: continued');
  assert.ok(marks.includes('Helper thread resumed · the last call was cut off'));
  // Adam quits with the call running (close), and is started again with other tools.
  handlers.stop();
  const other = await call(t, { memory, now: () => clock, workspaceTools: [{ name: 'dispatch_work' }] });
  assert.equal(sent(other.server, 'thread/resume').length, 0);
  assert.ok(other.marks.includes('Helper thread new · the helper settings or tools changed'));
  // The saved thread is gone from the Codex profile: the start falls back to a fresh thread.
  other.handlers.stop();
  const refusing = await call(t, { memory, now: () => clock, workspaceTools: [{ name: 'dispatch_work' }], refuseResume: true });
  assert.equal(sent(refusing.server, 'thread/resume').length, 1);
  assert.equal(startParams(refusing.server).ephemeral, false);
  assert.ok(refusing.marks.some((label) => label.startsWith('Helper thread new · resuming it failed')));
  assert.match(realtimeParams(refusing.server).realtimeStartInstructions, /^Your memory of this workspace/, 'a fresh thread gets the recap');
  // A cleared memory discards the thread.
  refusing.handlers.stop();
  const kept = memory.thread.threadId;
  memory.thread = { ...memory.thread, discard: true };
  const cleared = await call(t, { memory, now: () => clock, workspaceTools: [{ name: 'dispatch_work' }] });
  assert.ok(cleared.marks.includes('Helper thread new · the memory was cleared'));
  assert.deepEqual(sent(cleared.server, 'thread/delete'), [{ threadId: kept }]);
});

test('a password-protected book keeps no helper thread', async (t) => {
  const memory = bookMemory({ isProtected: true });
  memory.thread = { threadId: 'old', fingerprint: 'x', created: 0, lastActive: 0, ended: 'user' };
  const { server, marks } = await call(t, { memory, now: () => 1000 });
  assert.equal(startParams(server).ephemeral, true);
  assert.equal(sent(server, 'thread/resume').length, 0);
  assert.deepEqual(sent(server, 'thread/delete'), [{ threadId: 'old' }]);
  assert.equal(memory.thread, null);
  assert.ok(marks.includes('Helper thread new · the book is password-protected'));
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
