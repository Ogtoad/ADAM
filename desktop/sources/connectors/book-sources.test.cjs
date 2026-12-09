const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LiveSources } = require('../store.js');
const { createBookSources, LIMITS } = require('./book-sources.cjs');
const { folderFiles, fileDocument } = require('../../books/librorum-file.cjs');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-book-sources-'));
  const live = new LiveSources(path.join(dir, 'live.sqlite'), { authorize: () => true });
  const scope = { workspaceId: 'workspace' };
  const open = () => createBookSources({ sources: live, workspaceId: 'workspace', scope, doc: fileDocument(path.join(dir, 'book-sources.json')),
    files: folderFiles(path.join(dir, 'kept')), taken: (id) => id === 'workspace.git', now: () => '2026-12-02T10:00:00.000Z' });
  t.after(() => { live.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  return { dir, live, open };
}

test('the first put makes a source in the book; later puts add, update and remove by id', (t) => {
  const { live, open } = setup(t);
  const kept = open();
  const first = kept.put({ source: 'loopia-mail', title: 'Loopia inbox', entries: [
    { id: 'uid-1', subject: 'Hello', sender: 'Ada', unread: true, receivedAt: '2026-12-01T08:00:00Z', content: 'First body.' },
    { id: 'uid-2', subject: 'Offer', sender: 'Bo', unread: true, size: 12 }], state: { lastUid: 2 } }, 'worker');
  assert.deepEqual([first.sourceId, first.entries, first.added, first.updated, first.removed, first.state], ['workspace.loopia-mail', 2, 2, 0, 0, { lastUid: 2 }]);
  const entries = live.entries('workspace.loopia-mail');
  assert.deepEqual(entries.map((entry) => [entry.id, entry.kind, entry.subject, Boolean(entry.body)]), [['uid-1', 'record', 'Hello', true], ['uid-2', 'record', 'Offer', false]]);
  assert.equal(kept.content(entries[0].body), 'First body.');
  // The source declares the fields its records were given, for panels and widgets to name.
  assert.deepEqual(live.list({ id: 'u', kind: 'user' }, { workspaceId: 'workspace' }).find((item) => item.id === 'workspace.loopia-mail').fields.record.optional.sort(),
    ['body', 'receivedAt', 'sender', 'size', 'subject', 'unread']);
  assert.deepEqual(first.fields, ['receivedAt', 'sender', 'size', 'subject', 'unread']);
  // The same again changes nothing; a changed field updates; fields not sent again are gone, content kept.
  assert.deepEqual(kept.put({ source: 'loopia-mail', entries: [{ id: 'uid-2', subject: 'Offer', sender: 'Bo', unread: true, size: 12 }] }).updated, 0);
  const second = kept.put({ source: 'loopia-mail', entries: [{ id: 'uid-1', subject: 'Hello', sender: 'Ada', unread: false, receivedAt: '2026-12-01T08:00:00Z' }, { id: 'uid-3', subject: 'New' }], remove: ['uid-2'], state: { lastUid: 3 } });
  assert.deepEqual([second.entries, second.added, second.updated, second.removed], [2, 1, 1, 1]);
  assert.equal(kept.content(live.entries('workspace.loopia-mail').find((entry) => entry.id === 'uid-1').body), 'First body.', 'content stays when it is not sent again');
  assert.deepEqual(kept.info('loopia-mail').state, { lastUid: 3 });
  // replace: the given entries are the whole set.
  assert.deepEqual(kept.put({ source: 'loopia-mail', entries: [{ id: 'uid-3', subject: 'New' }], replace: true }).removed, 1);
  assert.deepEqual(live.entries('workspace.loopia-mail').map((entry) => entry.id), ['uid-3']);
});

test('what was put is there at the next start, with its state and contents', (t) => {
  const { live, open } = setup(t);
  const kept = open();
  kept.put({ source: 'orders', entries: [{ id: 'A1', total: 12.5, content: 'Order text' }], state: { page: 4 } });
  kept.close();
  const again = open();
  assert.deepEqual(again.list().map((item) => [item.source, item.entries, item.state, item.by]), [['orders', 1, { page: 4 }, 'user']]);
  assert.deepEqual(again.info('orders').fields, ['total'], 'and the fields it declares');
  assert.equal(again.content(live.entries('workspace.orders')[0].body), 'Order text');
  assert.equal(again.put({ source: 'orders', entries: [{ id: 'A2', total: 3 }] }).entries, 2);
});

test('refusals name what is wrong', (t) => {
  const { open } = setup(t);
  const kept = open();
  assert.throws(() => kept.put({ source: 'Not A Name', entries: [] }), /short lowercase name/);
  assert.throws(() => kept.put({ source: 'git', entries: [] }), /taken by another source \(workspace\.git\)/);
  assert.throws(() => kept.put({ source: 'x', entries: [{ subject: 'no id' }] }), /entries\[0\] needs an id/);
  assert.throws(() => kept.put({ source: 'x', entries: [{ id: '1', body: 'text' }] }), /"body" is not a field name/);
  assert.throws(() => kept.put({ source: 'x', entries: [{ id: '1', tags: ['a'] }] }), /field tags must be text/);
  assert.throws(() => kept.put({ source: 'x', entries: [{ id: '1' }, { id: '1' }] }), /same id/);
  assert.throws(() => kept.put({ source: 'x', entries: [{ id: '1', note: 'n'.repeat(LIMITS.text + 1) }] }), /long text goes in content/);
  assert.throws(() => kept.put({ source: 'x', state: [1] }), /state must be an object/);
  assert.throws(() => kept.put({ source: 'x', entries: Array.from({ length: LIMITS.perCall + 1 }, (_, i) => ({ id: String(i) })) }), /at most 500 items/);
  assert.throws(() => kept.info('x'), /no source named x is kept in this book\. Kept sources: none/);
  assert.equal(kept.has('x'), false, 'a refused first put leaves no source behind');
  assert.equal(kept.content({ kind: 'git.diff', id: 'x' }), undefined, 'another kind of reference is not its to answer');
});

test('a source holds a bounded number of entries; dropping it removes everything kept for it', (t) => {
  const { dir, live, open } = setup(t);
  const kept = open();
  for (let from = 0; from < LIMITS.entries; from += LIMITS.perCall)
    kept.put({ source: 'big', entries: Array.from({ length: LIMITS.perCall }, (_, i) => ({ id: 'e' + (from + i) })) });
  assert.throws(() => kept.put({ source: 'big', entries: [{ id: 'one-more' }] }), /at most 5000 entries/);
  assert.equal(kept.put({ source: 'big', entries: [{ id: 'one-more', content: 'kept' }], remove: ['e0'] }).entries, LIMITS.entries);
  assert.deepEqual(kept.drop('big'), { dropped: 'big', entries: LIMITS.entries });
  assert.deepEqual([kept.list(), live.entries('workspace.big')], [[], []]);
  assert.deepEqual(fs.existsSync(path.join(dir, 'kept', 'big')) ? fs.readdirSync(path.join(dir, 'kept', 'big')) : [], []);
});
