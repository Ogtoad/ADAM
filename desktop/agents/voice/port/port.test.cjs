const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { PROVIDERS, describe, addressOf, targetOf } = require('./providers.cjs');
const { createAuth } = require('./auth.cjs');
const { openVoice } = require('./connection.cjs');
const { PortServer, HANDOVER } = require('./port-server.cjs');
const { createCodexBackend } = require('../codex-backend.cjs');

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
class FakeSocket extends EventTarget {
  readyState = 0;
  sent = [];
  send(text) { this.sent.push(JSON.parse(text)); }
  close(code) { if (this.readyState === 3) return; this.readyState = 3; this.closedWith = code; }
  open() { this.readyState = 1; this.dispatchEvent(new Event('open')); }
  receive(event) { this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(event) })); }
}
// A socket opener that keeps what it was asked for, and opens at once.
function sockets() {
  const made = [];
  const connect = (url, headers, protocols) => { const socket = Object.assign(new FakeSocket(), { url, headers, protocols }); made.push(socket); queueMicrotask(() => socket.open()); return socket; };
  return { made, connect };
}
// A service that is nobody's in particular: described by values alone.
const other = describe({ id: 'other-voice', name: 'Other', transport: 'websocket', endpoint: { url: 'wss://voice.example/v1/realtime' }, target: { param: 'model', setting: 'otherModel', fallback: 'speak-1' },
  auth: { kind: 'apiKey', env: 'OTHER_VOICE_KEY', header: 'x-api-key', scheme: '' }, audio: { rate: 16000 }, note: { role: 'system', prefix: '' }, can: { semanticTurns: false } });

test('a service is a description: the built-in ones, and one made of values that needs no code', () => {
  assert.deepEqual([PROVIDERS.openai.transport, PROVIDERS.xai.transport, PROVIDERS.codex.transport], ['webrtc', 'websocket', 'native']);
  assert.equal(PROVIDERS.codex.can.tools, false, 'the ChatGPT sign-in call takes no list of tools');
  assert.equal(addressOf(PROVIDERS.xai, { value: targetOf(PROVIDERS.xai, {}) }), 'wss://api.x.ai/v1/realtime?agent_id=agent_jSN36WGqkPQNlhAb');
  assert.equal(targetOf(PROVIDERS.xai, { xaiAgentId: 'not an agent' }), 'agent_jSN36WGqkPQNlhAb', 'a value that does not fit is not sent');
  assert.equal(addressOf(PROVIDERS.openai, { baseUrl: 'https://api.example/v1/' }), 'https://api.example/v1/realtime/calls');
  assert.equal(other.layout, 'flat');
  assert.equal(other.audio.rate, 16000);
  assert.deepEqual(other.auth, { kind: 'apiKey', header: 'x-api-key', scheme: '', env: 'OTHER_VOICE_KEY' });
  assert.equal(other.can.semanticTurns, false);
  assert.equal(other.can.tools, true);
  assert.throws(() => describe({ id: 'x', transport: 'websocket', endpoint: { url: 'ws://voice.example/' }, auth: { kind: 'apiKey', env: 'K' } }), /must be wss/);
  assert.throws(() => describe({ id: 'x', endpoint: { url: 'https://user:pw@voice.example/' }, auth: { kind: 'apiKey', env: 'K' } }), /without credentials/);
  assert.throws(() => describe({ id: 'x', protocol: 'codex-v3', transport: 'websocket', auth: { kind: 'signin' } }), /does not travel over/);
  assert.throws(() => describe({ id: 'x', endpoint: { url: 'https://voice.example/' }, auth: { kind: 'apiKey' } }), /a place to be read from/);
  assert.throws(() => describe({ id: 'x', endpoint: { url: 'https://voice.example/' }, auth: { kind: 'oauth', authorizeUrl: 'https://a.example/', tokenUrl: 'https://a.example/t' } }), /client id/);
  assert.equal(describe({ id: 'local', transport: 'websocket', endpoint: { url: 'ws://127.0.0.1:9/v1' }, auth: { kind: 'apiKey', env: 'K' } }).endpoint.url, 'ws://127.0.0.1:9/v1', 'this machine may be reached without TLS');
});

test('an API key is read from the environment, then the wallet, then the Models endpoint, and becomes the header the service names', async () => {
  const asked = [];
  const auth = createAuth({ env: { XAI_API_KEY: '' }, wallet: (name, use) => { asked.push([name, use]); return 'from-the-wallet'; }, models: () => ({ baseUrl: 'https://api.example/v1', apiKey: 'from-models' }) });
  assert.deepEqual(await auth.resolve(PROVIDERS.xai), { headers: { Authorization: 'Bearer from-the-wallet' }, baseUrl: undefined, from: 'wallet' });
  assert.deepEqual(asked, [['xAI API key', 'api:xai']]);
  assert.equal(await auth.source(PROVIDERS.xai), 'wallet');
  assert.deepEqual(await auth.resolve(PROVIDERS.openai), { headers: { Authorization: 'Bearer from-models' }, baseUrl: 'https://api.example/v1', from: 'models' });
  const env = createAuth({ env: { XAI_API_KEY: 'from-env', OTHER_VOICE_KEY: 'k' }, wallet: () => 'from-the-wallet' });
  assert.equal((await env.resolve(PROVIDERS.xai)).from, 'environment');
  assert.deepEqual((await env.resolve(other)).headers, { 'x-api-key': 'k' }, 'another header, and no scheme before the key');
  assert.equal(await createAuth({ env: {} }).resolve(PROVIDERS.xai), null, 'nothing to sign in with is not an error here');
  assert.deepEqual(await createAuth({ env: {} }).resolve(PROVIDERS.codex), { headers: {}, from: 'signin' }, 'the module keeps its own sign-in');
});

test('a short-lived token is asked for with the key and travels as the socket’s subprotocol, so the key itself does not', async (t) => {
  const provider = describe({ id: 'minted', transport: 'websocket', endpoint: { url: 'wss://voice.example/v1/realtime' },
    auth: { kind: 'ephemeral', mint: { url: 'https://voice.example/v1/realtime/client_secrets', body: { expires_after: { seconds: 600 } } }, key: { env: 'MINT_KEY' }, prefix: 'client-secret.' } });
  const requests = [];
  const auth = createAuth({ env: { MINT_KEY: 'long-lived' }, fetch: async (url, init) => { requests.push({ url, init }); return { ok: true, status: 200, json: async () => ({ value: 'short-lived', expires_at: 1 }) }; } });
  const proof = await auth.resolve(provider);
  assert.deepEqual(proof, { headers: {}, protocols: ['client-secret.short-lived'], from: 'environment' });
  assert.equal(requests[0].init.headers.Authorization, 'Bearer long-lived');
  assert.deepEqual(JSON.parse(requests[0].init.body), { expires_after: { seconds: 600 } });
  const { made, connect } = sockets();
  const voice = await openVoice({ provider, auth: proof, session: { instructions: 'x', tools: [], target: '', turnDetection: 'server' }, on: () => {}, connect });
  assert.deepEqual(made[0].protocols, ['client-secret.short-lived']);
  assert.equal(JSON.stringify(made[0].headers).includes('long-lived'), false);
  await voice.close();
  await assert.rejects(createAuth({ env: { MINT_KEY: 'k' }, fetch: async () => ({ ok: false, status: 403, json: async () => ({}) }) }).resolve(provider), /no short-lived token \(403\)/);
});

test('a web sign-in with a client id: the browser comes back to this machine, the code is exchanged with its proof, and the token is renewed before it runs out', async (t) => {
  const tokenCalls = [];
  const idp = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      const form = Object.fromEntries(new URLSearchParams(body));
      tokenCalls.push(form);
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(form.grant_type === 'refresh_token' ? { access_token: 'access-2', expires_in: 3600 } : { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 30 }));
    });
  });
  await new Promise((resolve) => idp.listen(0, '127.0.0.1', resolve));
  t.after(() => idp.close());
  const provider = describe({ id: 'signed', name: 'Signed', endpoint: { url: 'https://voice.example/v1/realtime/calls' },
    auth: { kind: 'oauth', authorizeUrl: 'https://login.example/authorize', tokenUrl: 'http://127.0.0.1:' + idp.address().port + '/token', clientId: 'app_adam_test', scopes: ['voice', 'offline_access'], wallet: { name: 'Signed sign-in' } } });
  const kept = new Map();
  let clock = 1000000, opened = '';
  const auth = createAuth({ tokens: { read: (name) => kept.get(name) ?? '', write: (name, _use, text) => kept.set(name, text) }, openExternal: (url) => { opened = url; }, now: () => clock });
  assert.equal(await auth.resolve(provider), null, 'not signed in yet');
  const started = await auth.signIn(provider);
  const asked = new URL(started.url);
  assert.equal(opened, started.url);
  assert.equal(asked.origin + asked.pathname, 'https://login.example/authorize');
  assert.equal(asked.searchParams.get('client_id'), 'app_adam_test');
  assert.equal(asked.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(asked.searchParams.get('scope'), 'voice offline_access');
  const redirect = asked.searchParams.get('redirect_uri');
  assert.match(redirect, /^http:\/\/127\.0\.0\.1:\d+\/callback$/);
  // The service sends the browser back with the code.
  const page = await fetch(redirect + '?code=the-code&state=' + asked.searchParams.get('state')).then((response) => response.text());
  assert.match(page, /Signed in/);
  assert.equal(await started.done, true);
  assert.deepEqual({ ...tokenCalls[0], code_verifier: tokenCalls[0].code_verifier.length > 40 }, { client_id: 'app_adam_test', grant_type: 'authorization_code', code: 'the-code', redirect_uri: redirect, code_verifier: true });
  assert.equal(await auth.source(provider), 'signin');
  // Half a minute left: renewed with the refresh token before it is used.
  assert.deepEqual(await auth.resolve(provider), { headers: { Authorization: 'Bearer access-2' }, from: 'signin' });
  assert.equal(tokenCalls[1].refresh_token, 'refresh-1');
  assert.equal(JSON.parse(kept.get('Signed sign-in')).refresh, 'refresh-1', 'the refresh token is kept when the service sends no new one');
  // A wrong state is not a sign-in.
  const again = await auth.signIn(provider);
  await fetch(new URL(again.url).searchParams.get('redirect_uri') + '?code=x&state=forged').then((response) => response.text());
  await assert.rejects(again.done, /did not complete/);
  auth.signOut(provider);
  assert.equal(await auth.resolve(provider), null);
});

test('over a socket, text streams both ways beside the audio: words as they come and whole, text typed as the user, things to say and things to know', async () => {
  const { made, connect } = sockets();
  const heard = [];
  const voice = await openVoice({ provider: other, auth: { headers: { 'x-api-key': 'k' } }, connect, on: (event) => heard.push(event),
    session: { instructions: 'Be brief.', tools: [{ type: 'function', name: 'write_canvas' }], target: 'speak-1', voice: 'v', turnDetection: 'semantic' } });
  const [socket] = made;
  assert.equal(socket.url, 'wss://voice.example/v1/realtime?model=speak-1');
  voice.audio(Buffer.from([1, 2]));
  assert.deepEqual(socket.sent, [], 'nothing before the service says the session is there');
  socket.receive({ type: 'session.created' });
  assert.deepEqual(socket.sent.map((event) => event.session), [
    { voice: 'v', turn_detection: { type: 'server_vad' }, audio: { input: { format: { type: 'audio/pcm', rate: 16000 } }, output: { format: { type: 'audio/pcm', rate: 16000 } } } },
    { instructions: 'Be brief.', tools: [{ type: 'function', name: 'write_canvas' }] },
  ], 'semantic turns are not asked of a service that has none');
  socket.receive({ type: 'session.updated' });
  socket.receive({ type: 'conversation.item.input_audio_transcription.delta', delta: 'Write ' });
  socket.receive({ type: 'conversation.item.input_audio_transcription.delta', delta: 'the plan.' });
  socket.receive({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Write the plan.' });
  socket.receive({ type: 'response.created' });
  socket.receive({ type: 'response.output_audio_transcript.delta', delta: 'On ' });
  socket.receive({ type: 'response.output_audio.delta', delta: 'AAEC' });
  socket.receive({ type: 'response.output_audio_transcript.delta', delta: 'it.' });
  socket.receive({ type: 'response.output_audio_transcript.done', transcript: 'On it.' });
  socket.receive({ type: 'response.done', response: { usage: { input_tokens: 3 }, output: [{ type: 'function_call', call_id: 'c1', name: 'write_canvas', arguments: '{}' }] } });
  assert.deepEqual(heard.map((event) => event.type === 'text' ? [event.role, event.final, event.text] : event.type), [
    'ready', ['user', false, 'Write '], ['user', false, 'Write the plan.'], ['user', true, 'Write the plan.'],
    ['assistant', false, 'On '], 'audio', ['assistant', false, 'On it.'], ['assistant', true, 'On it.'], 'tool-call', 'usage']);
  assert.equal(heard.find((event) => event.type === 'audio').rate, 16000);
  const before = socket.sent.length;
  voice.userText('And number the steps.');
  voice.say('The plan is written.');
  voice.context('The user turned to page 3');
  voice.toolResult('c1', '{"ok":true}');
  voice.audio(Buffer.from([1, 2]));
  voice.turn('open');
  voice.turn('close');
  const sent = socket.sent.slice(before);
  assert.deepEqual(sent.slice(0, 2), [{ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'And number the steps.' }] } }, { type: 'response.create' }]);
  assert.match(sent[2].response.instructions, /The plan is written\.$/);
  assert.deepEqual(sent[3].item, { type: 'message', role: 'system', content: [{ type: 'input_text', text: 'The user turned to page 3' }] }, 'the note is given in the role the service takes');
  assert.deepEqual(sent[4].item, { type: 'function_call_output', call_id: 'c1', output: '{"ok":true}' });
  assert.deepEqual(sent[5], { type: 'input_audio_buffer.append', audio: 'AQI=' });
  assert.deepEqual(sent.slice(6).map((event) => event.type), ['response.cancel', 'input_audio_buffer.clear', 'input_audio_buffer.commit', 'response.create']);
  await voice.close();
  assert.equal(socket.closedWith, 1000);
});

test('the ChatGPT sign-in call is the same port over Adam’s own module: words in and out, a handoff, and no tools', async () => {
  const queue = [], waiting = [], seen = { speech: [], text: [], stops: 0 };
  const push = (event) => { const next = waiting.shift(); if (next) next(JSON.stringify(event)); else queue.push(JSON.stringify(event)); };
  const call = { sdp: 'v=0 answer', nextEvent: () => queue.length ? Promise.resolve(queue.shift()) : new Promise((resolve) => waiting.push(resolve)),
    appendSpeech: async (text) => { seen.speech.push(text); }, appendText: async (role, text) => { seen.text.push({ role, text }); }, stop: async () => { seen.stops++; } };
  let options;
  const heard = [];
  const voice = await openVoice({ provider: PROVIDERS.codex, auth: { headers: {} }, offer: 'v=0 offer', home: '/profile', addon: () => ({ openCall: async (json) => { options = JSON.parse(json); return call; } }),
    session: { instructions: 'You only talk.', voice: 'arbor', history: [{ role: 'user', text: 'earlier' }], ackFiller: false, tools: [{ name: 'ignored' }] }, on: (event) => heard.push(event) });
  assert.deepEqual(options, { sdp: 'v=0 offer', auth: { kind: 'codex', home: '/profile' }, instructions: 'You only talk.', voice: 'arbor', initialItems: [{ role: 'user', text: 'earlier' }], delegationAckFiller: false });
  assert.equal(voice.answer, 'v=0 answer');
  push({ type: 'session.updated', sessionId: 's' });
  push({ type: 'transcript.delta', role: 'assistant', delta: 'Hel' });
  push({ type: 'transcript.delta', role: 'assistant', delta: 'lo.' });
  push({ type: 'transcript.done', role: 'assistant', text: 'Hello.' });
  push({ type: 'delegation.created', handoffId: 'h1', itemId: 'i1', inputTranscript: 'Write a page.' });
  await tick();
  assert.deepEqual(heard.map((event) => event.type === 'text' ? [event.role, event.final, event.text] : event.type), ['ready', ['assistant', false, 'Hel'], ['assistant', false, 'Hello.'], ['assistant', true, 'Hello.'], 'delegation']);
  assert.deepEqual(heard.at(-1), { type: 'delegation', id: 'h1', itemId: 'i1', text: 'Write a page.' });
  voice.say('The page is written.');
  voice.context('Page 3 is open.');
  assert.equal(voice.toolResult('x', 'y'), false);
  await tick();
  assert.deepEqual(seen.speech, ['The page is written.']);
  assert.deepEqual(seen.text, [{ role: 'developer', text: 'Page 3 is open.' }]);
  push({ type: 'closed' });
  await tick();
  assert.equal(heard.at(-1).type, 'ended');
});

// The one voice coordination (codex-backend.cjs), carrying a call on xAI through the port.
function coordinated(t, { route = { provider: 'claude', model: 'sonnet' } } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-port-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  fs.writeFileSync(path.join(userData, 'voice-settings.json'), JSON.stringify({ session: 'xai', voice: 'arbor', greetingEnabled: true }));
  const { made, connect } = sockets();
  const handlers = {}, events = [], thought = [], servers = [];
  const backend = createCodexBackend({
    userData, followDelayMs: 0, stepBriefMs: 0, canEmbed: () => false,
    bind: (name, fn) => { handlers[name] = fn; },
    notify: (event) => events.push(event),
    portServer: () => { const server = new PortServer({ provider: PROVIDERS.xai, notify: (event) => events.push(event), auth: async () => ({ headers: { Authorization: 'Bearer made-up-key' } }), transport: { connect } }); servers.push(server); return server; },
    carrier: () => 'xai',
    assistantRoute: () => route,
    think: async (turn) => { thought.push(turn); return { text: 'The page is written.', runId: 'run-' + thought.length }; },
    memory: { record() {}, seed: () => [{ role: 'user', text: 'My name is Ada.' }], briefing: () => ({ recap: 'Earlier: the user is Ada.', snapshot: 'One page.' }), helperThread: () => null, saveHelperThread() {}, protected: () => false },
  });
  t.after(() => backend.close());
  return { handlers, events, thought, made, servers };
}

test('on a service that is not Codex the voice has one tool, handover, and no other: every turn is read, the helpers act, and what they answer is said', async (t) => {
  const { handlers, events, thought, made } = coordinated(t);
  assert.equal(await handlers.account(), true, 'having the key is what signed in means');
  await handlers.start('v=0\r\ns=adam-xai', 'call-1');
  const socket = made.at(-1);
  assert.match(socket.url, /^wss:\/\/api\.x\.ai\/v1\/realtime\?agent_id=/);
  assert.deepEqual(events.find((event) => event.kind === 'answer'), { kind: 'answer', sdp: '' });
  socket.receive({ type: 'session.created' });
  const [audio, told] = socket.sent.map((event) => event.session);
  assert.deepEqual(audio.turn_detection, { type: 'server_vad' });
  assert.equal('voice' in audio, false, 'a Codex voice is not asked of another service');
  assert.deepEqual(told.tools.map((tool) => tool.name), [HANDOVER], 'the voice can only hand over');
  assert.match(told.instructions, /delegate it to the backend[\s\S]*Earlier: the user is Ada\./, 'the voice’s role, then what it should already know');
  socket.receive({ type: 'session.updated' });
  await tick();
  const types = () => socket.sent.slice(2).map((event) => event.type === 'conversation.item.create' ? event.item.type + ':' + (event.item.role ?? event.item.call_id) : event.type);
  assert.deepEqual(types(), ['message:user', 'response.create'], 'earlier turns as something to know, then the greeting');
  assert.match(socket.sent[2].item.content[0].text, /My name is Ada\./);
  assert.equal(socket.sent[3].response.instructions, 'Greet the user briefly.');
  // The microphone reaches the service through the coordination's adapter.
  handlers['turn:observe']('call-1', { kind: 'pcm', data: new Int16Array([1, -2]).buffer });
  assert.equal(socket.sent.at(-1).type, 'input_audio_buffer.append');
  // The voice hands over; the transcript of the same words follows. One turn of the helper.
  const before = socket.sent.length;
  socket.receive({ type: 'response.function_call_arguments.done', call_id: 'c1', name: HANDOVER, arguments: '{"request":"Write a page about owls."}' });
  socket.receive({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Write a page about owls.' });
  for (let i = 0; i < 200 && !socket.sent.slice(before).some((event) => /The page is written/.test(event.response?.instructions ?? '')); i++) await tick(2);
  const after = socket.sent.slice(before);
  assert.deepEqual(after[0].item, { type: 'function_call_output', call_id: 'c1', output: after[0].item.output });
  assert.match(after[0].item.output, /working on it/);
  assert.equal(after[1].type, 'response.create', 'the voice says it is on it');
  assert.equal(thought.length, 1, 'the handoff and its transcript are one turn');
  assert.match(thought[0].request, /Write a page about owls\./);
  assert.match(after.find((event) => event.response?.instructions)?.response.instructions, /The page is written\.$/, 'what the helper answered is said by the voice');
  assert(events.some((event) => event.kind === 'mark' && /^Handed to the helper/.test(event.label)));
  assert.equal(JSON.stringify(events).includes('made-up-key'), false);
  // What the service says comes out as PCM for the page, and its own speech stops when the user speaks.
  socket.receive({ type: 'response.output_audio.delta', delta: 'AAEC' });
  socket.receive({ type: 'input_audio_buffer.speech_started' });
  assert.deepEqual(events.filter((event) => ['pcm', 'hush'].includes(event.kind)).map((event) => event.kind), ['pcm', 'hush']);
  await handlers.stop('user');
  assert.equal(socket.closedWith, 1000);
});

test('with no handoff at all the helper still reads what was said', async (t) => {
  const { handlers, thought, made } = coordinated(t);
  await handlers.start('v=0\r\ns=adam-xai', 'call-1');
  const socket = made.at(-1);
  socket.receive({ type: 'session.created' });
  socket.receive({ type: 'session.updated' });
  socket.receive({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Add a heading to page two.' });
  for (let i = 0; i < 200 && !thought.length; i++) await tick(2);
  assert.equal(thought.length, 1);
  assert.match(thought[0].request, /Add a heading to page two\./);
});
