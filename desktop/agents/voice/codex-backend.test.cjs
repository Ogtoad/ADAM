// The voice backend's hold on its Codex app-servers: the account server is started again after it
// disconnects, a call stopped while starting attaches nothing, and stop and close end every
// process tree promptly. (The call's behaviour itself is checked in agents/voice/voice-backend.test.cjs.)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { createCodexBackend } = require('./codex-backend.cjs');

class FakeCodex extends EventEmitter {
  requests = [];
  closes = 0;
  hold = new Map();   // method -> a promise the answer waits for
  async initialize() { if (this.failInitialize) throw new Error('initialize timed out.'); }
  async request(method, params = {}) {
    if (this.closed) throw new Error('Codex app-server disconnected.');
    this.requests.push({ method, params });
    if (this.hold.has(method)) await this.hold.get(method);
    if (method === 'account/read') return { account: { type: 'chatgpt' } };
    if (method === 'thread/start') return { thread: { id: 'thread-1', model: 'gpt-helper' } };
    if (method === 'thread/realtime/listVoices') return { voices: { v3: [] } };
    return {};
  }
  // As the real client: closing ends the process tree; resolves once it is gone.
  close() { this.closes++; this.closed = true; return delay(5).then(() => { this.gone = true; }); }
  disconnect() { this.closed = true; this.emit('disconnect'); }
}

function backend(t, extra = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-voice-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const servers = [], handlers = {}, relays = [], events = [];
  const made = createCodexBackend({
    userData,
    bind: (name, fn) => { handlers[name] = fn; },
    notify: (event) => events.push(event),
    connect: () => { const server = new FakeCodex(); extra.prepare?.(server, servers.length); servers.push(server); return server; },
    attachVoice: (value) => relays.push(value),
    // These are about the Codex program's app-servers: Adam's own module, which a checkout that
    // has built it would otherwise be given the call, is not asked.
    canEmbed: () => false,
    ...extra,
  });
  t.after(() => made.close());
  return { made, servers, handlers, relays, events };
}

test('the account app-server is started again on the next use after it disconnects, and the old one is closed', async (t) => {
  const { servers, handlers, events } = backend(t);
  assert.equal(await handlers.account(), true);
  assert.equal(servers.length, 1);
  servers[0].disconnect();
  assert.equal(await handlers.account(), true, 'answered by a new app-server');
  assert.equal(servers.length, 2);
  assert(servers[0].closes >= 1, 'the one it replaces is closed');
  assert.equal(await handlers.account(), true);
  assert.equal((await handlers['settings:read']()).autoStart, true);
  assert.equal(servers.length, 2, 'a connected server is kept');
  // The replacement reports a completed sign-in as the first did.
  servers[1].emit('notice', 'account/login/completed', { success: true });
  assert.deepEqual(events.filter((e) => e.kind === 'login'), [{ kind: 'login', success: true }]);
});

test('an account app-server that fails to initialize is closed and replaced on the next use', async (t) => {
  const { servers, handlers } = backend(t, { prepare: (server, index) => { server.failInitialize = index === 0; } });
  await assert.rejects(handlers.account(), /initialize timed out/);
  assert.equal(servers[0].closes, 1);
  assert.equal(await handlers.account(), true);
  assert.equal(servers.length, 2);
});

test('a call stopped while it is starting attaches no voice relay', async (t) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const { made, servers, handlers, relays } = backend(t, { prepare: (server, index) => { if (index === 1) server.hold.set('thread/realtime/start', held); } });
  const starting = handlers.start('v=0\r\n', 'call-1');
  const outcome = assert.rejects(starting, /stopped while it was starting/);
  while (!servers[1]?.requests.some((r) => r.method === 'thread/realtime/start')) await delay(1);
  const stopped = made.stop('user');
  release();
  await outcome;
  await stopped;
  assert.deepEqual(relays.filter(Boolean), [], 'no relay for the stopped call');
  assert.equal(relays.at(-1), null);
  assert(servers[1].gone, 'its app-server is gone');
});

test('stop ends the call\'s app-server after a short grace when the stop request is not answered', async (t) => {
  const never = new Promise(() => {});
  const { made, servers, handlers } = backend(t, { stopGraceMs: 30, prepare: (server, index) => { if (index === 1) server.hold.set('thread/realtime/stop', never); } });
  await handlers.start('v=0\r\n', 'call-1');
  const started = Date.now();
  await made.stop('user');
  assert(servers[1].gone, 'resolved once the tree is gone');
  assert(Date.now() - started < 1000, 'not the request timeout');
  assert(servers[1].requests.some((r) => r.method === 'thread/realtime/stop'), 'it was asked first');
  // An answered stop request closes at once.
  await handlers.start('v=0\r\n', 'call-2');
  const again = Date.now();
  await made.stop('user');
  assert(servers[2].gone && Date.now() - again < 25);
});

test('close resolves once the call\'s and the account\'s app-servers are gone, and starts nothing afterwards', async (t) => {
  const { made, servers, handlers } = backend(t, { stopGraceMs: 30 });
  await handlers.start('v=0\r\n', 'call-1');
  await made.close();
  assert.equal(servers.length, 2);
  assert(servers.every((server) => server.gone), 'both trees are gone when close resolves');
  await assert.rejects(handlers.account(), /closed/);
  await assert.rejects(handlers.start('v=0\r\n', 'call-2'), /closed/);
  assert.equal(servers.length, 2, 'nothing is started after close');
  await made.close();
});
