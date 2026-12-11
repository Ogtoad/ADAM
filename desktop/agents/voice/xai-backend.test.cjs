const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createXaiBackend } = require('./xai-backend.cjs');
const { XAI, xaiPreferences } = require('./xai-settings.cjs');
const { createVoiceBackend } = require('./session.cjs');
const { preferences } = require('./settings.cjs');

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
// A socket that stands in for xAI's: what is sent is kept, and the test says what arrives.
class FakeSocket extends EventTarget {
  readyState = 0;
  sent = [];
  send(text) { this.sent.push(JSON.parse(text)); }
  close(code) { if (this.readyState === 3) return; this.readyState = 3; this.closedWith = code; }
  open() { this.readyState = 1; this.dispatchEvent(new Event('open')); }
  receive(event) { this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(event) })); }
  drop(reason = '') { this.readyState = 3; this.dispatchEvent(Object.assign(new Event('close'), { code: 1006, reason })); }
}
function xai(t, { settings = {}, key = 'made-up-key', open = true, extra = {} } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-xai-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  fs.writeFileSync(path.join(userData, 'voice-settings.json'), JSON.stringify(settings));
  const handlers = {}, events = [], sockets = [], called = [], recorded = [], views = [];
  let relay = null;
  const backend = createXaiBackend({
    userData, bind: (name, fn) => { handlers[name] = fn; }, notify: (event) => events.push(event),
    key: () => key, keySource: () => (key ? 'wallet' : null),
    connect: (url, headers) => {
      const socket = Object.assign(new FakeSocket(), { url, headers });
      sockets.push(socket);
      if (open) queueMicrotask(() => socket.open());
      return socket;
    },
    workspaceTools: [{ name: 'write_canvas', description: 'Write', inputSchema: { type: 'object', properties: { markdown: { type: 'string' } } } }, { name: 'read_page', description: 'Read' }],
    callWorkspaceTool: async (name, args) => { called.push({ name, args }); if (args.fail) throw Error('No such page'); if (args.wait) await args.wait; return { ok: true }; },
    memory: { record: (turn) => recorded.push(turn), briefing: async () => ({ recap: 'Earlier: the user is Ada.', snapshot: 'One page.' }) },
    contextBriefing: () => 'Linked: notes.md',
    onUserTurn: () => views.push(1),
    attachVoice: (value) => { relay = value; },
    ...extra,
  });
  const marks = () => events.filter((event) => event.kind === 'mark').map((event) => event.label);
  return { backend, handlers, events, sockets, called, recorded, views, marks, relay: () => relay };
}

test('Adam opens the socket on the agent with the key as a bearer header, and writes the session once the service says it is there', async (t) => {
  const { handlers, events, sockets, marks } = xai(t, { settings: { greetingEnabled: true, prompt: 'Use my saved speaking style.', xaiVoice: 'eve' } });
  assert.equal(await handlers.account(), true);
  await handlers.start('v=0\r\ns=adam-xai', 'call-1');
  const [socket] = sockets;
  assert.equal(socket.url, 'wss://api.x.ai/v1/realtime?agent_id=' + XAI.defaultAgent);
  assert.deepEqual(socket.headers, { Authorization: 'Bearer made-up-key' });
  assert.deepEqual(socket.sent, [], 'nothing is sent before the service has spoken');
  assert.deepEqual(events.find((event) => event.kind === 'session'), { kind: 'session', adapter: 'xai', manualTurns: false, callKey: 'call-1' });
  assert.deepEqual(events.find((event) => event.kind === 'answer'), { kind: 'answer', sdp: '' });
  socket.receive({ type: 'conversation.created', conversation: { id: 'c1' } });
  socket.receive({ type: 'session.created' });
  assert.equal(socket.sent.length, 2, 'configured once, whichever of the two arrives first');
  const [audio, agent] = socket.sent.map((event) => event.session);
  assert.deepEqual(audio, { voice: 'eve', turn_detection: { type: 'server_vad' },
    audio: { input: { format: { type: 'audio/pcm', rate: 24000 } }, output: { format: { type: 'audio/pcm', rate: 24000 } } } });
  assert.deepEqual(agent.tools.map((tool) => [tool.type, tool.name]), [['function', 'write_canvas'], ['function', 'read_page']]);
  assert.deepEqual(agent.tools[1].parameters, { type: 'object', properties: {} });
  assert.match(agent.instructions, /^Use my saved speaking style\./);
  assert.match(agent.instructions, /Earlier: the user is Ada\.[\s\S]*One page\.[\s\S]*Linked: notes\.md/);
  // The session being up is when a greeting is asked for, once.
  socket.receive({ type: 'session.updated' });
  socket.receive({ type: 'session.updated' });
  assert.deepEqual(socket.sent.slice(2), [{ type: 'response.create', response: { instructions: 'Greet the user briefly.' } }]);
  assert.match(marks().join('\n'), /Session opened by Adam · xAI agent_jSN36WGqkPQNlhAb · with 2 tools\nVoice ready/);
  assert.equal(JSON.stringify(events).includes('made-up-key'), false, 'the key never reaches the page');
  await assert.rejects(handlers.start('v=0', 'call-2'), /overlapping/);
});

test('the agent, the voice and how a turn ends follow the settings', async (t) => {
  const { handlers, sockets, events } = xai(t, { settings: { xaiAgentId: 'agent_other1234', turnDetection: 'none' } });
  await handlers.start('v=0', 'call-1');
  assert.equal(sockets[0].url, 'wss://api.x.ai/v1/realtime?agent_id=agent_other1234');
  assert.equal(events.find((event) => event.kind === 'session').manualTurns, true);
  sockets[0].receive({ type: 'session.created' });
  assert.equal(sockets[0].sent[0].session.turn_detection, null);
  assert.equal('voice' in sockets[0].sent[0].session, false, 'no voice chosen leaves the agent’s own');
  // The talk key: the page says where a turn ends; only those events pass, and nothing else of its making.
  for (const type of ['input_audio_buffer.commit', 'response.create', 'response.cancel', 'input_audio_buffer.clear', 'session.update', 'output_audio_buffer.clear'])
    handlers['turn:observe']('call-1', { kind: 'client', type, session: { instructions: 'x' } });
  assert.deepEqual(sockets[0].sent.slice(2), [{ type: 'input_audio_buffer.commit' }, { type: 'response.create' }, { type: 'response.cancel' }, { type: 'input_audio_buffer.clear' }]);
});

test('the microphone goes in as base64 PCM once the session is configured, and what is said comes out as PCM for the page', async (t) => {
  const { handlers, sockets, events } = xai(t);
  await handlers.start('v=0', 'call-1');
  const [socket] = sockets;
  const pcm = new Int16Array([1, -2, 3]);
  handlers['turn:observe']('call-1', { kind: 'pcm', data: pcm.buffer });
  assert.deepEqual(socket.sent, [], 'not before the format is set');
  socket.receive({ type: 'session.created' });
  handlers['turn:observe']('call-1', { kind: 'pcm', data: pcm.buffer });
  handlers['turn:observe']('call-1', { kind: 'pcm', data: new Uint8Array(pcm.buffer) });
  handlers['turn:observe']('other', { kind: 'pcm', data: pcm.buffer });
  handlers['turn:observe']('call-1', { kind: 'pcm', data: new ArrayBuffer(0) });
  const appended = socket.sent.filter((event) => event.type === 'input_audio_buffer.append');
  assert.deepEqual(appended, Array(2).fill({ type: 'input_audio_buffer.append', audio: Buffer.from(pcm.buffer).toString('base64') }));
  socket.receive({ type: 'response.output_audio.delta', delta: 'AAEC' });
  assert.deepEqual(events.at(-1), { kind: 'pcm', audio: 'AAEC', rate: 24000, callKey: 'call-1' });
});

test('transcripts reach the log and the memory, and the user speaking stops what is being played', async (t) => {
  const { handlers, sockets, events, recorded, views, marks } = xai(t, { settings: { showTranscripts: true } });
  await handlers.start('v=0', 'call-1');
  const [socket] = sockets;
  socket.receive({ type: 'session.created' });
  socket.receive({ type: 'input_audio_buffer.speech_started' });
  assert.deepEqual(events.slice(-2), [{ kind: 'hush', callKey: 'call-1' }, { kind: 'stage', stage: 'speech-started', callKey: 'call-1' }]);
  socket.receive({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Write the plan.' });
  assert.equal(views.length, 1, 'the view is captured once for the turn, when speech starts');
  socket.receive({ type: 'response.created' });
  socket.receive({ type: 'response.output_audio_transcript.delta', delta: 'On ' });
  socket.receive({ type: 'response.output_audio_transcript.delta', delta: 'it.' });
  socket.receive({ type: 'response.output_audio_transcript.done', transcript: 'On it.' });
  socket.receive({ type: 'response.done', response: { output: [] } });
  // A response that was cut off has no .done for its words: what was heard of it is kept.
  socket.receive({ type: 'response.created' });
  socket.receive({ type: 'response.output_audio_transcript.delta', delta: 'The plan is' });
  socket.receive({ type: 'response.done', response: { status: 'cancelled' } });
  assert.deepEqual(recorded, [{ call: 'call-1', role: 'user', text: 'Write the plan.' }, { call: 'call-1', role: 'assistant', text: 'On it.' }, { call: 'call-1', role: 'assistant', text: 'The plan is' }]);
  assert.deepEqual(marks().slice(-3), ['User transcript final · Write the plan.', 'Assistant transcript final · On it.', 'Assistant transcript final · The plan is']);
});

test('a function call runs the workspace tool once and its result goes back with one response for calls made together', async (t) => {
  const { handlers, sockets, called, recorded, marks, events } = xai(t);
  await handlers.start('v=0', 'call-1');
  const [socket] = sockets;
  socket.receive({ type: 'session.created' });
  const sentAfter = socket.sent.length;
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  socket.receive({ type: 'response.function_call_arguments.done', call_id: 'a', name: 'write_canvas', arguments: '{"markdown":"# Plan"}' });
  socket.receive({ type: 'response.function_call_arguments.done', call_id: 'b', name: 'read_page', arguments: '' });
  // The same calls again in the response's summary are not run twice.
  socket.receive({ type: 'response.done', response: { output: [{ type: 'function_call', call_id: 'a', name: 'write_canvas', arguments: '{}' }] } });
  await tick();
  assert.deepEqual(called, [{ name: 'write_canvas', args: { markdown: '# Plan' } }, { name: 'read_page', args: {} }]);
  assert.deepEqual(socket.sent.slice(sentAfter), [
    { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: 'a', output: '{"ok":true}' } },
    { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: 'b', output: '{"ok":true}' } },
    { type: 'response.create' },
  ]);
  assert.deepEqual(recorded, [{ call: 'call-1', role: 'action', text: 'write_canvas {"markdown":"# Plan"}' }], 'a read is not something done');
  assert.deepEqual(events.filter((event) => event.kind === 'work').map((event) => event.working).slice(-1), [false]);
  // Failures are told to the model, not thrown: a tool that fails, one that is not offered, arguments that are not JSON.
  const before = socket.sent.length;
  socket.receive({ type: 'response.function_call_arguments.done', call_id: 'c', name: 'write_canvas', arguments: '{"fail":true}' });
  await tick();
  socket.receive({ type: 'response.function_call_arguments.done', call_id: 'd', name: 'delete_everything', arguments: '{}' });
  await tick();
  socket.receive({ type: 'response.function_call_arguments.done', call_id: 'e', name: 'write_canvas', arguments: '{not json' });
  await tick();
  assert.deepEqual(socket.sent.slice(before).filter((event) => event.item).map((event) => event.item.output),
    ['Failed: No such page', 'Unknown tool delete_everything; nothing was done.', 'The arguments were not valid JSON; nothing was done.']);
  assert.equal(called.length, 3);
  assert.match(marks().join('\n'), /Tool · write_canvas[\s\S]*Tool failed · write_canvas · No such page/);
  release();
});

test('what the rest of Adam says or notes goes to the session, and errors show unless they are of no consequence', async (t) => {
  const { handlers, sockets, relay, marks } = xai(t);
  await handlers.start('v=0', 'call-1');
  const [socket] = sockets;
  socket.receive({ type: 'session.created' });
  const before = socket.sent.length;
  await relay().say('The research is done.');
  await relay().note('The user turned to page 3');
  assert.match(socket.sent[before].response.instructions, /^Tell the user this now[\s\S]*The research is done\.$/);
  assert.equal(socket.sent[before + 1].item.role, 'user');
  assert.match(socket.sent[before + 1].item.content[0].text, /^Note from Adam[\s\S]*page 3$/);
  assert.equal(socket.sent.length, before + 2, 'a note asks for no answer');
  socket.receive({ type: 'error', error: { message: 'Cancellation failed: no active response found' } });
  socket.receive({ type: 'error', error: { message: 'Unknown parameter: session.tools' } });
  assert.deepEqual(marks().filter((label) => /Session error/.test(label)), ['Session error · Unknown parameter: session.tools']);
});

test('without a key no socket is opened, and a refusal, a silence and a lost connection each say what happened', async (t) => {
  const none = xai(t, { key: '' });
  assert.equal(await none.handlers.account(), false);
  await assert.rejects(none.handlers.start('v=0', 'call-1'), /XAI_API_KEY/);
  await assert.rejects(none.handlers.login(), /XAI_API_KEY/);
  assert.equal(none.sockets.length, 0);
  assert.deepEqual((await none.handlers['settings:extra']()).xai.keyFrom, null);

  const refused = xai(t, { open: false, extra: { openTimeout: 10 } });
  const starting = refused.handlers.start('v=0', 'call-1');
  await tick();
  refused.sockets[0].dispatchEvent(new Event('error'));
  await assert.rejects(starting, /refused the connection/);
  await refused.handlers.start('v=0', 'call-2').catch(() => {});   // not overlapping: the failed call is gone

  const silent = xai(t, { open: false, extra: { openTimeout: 10 } });
  await assert.rejects(silent.handlers.start('v=0', 'call-1'), /did not answer/);
  assert.equal(silent.sockets[0].closedWith, 1000);

  const lost = xai(t);
  await lost.handlers.start('v=0', 'call-1');
  assert.notEqual(lost.relay(), null);
  lost.sockets[0].drop('session expired');
  assert.deepEqual(lost.events.at(-1), { kind: 'ended', label: 'xAI ended the call: session expired', callKey: 'call-1' });
  assert.equal(lost.relay(), null);
  lost.sockets[0].receive({ type: 'response.output_audio.delta', delta: 'AAEC' });
  assert.equal(lost.events.at(-1).kind, 'ended', 'nothing of an ended call reaches the page');
  await lost.handlers.start('v=0', 'call-2');
  await lost.backend.stop();
  assert.equal(lost.sockets[1].closedWith, 1000);
});

test('the settings name xAI as a session of its own and keep only what differs from the default', async () => {
  assert.deepEqual(xaiPreferences({ session: 'xai', xaiAgentId: XAI.defaultAgent, xaiVoice: '' }), { session: 'xai' });
  assert.deepEqual(preferences({ session: 'xai', xaiAgentId: ' agent_mine12345 ', xaiVoice: 'rex' }, []), { includeStartupContext: false, session: 'xai', xaiAgentId: 'agent_mine12345', xaiVoice: 'rex' });
  assert.throws(() => preferences({ xaiAgentId: 'not an agent' }, []), /agent id/);
  assert.throws(() => preferences({ xaiVoice: 'marin' }, []), /xAI voice/);
  assert.equal('xaiKey' in preferences({ session: 'xai', xaiKey: 'made-up-key' }, []), false, 'a key is never a stored setting');
  // Behind the choice of session: xAI answers when it is chosen, and Settings is told what it offers.
  const handlers = {};
  const made = (id) => (bind) => {
    bind('settings:read', async () => ({ saved: {} }));
    bind('account', async () => id);
    if (id === 'xai') bind('settings:extra', async () => ({ xai: { keyFrom: 'environment' } }));
    return { stop: async () => {}, close: async () => {} };
  };
  let chosen = 'xai';
  createVoiceBackend({ bind: (name, fn) => { handlers[name] = fn; }, adapters: { codex: made('codex'), xai: made('xai') }, readSession: () => chosen });
  const read = await handlers['settings:read']();
  assert.equal(read.session, 'xai');
  assert.deepEqual(read.xai, { keyFrom: 'environment' });
  assert.deepEqual(read.sessions.map((item) => item.id), ['codex', 'xai']);
  assert.equal(await handlers.account(), 'xai');
  chosen = 'codex';
  assert.equal(await handlers.account(), 'codex');
});

test('this runtime’s WebSocket sends the key as a header of the opening request, as the backend relies on', async (t) => {
  const seen = [];
  const server = http.createServer();
  server.on('upgrade', (request, socket) => { seen.push({ url: request.url, authorization: request.headers.authorization }); socket.destroy(); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-xai-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  const handlers = {};
  // The backend's own way of opening a socket, pointed at this machine.
  const real = globalThis.WebSocket;
  globalThis.WebSocket = class extends real { constructor(url, options) { super(url.replace(XAI.url, 'ws://127.0.0.1:' + server.address().port + '/v1/realtime'), options); } };
  t.after(() => { globalThis.WebSocket = real; });
  createXaiBackend({ userData, bind: (name, fn) => { handlers[name] = fn; }, notify: () => {}, key: () => 'made-up-key' });
  await assert.rejects(handlers.start('v=0', 'call-1'), /refused the connection|closed the connection/);
  assert.deepEqual(seen, [{ url: '/v1/realtime?agent_id=' + XAI.defaultAgent, authorization: 'Bearer made-up-key' }]);
});
