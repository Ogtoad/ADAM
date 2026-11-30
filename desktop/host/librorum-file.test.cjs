const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const bookFile = require('./librorum-file.cjs');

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
  second.exec('PRAGMA application_id = ' + bookFile.APPLICATION_ID + "; CREATE TABLE page (x)");
  second.close();
  assert.throws(() => bookFile.openBook(broken), (error) => error.code === 'MIGRATION_FAILED' && /unchanged/.test(error.message));
  const after = new DatabaseSync(broken, { readOnly: true });
  assert.equal(after.prepare('PRAGMA user_version').get().user_version, 0);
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
