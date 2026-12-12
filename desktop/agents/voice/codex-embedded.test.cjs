// The Codex call made by Adam's own module: it answers the voice backend as the app-server
// client does, and a call made with it has the Models route think. The module itself is stood
// in for here; real calls with it are in docs/plan-embed-codex-realtime.md (steps 2 and 3).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { EmbeddedCodex } = require('./codex-embedded.cjs');
const { createCodexBackend } = require('./codex-backend.cjs');

function fakeAddon({ signedIn = true } = {}) {
  const seen = { opened: [], text: [], speech: [], stops: 0, logins: [] };
  const calls = [];
  const addon = {
    account: async (home) => { seen.home = home; return JSON.stringify(signedIn ? { signedIn: true, type: 'chatgpt', email: 'user@example.test' } : { signedIn: false }); },
    voices: () => JSON.stringify({ v1: [], v2: [], v3: ['arbor', 'juniper'], defaultV1: 'cove', defaultV2: 'marin' }),
    startLogin: async (openBrowser, home) => {
      const login = { url: 'https://auth.openai.com/oauth/authorize?x=1', openBrowser, home, cancelled: false };
      login.wait = () => new Promise((resolve, reject) => { login.finish = resolve; login.fail = reject; });
      login.cancel = () => { login.cancelled = true; };
      seen.logins.push(login);
      return login;
    },
    openCall: async (options) => {
      seen.opened.push(JSON.parse(options));
      const queue = [], waiting = [];
      const call = {
        sdp: 'v=0 answer', callId: 'rtc_1',
        push(event) { const text = event == null ? null : JSON.stringify(event); const next = waiting.shift(); if (next) next(text); else queue.push(text); },
        nextEvent: () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((resolve) => waiting.push(resolve))),
        appendText: async (role, text) => { seen.text.push({ role, text }); },
        appendSpeech: async (text) => { seen.speech.push(text); },
        stop: async () => { seen.stops++; call.push(null); },
      };
      calls.push(call);
      return call;
    },
  };
  return { addon, seen, calls };
}

const notices = (server) => { const list = []; server.on('notice', (method, params) => list.push({ method, params })); return list; };

test('it answers for the account, the voices and the sign-in from the profile it is given', async () => {
  const { addon, seen } = fakeAddon();
  const server = new EmbeddedCodex('/profile', { addon: () => addon });
  const heard = notices(server);
  await server.initialize();
  assert.equal(server.threads, false);
  assert.deepEqual(await server.request('account/read', { refreshToken: false }), { account: { type: 'chatgpt', email: 'user@example.test' } });
  assert.equal(seen.home, '/profile');
  assert.deepEqual((await server.request('thread/realtime/listVoices')).voices.v3, ['arbor', 'juniper']);
  const started = await server.request('account/login/start', { type: 'chatgpt' });
  assert.deepEqual(started, { type: 'chatgpt', authUrl: 'https://auth.openai.com/oauth/authorize?x=1' });
  assert.deepEqual([seen.logins[0].openBrowser, seen.logins[0].home], [false, '/profile'], 'the caller opens the browser');
  seen.logins[0].finish();
  await delay(1);
  assert.deepEqual(heard, [{ method: 'account/login/completed', params: { success: true } }]);
  // A sign-in left waiting is cancelled when another starts, and when it is closed.
  await server.request('account/login/start', { type: 'chatgpt' });
  await server.request('account/login/start', { type: 'chatgpt' });
  assert.equal(seen.logins[1].cancelled, true);
  await server.close();
  assert.equal(seen.logins[2].cancelled, true);
  await assert.rejects(server.request('account/read'), /closed/);
});

test('a signed-out profile has no account', async () => {
  const { addon } = fakeAddon({ signedIn: false });
  const server = new EmbeddedCodex('/profile', { addon: () => addon });
  assert.deepEqual(await server.request('account/read'), { account: null });
});

test('a call is opened from the start request and its events are the app-server\'s notifications', async () => {
  const { addon, seen, calls } = fakeAddon();
  const server = new EmbeddedCodex('/profile', { addon: () => addon });
  const heard = notices(server);
  const { thread } = await server.request('thread/start', { model: 'gpt-helper' });
  await server.request('thread/realtime/start', { threadId: thread.id, outputModality: 'audio', voice: 'arbor', model: 'gpt-live-x',
    initialItems: [{ role: 'user', text: 'earlier' }], delegationAckFiller: false, clientManagedHandoffs: true, realtimeStartInstructions: 'without a prompt of ours there is nothing to put it after',
    version: 'v3', transport: { type: 'webrtc', sdp: 'v=0 offer' } });
  const { userFirstName, ...sent } = seen.opened[0];
  assert.deepEqual(sent, { sdp: 'v=0 offer', auth: { kind: 'codex', home: '/profile' }, model: 'gpt-live-x', voice: 'arbor',
    initialItems: [{ role: 'user', text: 'earlier' }], delegationAckFiller: false });
  assert.deepEqual(heard.map((n) => n.method), ['thread/realtime/sdp', 'thread/realtime/started']);
  assert.equal(heard[0].params.sdp, 'v=0 answer');
  await server.request('thread/realtime/appendText', { threadId: thread.id, role: 'developer', text: 'note' });
  await server.request('thread/realtime/appendSpeech', { threadId: thread.id, text: 'say this' });
  assert.deepEqual([seen.text, seen.speech], [[{ role: 'developer', text: 'note' }], ['say this']]);
  heard.length = 0;
  calls[0].push({ type: 'session.updated', sessionId: 's' });
  calls[0].push({ type: 'transcript.done', role: 'user', text: 'Write a page.' });
  calls[0].push({ type: 'delegation.created', handoffId: 'h1', itemId: 'i1', inputTranscript: 'Write a page about owls.', activeTranscript: [] });
  calls[0].push({ type: 'transcript.done', role: 'assistant', text: 'On it.' });
  await delay(5);
  assert.deepEqual(heard.map((n) => n.method), ['thread/realtime/transcript/done', 'thread/realtime/itemAdded', 'turn/started', 'thread/realtime/transcript/done']);
  assert(heard.every((n) => n.params.threadId === thread.id));
  assert.deepEqual(heard[1].params.item, { type: 'handoff_request', handoff_id: 'h1', item_id: 'i1', input_transcript: 'Write a page about owls.', active_transcript: [] });
  assert.equal(typeof heard[2].params.turn.id, 'string');
  assert.deepEqual(await server.request('turn/interrupt', { threadId: thread.id, turnId: heard[2].params.turn.id }), {});
  // The service ending the call is told; a stop of ours is not.
  heard.length = 0;
  calls[0].push(null);
  await delay(5);
  assert.deepEqual(heard, [{ method: 'thread/realtime/closed', params: { threadId: thread.id, reason: 'transport_closed' } }]);
  await assert.rejects(server.request('thread/realtime/appendSpeech', { threadId: thread.id, text: 'x' }), /no call/);
  await server.request('thread/realtime/start', { threadId: thread.id, prompt: '', transport: { type: 'webrtc', sdp: 'v=0 offer' } });
  assert.equal(seen.opened[1].instructions, '', 'an empty prompt is kept, not replaced by Codex\'s own');
  assert.equal('userFirstName' in seen.opened[1], false);
  heard.length = 0;
  await server.request('thread/realtime/stop', { threadId: thread.id });
  await delay(5);
  assert.deepEqual([heard, seen.stops], [[], 1]);
  await server.close();
});

test('a failure of the module is told by its kind, not in the service\'s words', async () => {
  const { addon } = fakeAddon();
  addon.openCall = async () => { throw new Error('creating the call: 401 Unauthorized {"secret":"body"}'); };
  const server = new EmbeddedCodex('/profile', { addon: () => addon });
  await assert.rejects(server.request('thread/realtime/start', { threadId: 't', transport: { type: 'webrtc', sdp: 'v=0' } }),
    (error) => /Sign in again/.test(error.message) && !/secret/.test(error.message));
});

function backend(t, { route = { provider: 'claude', model: 'sonnet' }, settings = { codexEmbedded: true }, canEmbed = () => true, extra = {} } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-voice-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  if (settings) fs.writeFileSync(path.join(userData, 'voice-settings.json'), JSON.stringify(settings));
  const fake = fakeAddon();
  const servers = [], handlers = {}, events = [], thought = [], saved = [];
  const made = createCodexBackend({
    userData, followDelayMs: 0,
    bind: (name, fn) => { handlers[name] = fn; },
    notify: (event) => events.push(event),
    embedded: (profile) => { const server = new EmbeddedCodex(profile, { addon: () => fake.addon }); servers.push(server); return server; },
    canEmbed,
    assistantRoute: () => route,
    think: async (turn) => { thought.push(turn); return { text: 'The page is written.', runId: 'run-1' }; },
    memory: { record() {}, seed: () => [], briefing: () => null, helperThread: () => ({ threadId: 'codex-thread', fingerprint: 'x', created: 1, lastActive: 1 }),
      saveHelperThread: (record) => saved.push(record), protected: () => false },
    ...extra,
  });
  t.after(() => made.close());
  return { made, servers, handlers, events, thought, saved, ...fake };
}

test('a call made by the module has the Models route think, whatever provider it names, and leaves a kept Codex thread alone', async (t) => {
  const { made, handlers, events, thought, saved, seen, calls } = backend(t, { route: { provider: 'codex', model: 'gpt-5' } });
  assert.equal(await handlers.account(), true);
  assert.equal((await handlers['settings:read']()).codexEmbeddedAvailable, true);
  await handlers.start('v=0\r\noffer', 'call-1');
  assert.deepEqual(events.find((e) => e.kind === 'answer'), { kind: 'answer', sdp: 'v=0 answer' });
  assert(events.some((e) => e.kind === 'mark' && /^No helper thread · Adam makes the call itself/.test(e.label)));
  assert.equal(seen.opened[0].auth.kind, 'codex');
  calls[0].push({ type: 'delegation.created', handoffId: 'h1', itemId: 'i1', inputTranscript: 'Write a page about owls.', activeTranscript: [] });
  while (!seen.speech.length) await delay(2);
  assert.equal(thought.length, 1);
  assert.match(thought[0].request, /Write a page about owls\./);
  assert.deepEqual(seen.speech, ['The page is written.'], 'what the route answered is given to the voice to say');
  assert.deepEqual(saved, [], 'the helper thread record is not touched');
  await made.stop('user');
  assert.equal(seen.stops >= 1, true);
});

test('the voice of a call made by the module is told what it should already know: the recap, the workspace and the linked files, and no recap with memory off', async (t) => {
  const memory = { record() {}, seed: () => [], briefing: () => ({ recap: 'Earlier calls: owls.', snapshot: 'The workspace now: one page.' }), helperThread: () => null, saveHelperThread() {}, protected: () => false };
  const extra = { memory, contextBriefing: () => 'Linked: notes.md' };
  const remembering = backend(t, { extra });
  await remembering.handlers.start('v=0\r\noffer', 'call-1');
  const told = remembering.seen.opened[0].instructions;
  assert.equal(told.endsWith('\n\nEarlier calls: owls.\n\nThe workspace now: one page.\n\nLinked: notes.md'), true, 'after Adam\'s prompt, the note');
  assert.equal(told.length > 'Earlier calls: owls.\n\nThe workspace now: one page.\n\nLinked: notes.md'.length + 2, true, 'the prompt is still there');
  await remembering.made.stop('user');
  const forgetting = backend(t, { settings: { memory: false }, extra });
  await forgetting.handlers.start('v=0\r\noffer', 'call-1');
  assert.equal(forgetting.seen.opened[0].instructions.endsWith('\n\nLinked: notes.md'), true);
  assert.doesNotMatch(forgetting.seen.opened[0].instructions, /Earlier calls|The workspace now/);
  await forgetting.made.stop('user');
});

test('with nobody to think, a call made by the module has its voice alone, which is told so when it hands something over', async (t) => {
  const { made, handlers, events, thought, seen, calls } = backend(t, { route: { provider: null, model: '', automatic: true, none: true, reason: 'Codex cannot think here (not installed), and neither can Claude' } });
  await handlers.start('v=0\r\noffer', 'call-1');
  assert.equal(seen.opened.length, 1, 'the call starts');
  assert(events.some((e) => e.kind === 'mark' && /^Nothing thinks for this call · Codex cannot think here/.test(e.label)));
  calls[0].push({ type: 'delegation.created', handoffId: 'h1', itemId: 'i1', inputTranscript: 'Write a page.', activeTranscript: [] });
  while (!seen.text.length) await delay(2);
  assert.equal(seen.text[0].role, 'developer');
  assert.match(seen.text[0].text, /Coordination/);
  assert.deepEqual([thought.length, events.some((e) => e.kind === 'work')], [0, false], 'nothing is asked to think, and nothing is shown as working');
  await made.stop('user');
});

test('a provider standing in for the route thinks with its default model, and the log says why', async (t) => {
  const { made, handlers, events, thought, seen, calls } = backend(t, { route: { provider: 'claude', model: '', automatic: true, reason: 'Codex cannot think here (not installed)' } });
  await handlers.start('v=0\r\noffer', 'call-1');
  assert(events.some((e) => e.kind === 'mark' && e.label === 'Thinking on claude default model · Codex cannot think here (not installed)'));
  calls[0].push({ type: 'delegation.created', handoffId: 'h1', itemId: 'i1', inputTranscript: 'Write a page.', activeTranscript: [] });
  while (!seen.speech.length) await delay(2);
  assert.equal(thought.length, 1);
  await made.stop('user');
});

test('the module carries the voice connection wherever it is there, and the Codex program where it is not: it is not a setting', async (t) => {
  const spawned = [];
  const program = () => { const server = new EmbeddedCodex('/program', { addon: () => fakeAddon().addon }); spawned.push(server); return server; };
  const missing = backend(t, { settings: {}, canEmbed: () => false, extra: { connect: program } });
  assert.equal(await missing.handlers.account(), true);
  assert.deepEqual([missing.servers.length, spawned.length], [0, 1], 'the module is not there: the Codex program answers');
  assert.equal((await missing.handlers['settings:read']()).codexEmbeddedAvailable, false);
  // A stored choice from an earlier version changes nothing.
  const on = backend(t, { settings: { codexEmbedded: false }, extra: { connect: program } });
  assert.equal(await on.handlers.account(), true);
  assert.deepEqual([on.servers.length, spawned.length], [1, 1], 'the module answers');
  assert.equal((await on.handlers['settings:read']()).codexEmbeddedAvailable, true);
  await on.handlers['settings:save']({ codexEmbedded: false });
  assert.equal(on.servers[0].closed, false);
  assert.equal((await on.handlers['settings:read']()).saved.codexEmbedded, undefined, 'not kept as a setting');
});
