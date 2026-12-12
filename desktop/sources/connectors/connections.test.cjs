const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LiveSources } = require('../store.js');
const { installWorkspaceSources } = require('./adapters.js');
const { createConnections, normalize } = require('./connections.cjs');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-connections-'));
  const root = path.join(dir, 'root');
  fs.mkdirSync(root);
  const live = new LiveSources(path.join(dir, 'live.sqlite'), { authorize: () => true });
  // Long intervals: these tests are about registration, not about fetching.
  const adapters = installWorkspaceSources(live, { workspaceId: 'workspace', root, intervalMs: 3_600_000, providerIntervalMs: 3_600_000 });
  t.after(() => { adapters.close(); live.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const listed = () => live.list({ id: 'local-owner', kind: 'user' }, { workspaceId: 'workspace' }).map((source) => source.id);
  return { dir, adapters, listed, file: path.join(dir, 'connections.json') };
}
function maildir(dir) {
  const mail = path.join(dir, 'mail');
  for (const name of ['cur', 'new']) fs.mkdirSync(path.join(mail, name), { recursive: true });
  return mail;
}

test('connections become sources at once and are restored at the next start if they were live', (t) => {
  const { dir, adapters, listed, file } = setup(t);
  const events = [];
  const connections = createConnections({ file, adapters, notify: (event) => events.push(event) });
  assert.deepEqual(connections.list(), []);
  assert.equal(connections.connect({ kind: 'feed', url: 'https://example.com/feed.xml' }).sourceId, 'workspace.news');
  assert.equal(connections.connect({ kind: 'feed', id: 'releases', url: 'https://example.com/releases.atom' }).sourceId, 'workspace.releases');
  assert.equal(connections.connect({ kind: 'maildir', path: maildir(dir) }).sourceId, 'workspace.inbox');
  assert.equal(connections.connect({ kind: 'ci' }).sourceId, 'workspace.git');
  for (const id of ['workspace.news', 'workspace.releases', 'workspace.inbox']) assert(listed().includes(id), id);
  assert.equal(events.at(-1).type, 'connections.changed');
  assert.deepEqual(connections.list().map((c) => [c.id, c.status, c.live]), [['news', 'connected', true], ['releases', 'connected', true], ['inbox', 'connected', true], ['ci', 'connected', true]]);

  // Connecting an id again replaces it. Disconnecting switches it off but keeps it.
  assert.equal(connections.connect({ kind: 'feed', url: 'https://example.com/other.xml' }).url, 'https://example.com/other.xml');
  const off = connections.disconnect('releases');
  assert.deepEqual([off.status, off.live, off.sourceId, off.url], ['disconnected', false, undefined, 'https://example.com/releases.atom']);
  assert(!listed().includes('workspace.releases'));
  assert.throws(() => connections.disconnect('nope'), /No connection named nope/);

  // The next start: what was live comes back, what the user switched off stays off.
  for (const id of ['news', 'inbox']) adapters.disconnect(id);
  adapters.setWorkflow(null);
  const again = createConnections({ file, adapters });
  assert.deepEqual(again.list().map((c) => [c.id, c.status]), [['news', 'connected'], ['releases', 'disconnected'], ['inbox', 'connected'], ['ci', 'connected']]);
  assert(listed().includes('workspace.news') && listed().includes('workspace.inbox') && !listed().includes('workspace.releases'));
  assert.equal(again.reconnect('releases').status, 'connected');
  assert(listed().includes('workspace.releases'));
  assert.deepEqual(again.remove('releases'), { removed: 'releases' });
  assert(!again.list().some((c) => c.id === 'releases'));
});

test('a connection that cannot reconnect stays listed with the reason, and can be retried', (t) => {
  const { dir, adapters, listed, file } = setup(t);
  const mail = maildir(dir);
  createConnections({ file, adapters }).connect({ kind: 'maildir', path: mail });
  adapters.disconnect('inbox');
  fs.renameSync(mail, mail + '-moved');   // the mailbox is gone at the next start
  const connections = createConnections({ file, adapters });
  const [inbox] = connections.list();
  assert.deepEqual([inbox.id, inbox.status, inbox.live], ['inbox', 'failed', true]);
  assert.match(inbox.error, /Maildir/);
  assert(!listed().includes('workspace.inbox'));
  assert.throws(() => connections.reconnect('inbox'), /inbox could not reconnect: .*Maildir/);
  fs.renameSync(mail + '-moved', mail);
  assert.equal(connections.reconnect('inbox').status, 'connected');
  assert(listed().includes('workspace.inbox'));
});

test('invalid connections are refused, and a book without connections starts with none', (t) => {
  const { dir, adapters, file } = setup(t);
  assert.throws(() => normalize({ kind: 'ftp' }), /kind must be/);
  assert.throws(() => normalize({ kind: 'feed', url: 'file:///etc/passwd' }), /HTTP or HTTPS/);
  assert.throws(() => normalize({ kind: 'feed', url: 'https://user:pw@example.com/f' }), /without credentials/);
  assert.throws(() => normalize({ kind: 'feed', id: 'git', url: 'https://example.com/f' }), /short lowercase name/);
  assert.throws(() => normalize({ kind: 'maildir', path: path.join(dir, 'missing') }), /Maildir/);
  const connections = createConnections({ file, adapters });
  assert.deepEqual(connections.list(), []);
  connections.connect({ kind: 'feed', url: 'https://example.com/old.xml' });
  assert.throws(() => connections.connect({ kind: 'feed', url: 'nope' }), /HTTP or HTTPS/);
  assert.equal(connections.list().filter((c) => c.status === 'connected').length, 1, 'a refused connection changes nothing');
});

test('a Maildir inside the project folder is kept as a path from it, so it holds when the folder moves', (t) => {
  const { dir, adapters, file } = setup(t);
  const root = path.join(dir, 'project');
  const mail = maildir(root);
  const connections = createConnections({ file, adapters, root });
  assert.equal(connections.connect({ kind: 'maildir', path: mail }).path, mail, 'shown as the folder it is');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).map((entry) => entry.path), ['mail'], 'kept from the project folder');
  adapters.disconnect('inbox');
  const moved = path.join(dir, 'renamed');
  fs.renameSync(root, moved);
  const [inbox] = createConnections({ file, adapters, root: moved }).list();
  assert.deepEqual([inbox.status, inbox.path], ['connected', path.join(moved, 'mail')]);
  // One outside the project folder is kept as given, and a missing one is named.
  const outside = maildir(path.join(dir, 'elsewhere'));
  assert.equal(normalize({ kind: 'maildir', path: outside }, moved).path, outside);
  assert.throws(() => normalize({ kind: 'maildir', path: path.join(dir, 'gone') }, moved), new RegExp('No Maildir at .*gone'));
  assert.throws(() => normalize({ kind: 'maildir', path: 'mail' }), /absolute, or from the project folder/);
});

test('a mailbox whose folder is gone still shows the mail the book holds, and says what is missing', async (t) => {
  const { dir, adapters, listed, file } = setup(t);
  const { folderFiles } = require('../../books/librorum-file.cjs');
  const { createMailbox } = require('./mailbox.cjs');
  const mail = folderFiles(path.join(dir, 'book-mail'));
  const folder = maildir(dir);
  fs.writeFileSync(path.join(folder, 'new', '1700000000.a.host'), 'From: Ada\r\nSubject: Kept\r\n\r\nBody.\r\n');
  createConnections({ file, adapters, mail }).connect({ kind: 'maildir', path: folder });
  assert.equal((await createMailbox({ folder, store: mail }).readMail()).length, 1);   // what the source's first read does
  adapters.disconnect('inbox');
  fs.renameSync(folder, folder + '-moved');
  const connections = createConnections({ file, adapters, mail });
  const [inbox] = connections.list();
  assert.deepEqual([inbox.status, inbox.sourceId], ['degraded', 'workspace.inbox']);
  assert.match(inbox.error, /No Maildir at/);
  assert(listed().includes('workspace.inbox'), 'the inbox is there, from the book');
  assert.throws(() => connections.reconnect('inbox'), /could not reconnect/);
  fs.renameSync(folder + '-moved', folder);
  assert.equal(connections.reconnect('inbox').status, 'connected');
});

// A connector's process, as the shell would run it: start resolves once it runs; the test ends it.
function connectorRig(t) {
  const { adapters, file } = setup(t);
  const started = [], stopped = [], timers = [];
  let clock = 1_000_000;
  const runner = { start: async (spec) => { started.push(spec); }, stop: async (id) => { stopped.push(id); }, output: () => 'line one\nlogin failed\n' };
  const make = () => createConnections({ file, adapters, now: () => clock,
    later: (fn, ms) => { const timer = { fn, ms, live: true }; timers.push(timer); return () => { timer.live = false; }; } });
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const due = () => timers.filter((timer) => timer.live);
  const fire = async () => { const [timer] = due(); timer.live = false; timer.fn(); await tick(); };
  return { make, runner, started, stopped, due, fire, tick, pass: (ms) => { clock += ms; } };
}

test('a connector runs only once the user approved it, and again when the book opens', async (t) => {
  const { make, runner, started, tick } = connectorRig(t);
  let connections = make();
  connections.begin(runner);
  const asked = connections.connect({ kind: 'command', id: 'loopia-mail', command: 'python3 poll.py', credentials: ['Personal Email'], source: 'loopia-inbox', approved: true });
  assert.equal(asked.status, 'unapproved');
  assert.equal(asked.sourceId, undefined);
  assert.match(asked.note, /approves a connector in Settings/);
  await tick();
  assert.equal(started.length, 0);
  assert.throws(() => connections.reconnect('loopia-mail'), /waits for the user to approve/);
  connections.approve('loopia-mail');
  await tick();
  assert.deepEqual(started, [{ id: 'shell.connection.loopia-mail', command: 'python3 poll.py', title: 'Connection loopia-mail', credentials: ['Personal Email'] }]);
  assert.deepEqual([connections.list()[0].status, connections.list()[0].running, connections.list()[0].sourceId], ['connected', true, 'workspace.loopia-inbox']);
  // The same command again stays approved; another command, or other credentials, is asked again.
  assert.equal(connections.connect({ kind: 'command', id: 'loopia-mail', command: 'python3 poll.py', credentials: ['Personal Email'], source: 'loopia-inbox' }).status, 'connected');
  await tick(); await tick();
  connections.close();
  connections = make();
  assert.equal(started.length, 2);
  connections.begin(runner);
  await tick();
  assert.equal(started.length, 3);
  assert.equal(connections.connect({ kind: 'command', id: 'loopia-mail', command: 'python3 other.py' }).status, 'unapproved');
  assert.throws(() => connections.connect({ kind: 'feed', id: 'loopia-mail', url: 'https://example.com/feed' }), /already a command connection/);
  assert.throws(() => connections.connect({ kind: 'command', id: 'x', command: 'true', every: 5 }), /every is a number of seconds from 60/);
});

test('a connector that ends is started again after a pause that grows while it keeps ending; switched off, it stays off', async (t) => {
  const { make, runner, started, stopped, due, fire, tick, pass } = connectorRig(t);
  const connections = make();
  connections.begin(runner);
  connections.connect({ kind: 'command', id: 'poll', command: 'poll' });
  connections.approve('poll');
  await tick();
  const end = (state, exitCode) => connections.processChanged({ processId: 'shell.connection.poll', state, exitCode });
  end('failed', 2);
  let [view] = connections.list();
  assert.equal(view.status, 'failed');
  assert.match(view.error, /exit code 2: line one \/ login failed/);
  assert.deepEqual([view.running, view.lastRun.exitCode, due().map((timer) => timer.ms)], [false, 2, [5000]]);
  await fire();
  assert.equal(started.length, 2);
  assert.equal(connections.list()[0].status, 'connected');
  end('failed', 2);
  assert.deepEqual(due().map((timer) => timer.ms), [10000]);
  await fire();
  // One that ran for a while before it ended starts again after the shortest pause.
  pass(120000);
  end('exited', 0);
  assert.match(connections.list()[0].error, /meant to keep running/);
  assert.deepEqual(due().map((timer) => timer.ms), [5000]);
  await fire();
  assert.equal(started.length, 4);
  assert.equal(connections.disconnect('poll').status, 'disconnected');
  await tick();
  assert.deepEqual(stopped, ['shell.connection.poll']);
  end('stopped');
  assert.deepEqual([due().length, started.length], [0, 4]);
});

test('a connector with every is run to its end that often', async (t) => {
  const { make, runner, started, due, fire, tick } = connectorRig(t);
  const connections = make();
  connections.begin(runner);
  connections.connect({ kind: 'command', id: 'orders', command: 'fetch-orders', every: 300 });
  connections.approve('orders');
  await tick();
  connections.processChanged({ processId: 'shell.connection.orders', state: 'exited', exitCode: 0 });
  const [view] = connections.list();
  assert.deepEqual([view.status, view.running, view.error, due().map((timer) => timer.ms)], ['connected', false, undefined, [300000]]);
  assert.ok(view.nextRun);
  await fire();
  assert.equal(started.length, 2);
  connections.processChanged({ processId: 'shell.connection.orders', state: 'failed', exitCode: 1 });
  assert.deepEqual([connections.list()[0].status, due().map((timer) => timer.ms)], ['failed', [300000]]);
  connections.approve('orders', false);
  assert.deepEqual([connections.list()[0].status, due().length], ['unapproved', 0]);
});

test('additional Git mounts restore their named workspace-relative roots and disabled state', t => {
  const { dir, adapters, listed, file } = setup(t);
  const root = path.join(dir, 'root');
  const repo = path.join(root, 'backend');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  const open = () => createConnections({ file, root, adapters });
  const first = open();
  first.connect({ kind: 'git', id: 'api', path: repo });
  assert.equal(first.list()[0].path, 'backend');
  assert.ok(listed().includes('workspace.api'));
  adapters.disconnect('api');
  const restored = open();
  assert.equal(restored.list()[0].sourceId, 'workspace.api');
  assert.throws(() => restored.connect({ kind: 'feed', id: 'api', url: 'https://example.test' }), /already a git/);
  restored.disconnect('api');
  assert.equal(open().list()[0].status, 'disconnected');
  assert.ok(!listed().includes('workspace.api'));
  assert.ok(listed().includes('workspace.git'));
  assert.throws(() => normalize({ kind: 'git', id: 'outside', path: dir }, root), /inside the project/);
});
