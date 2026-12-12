const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');
const { followHost, createFollowedHosts, ROOT } = require('./ahp-follow.cjs');

// A stand-in AHP host on a pair of streams: it answers the handshake, lists its sessions, takes
// subscriptions, and says what the test tells it to.
function fakeHost({ sessions = [], serverSeq = 0 } = {}) {
  const connections = [];
  const connect = () => {
    const toHost = new PassThrough(), toClient = new PassThrough();
    const subscribed = [];
    const send = (message) => toClient.write(JSON.stringify(message) + '\n');
    let held = '';
    toHost.on('data', (chunk) => {
      held += chunk;
      for (let at; (at = held.indexOf('\n')) >= 0;) {
        const m = JSON.parse(held.slice(0, at)); held = held.slice(at + 1);
        const answer = {
          initialize: () => { assert.equal(m.params.channel, ROOT); return { protocolVersion: '1.0.0', serverSeq, snapshots: [] }; },
          listSessions: () => ({ items: sessions }),
          subscribe: () => { subscribed.push(m.params.channel); return { snapshot: { resource: m.params.channel, state: {} } }; },
        }[m.method];
        if (answer) send({ jsonrpc: '2.0', id: m.id, result: answer() }); else send({ jsonrpc: '2.0', id: m.id, error: { message: 'Unknown method ' + m.method } });
      }
    });
    const stream = { on: (...a) => { toClient.on(...a); return stream; }, once: (...a) => { toClient.once(...a); return stream; }, setEncoding: (e) => toClient.setEncoding(e),
      write: (text) => toHost.write(text), removeAllListeners: () => toClient.removeAllListeners(), destroy: () => { stream.destroyed = true; toClient.destroy(); } };
    const connection = { subscribed, send, action: (channel, seq, action) => { serverSeq = Math.max(serverSeq, seq); return send({ jsonrpc: '2.0', method: 'action', params: { channel, serverSeq: seq, action } }); }, drop: () => toClient.emit('close') };
    connections.push(connection);
    return stream;
  };
  return { connect, connections };
}
const until = async (read) => { for (let i = 0; i < 200; i += 1) { const value = read(); if (value) return value; await delay(5); } assert.fail('timed out'); };
const session = (id, title, modifiedAt) => ({ resource: 'ahp-session:/' + id, title, status: 'idle', modifiedAt, chats: [{ resource: 'ahp-chat:/' + id }], defaultChat: 'ahp-chat:/' + id });

test('another host\'s sessions are followed: its actions are told as session signals, once', async (t) => {
  const listed = [session('a', 'Fix the retry policy', '2026-01-02T00:00:00Z')];
  const host = fakeHost({ sessions: listed });
  const signals = [], states = [];
  const follower = followHost({ name: 'lab', connect: host.connect, onSignal: (signal) => signals.push(signal), onState: (state) => states.push(state), retry: { firstMs: 10, longestMs: 20 } });
  t.after(() => follower.close());
  const first = await until(() => host.connections[0]?.subscribed.length === 2 && host.connections[0]);
  assert.deepEqual(first.subscribed, ['ahp-session:/a', 'ahp-chat:/a']);
  first.action('ahp-chat:/a', 1, { type: 'chat/turnStarted', turnId: 't' });
  first.action('ahp-chat:/a', 2, { type: 'chat/toolCallStart', toolCallId: 'k', toolName: 'shell' });
  first.action('ahp-chat:/a', 3, { type: 'chat/delta', content: 'words' });
  first.action('ahp-chat:/a', 4, { type: 'chat/toolCallReady', toolCallId: 'k', confirmationTitle: 'Run make' });
  await until(() => signals.length === 3);
  assert.deepEqual(signals.map((s) => s.type + ':' + (s.payload.event ?? '')), ['session.started:', 'session.tool:started', 'session.tool:waiting']);
  assert.deepEqual(signals[0], { type: 'session.started', session: 'a', title: 'Fix the retry policy', payload: { sequence: 1 } });
  // A session the host adds later is followed too.
  first.send({ jsonrpc: '2.0', method: 'root/sessionAdded', params: { channel: ROOT, summary: session('b', 'Second', '2026-01-03T00:00:00Z') } });
  await until(() => first.subscribed.includes('ahp-chat:/b'));
  listed.push(session('b', 'Second', '2026-01-03T00:00:00Z'));
  // The connection ends: it is made again, the sessions are subscribed again, and an action
  // already told is not told twice.
  first.drop();
  const second = await until(() => host.connections[1]?.subscribed.length === 4 && host.connections[1]);
  second.action('ahp-chat:/a', 4, { type: 'chat/toolCallReady', toolCallId: 'k', confirmationTitle: 'Run make' });
  second.action('ahp-chat:/a', 5, { type: 'chat/turnComplete' });
  await until(() => signals.length === 4);
  assert.equal(signals[3].type, 'session.ended');
  assert.equal(signals[3].payload.outcome, 'completed');
  assert.ok(states.includes('following') && states.includes('waiting'));
  assert.equal(follower.status().state, 'following');
});

test('followed hosts are kept with the book, journaled with the host\'s name and listed as processes', async (t) => {
  const host = fakeHost({ sessions: [session('a', 'Fix the retry policy', '2026-01-02T00:00:00Z')] });
  let kept = [];
  const published = [], listed = [];
  const hosts = createFollowedHosts({ doc: { read: () => kept, write: (value) => { kept = value; } }, connectTo: host.connect,
    publish: (type, runId, payload) => published.push({ type, runId, payload }), process: (entry) => listed.push(entry) });
  t.after(() => hosts.close());
  assert.throws(() => hosts.add({ name: 'Bad Name', socket: '/x' }), /short lowercase name/);
  hosts.add({ name: 'lab', socket: '/run/lab.sock' });
  assert.deepEqual(kept, [{ name: 'lab', socket: '/run/lab.sock' }]);
  const connection = await until(() => host.connections[0]?.subscribed.length === 2 && host.connections[0]);
  connection.action('ahp-chat:/a', 1, { type: 'chat/turnStarted' });
  connection.action('ahp-chat:/a', 2, { type: 'chat/turnComplete' });
  await until(() => published.length === 2);
  assert.deepEqual(published[0], { type: 'session.started', runId: 'lab:a', payload: { runId: 'lab:a', host: 'lab', title: 'Fix the retry policy', sequence: 1 } });
  assert.deepEqual(listed.map((entry) => [entry.id, entry.runState]), [['remote.lab.a', 'running'], ['remote.lab.a', 'exited']]);
  assert.equal(listed[0].label, 'lab: Fix the retry policy');
  assert.equal(hosts.list()[0].state, 'following');
  hosts.remove({ name: 'lab' });
  assert.deepEqual(kept, []);
  assert.deepEqual(listed.at(-1), { id: 'remote.lab.a', removed: true });
});

test('a host set to wake flags a session waiting on the user and its end, and nothing else', async (t) => {
  const host = fakeHost({ sessions: [session('a', 'Fix the retry policy', '2026-01-02T00:00:00Z')] });
  let kept = [];
  const published = [];
  const hosts = createFollowedHosts({ doc: { read: () => kept, write: (value) => { kept = value; } }, connectTo: host.connect,
    publish: (type, runId, payload) => published.push({ type, wake: payload.wake }) });
  t.after(() => hosts.close());
  hosts.add({ name: 'lab', socket: '/run/lab.sock', wake: true });
  assert.deepEqual(kept, [{ name: 'lab', socket: '/run/lab.sock', wake: true }]);
  assert.equal(hosts.list()[0].wake, true);
  const connection = await until(() => host.connections[0]?.subscribed.length === 2 && host.connections[0]);
  connection.action('ahp-chat:/a', 1, { type: 'chat/turnStarted' });
  connection.action('ahp-chat:/a', 2, { type: 'chat/turnComplete' });
  await until(() => published.length === 2);
  assert.deepEqual(published, [{ type: 'session.started', wake: undefined }, { type: 'session.ended', wake: true }]);
  // Switched off, it goes on being followed and flags nothing.
  assert.deepEqual(hosts.wake({ name: 'lab', wake: false }), { name: 'lab', wake: false });
  assert.deepEqual(kept, [{ name: 'lab', socket: '/run/lab.sock' }]);
  connection.action('ahp-chat:/a', 3, { type: 'chat/turnStarted' });
  connection.action('ahp-chat:/a', 4, { type: 'chat/turnComplete' });
  await until(() => published.length === 4);
  assert.equal(published[3].wake, undefined);
  assert.throws(() => hosts.wake({ name: 'nowhere', wake: true }), /No followed host/);
});

test('a Harness2 repository\'s socket follows from its common Git directory', async () => {
  const { harnessSocket } = require('./ahp-follow.cjs');
  const asked = [];
  const socket = await harnessSocket('/repo/worktree', { execFile: async (...args) => { asked.push(args); return { stdout: '/repo/.git\n', stderr: '' }; }, fs: { realpathSync: (p) => p },
    os: { tmpdir: () => '/tmp', userInfo: () => ({ uid: 1000 }) }, path: require('node:path').posix });
  // FNV-1a (64 bit) of "/repo/.git", as Harness2 names it.
  let hash = 14695981039346656037n;
  for (const byte of Buffer.from('/repo/.git')) hash = ((hash ^ BigInt(byte)) * 1099511628211n) % (1n << 64n);
  assert.equal(socket, '/tmp/harness-ahp-1000/' + hash.toString(16).padStart(16, '0') + '.sock');
  assert.deepEqual(asked.map(([file, args]) => [file, ...args]), [['git', '-C', '/repo/worktree', 'rev-parse', '--path-format=absolute', '--git-common-dir']]);
});

test('Git is asked through the process layer, and a host added by its worktree is followed at the socket found', async () => {
  const source = require('node:fs').readFileSync(require.resolve('./ahp-follow.cjs'), 'utf8');
  assert.doesNotMatch(source, /child_process/, 'no spawn of its own');
  assert.match(source, /runtime\/processes\.cjs'\)\.execFile/);
  let kept = [];
  const followed = [];
  const hosts = createFollowedHosts({ doc: { read: () => kept, write: (value) => { kept = value; } }, publish: () => {},
    follow: ({ name, connect }) => { followed.push(name); connect(); return { status: () => ({ state: 'following' }), close() {} }; },
    connectTo: (socket) => { followed.push(socket); return null; },
    socketOf: async (worktree) => { if (worktree !== '/repo') throw Error('not a repository'); return '/run/found.sock'; } });
  assert.deepEqual(await hosts.add({ name: 'harness', worktree: ' /repo ' }), { name: 'harness', following: true, wake: false });
  assert.deepEqual(kept, [{ name: 'harness', socket: '/run/found.sock' }]);
  assert.deepEqual(followed, ['harness', '/run/found.sock']);
  await assert.rejects(hosts.add({ name: 'other', worktree: '/elsewhere' }), /\/elsewhere is not a Git repository Harness2 could host/);
  assert.throws(() => hosts.add({ name: 'other' }), /Give socket/);
  hosts.close();
});
