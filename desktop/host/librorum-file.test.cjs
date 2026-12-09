const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const bookFile = require('./librorum-file.cjs');
const { BookStore } = require('./book-store.cjs');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'adam-librorum-file-'));

test('a book file is marked as ours and versioned; a closed book is exactly one file that passes the integrity check', () => {
  const dir = temp();
  const file = path.join(dir, 'a.librorum');
  const db = bookFile.openBook(file, { create: true, id: 'b1', title: 'First', appVersion: '9.9' });
  assert.equal(db.prepare('PRAGMA application_id').get().application_id, bookFile.APPLICATION_ID);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, bookFile.FORMAT);
  assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal', 'open: WAL');
  assert.deepEqual({ ...bookFile.meta(db), created: undefined }, { id: 'b1', title: 'First', created: undefined, format: String(bookFile.FORMAT), written_by: '9.9' });
  bookFile.documents(db).write('settings', { a: 1 });
  db.exec("CREATE TABLE live_events (position INTEGER PRIMARY KEY, event TEXT); INSERT INTO live_events (event) VALUES ('x')");
  assert.ok(!fs.existsSync(file + '-shm'), 'the exclusive lock keeps the WAL index in memory: no -shm file');
  bookFile.closeBook(db);
  assert.deepEqual(fs.readdirSync(dir), ['a.librorum'], 'closed: one file, no -wal, no -shm');
  const check = new DatabaseSync(file, { readOnly: true });
  assert.deepEqual(check.prepare('PRAGMA integrity_check').all().map((row) => row.integrity_check), ['ok']);
  assert.equal(check.prepare('PRAGMA journal_mode').get().journal_mode, 'delete');
  check.close();
  assert.deepEqual(bookFile.inspect(file), { protected: false, id: 'b1', title: 'First', format: bookFile.FORMAT, created: bookFile.inspect(file).created });
});

test('a file that is not an Adam book, or one from a newer format, is refused by name', () => {
  const dir = temp();
  const other = path.join(dir, 'other.sqlite');
  const db = new DatabaseSync(other);
  db.exec('CREATE TABLE t (x)');
  db.close();
  assert.throws(() => bookFile.openBook(other), (error) => error.code === 'NOT_A_LIBRORUM');
  fs.writeFileSync(path.join(dir, 'text.librorum'), 'hello');
  assert.throws(() => bookFile.openBook(path.join(dir, 'text.librorum')), (error) => error.code === 'NOT_A_LIBRORUM');
  assert.throws(() => bookFile.openBook(path.join(dir, 'none.librorum')), (error) => error.code === 'MISSING');
  const newer = path.join(dir, 'newer.librorum');
  bookFile.closeBook(bookFile.openBook(newer, { create: true }));
  const raw = new DatabaseSync(newer);
  raw.exec('PRAGMA user_version = ' + (bookFile.FORMAT + 1));
  raw.close();
  assert.throws(() => bookFile.openBook(newer), (error) => error.code === 'NEWER_FORMAT' && /newer than this Adam reads/.test(error.message));
  fs.writeFileSync(path.join(dir, 'sealed.librorum'), Buffer.concat([bookFile.SEALED_MAGIC, Buffer.alloc(40)]));
  assert.throws(() => bookFile.openBook(path.join(dir, 'sealed.librorum')), (error) => error.code === 'SEALED');
});

test('an older format is brought up to date in place, step by step, each in a transaction', () => {
  const file = path.join(temp(), 'old.librorum');
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA application_id = ' + bookFile.APPLICATION_ID + '; CREATE TABLE keep (x); INSERT INTO keep VALUES (1)');
  raw.close();
  const db = bookFile.openBook(file);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, bookFile.FORMAT);
  assert.equal(db.prepare('SELECT x FROM keep').get().x, 1, 'what the file had is kept');
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'documents'").get());
  bookFile.closeBook(db);
  // A migration that fails leaves the file as it was.
  const broken = path.join(temp(), 'broken.librorum');
  const second = new DatabaseSync(broken);
  second.exec('PRAGMA application_id = ' + bookFile.APPLICATION_ID + "; CREATE TABLE widget (x)");
  second.close();
  assert.throws(() => bookFile.openBook(broken), (error) => error.code === 'MIGRATION_FAILED' && /unchanged/.test(error.message));
  const after = new DatabaseSync(broken, { readOnly: true });
  assert.equal(after.prepare('PRAGMA user_version').get().user_version, 0);
  after.close();
});

// A book as format 1 wrote it: a row per page.
function formatOne(file, pages) {
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA application_id = ' + bookFile.APPLICATION_ID + `; PRAGMA user_version = 1;
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE documents (name TEXT PRIMARY KEY, body TEXT NOT NULL, modified TEXT NOT NULL);
    CREATE TABLE files (path TEXT PRIMARY KEY, bytes BLOB NOT NULL, size INTEGER NOT NULL, hash TEXT NOT NULL, modified TEXT NOT NULL);
    CREATE TABLE book (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL, chapter_id TEXT NOT NULL, created TEXT NOT NULL, modified TEXT NOT NULL);
    CREATE TABLE chapter (id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, page_id TEXT NOT NULL);
    CREATE TABLE page (id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapter(id), position INTEGER NOT NULL, blocks TEXT NOT NULL);
    CREATE INDEX page_by_chapter ON page(chapter_id, position);
    CREATE TABLE widget (id TEXT PRIMARY KEY, kind TEXT NOT NULL, page_id TEXT, position INTEGER NOT NULL, placement TEXT NOT NULL, definition TEXT, settings TEXT NOT NULL, state TEXT, extra TEXT);
    CREATE INDEX widget_by_page ON widget(page_id);
    INSERT INTO book VALUES ('b', 'Old book', 7, 'c1', 'then', 'then');
    INSERT INTO chapter VALUES ('c1', 0, 'One', 'p2'), ('c2', 1, 'Two', 'p3');
    INSERT INTO widget VALUES ('w', 'widget', 'p2', 0, '{"kind":"page","pageId":"p2","column":1,"top":0}', NULL, 'null', NULL, NULL);`);
  const insert = raw.prepare('INSERT INTO page VALUES (?,?,?,?)');
  for (const [id, chapter, position, blocks] of pages) insert.run(id, chapter, position, blocks);
  raw.close();
}
const line = (id, text, extra = {}) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: [] }], ...extra });

test('format 2: a chapter\'s page rows become its one text, cut where the pages were, and read back as they were', () => {
  const file = path.join(temp(), 'pages.librorum');
  const one = [line('a', 'first'), line('b', 'a paragraph cut in ', { logicalId: 'b' })];
  const two = [line('b2', 'two', { logicalId: 'b' }), line('c', 'last')];
  // Written out of order, with an empty page between: the order is the pages' positions.
  formatOne(file, [['p2', 'c1', 2, JSON.stringify(two)], ['p1', 'c1', 0, JSON.stringify(one)], ['pe', 'c1', 1, '[]'], ['p3', 'c2', 0, JSON.stringify([line('d', 'other chapter')])]]);
  // The step by itself (opening the book would go on to format 3).
  const raw = new DatabaseSync(file);
  BookStore.toText(raw);
  assert.equal(raw.prepare("SELECT 1 FROM sqlite_master WHERE name IN ('page', 'page_by_chapter')").get(), undefined, 'the page rows are gone');
  const store = new BookStore(raw, { readOnly: true });
  assert.deepEqual(store.text('c1'), { blocks: [...one, ...two], cuts: [{ id: 'p1', at: 0 }, { id: 'pe', at: 2 }, { id: 'p2', at: 2 }] }, 'nothing joined or dropped');
  assert.deepEqual(store.pages('c1'), [{ id: 'p1', blocks: one }, { id: 'pe', blocks: [] }, { id: 'p2', blocks: two }]);
  assert.deepEqual(raw.prepare('SELECT id, page_id, json_array_length(cuts) AS pages FROM chapter ORDER BY position').all().map((row) => [row.id, row.page_id, row.pages]), [['c1', 'p2', 3], ['c2', 'p3', 1]]);
  raw.close();
});

test('format 3: the cuts layout made go; split paragraphs are whole, a widget keeps its text, the reader their place', () => {
  const file = path.join(temp(), 'flow.librorum');
  const one = [line('a', 'first'), line('b', 'a paragraph cut in ', { logicalId: 'b' })];
  const two = [line('b2', 'two', { logicalId: 'b' }), line('c', 'last')];
  formatOne(file, [['p1', 'c1', 0, JSON.stringify(one)], ['pe', 'c1', 1, '[]'], ['p2', 'c1', 2, JSON.stringify(two)], ['p3', 'c2', 0, JSON.stringify([line('d', 'other chapter')])]]);
  const db = bookFile.openBook(file);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 3);
  const store = new BookStore(db);
  assert.deepEqual(store.pages('c1'), [{ id: 'p1', blocks: [line('a', 'first'), line('b', 'a paragraph cut in two'), line('c', 'last')] }]);
  assert.deepEqual(store.pages('c2'), [{ id: 'p3', blocks: [line('d', 'other chapter')] }]);
  assert.deepEqual(store.chapters().map((chapter) => [chapter.id, chapter.pageId, chapter.blockId, chapter.pages]), [['c1', 'p1', 'b', 1], ['c2', 'p3', 'd', 1]], 'the reader was on the page that began in that paragraph');
  const view = store.view();
  assert.deepEqual([view.book.revision, view.panels.map((panel) => panel.placement)], [7, [{ kind: 'page', pageId: 'p1', column: 1, top: 0, blockId: 'b' }]]);
  assert.equal(db.prepare("SELECT page_id FROM widget WHERE id = 'w'").get().page_id, 'p1');
  bookFile.closeBook(db);
});

test('format 2: a book whose pages cannot be read is left in format 1, rows and all', () => {
  const file = path.join(temp(), 'torn.librorum');
  formatOne(file, [['p1', 'c1', 0, JSON.stringify([line('a', 'kept')])], ['p2', 'c1', 1, '[{"id":"b"'], ['p3', 'c2', 0, '[]']]);
  assert.throws(() => bookFile.openBook(file), (error) => error.code === 'MIGRATION_FAILED' && /format 2/.test(error.message));
  const after = new DatabaseSync(file, { readOnly: true });
  assert.equal(after.prepare('PRAGMA user_version').get().user_version, 1);
  assert.equal(after.prepare('SELECT count(*) AS n FROM page').get().n, 3);
  assert.equal(after.prepare("SELECT count(*) AS n FROM pragma_table_info('chapter') WHERE name IN ('blocks', 'cuts')").get().n, 0);
  after.close();
});

test('one process at a time: a book open here cannot be opened again', () => {
  const file = path.join(temp(), 'busy.librorum');
  const db = bookFile.openBook(file, { create: true });
  bookFile.documents(db).write('x', 1);
  assert.throws(() => bookFile.openBook(file), (error) => error.code === 'BUSY' || error.code === 'UNREADABLE');
  bookFile.closeBook(db);
});

test('documents and kept files are rows; writes are atomic and kept files are materialised only on demand', () => {
  const dir = temp();
  const db = bookFile.openBook(path.join(dir, 'k.librorum'), { create: true });
  const docs = bookFile.documents(db);
  assert.equal(docs.read('missing'), undefined);
  assert.throws(() => docs.of('missing').read(), (error) => error.code === 'ENOENT');
  docs.of('wallet').write({ credentials: [1] });
  assert.deepEqual(docs.read('wallet'), { credentials: [1] });
  db.exec('BEGIN');
  docs.write('wallet', { credentials: [] });
  db.exec('ROLLBACK');
  assert.deepEqual(docs.read('wallet'), { credentials: [1] }, 'part of the transaction around it');
  const files = bookFile.files(db, { runtimeDir: path.join(dir, 'runtime') });
  files.write('results/res-1.txt', 'line one\nline two');
  assert.equal(files.read('results/res-1.txt').toString(), 'line one\nline two');
  assert.equal(files.stat('results/res-1.txt').hash, bookFile.sha256(Buffer.from('line one\nline two')));
  assert.ok(!fs.existsSync(path.join(dir, 'runtime')), 'nothing is written out until asked');
  const out = files.materialise('results/res-1.txt');
  assert.equal(out, path.join(dir, 'runtime', 'files', 'results', 'res-1.txt'));
  assert.equal(fs.readFileSync(out, 'utf8'), 'line one\nline two');
  const inner = bookFile.within(files, 'results/');
  assert.deepEqual(inner.list().map((item) => item.path), ['res-1.txt']);
  assert.throws(() => files.write('../escape', 'x'), /Invalid kept file path/);
  bookFile.closeBook(db);
});

test('only the current marks are read: another application id or seal mark, or a header of another version, is not a book', async () => {
  const sealing = require('./book-crypto.cjs');
  const file = path.join(temp(), 'other.librorum');
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA application_id = ' + 0x48424f4b + '; CREATE TABLE t (x)');
  raw.close();
  assert.throws(() => bookFile.openBook(file), (error) => error.code === 'NOT_A_LIBRORUM');
  const key = await sealing.newKey('pw', { N: 2 ** 10, r: 8, p: 1 }, { id: 'e1', title: 'Current', format: 1 });
  const sealed = sealing.seal(Buffer.from('plain bytes'), key);
  assert.equal(sealed.subarray(0, 16).toString('latin1'), 'HARNESS-LIBRORUM');
  const marked = Buffer.concat([Buffer.from('ADAM-BOOK\u0000\u0001', 'latin1'), sealed.subarray(18)]);
  assert.equal(sealing.isSealed(marked), false);
  fs.writeFileSync(file + '.sealed', marked);
  assert.equal(bookFile.kindOf(file + '.sealed'), 'foreign');
  const v1 = sealing.seal(Buffer.from('plain bytes'), { key: key.key, header: { ...key.header, v: 1 } });
  assert.throws(() => sealing.parse(v1), /not a sealed Adam book/);
});

for (const version of [1, 2]) {
  test('book.openFile migrates an unlisted format-' + version + ' book and preserves its content', async () => {
    const { Library } = require('./library.cjs');
    const { Runtime } = require('./book-session.cjs');
    const { BooksHost } = require('./books-host.cjs');
    const dir = temp(), file = path.join(dir, 'external.librorum');
    formatOne(file, [['p1', 'c1', 0, '[]'], ['p2', 'c1', 1, JSON.stringify([line('anchor', 'Read here')])], ['p3', 'c2', 0, '[]']]);
    if (version === 2) {
      const db = new DatabaseSync(file);
      BookStore.toText(db);
      db.exec('PRAGMA user_version=2');
      db.close();
    }
    const library = new Library({ dir: path.join(dir, 'library'), runtime: new Runtime(path.join(dir, 'runtime')) });
    const books = new BooksHost({ library, openWorkspace: async () => ({ close() {} }) });
    await books.call('book.openFile', { file });
    await books.close();
    const db = bookFile.openBook(file, { readOnly: true });
    try {
      const store = new BookStore(db, { readOnly: true });
      assert.equal(store.pages('c1')[0].blocks[0].runs[0].text, 'Read here');
      assert.equal(store.chapters()[0].blockId, 'anchor');
      assert.equal(store.view().panels[0].placement.blockId, 'anchor');
    } finally { db.close(); }
  });
}
