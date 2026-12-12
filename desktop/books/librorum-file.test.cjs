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

const { formatOne } = require('../test/fixtures/format-one.cjs');
const N = require('../canvas/blocks/nodes.mjs');
const line = (id, text, extra = {}) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: [] }], ...extra });
// A block as format 9 keeps it, without the block of the page it is in.
const bare = (blocks) => blocks.map(({ node: _node, ...block }) => block);
const nodeOf = (store, chapterId, blockId) => { const block = store.blocks(chapterId).find((item) => item.id === blockId); return store.nodes(chapterId).find((node) => node.id === block?.node); };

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
  const text = (id) => { const row = raw.prepare('SELECT blocks, cuts FROM chapter WHERE id = ?').get(id); return { blocks: JSON.parse(row.blocks), cuts: JSON.parse(row.cuts) }; };
  assert.deepEqual(text('c1'), { blocks: [...one, ...two], cuts: [{ id: 'p1', at: 0 }, { id: 'pe', at: 2 }, { id: 'p2', at: 2 }] }, 'nothing joined or dropped');
  assert.deepEqual(text('c2'), { blocks: [line('d', 'other chapter')], cuts: [{ id: 'p3', at: 0 }] });
  assert.deepEqual(raw.prepare('SELECT id, page_id, json_array_length(cuts) AS pages FROM chapter ORDER BY position').all().map((row) => [row.id, row.page_id, row.pages]), [['c1', 'p2', 3], ['c2', 'p3', 1]]);
  raw.close();
});

test('format 1 to 6: split paragraphs are whole, the pages go, a widget keeps its text, the reader their place', () => {
  const file = path.join(temp(), 'flow.librorum');
  const one = [line('a', 'first'), line('b', 'a paragraph cut in ', { logicalId: 'b' })];
  const two = [line('b2', 'two', { logicalId: 'b' }), line('c', 'last')];
  formatOne(file, [['p1', 'c1', 0, JSON.stringify(one)], ['pe', 'c1', 1, '[]'], ['p2', 'c1', 2, JSON.stringify(two)], ['p3', 'c2', 0, JSON.stringify([line('d', 'other chapter')])]]);
  const db = bookFile.openBook(file);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, bookFile.FORMAT);
  const store = new BookStore(db);
  assert.deepEqual(bare(store.blocks('c1')), [line('a', 'first'), line('b', 'a paragraph cut in two'), line('c', 'last')]);
  assert.deepEqual(bare(store.blocks('c2')), [line('d', 'other chapter')]);
  assert.deepEqual(store.chapters().map((chapter) => [chapter.id, chapter.pageId, chapter.pages]), [['c1', nodeOf(store, 'c1', 'b').page, 1], ['c2', nodeOf(store, 'c2', 'd').page, 1]], 'the reader is on the page of the block they were at');
  const view = store.view();
  assert.deepEqual([view.book.revision, view.panels.map((panel) => panel.placement)], [7, [{ kind: 'page' }]]);
  assert.equal(store.nodes('c1').find((node) => node.id === 'w').type, 'widget', 'the widget is a block of the page');
  assert.equal(db.prepare("SELECT chapter_id FROM widget WHERE id = 'w'").get().chapter_id, 'c1');
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name IN ('page', 'content_alias')").get(), undefined);
  assert.equal(db.prepare("SELECT count(*) AS n FROM pragma_table_info('block') WHERE name = 'anchor'").get().n, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM pragma_table_info('widget') WHERE name = 'page_id'").get().n, 0);
  bookFile.closeBook(db);
});

test('a book in the ordered rows of format 4 keeps its text and reading position; the page marks and aliases go', () => {
  const file = path.join(temp(), 'ordered.librorum');
  const first = line('root', 'First ', { logicalId: 'root' });
  const tail = line('tail', 'second', { logicalId: 'root' });
  formatOne(file, [['p1', 'c1', 0, JSON.stringify([first])], ['p2', 'c1', 1, JSON.stringify([tail])],
    ['p3', 'c2', 0, JSON.stringify([line('other', 'Another chapter')])]]);
  const old = new DatabaseSync(file);
  require('../canvas/blocks/chapter-blocks.cjs').migrate(old);
  old.exec('PRAGMA user_version=4');
  assert.ok(old.prepare('SELECT count(*) AS n FROM content_alias').get().n > 0, 'the old book had aliases');
  const original = old.prepare("SELECT chapter_id, id, body FROM block WHERE body IS NOT NULL AND kind != 'panelRef' ORDER BY chapter_id,position").all().map((row) => ({ ...row }));
  old.close();
  const db = bookFile.openBook(file);
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, bookFile.FORMAT);
    assert.deepEqual(db.prepare('SELECT chapter_id, id, body FROM block ORDER BY chapter_id,position').all().map((row) => ({ ...row, body: JSON.stringify(bare([JSON.parse(row.body)])[0]) })), original, 'the text rows, in order');
    assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'content_alias'").get(), undefined);
    const store = new BookStore(db);
    const view = store.view();
    assert.deepEqual(bare(view.blocks), [line('root', 'First second')]);
    assert.equal(view.chapter.pageId, nodeOf(store, 'c1', 'root').page);
    assert.deepEqual(store.locate('root'), { chapterId: 'c1' });
    assert.equal(store.locate('tail'), null);
    assert.deepEqual(view.panels.map((panel) => [panel.id, panel.placement]), [['w', { kind: 'page' }]]);
    assert.deepEqual(bare(store.blocks('c2')), [line('other', 'Another chapter')]);
  } finally { bookFile.closeBook(db); }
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

test('format 5 rolls back inconsistent shared widget definitions without losing either placement', t => {
  const dir = temp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'conflicting.librorum');
  fs.copyFileSync(path.join(__dirname, '../test/fixtures/structure-baseline/canvas.librorum'), file);
  const old = new DatabaseSync(file);
  const widget = old.prepare("SELECT * FROM widget WHERE kind='widget' LIMIT 1").get();
  const extra = JSON.stringify({ widgetId: widget.id });
  old.prepare('INSERT INTO widget(id,kind,page_id,position,placement,definition,settings,state,extra) SELECT ?,kind,page_id,position,placement,?,settings,state,? FROM widget WHERE id=?')
    .run('conflicting-placement', '{"elements":[]}', extra, widget.id);
  old.close();
  assert.throws(() => bookFile.openBook(file), error =>
    error.code === 'MIGRATION_FAILED' && /Conflicting definitions/.test(error.message));
  const inspect = new DatabaseSync(file, { readOnly: true });
  assert.equal(inspect.prepare('PRAGMA user_version').get().user_version, 4);
  assert.equal(inspect.prepare("SELECT name FROM sqlite_schema WHERE name='widget_resource'").get(), undefined);
  assert.equal(inspect.prepare('SELECT definition FROM widget WHERE id=?').get(widget.id).definition, widget.definition);
  assert.equal(inspect.prepare('SELECT definition FROM widget WHERE id=?').get('conflicting-placement').definition, '{"elements":[]}');
  inspect.close();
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
      assert.equal(db.prepare('PRAGMA user_version').get().user_version, bookFile.FORMAT);
      assert.deepEqual(bare(store.blocks('c1')), [line('anchor', 'Read here')], 'the empty page before it is gone');
      assert.deepEqual([store.blocks('c2').length, store.chapters()[1].pages], [0, 0], 'an empty chapter has no page yet');
      assert.equal(store.chapters()[0].pageId, nodeOf(store, 'c1', 'anchor').page);
      assert.deepEqual(store.view().panels[0].placement, { kind: 'page' });
      assert.equal(store.nodes('c1').find((node) => node.id === 'w')?.page, nodeOf(store, 'c1', 'anchor').page, 'the widget is on the page of its block');
      assert.equal(db.prepare("SELECT chapter_id FROM widget WHERE id = 'w'").get().chapter_id, 'c1');
    } finally { db.close(); }
  });
}

test('format 8 to 9: a chapter becomes pages of blocks; what stood free keeps its place; a widget is a block of its page; columns go', () => {
  const file = path.join(temp(), 'eight.librorum');
  formatOne(file, [['p1', 'c1', 0, JSON.stringify([line('a', 'x')])], ['p3', 'c2', 0, JSON.stringify([line('d', 'other chapter')])]]);
  // Brought to format 8 a step at a time, as the book file does.
  const raw = new DatabaseSync(file);
  BookStore.toText(raw); BookStore.toFlow(raw); BookStore.toOrderedBlocks(raw);
  if (!raw.prepare("SELECT 1 FROM pragma_table_info('chapter') WHERE name='block_id'").get()) raw.exec('ALTER TABLE chapter ADD COLUMN block_id TEXT');
  require('../widgets/resources.cjs').migrateResources(raw); BookStore.toBlocks(raw); BookStore.toCanvases(raw); BookStore.toBlockTimes(raw);
  // A chapter as format 8 had it: a title, a long text that flowed, and a note that stood free.
  const long = Array.from({ length: 60 }, (_, i) => 'sentence ' + i + ' of a long text that flowed from column to column').join('. ');
  const rows = [{ id: 'h', kind: 'heading1', align: 'left', runs: [{ text: 'Notes', marks: [] }] }, line('a', long, { columns: 2 }), line('free', 'A note', { place: { x: 0.6, w: 0.3 }, at: 0.1 })];
  raw.prepare('DELETE FROM block WHERE chapter_id = ?').run('c1');
  const put = raw.prepare('INSERT INTO block (chapter_id, position, id, body) VALUES (?,?,?,?)');
  rows.forEach((row, index) => put.run('c1', index, row.id, JSON.stringify(row)));
  raw.prepare("UPDATE block SET created_at = 111, edited_at = 222 WHERE chapter_id = 'c1'").run();
  raw.prepare("UPDATE chapter SET block_id = 'a', canvases = ? WHERE id = 'c1'").run(JSON.stringify({ '': { columns: 3 } }));
  raw.prepare("UPDATE widget SET chapter_id = 'c1', placement = ? WHERE id = 'w'").run(JSON.stringify({ kind: 'page', blockId: 'a', flow: 'after', column: 2, top: 0.1 }));
  raw.exec('PRAGMA user_version = 8');
  raw.close();

  const db = bookFile.openBook(file);
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, bookFile.FORMAT);
    const store = new BookStore(db);
    const pages = store.pages('c1'), nodes = store.nodes('c1'), blocks = store.blocks('c1');
    assert.ok(pages.length >= 1);
    assert.ok(blocks.every((block) => nodes.some((node) => node.id === block.node)), 'every block is in a block of a page');
    assert.ok(nodes.every((node) => pages.some((page) => page.id === node.page)), 'every block of a page is on a page of its chapter');
    for (const page of pages) assert.equal(N.pageRefusal(nodes.filter((node) => node.page === page.id)), '', 'nothing overlaps, nothing is off the page');
    for (const block of blocks) for (const key of ['columns', 'place', 'at', 'canvas', 'text']) assert.equal(block[key], undefined, key + ' is not kept on a block');
    // The note stood free: it keeps its place, as the page's centre is (0, 0).
    const note = nodeOf(store, 'c1', 'free');
    assert.deepEqual([note.x, note.y, note.width], [0.1, -0.4, 0.3]);
    // The whole text is there, in order, whatever was cut.
    const text = blocks.filter((block) => block.id !== 'free' && block.id !== 'h').map((block) => block.runs.map((run) => run.text).join('')).join(' ').replace(/\s+/g, ' ');
    assert.equal(text, long);
    // Every block keeps when it was made and last edited, the parts of a cut paragraph too.
    assert.equal(db.prepare("SELECT count(*) AS n FROM block WHERE chapter_id = 'c1' AND (created_at IS NOT 111 OR edited_at IS NOT 222)").get().n, 0);
    // The widget is a block of its page, and its placement keeps none of the text's or the columns'.
    assert.equal(nodes.find((node) => node.id === 'w').type, 'widget');
    assert.deepEqual(store.view().panels.find((panel) => panel.id === 'w').placement, { kind: 'page' });
    assert.equal(store.chapters()[0].pageId, nodeOf(store, 'c1', 'a').page, 'the reader is at the page of the block they were at');
    for (const column of ['block_id', 'canvases']) assert.equal(db.prepare("SELECT count(*) AS n FROM pragma_table_info('chapter') WHERE name = ?").get(column).n, 0, column + ' goes');
  } finally { bookFile.closeBook(db); }
});
