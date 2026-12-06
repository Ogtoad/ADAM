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
    userData, bridged: true, manualHandoffs: true, resumeDelayMs: 0,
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

test('with the thinking route on another provider, a handoff is answered there and Codex\'s own turn is cut off', async (t) => {
  const asked = [];
  let answer = { text: 'The page is written.', runId: 'run-1' };
  const { server, marks, handlers } = await call(t, {
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }),
    think: async (turn) => { asked.push(turn); if (answer instanceof Error) throw answer; return answer; },
  });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a page about kestrels' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  assert.deepEqual(server.requests.find((r) => r.method === 'turn/interrupt').params, { threadId: 'thread-1', turnId: 't1' });
  // The Codex turn's own end and words are not the answer.
  server.notice('item/completed', { item: { type: 'agentMessage', text: 'Codex wrote this.' } });
  server.notice('turn/completed', { turn: { id: 't1', status: 'interrupted' } });
  await nextTick(); await nextTick();
  assert.deepEqual(server.spoken(), ['The page is written.']);
  assert.match(asked[0].request, /voice call[\s\S]*Handed to you now, to do and answer aloud: Write a page about kestrels$/);
  assert.equal(asked[0].continues, undefined);
  assert.ok(marks.includes('Helper is working · claude sonnet'));
  // The next handoff continues the run before it and carries only what was asked; without a
  // handed-over text, what the user was last heard to say is the request.
  // The route's own answer, read aloud by the voice, is not told to it again; what else was
  // said on both sides since goes with the next request.
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'The page is written.' });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Nice weather today' });
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'It is.' });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: ' And one about owls ' });
  server.notice('turn/started', { turn: { id: 't2' } });
  await nextTick(); await nextTick();
  assert.equal(asked[1].request, 'Said on the call since you last heard of it:\nUser: Nice weather today\nVoice: It is.\nUser: And one about owls\n\nHanded to you now, to do and answer aloud: And one about owls');
  assert.equal(asked.length, 2, 'without the setting, the route is not run for an exchange the voice answered');
  assert.equal(asked[1].continues, 'run-1');
  // A failure is said aloud; the user speaking cuts a turn off, and nothing of it is spoken.
  answer = new Error('no model');
  server.notice('turn/started', { turn: { id: 't3' } });
  await nextTick(); await nextTick();
  assert.equal(server.spoken().at(-1), 'Sorry, I could not work that out just now.');
  answer = { text: 'Too late.', runId: 'run-3' };
  server.notice('turn/started', { turn: { id: 't4' } });
  handlers['turn:observe']('call-1', { kind: 'user-start', turnId: 'u9', startMs: 5, at: 5 });
  await nextTick(); await nextTick();
  assert.equal(server.spoken().includes('Too late.'), false);
});

test('a helper that follows the call reads what the user says while the voice answers, and passes on what it has to add', async (t) => {
  const asked = [];
  let answer = { text: 'NOTHING.', runId: 'run-1' };
  const { server, marks, handlers } = await call(t, {
    saved: { helperFollows: true }, followDelayMs: 0,
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }),
    think: async (turn) => { asked.push(turn); return answer; },
  });
  const notes = () => server.requests.filter((r) => r.method === 'thread/realtime/appendText' && /helper that shares this call with you says/.test(r.params.text)).map((r) => r.params.text);
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Hello.' });
  await nextTick(); await nextTick();
  assert.equal(asked.length, 0, 'nothing to follow until the user has said something');
  // The helper starts on the user's turn, before the voice has answered it.
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'My page is empty, I think' });
  await nextTick();
  assert.equal(asked.length, 1);
  assert.match(asked[0].request, /the voice is answering by itself[\s\S]*Voice: Hello\.\nUser: My page is empty, I think\n\nDo not change anything/);
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Got it.' });
  await nextTick(); await nextTick();
  assert.equal(asked.length, 1, 'the voice answering starts nothing');
  assert.deepEqual(notes(), []);
  assert.ok(marks.includes('Helper followed · nothing to add'));
  // What it adds goes to the voice, which says it unless it already has.
  answer = { text: 'The page has a heading.', runId: 'run-2' };
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Still empty, surely' });
  await nextTick(); await nextTick();
  assert.equal(asked[1].continues, 'run-1');
  assert.match(asked[1].request, /:\nVoice: Got it\.\nUser: Still empty, surely\n/);
  assert.match(notes()[0], /says: The page has a heading\.\nIf you have not already told the user this/);
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'Quick update: the page has a heading.' });
  await nextTick(); await nextTick();
  assert.equal(asked.length, 2);
  // The user speaking cuts it off; what it was given is given again with the next thing said.
  let release;
  answer = new Promise((resolve) => { release = resolve; });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'One' });
  await nextTick();
  handlers['turn:observe']('call-1', { kind: 'user-start', turnId: 'u2', startMs: 5, at: 5 });
  release({ text: 'Too late.', runId: 'run-3' });
  await nextTick(); await nextTick();
  assert.equal(notes().length, 1);
  // A turn the voice hands over is the helper's to do, not to read beside.
  answer = { text: 'Done.', runId: 'run-4' };
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write it down' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write it down' });
  await nextTick(); await nextTick();
  assert.equal(asked.length, 4);
  assert.match(asked[3].request, /User: One[\s\S]*Handed to you now, to do and answer aloud: Write it down$/);
});

test('the call is an AHP session the voice and the helper both subscribe to: the voice is told what the helper did, and the helper can tell it more', async (t) => {
  const host = localHost();
  const stream = [];
  host.on(({ channel, action }) => stream.push([channel.replace(/^ahp-/, ''), action.type.split('/')[1], action._meta?.['adam.by'], action._meta?.['adam.kind']].filter(Boolean).join(' ')));
  let work = async () => ({ text: 'The page is written.', runId: 'run-1' });
  const { server, marks, handlers, relay } = await call(t, {
    sessions: () => host,
    assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }),
    think: (turn) => work(turn),
  });
  const texts = () => server.requests.filter((r) => r.method === 'thread/realtime/appendText' && r.params.role === 'developer').map((r) => r.params.text);
  const order = () => server.requests.filter((r) => /appendText|appendSpeech/.test(r.method)).map((r) => r.method.split('/').at(-1));
  // The helper's run is told on the call's session as its child; its tool calls are its own
  // session's actions, which the voice's subscription reads.
  const step = (run, id, outcome) => {
    host.emit('ahp-chat:/' + run, { type: 'chat/toolCallStart', toolCallId: id, displayName: 'canvas' });
    host.emit('ahp-chat:/' + run, { type: 'chat/toolCallComplete', toolCallId: id, result: { success: true, pastTenseMessage: outcome } });
  };
  let first;
  work = async (turn) => { first = turn; turn.onRun('r1'); step('r1', 'c1', 'Read page 1'); step('r1', 'c2', 'Wrote page 1'); return { text: 'The page is written.', runId: 'run-1' }; };
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'Write a page' });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a page' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  await nextTick(); await nextTick(); await nextTick();
  assert.match(first.request, /You share this call with the voice model[\s\S]*call\.tell[\s\S]*User: Write a page\n\nHanded to you now/);
  // What it did reaches the voice as context it keeps to itself, before the answer is spoken.
  assert.match(texts().at(-1), /^Context from the helper[\s\S]*Do not say anything now\.\nFor what was last handed to it, the helper did:\n- Read page 1\n- Wrote page 1$/);
  assert.deepEqual(order().slice(-2), ['appendText', 'appendSpeech']);
  assert.deepEqual(server.spoken(), ['The page is written.']);
  // The voice reading the answer aloud is not a new thing said.
  server.notice('thread/realtime/transcript/done', { role: 'assistant', text: 'All set, the page is written.' });
  // The one ordered stream, as any client following the call would read it.
  assert.deepEqual(stream, [
    'chat:/call-call-1 turnStarted user said',
    'chat:/call-call-1 toolCallStart voice handoff',
    'session:/call-call-1 childAdded',
    'chat:/r1 toolCallStart', 'chat:/r1 toolCallComplete', 'chat:/r1 toolCallStart', 'chat:/r1 toolCallComplete',
    'chat:/call-call-1 toolCallComplete helper answer',
  ]);
  // While it works the helper tells the voice something: to keep, or to say now.
  await relay().tell({ text: 'The door code is 4417.', speak: false });
  assert.match(texts().at(-1), /Do not say anything now\.\nThe door code is 4417\.$/);
  await relay().tell({ text: 'This will take a minute.', speak: true });
  assert.match(texts().at(-1), /says: This will take a minute\.\nTell the user this now/);
  assert.ok(marks.includes('Helper tells you · This will take a minute.'));
  assert.deepEqual(stream.slice(-2), ['chat:/call-call-1 responsePart helper told', 'chat:/call-call-1 responsePart helper told']);
  // Cut off by the user speaking, the voice is told how far the helper got.
  let release;
  work = (turn) => { turn.onRun('r2'); step('r2', 'c3', 'Read page 2'); return new Promise((resolve) => { release = resolve; }); };
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'And another' });
  server.notice('turn/started', { turn: { id: 't2' } });
  await nextTick(); await nextTick();
  handlers['turn:observe']('call-1', { kind: 'user-start', turnId: 'u2', startMs: 5, at: 5 });
  assert.match(texts().at(-1), /The helper was cut off when the user spoke[\s\S]*Up to then it did:\n- Read page 2\nIt takes the request up again by itself once the user has finished speaking[\s\S]*nothing has been checked or done\.$/);
  assert.equal(stream.at(-1), 'chat:/call-call-1 toolCallComplete helper failed');
  release({ text: 'Too late.', runId: 'r2' });
  await nextTick(); await nextTick();
  assert.equal(server.spoken().includes('Too late.'), false);
  // The voice does not hand it over again: once the user has finished, the helper takes the
  // request up itself, continuing the run that was cut off, and its answer is spoken.
  let resumed;
  work = async (turn) => { resumed = turn; turn.onRun('r3'); return { text: 'Both are written.', runId: 'r3' }; };
  server.notice('thread/realtime/transcript/done', { role: 'user', text: 'and make it short' });
  await nextTick(); await nextTick(); await nextTick();
  assert.match(resumed.request, /User: and make it short\n\nHanded to you before, and cut off when the user went on speaking[\s\S]*: And another$/);
  assert.equal(resumed.continues, 'r2');
  assert.match(resumed.opening, /You share this call with the voice model/);
  assert.ok(marks.includes('Helper takes the request up again'));
  assert.equal(server.spoken().at(-1), 'Both are written.');
});

test('a handoff reported before its transcript is still part of the user\'s turn in the session', async (t) => {
  const host = localHost();
  const stream = [];
  host.on(({ action }) => stream.push([action.type.split('/')[1], action._meta?.['adam.kind'], action.message?.text].filter(Boolean).join(' ')));
  const { server } = await call(t, { sessions: () => host, assistantRoute: () => ({ provider: 'claude', model: 'sonnet' }), think: async () => ({ text: 'Done.', runId: 'run-1' }) });
  server.notice('thread/realtime/itemAdded', { item: { type: 'handoff_request', handoff_id: 'h1', input_transcript: 'Write a page, please' } });
  server.notice('turn/started', { turn: { id: 't1' } });
  server.notice('thread/realtime/transcript/done', { role: 'user', text: ' Write a page please.' });
  await nextTick(); await nextTick(); await nextTick();
  assert.deepEqual(stream, ['turnStarted said Write a page, please', 'toolCallStart handoff', 'toolCallComplete answer']);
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
