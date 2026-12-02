const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LiveSources, installWorkspaceSources } = require('../sources/index.js');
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
  const { folderFiles } = require('./librorum-file.cjs');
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
