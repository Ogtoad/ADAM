const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRealtimeBackend, ASK } = require('./realtime-backend.cjs');
const { createVoiceBackend } = require('./session.cjs');
const { preferences, REALTIME } = require('./settings.cjs');

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
function realtime(t, { settings = {}, key = 'sk-test', extra = {} } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-realtime-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  fs.writeFileSync(path.join(userData, 'voice-settings.json'), JSON.stringify(settings));
  const handlers = {}, events = [], requests = [], called = [], recorded = [];
  let relay = null;
  const backend = createRealtimeBackend({
    userData, bind: (name, fn) => { handlers[name] = fn; }, notify: (event) => events.push(event),
    access: () => ({ baseUrl: 'https://api.example/v1', apiKey: key }),
    fetch: async (url, init) => {
      requests.push({ url, init });
      if (url.endsWith('/hangup')) return { ok: true, status: 200, text: async () => '' };
      if (extra.refuse) return { ok: false, status: 401, text: async () => JSON.stringify({ error: { message: 'Incorrect API key' } }), headers: new Headers() };
      return { ok: true, status: 201, text: async () => 'v=0\r\nanswer', headers: new Headers({ location: '/v1/realtime/calls/rtc_42' }) };
    },
    workspaceTools: [{ name: 'write_canvas', description: 'Write', inputSchema: { type: 'object', properties: { markdown: { type: 'string' } } } }, { name: 'workspace_layout', description: 'Look' }],
    callWorkspaceTool: async (name, args) => { called.push({ name, args }); if (args.fail) throw Error('No such page'); return { ok: true }; },
    think: async ({ request, record }) => { called.push({ think: request, record }); return 'The plan is on the page.'; },
    memory: { record: (turn) => recorded.push(turn), briefing: async () => ({ recap: 'Earlier: the user is Ada.', snapshot: 'One page.' }) },
    contextBriefing: () => 'Linked: notes.md',
    attachVoice: (value) => { relay = value; },
  });
  const sent = () => events.filter((event) => event.kind === 'send').flatMap((event) => event.events);
  return { backend, handlers, events, requests, called, recorded, sent, relay: () => relay };
}

test('Adam opens the session itself: the offer goes to the endpoint with the session it wrote, and the key stays in the host', async (t) => {
  const { handlers, events, requests } = realtime(t, { settings: { realtimeVoice: 'cedar', turnDetection: 'semantic', greetingEnabled: true, prompt: 'Use my saved speaking style.' } });
  assert.equal(await handlers.account(), true);
  await handlers.start('v=0\r\noffer', 'call-1');
  const [{ url, init }] = requests;
  assert.equal(url, 'https://api.example/v1/realtime/calls');
  assert.equal(init.headers.authorization, 'Bearer sk-test');
  assert.equal(init.body.get('sdp'), 'v=0\r\noffer');
  const session = JSON.parse(init.body.get('session'));
  assert.equal(session.type, 'realtime');
  assert.equal(session.model, REALTIME.defaultModel);
  assert.equal(session.audio.output.voice, 'cedar');
  assert.deepEqual(session.audio.input.turn_detection, { type: 'semantic_vad', create_response: true, interrupt_response: true });
  assert.deepEqual(session.tools.map((tool) => [tool.type, tool.name]), [['function', 'write_canvas'], ['function', 'workspace_layout']]);
  assert.deepEqual(session.tools[1].parameters, { type: 'object', properties: {} }, 'a tool without a schema takes no arguments');
  assert.match(session.instructions, /^Use my saved speaking style\.\n\nUse dispatch_work/, 'the override precedes the references to the offered tools');
  assert.match(session.instructions, /Earlier: the user is Ada\.[\s\S]*One page\.[\s\S]*Linked: notes\.md/, 'what it should already know comes after its role');
  assert.deepEqual(events.find((event) => event.kind === 'answer'), { kind: 'answer', sdp: 'v=0\r\nanswer' });
  assert.deepEqual(events.find((event) => event.kind === 'session'), { kind: 'session', adapter: 'realtime', manualTurns: false, callKey: 'call-1' });
  assert.equal(JSON.stringify(events).includes('sk-test'), false, 'the key never reaches the page');
  await assert.rejects(handlers.start('v=0\r\noffer', 'call-2'), /overlapping/);
  // The session being up is when a greeting is asked for.
  handlers['turn:observe']('call-1', { kind: 'ready', at: 10 });
  assert.equal(events.filter((event) => event.kind === 'send').at(-1).events[0].response.instructions, 'Greet the user briefly.');
});

test('the speaking model calls the workspace tools itself: each call is answered once, with the result or the reason', async (t) => {
  const { handlers, called, recorded, sent, relay } = realtime(t);
  await handlers.start('v=0\r\noffer', 'call-1');
  handlers['turn:observe']('call-1', { kind: 'said', role: 'user', text: 'Put the plan on the page.', at: 1 });
  handlers['turn:observe']('call-1', { kind: 'tool-call', callId: 'c1', name: 'write_canvas', arguments: '{"markdown":"# Plan"}', at: 2 });
  handlers['turn:observe']('call-1', { kind: 'tool-call', callId: 'c1', name: 'write_canvas', arguments: '{"markdown":"# Plan"}', at: 3 });
  await tick();
  assert.deepEqual(called, [{ name: 'write_canvas', args: { markdown: '# Plan' } }], 'the same call reported twice runs once');
  assert.deepEqual(sent(), [
    { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: 'c1', output: '{"ok":true}' } }, { type: 'response.create' }]);
  assert.deepEqual(recorded.map((turn) => [turn.role, turn.text]), [['user', 'Put the plan on the page.'], ['action', 'write_canvas {"markdown":"# Plan"}']], 'said and done are remembered');
  handlers['turn:observe']('call-1', { kind: 'tool-call', callId: 'c2', name: 'write_canvas', arguments: '{"fail":true}', at: 4 });
  handlers['turn:observe']('call-1', { kind: 'tool-call', callId: 'c3', name: 'rm_rf', arguments: '{}', at: 5 });
  handlers['turn:observe']('call-1', { kind: 'tool-call', callId: 'c4', name: 'workspace_layout', arguments: '{not json', at: 6 });
  await tick();
  const outputs = sent().filter((event) => event.item?.type === 'function_call_output').map((event) => event.item.output);
  assert.deepEqual(outputs.slice(1).sort(), ['Failed: No such page', 'The arguments were not valid JSON; nothing was done.', 'Unknown tool rm_rf; nothing was done.']);
  // The rest of Adam speaks a result through the call, and tells it things without a reply.
  await relay().say('The build passed.');
  await relay().note('ADAM_PAGE a block was added');
  assert.match(sent().at(-2).response.instructions, /The build passed\./);
  assert.deepEqual(sent().at(-1).item, { type: 'message', role: 'system', content: [{ type: 'input_text', text: 'ADAM_PAGE a block was added' }] });
  // After the call nothing more is sent for it.
  await handlers.stop('user');
  const before = sent().length;
  handlers['turn:observe']('call-1', { kind: 'tool-call', callId: 'c9', name: 'write_canvas', arguments: '{}', at: 9 });
  await tick();
  assert.equal(sent().length, before);
  assert.equal(relay(), null);
});

test('thinking on the Models route: the speaking model has one tool, and what the route answers is what it is given to say', async (t) => {
  const { handlers, called, requests, sent } = realtime(t, { settings: { thinking: 'route', turnDetection: 'none' } });
  await handlers.start('v=0\r\noffer', 'call-1');
  const session = JSON.parse(requests[0].init.body.get('session'));
  assert.deepEqual(session.tools.map((tool) => tool.name), [ASK]);
  assert.equal(session.audio.input.turn_detection, null, 'no detection: the talk key ends a turn');
  handlers['turn:observe']('call-1', { kind: 'tool-call', callId: 'c1', name: ASK, arguments: '{"request":"Write the plan."}', at: 1 });
  await tick();
  assert.equal(called[0].think, 'Write the plan.');
  assert.match(called[0].record.join('\n'), /Earlier: the user is Ada\.[\s\S]*One page\.[\s\S]*Linked: notes.md/);
  assert.equal(sent()[0].item.output, 'The plan is on the page.');
  handlers['turn:observe']('call-1', { kind: 'tool-call', callId: 'c2', name: 'write_canvas', arguments: '{}', at: 2 });
  await tick();
  assert.equal(sent().at(-2).item.output, 'Unknown tool write_canvas; nothing was done.', 'the workspace tools are the route\'s, not the speaker\'s');
});

test('without a key, or refused by the endpoint, the call says why and leaves nothing behind', async (t) => {
  const none = realtime(t, { key: '' });
  assert.equal(await none.handlers.account(), false);
  await assert.rejects(none.handlers.start('v=0\r\noffer', 'call-1'), /Set an API key under Settings, Models/);
  await assert.rejects(none.handlers.login(), /Settings, Models/);
  const refused = realtime(t, { extra: { refuse: true } });
  await assert.rejects(refused.handlers.start('v=0\r\noffer', 'call-1'), /refused the call \(401\): Incorrect API key/);
  await refused.handlers.start('v=0\r\noffer', 'call-2').catch((error) => assert.match(error.message, /refused/));
});

test('the voice backend hands a call to the adapter the settings name, and its events to that one only', async () => {
  const seen = [], bound = {};
  let session = 'codex';
  const adapter = (id) => (bind) => {
    bind('settings:read', async () => ({ saved: { from: id } }));
    bind('settings:save', async (value) => { seen.push([id, 'save', value]); });
    bind('account', async () => id === 'codex');
    bind('login', async () => { seen.push([id, 'login']); });
    bind('start', async (sdp, key) => { seen.push([id, 'start', key]); if (key === 'bad') throw Error('no'); });
    bind('stop', (ended) => { seen.push([id, 'stop', ended]); });
    bind('turn:observe', (key, event) => { seen.push([id, 'observe', event.kind]); });
    return { stop: async () => { seen.push([id, 'stopped']); }, close: async () => { seen.push([id, 'closed']); } };
  };
  const backend = createVoiceBackend({ bind: (name, fn) => { bound[name] = fn; }, adapters: { codex: adapter('codex'), realtime: adapter('realtime') }, readSession: () => session });
  const read = await bound['settings:read']();
  assert.equal(read.session, 'codex');
  assert.deepEqual(read.sessions.map((item) => item.id), ['codex', 'realtime']);
  assert.equal(await bound.account(), true);
  session = 'realtime';
  assert.equal(await bound.account(), false, 'signed in is the chosen adapter\'s to say');
  await bound.start('v=0', 'k1');
  await bound['turn:observe']('k1', { kind: 'said' });
  await bound.stop('user');
  await bound['turn:observe']('k1', { kind: 'said' });
  await assert.rejects(bound.start('v=0', 'bad'), /no/);
  await bound['turn:observe']('bad', { kind: 'said' });
  await bound['settings:save']({ voice: '' });
  assert.deepEqual(seen, [['realtime', 'start', 'k1'], ['realtime', 'observe', 'said'], ['realtime', 'stop', 'user'], ['realtime', 'start', 'bad'], ['codex', 'save', { voice: '' }]]);
  await backend.close();
  assert.deepEqual(seen.slice(-2).map(([, what]) => what), ['closed', 'closed']);
});

test('the session settings are stored only where they differ from the default, and checked', () => {
  assert.deepEqual(preferences({ session: 'codex', thinking: 'speaker', turnDetection: 'server' }, []), { includeStartupContext: false });
  assert.deepEqual(preferences({ session: 'realtime', thinking: 'route', turnDetection: 'none', realtimeVoice: 'cedar', realtimeModel: ' gpt-realtime-2.1-mini ', transcriptionModel: 'whisper-1' }, []),
    { includeStartupContext: false, session: 'realtime', thinking: 'route', turnDetection: 'none', realtimeVoice: 'cedar', realtimeModel: 'gpt-realtime-2.1-mini', transcriptionModel: 'whisper-1' });
  assert.throws(() => preferences({ session: 'phone' }, []), /Unknown session/);
  assert.throws(() => preferences({ realtimeVoice: 'nobody' }, []), /Select a voice/);
  assert.throws(() => preferences({ realtimeModel: 'two words' }, []), /not a model id/);
});

const { createPipelineBackend } = require('./pipeline-backend.cjs');
function pipeline(t, { settings = {}, key = 'sk-test' } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-pipeline-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  fs.writeFileSync(path.join(userData, 'voice-settings.json'), JSON.stringify(settings));
  const handlers = {}, events = [], requests = [], thought = [], recorded = [];
  let relay = null, heard = 'Put the plan on the page.', slow = null;
  createPipelineBackend({
    userData, bind: (name, fn) => { handlers[name] = fn; }, notify: (event) => events.push(event),
    access: () => ({ baseUrl: 'https://api.example/v1', apiKey: key }),
    fetch: async (url, init) => {
      requests.push({ url, init });
      if (url.endsWith('/audio/transcriptions')) return { ok: true, status: 200, text: async () => JSON.stringify({ text: heard }) };
      if (url.endsWith('/audio/speech')) return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('mp3:' + JSON.parse(init.body).input).buffer };
      return { ok: false, status: 404, text: async () => 'nope' };
    },
    think: async (asked) => { thought.push(asked); if (slow) await slow; return { text: 'It is on the page.', runId: 'run-' + thought.length }; },
    memory: { record: (turn) => recorded.push(turn), briefing: async () => ({ recap: 'Earlier: the user is Ada.' }) },
    attachVoice: (value) => { relay = value; },
  });
  const played = () => events.filter((event) => event.kind === 'play').map((event) => Buffer.from(event.audio, 'base64').toString());
  return { handlers, events, requests, thought, recorded, played, relay: () => relay, hear: (text) => { heard = text; }, hold: (promise) => { slow = promise; } };
}
const audio = () => new Uint8Array(4000).fill(7).buffer;

test('separate hearing and speaking: a recorded turn is transcribed, thought about on the route and answered aloud, each turn continuing the last', async (t) => {
  const { handlers, events, requests, thought, recorded, played, relay, hear } = pipeline(t, { settings: { hearingModel: 'whisper-1', speakingVoice: 'nova' } });
  await handlers.start('v=0\r\ns=adam-pipeline', 'call-1');
  assert.deepEqual(events.find((event) => event.kind === 'session'), { kind: 'session', adapter: 'pipeline', manualTurns: true, detect: true, callKey: 'call-1' });
  handlers['turn:observe']('call-1', { kind: 'audio', data: audio(), mime: 'audio/webm', at: 1 });
  await tick(); await tick();
  const heardBy = requests.find((request) => request.url.endsWith('/audio/transcriptions'));
  assert.equal(heardBy.init.body.get('model'), 'whisper-1');
  assert.equal(heardBy.init.headers.authorization, 'Bearer sk-test');
  assert.match(thought[0].record[0], /This is a voice call[\s\S]*Earlier: the user is Ada\./);
  assert.equal(thought[0].request, 'Put the plan on the page.');
  assert.equal(thought[0].continues, undefined);
  assert.equal(JSON.parse(requests.find((request) => request.url.endsWith('/audio/speech')).init.body).voice, 'nova');
  assert.deepEqual(played(), ['mp3:It is on the page.']);
  assert.deepEqual(recorded.map((turn) => [turn.role, turn.text]), [['user', 'Put the plan on the page.'], ['assistant', 'It is on the page.']]);
  // What Adam was told to pass on goes with the next turn, which continues the run before.
  await relay().note('ADAM_PAGE a block was added');
  hear('And now?');
  handlers['turn:observe']('call-1', { kind: 'audio', data: audio(), mime: 'audio/webm', at: 2 });
  await tick(); await tick();
  assert.equal(thought[1].request, 'Note from Adam: ADAM_PAGE a block was added\n\nAnd now?');
  assert.equal(thought[1].continues, 'run-1');
  // A result that lands is spoken through the same voice.
  await relay().say('The build passed.');
  assert.equal(played().at(-1), 'mp3:The build passed.');
});

test('separate hearing and speaking: opening the microphone cuts off what was under way, and silence is not a turn', async (t) => {
  let release;
  const { handlers, events, thought, played, hear, hold } = pipeline(t);
  await handlers.start('v=0\r\ns=adam-pipeline', 'call-1');
  hold(new Promise((resolve) => { release = resolve; }));
  handlers['turn:observe']('call-1', { kind: 'audio', data: audio(), mime: 'audio/webm', at: 1 });
  await tick();
  handlers['turn:observe']('call-1', { kind: 'interrupt', at: 2 });
  assert.equal(events.some((event) => event.kind === 'hush'), true);
  assert.equal(thought[0].signal.aborted, true, 'the thinking is told to stop');
  release();
  await tick();
  assert.deepEqual(played(), [], 'an answer to a turn that was cut off is not spoken');
  hold(null);
  hear('');
  handlers['turn:observe']('call-1', { kind: 'audio', data: audio(), mime: 'audio/webm', at: 3 });
  await tick();
  assert.equal(thought.length, 1, 'nothing heard, nothing asked');
  await handlers.stop('user');
});

test('separate hearing and speaking: a speech server of its own is used without the Models key; none at all says what to set', async (t) => {
  const local = pipeline(t, { settings: { speechBaseUrl: 'http://localhost:8000/v1' } });
  assert.equal(await local.handlers.account(), true);
  await local.handlers.start('v=0\r\ns=adam-pipeline', 'call-1');
  local.handlers['turn:observe']('call-1', { kind: 'audio', data: audio(), mime: 'audio/webm', at: 1 });
  await tick(); await tick();
  assert.equal(local.requests[0].url, 'http://localhost:8000/v1/audio/transcriptions');
  assert.equal(local.requests[0].init.headers.authorization, undefined, 'the key goes only to the endpoint it belongs to');
  const none = pipeline(t, { key: '' });
  assert.equal(await none.handlers.account(), false);
  await assert.rejects(none.handlers.start('v=0\r\ns=adam-pipeline', 'call-1'), /set an API key under Settings, Models, or name a speech server/);
});
