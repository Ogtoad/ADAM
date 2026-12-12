const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createVoiceBackend } = require('./session.cjs');
const { preferences, REALTIME } = require('./settings.cjs');

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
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

test('a session with no adapter of its own is carried by the one coordination: it is offered, chosen, and its calls go to the store\'s adapter', async () => {
  const seen = [], bound = {};
  let session = 'xai';
  const adapter = (id) => (bind) => {
    for (const name of ['settings:read', 'settings:save', 'account', 'login', 'stop', 'turn:observe']) bind(name, async () => (name === 'settings:read' ? {} : name === 'account' ? true : undefined));
    bind('start', async (sdp, key) => { seen.push([id, 'start', key]); });
    return { stop: async () => {}, close: async () => {} };
  };
  const backend = createVoiceBackend({ bind: (name, fn) => { bound[name] = fn; }, adapters: { codex: adapter('codex'), pipeline: adapter('pipeline') }, readSession: () => session, carried: ['realtime', 'xai'] });
  const read = await bound['settings:read']();
  assert.equal(read.session, 'xai', 'the page still learns which service the call is on');
  assert.deepEqual(read.sessions.map((item) => item.id), ['codex', 'realtime', 'pipeline', 'xai']);
  await bound.start('v=0', 'k1');
  session = 'pipeline';
  await bound.start('v=0', 'k2');
  session = 'unknown';
  assert.equal((await bound['settings:read']()).session, 'codex');
  assert.deepEqual(seen, [['codex', 'start', 'k1'], ['pipeline', 'start', 'k2']]);
  await backend.close();
});

test('the session settings are stored only where they differ from the default, and checked', () => {
  assert.deepEqual(preferences({ session: 'codex', turnDetection: 'server' }, []), {});
  assert.deepEqual(preferences({ session: 'realtime', turnDetection: 'none', realtimeVoice: 'cedar', realtimeModel: ' gpt-realtime-2.1-mini ', transcriptionModel: 'whisper-1' }, []),
    { session: 'realtime', turnDetection: 'none', realtimeVoice: 'cedar', realtimeModel: 'gpt-realtime-2.1-mini', transcriptionModel: 'whisper-1' });
  assert.throws(() => preferences({ session: 'phone' }, []), /Unknown session/);
  assert.throws(() => preferences({ realtimeVoice: 'nobody' }, []), /Select a voice/);
  assert.throws(() => preferences({ realtimeModel: 'two words' }, []), /not a model id/);
});

test('a settings file with keys nothing reads any more loads, and they are gone with the next save; the thread\'s effort is kept', async (t) => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-voice-old-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  const file = path.join(userData, 'voice-settings.json');
  const old = { includeStartupContext: true, thinking: 'somebody', realtimeStartInstructions: 'A role.', realtimeEndInstructions: 'Bye.', codexResponseHandoffMode: 'no such mode',
    backendReasoningStatus: true, flushTranscriptTailOnSessionEnd: true, backendEffort: 'high', baseInstructions: 'Base.', developerInstructions: 'Dev.' };
  fs.writeFileSync(file, JSON.stringify({ ...old, memory: false, prompt: 'Speak plainly.' }));
  const handlers = {};
  const made = require('./codex-backend.cjs').createCodexBackend({ userData, bind: (name, fn) => { handlers[name] = fn; }, notify() {}, canEmbed: () => false });
  t.after(() => made.close());
  const { saved } = await handlers['settings:read']();
  assert.equal(saved.prompt, 'Speak plainly.');
  await handlers['settings:save'](saved);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { prompt: 'Speak plainly.', memory: false, backendEffort: 'high' });
  assert.deepEqual(preferences(old, []), { backendEffort: 'high' });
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
  assert.match(thought[0].record[0], /This is a voice call[\s\S]*"Note from Adam:" is not something they said[\s\S]*Acting on it is your job[\s\S]*Earlier: the user is Ada\./);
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
  await assert.rejects(none.handlers.start('v=0\r\ns=adam-pipeline', 'call-1'), /add the endpoint’s API key under Settings, Wallet, or name a speech server/);
});
