// The library of book files, sealing a protected book whole, and the password commands.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const bookFile = require('./librorum-file.cjs');
const sealing = require('./book-crypto.cjs');
const { Library } = require('./library.cjs');
const { windows } = require('../runtime/platform.cjs').current;
const { Runtime, runtimeRoot } = require('./book-session.cjs');
const { BooksHost } = require('./books-host.cjs');
const { Canvas } = require('../canvas/blocks/canvas.cjs');

const kdf = { N: 2 ** 10, r: 8, p: 1 };   // cheap for tests; the app uses 2^16
const SECRET = 'Kept between these covers';
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'adam-library-'));
// Every byte of every file under dir, to look for plaintext.
const everything = (dir) => !fs.existsSync(dir) ? Buffer.alloc(0) : Buffer.concat(fs.readdirSync(dir, { recursive: true }).map((name) => path.join(dir, String(name)))
  .filter((file) => fs.statSync(file).isFile()).map((file) => fs.readFileSync(file)));
const holds = (dir, text) => everything(dir).includes(Buffer.from(text));
function setup({ delayMs = 50 } = {}) {
  const dir = temp();
  const runtime = new Runtime(path.join(dir, 'runtime'));
  fs.mkdirSync(runtime.dir, { recursive: true });
  const library = new Library({ dir: path.join(dir, 'library'), runtime, kdf, delayMs });
  return { dir, runtime, library };
}
function write(file, text) {
  const db = bookFile.openBook(file);
  bookFile.documents(db).write('note', { text });
  db.exec('CREATE TABLE IF NOT EXISTS live_events (position INTEGER PRIMARY KEY, event TEXT)');
  db.prepare('INSERT INTO live_events (event) VALUES (?)').run(text);
  return db;
}

test('the library lists book files with their title and protection, and keeps a missing one listed', () => {
  const { library, dir } = setup();
  const a = library.create({ title: 'Alpha' });
  const b = library.create({ title: 'Beta' });
  assert.deepEqual(library.list().map((item) => [item.title, item.protected, item.missing]), [['Alpha', false, false], ['Beta', false, false]]);
  assert.equal(path.dirname(a.file), path.join(dir, 'library'));
  const elsewhere = path.join(dir, 'elsewhere.librorum');
  fs.renameSync(b.file, elsewhere);
  assert.equal(library.list().find((item) => item.id === b.id).missing, true, 'a moved file is listed as missing, not dropped');
  assert.throws(() => library.openPlain(library.entry(b.id)), (error) => error.code === 'MISSING' && /Open a \.librorum file/.test(error.message));
  const found = library.addFile(elsewhere);
  assert.equal(found.title, 'Beta');
  assert.notEqual(found.id, b.id, 'a book opened from elsewhere is an entry of its own');
  assert.throws(() => library.addFile(path.join(dir, 'library', 'library.json')), (error) => error.code === 'NOT_A_LIBRORUM');
  // The list is all the library holds.
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'library', 'library.json'), 'utf8'));
  assert.deepEqual(Object.keys(saved.books[0]).sort(), ['created', 'file', 'id', 'lastOpened', 'modified', 'protected', 'title']);
});

test('a protected book is sealed whole: nothing of it in the clear outside the runtime folder, changes sealed as they come, a wrong password or a changed byte reveal nothing', async () => {
  const { library, runtime, dir } = setup();
  const entry = library.create({ title: 'Diary' });
  bookFile.closeBook(write(entry.file, SECRET));
  assert.ok(holds(path.join(dir, 'library'), SECRET), 'a plain book is plain');
  const session = await library.protect(entry, 'open sesame');
  assert.equal(bookFile.kindOf(entry.file), 'sealed');
  assert.ok(!holds(path.join(dir, 'library'), SECRET), 'protected: the library folder has no plaintext');
  assert.deepEqual(bookFile.inspect(entry.file), { protected: true, id: entry.id, title: 'Diary', format: bookFile.FORMAT }, 'title and flag read without the password');
  assert.ok(session.dbFile.startsWith(runtime.dir), 'the decrypted copy is in the runtime folder');
  const db = bookFile.openBook(session.dbFile);
  session.attach(db);
  db.prepare('INSERT INTO live_events (event) VALUES (?)').run('Written while open');
  // Sealed shortly after the change, without being asked.
  const before = fs.statSync(entry.file).mtimeMs;
  for (let n = 0; n < 100 && fs.statSync(entry.file).mtimeMs === before; n++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.notEqual(fs.statSync(entry.file).mtimeMs, before, 'resealed after the change');
  assert.ok(!holds(path.join(dir, 'library'), 'Written while open'));
  const opened = await sealing.unseal(fs.readFileSync(entry.file), 'open sesame');
  assert.ok(opened.plain.includes(Buffer.from('Written while open')), 'the sealed file has the change');
  bookFile.closeBook(db);
  await session.close();
  assert.ok(!fs.existsSync(session.runtimeDir), 'closing removes the runtime folder');
  assert.equal(session.sealed, null, 'and drops the key');
  await assert.rejects(library.unseal(entry, 'open sesam'), /^Error: Wrong password$/);
  const flipped = fs.readFileSync(entry.file);
  flipped[flipped.length - 5] ^= 1;
  fs.writeFileSync(path.join(dir, 'flipped.librorum'), flipped);
  await assert.rejects(sealing.unseal(flipped, 'open sesame'), /^Error: Wrong password$/);
  assert.ok(!fs.existsSync(runtime.folder(entry.id) + '/book.sqlite'), 'a wrong password writes nothing');
});

test('a seal is a consistent snapshot of the live database, not a copy of its WAL file', async () => {
  const { library } = setup({ delayMs: 60_000 });
  const entry = library.create({ title: 'Busy' });
  bookFile.closeBook(bookFile.openBook(entry.file));
  const session = await library.protect(entry, 'pw');
  const db = bookFile.openBook(session.dbFile);
  session.attach(db);
  db.exec('CREATE TABLE rows (n INTEGER, pad BLOB)');
  const insert = db.prepare('INSERT INTO rows VALUES (?, randomblob(2000))');
  for (let n = 0; n < 2000; n++) insert.run(n);   // all of it still in the WAL, none checkpointed
  const sealingNow = session.sealNow();
  for (let n = 2000; n < 2100; n++) insert.run(n);  // writes while the backup runs
  await sealingNow;
  const { plain, key } = await sealing.unseal(fs.readFileSync(entry.file), 'pw');
  key.fill(0);
  const copy = path.join(temp(), 'snapshot.sqlite');
  fs.writeFileSync(copy, plain);
  const check = new DatabaseSync(copy);
  assert.deepEqual(check.prepare('PRAGMA integrity_check').all().map((row) => row.integrity_check), ['ok']);
  const count = check.prepare('SELECT count(*) AS n FROM rows').get().n;
  assert.ok(count >= 2000 && count <= 2100, 'every committed row up to the snapshot: ' + count);
  check.close();
  bookFile.closeBook(db);
  await session.close();
});

// The crash is acted out by never closing the database, which this same process then still holds:
// on Windows a held file cannot be deleted (after a real crash nothing holds it), so it is checked on POSIX.
test('a crash while a protected book is open leaves no plaintext on disk; the next start wipes the leftover runtime folder and the book opens as of its last seal', { skip: windows && 'acts out a crash by leaving the database open, which Windows will not delete' }, async () => {
  const { library, runtime, dir } = setup({ delayMs: 60_000 });
  const entry = library.create({ title: 'Crash' });
  bookFile.closeBook(bookFile.openBook(entry.file));
  const session = await library.protect(entry, 'pw');
  const db = bookFile.openBook(session.dbFile);
  session.attach(db);
  db.exec('CREATE TABLE notes (text TEXT)');
  db.prepare('INSERT INTO notes VALUES (?)').run('sealed before the crash');
  await session.sealNow();
  db.prepare('INSERT INTO notes VALUES (?)').run('lost in the crash');
  // The process dies here: nothing is closed. Its runtime folder names a process that is gone.
  const dead = spawnSync(process.execPath, ['-e', '0']).pid;
  fs.writeFileSync(path.join(session.runtimeDir, 'owner.json'), JSON.stringify({ pid: dead, bookId: entry.id }));
  assert.ok(!holds(path.join(dir, 'library'), 'sealed before the crash'), 'nothing in the clear outside the runtime folder');
  // A folder of a process that is still running is left alone.
  const living = path.join(runtime.dir, 'someone-else');
  fs.mkdirSync(living);
  fs.writeFileSync(path.join(living, 'owner.json'), JSON.stringify({ pid: process.ppid, bookId: 'x' }));
  const swept = runtime.sweep();
  assert.deepEqual(swept.map((item) => [item.bookId, item.decrypted]), [[entry.id, true]]);
  assert.ok(!fs.existsSync(session.runtimeDir) && fs.existsSync(living));
  try { db.close(); } catch {}
  const reopened = new Library({ dir: path.join(dir, 'library'), runtime, kdf });
  const next = await reopened.openSealed(reopened.entry(entry.id), await reopened.unseal(reopened.entry(entry.id), 'pw'));
  const back = new DatabaseSync(next.dbFile, { readOnly: true });
  assert.deepEqual(back.prepare('SELECT text FROM notes').all().map((row) => row.text), ['sealed before the crash']);
  back.close();
  await next.close();
});

test('the runtime folder is memory-backed where there is one, and says so where there is none', () => {
  const where = runtimeRoot({ stateDir: '/x', env: { XDG_RUNTIME_DIR: os.tmpdir() }, platform: 'linux' });
  assert.equal(where.memoryBacked, true);
  assert.ok(where.dir.startsWith(os.tmpdir()));
  const none = runtimeRoot({ stateDir: '/x', env: {}, platform: 'darwin' });
  assert.equal(none.memoryBacked, false);
  assert.match(none.where, /may be on disk/);
  assert.notEqual(runtimeRoot({ stateDir: '/a', env: { XDG_RUNTIME_DIR: os.tmpdir() }, platform: 'linux' }).dir, where.dir, 'one per state folder');
});

test('sealing a book of tens of megabytes keeps the event loop free (measured)', async (t) => {
  const { library } = setup({ delayMs: 60_000 });
  const entry = library.create({ title: 'Large' });
  const seed = bookFile.openBook(entry.file);
  seed.exec('CREATE TABLE blobs (b BLOB)');
  const insert = seed.prepare('INSERT INTO blobs VALUES (randomblob(65536))');
  seed.exec('BEGIN');
  for (let n = 0; n < 640; n++) insert.run();   // 40 MiB
  seed.exec('COMMIT');
  bookFile.closeBook(seed);
  const session = await library.protect(entry, 'pw');
  const db = bookFile.openBook(session.dbFile);
  session.attach(db);
  db.prepare('INSERT INTO blobs VALUES (randomblob(10))').run();
  let worst = 0;
  let last = performance.now();
  const probe = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last - 5); last = now; }, 5);
  await session.sealNow();
  clearInterval(probe);
  const timing = session.timings.at(-1);
  t.diagnostic(`sealed ${(timing.bytes / 1048576).toFixed(1)} MiB: backup ${timing.backupMs.toFixed(0)} ms, encrypt ${timing.encryptMs.toFixed(0)} ms, total ${timing.totalMs.toFixed(0)} ms; longest event-loop stall ${worst.toFixed(0)} ms`);
  assert.ok(timing.bytes > 40 * 1048576);
  // Through the online backup the copy is made in steps. Where the book is held in memory instead
  // (no memory-backed folder: Windows) the snapshot is one call, and stalls for as long as it takes.
  // The bound is for a machine of one's own; a shared build runner (CI) is given more, since its
  // stalls are other tenants' as much as this code's.
  assert.ok(worst < (session.inMemory || windows || process.env.CI ? 5000 : 400), 'the longest stall was ' + worst.toFixed(0) + ' ms');
  bookFile.closeBook(db);
  const closing = performance.now();
  await session.close();
  t.diagnostic(`the seal at close (file already one piece): ${(performance.now() - closing).toFixed(0)} ms`);
});

// The password commands, as the user's footer menu calls them, with a stand-in workspace.
function host(library) {
  const opened = [];
  const books = new BooksHost({ library, kdf, openWorkspace: async ({ db, entry }) => {
    const canvas = new Canvas(db, { describe: entry });
    const workspace = { canvas, closed: false, db, call: async (name) => { if (workspace.closed) throw Error('closed'); if (name === 'canvas.read') return canvas.read(); throw Error('Unknown operation ' + name); },
      retitle: (title) => canvas.retitle(title), close: async () => { workspace.closed = true; canvas.close(); } };
    opened.push(workspace);
    return workspace;
  } });
  return { books, opened };
}

test('passwords: set, change, lock, unlock, remove, from the user\'s side only; a wrong one changes nothing', async () => {
  const { library, dir } = setup();
  const { books, opened } = host(library);
  await books.start();
  const first = books.entry;
  bookFile.documents(books.current.db).write('note', { text: SECRET });
  assert.throws(() => books.agentCall('book.setPassword', { password: 'x' }), (error) => error.code === 'UNKNOWN_OPERATION');
  await books.call('book.setPassword', { password: 'first' });
  assert.equal(opened[0].closed, true, 'the plain workspace closed before the book was sealed');
  assert.equal(books.current.session.protected, true);
  assert.ok(!holds(path.join(dir, 'library'), SECRET));
  await assert.rejects(books.call('book.setPassword', { password: 'second' }), /current password/);
  await assert.rejects(books.call('book.setPassword', { password: 'second', current: 'wrong' }), /Wrong password/);
  await books.call('book.setPassword', { password: 'second', current: 'first' });
  await books.call('book.lock');
  assert.equal(books.workspace, null, 'a locked book has no workspace');
  assert.deepEqual((await books.call('canvas.read')).locked, { bookId: first.id, title: first.title });
  await assert.rejects(books.call('canvas.search', {}), (error) => error.code === 'LOCKED');
  assert.equal(fs.readdirSync(library.runtime.dir).length, 0, 'locking removes the runtime folder');
  assert.ok(!holds(path.join(dir), SECRET), 'locked: the secret is nowhere under the app\'s folders');
  await assert.rejects(books.call('book.unlock', { password: 'first' }), /Wrong password/);
  assert.equal(books.workspace, null, 'still locked');
  await books.call('book.unlock', { password: 'second' });
  assert.equal(bookFile.documents(books.current.db).read('note').text, SECRET);
  assert.deepEqual((await books.call('book.list')).books.map((item) => [item.title, item.protected, item.locked]), [[first.title, true, false]]);
  await assert.rejects(books.call('book.removePassword', { current: 'first' }), /Wrong password/);
  await books.call('book.removePassword', { current: 'second' });
  assert.equal(bookFile.kindOf(first.file), 'plain');
  assert.equal(bookFile.documents(books.current.db).read('note').text, SECRET);
  await assert.rejects(books.call('book.lock'), /Only a book with a password/);
  // A locked book's title stays readable; it can be renamed only once it is unlocked.
  await books.call('book.setPassword', { password: 'p' });
  const other = await books.call('book.create', { title: 'Other' });
  assert.equal(books.entry.id, other.bookId);
  await assert.rejects(books.call('book.rename', { bookId: first.id, title: 'New name' }), (error) => error.code === 'LOCKED');
  assert.deepEqual((await books.call('book.list')).books.find((item) => item.bookId === first.id), { bookId: first.id, title: first.title, protected: true, current: false, locked: true,
    file: first.file, inLibrary: true, created: library.entry(first.id).created, modified: (await books.call('book.list')).books.find((item) => item.bookId === first.id).modified, lastOpened: library.entry(first.id).lastOpened });
  await books.close();
});

test('quitting with a protected book open seals its latest state and removes its runtime folder', async () => {
  const { library, dir } = setup({ delayMs: 60_000 });
  const { books } = host(library);
  await books.start();
  const entry = books.entry;
  await books.call('book.setPassword', { password: 'pw' });
  const runtimeDir = books.current.session.runtimeDir;
  bookFile.documents(books.current.db).write('note', { text: 'written just before quitting' });
  await books.close();
  assert.ok(!fs.existsSync(runtimeDir));
  assert.ok(!holds(path.join(dir, 'library'), 'written just before quitting'));
  const { plain, key } = await sealing.unseal(fs.readFileSync(entry.file), 'pw');
  key.fill(0);
  assert.ok(plain.includes(Buffer.from('written just before quitting')), 'the last change is in the sealed file');
  assert.equal(bookFile.kindOf(entry.file), 'sealed');
});

test('deleting a book: only by the user, never the only one, a protected one with its password; a file from elsewhere is only unlisted', async () => {
  const { library, dir } = setup();
  const { books, opened } = host(library);
  await books.start();
  const first = books.entry;
  assert.throws(() => books.agentCall('book.delete', { bookId: first.id }), (error) => error.code === 'UNKNOWN_OPERATION');
  await assert.rejects(books.call('book.delete', { bookId: first.id }), (error) => error.code === 'ONLY_BOOK');
  assert.ok(fs.existsSync(first.file), 'the only book is kept');
  // A second book, protected, then back to the first.
  const second = await books.call('book.create', { title: 'Second' });
  await books.call('book.setPassword', { password: 'pw' });
  const secondFile = library.entry(second.bookId).file;
  await books.call('book.open', { bookId: first.id });
  await assert.rejects(books.call('book.delete', { bookId: second.bookId }), (error) => error.code === 'PASSWORD_REQUIRED');
  await assert.rejects(books.call('book.delete', { bookId: second.bookId, password: 'wrong' }), /Wrong password/);
  assert.ok(fs.existsSync(secondFile), 'a wrong password deletes nothing');
  const gone = await books.call('book.delete', { bookId: second.bookId, password: 'pw' });
  assert.deepEqual([gone.title, gone.fileDeleted], ['Second', true]);
  assert.ok(!fs.existsSync(secondFile), 'its file was in the library folder, so it is deleted');
  assert.deepEqual((await books.call('book.list')).books.map((item) => item.bookId), [first.id]);
  // A book opened from elsewhere: deleting it, while it is open, opens the other and leaves its file.
  const outside = path.join(dir, 'elsewhere.librorum');
  bookFile.closeBook(bookFile.openBook(outside, { create: true, id: 'outside-id', title: 'Outside' }));
  const added = await books.call('book.openFile', { file: outside });
  assert.equal(books.entry.id, added.bookId);
  assert.equal((await books.call('book.list')).books.find((item) => item.bookId === added.bookId).inLibrary, false);
  const workspacesBefore = opened.length;
  const unlisted = await books.call('book.delete', { bookId: added.bookId });
  assert.equal(unlisted.fileDeleted, false);
  assert.match(unlisted.note, /stays at/);
  assert.deepEqual(unlisted.opened, { bookId: first.id, title: first.title });
  assert.ok(fs.existsSync(outside), 'a file opened from elsewhere stays');
  assert.equal(books.entry.id, first.id, 'the other book opened in its place');
  assert.equal(opened.length, workspacesBefore + 1);
  assert.equal(opened[workspacesBefore - 1].closed, true, 'the deleted book\'s workspace closed first');
  assert.equal(library.current, first.id);
  // Reloaded from its list, the library has only the first book.
  assert.deepEqual(new Library({ dir: library.dir, runtime: library.runtime, kdf }).state.books.map((item) => item.id), [first.id]);
  await books.close();
});

test('a seal that fails does not stop the seals after it', async () => {
  const { library } = setup({ delayMs: 60_000 });
  const entry = library.create({ title: 'Retry' });
  bookFile.closeBook(bookFile.openBook(entry.file));
  const session = await library.protect(entry, 'pw');
  const db = bookFile.openBook(session.dbFile);
  session.attach(db);
  db.exec('CREATE TABLE notes (text TEXT)');
  const real = session.sealOpen.bind(session);
  session.sealOpen = async () => { session.sealOpen = real; throw Error('the disk was full for a moment'); };
  await assert.rejects(session.sealNow(), /disk was full/);
  db.prepare('INSERT INTO notes VALUES (?)').run('written after the failed seal');
  await session.sealNow();
  const { plain, key } = await sealing.unseal(fs.readFileSync(entry.file), 'pw');
  key.fill(0);
  const copy = path.join(temp(), 'after.sqlite');
  fs.writeFileSync(copy, plain);
  const check = new DatabaseSync(copy);
  assert.equal(check.prepare('SELECT text FROM notes').get().text, 'written after the failed seal');
  check.close();
  bookFile.closeBook(db);
  await session.close();
});

test('a plain copy left by an interrupted password removal is deleted at the next start', async () => {
  const { library } = setup({ delayMs: 60_000 });
  const entry = library.create({ title: 'Left' });
  bookFile.closeBook(bookFile.openBook(entry.file));
  const session = await library.protect(entry, 'pw');
  await session.close();
  fs.writeFileSync(entry.file + '.plain', 'decrypted bytes');
  library.recover();
  assert.equal(fs.existsSync(entry.file + '.plain'), false);
  assert.equal(bookFile.kindOf(entry.file), 'sealed');
});

test('staged replacements tolerate short writes and preserve the destination on failure', (t) => {
  const { replaceFile } = require('./book-session.cjs');
  const dir = temp(), file = path.join(dir, 'book');
  const write = fs.writeSync;
  const mock = t.mock.method(fs, 'writeSync', (fd, bytes, offset, length) =>
    write(fd, bytes, offset, Math.min(2, length)));
  replaceFile(file, Buffer.from('complete'));
  for (const fail of [() => 0, () => { throw Error('disk full'); }]) {
    mock.mock.mockImplementation(fail);
    assert.throws(() => replaceFile(file, Buffer.from('replacement')), /finish writing|disk full/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'complete');
    assert.deepEqual(fs.readdirSync(dir), ['book']);
  }
});

test('startup can open another book when the last book is damaged', async () => {
  const { library } = setup();
  const bad = library.create({ title: 'Damaged' }), good = library.create({ title: 'Healthy' });
  fs.writeFileSync(bad.file, 'synthetic broken book');
  library.setCurrent(bad.id);
  const first = host(library).books;
  await first.start();
  assert.ok((await first.call('canvas.read')).locked.error);
  await first.call('book.open', { bookId: good.id });
  assert.equal(first.entry.id, good.id);
  await first.close();
  library.setCurrent(bad.id);
  const second = host(library).books;
  await second.start(good.file);
  assert.equal(second.entry.id, good.id);
  assert.ok(second.workspace);
  await second.close();
});

for (const inMemory of [false, true]) {
  test('retry or recover the latest seal after repeated close failures, inMemory=' + inMemory, async () => {
    const { library, dir } = setup({ delayMs: 60_000 });
    Object.defineProperty(library, 'inMemory', { value: inMemory });
    const books = host(library).books;
    await books.start();
    await books.call('book.setPassword', { password: 'pw' });
    const file = books.entry.file, session = books.current.session;
    bookFile.documents(books.current.db).write('last', 'last unsaved edit');
    // Make both the open seal and final seal fail at their normal destination.
    session.entry.file = path.join(dir, 'absent', 'no-book');
    const target = inMemory ? path.join(dir, 'recovered.librorum') : file;
    let prompts = 0, choices = 0;
    await require('../app/electron/quit-recovery.cjs').saveBeforeQuit(books, {
      async showMessageBox({ buttons }) {
        assert.equal(books.unsealed, session);
        assert.deepEqual(buttons, ['Retry save', 'Save encrypted copy…']);
        prompts++;
        assert.ok(prompts <= 3);
        if (!inMemory && prompts === 2) session.entry.file = file;
        return { response: inMemory && prompts > 1 ? 1 : 0 };
      },
      async showSaveDialog() {
        choices++;
        return choices === 1 ? { canceled: true } : { canceled: false, filePath: target };
      },
    });
    assert.equal(prompts, inMemory ? 3 : 2);
    assert.equal(choices, inMemory ? 2 : 0);
    const { plain, key } = await sealing.unseal(fs.readFileSync(target), 'pw');
    const recovered = bookFile.openImage(plain);
    assert.equal(bookFile.documents(recovered).read('last'), 'last unsaved edit');
    recovered.close(); plain.fill(0); key.fill(0);
  });
}

test('password setup detects damaged staged bytes before touching the original', async t => {
  const { library } = setup();
  const entry = library.create({ title: 'Stage verification' });
  const original = fs.readFileSync(entry.file);
  const write = fs.writeSync;
  t.mock.method(fs, 'writeSync', (fd, bytes, offset, length) => {
    const damaged = Buffer.from(bytes);
    damaged[damaged.length - 1] ^= 1;
    return write(fd, damaged, offset, length);
  });
  await assert.rejects(library.protect(entry, 'pw'), /password was not set/);
  assert.deepEqual(fs.readFileSync(entry.file), original);
  assert.equal(entry.protected, false);
});
