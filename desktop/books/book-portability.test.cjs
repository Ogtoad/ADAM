// A book made under one platform's conventions opens under the other's: a .librorum file written
// on Linux (a protected book sealed from a WAL-mode database in a memory-backed runtime folder,
// kept files under forward-slash paths) opens where the runtime folder is not memory-backed and
// the protected book is held in memory (what Windows does, book-session.cjs), with its kept-file
// names written out under names Windows accepts (a fake Windows platform), and back again.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bookFile = require('./librorum-file.cjs');
const { Library } = require('./library.cjs');
const { Runtime } = require('./book-session.cjs');
const { platformFor, windowsSegment } = require('../runtime/platform.cjs');

const kdf = { N: 2 ** 10, r: 8, p: 1 };
const SECRET = 'Only between these covers';
const KEPT = ['browser-har/session-1.har', 'results/res-1.json', 'notes/Q3: plan?.txt', 'notes/CON', 'notes/Readme.md', 'notes/README.md', 'deep/a/b/c/trailing.'];
// Every byte of every file under dir, to look for plaintext.
const holds = (dir, text) => fs.existsSync(dir) && fs.readdirSync(dir, { recursive: true }).map((name) => path.join(dir, String(name)))
  .filter((file) => fs.statSync(file).isFile()).some((file) => fs.readFileSync(file).includes(Buffer.from(text)));
// A library over the same folder with a runtime root that is (Linux) or is not (Windows) memory-backed.
const libraryOn = (dir, memoryBacked) => {
  const root = { dir: path.join(dir, memoryBacked ? 'tmpfs' : 'temp'), memoryBacked, where: memoryBacked ? 'tmpfs' : '%TEMP%' };
  fs.mkdirSync(root.dir, { recursive: true });
  return new Library({ dir: path.join(dir, 'library'), runtime: new Runtime(root), kdf, delayMs: 20 });
};
const reopen = async (library, entry) => library.openSealed(entry, await library.unseal(entry, 'correct horse'));

test('a protected book sealed on Linux opens held in memory (Windows), keeps its paths, and opens on Linux again', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-portable-'));
  // Linux: made, filled, protected, changed while open and sealed from the WAL-mode database.
  const linux = libraryOn(dir, true);
  const made = linux.create({ title: 'Q3: plan/draft' });
  const db = bookFile.openBook(made.file);
  const files = bookFile.files(db);
  for (const name of KEPT) files.write(name, name + ' ' + SECRET);
  bookFile.closeBook(db);
  let session = await linux.protect(linux.entry(made.id), 'correct horse');
  assert.equal(session.inMemory, false);
  let open = session.openDatabase();
  session.attach(open);
  bookFile.documents(open).write('note', { text: SECRET, from: 'linux' });
  await session.sealNow();
  const sealed = fs.readFileSync(made.file);
  assert.equal(bookFile.kindOf(made.file), 'sealed');
  session.detach(); session.closeDatabase(open); await session.close();

  // Windows conventions: the runtime folder is on disk, so the decrypted book stays in memory.
  const windows = libraryOn(dir, false);
  const entry = windows.entry(made.id);
  session = await reopen(windows, entry);
  assert.equal(session.inMemory, true);
  assert.equal(session.dbFile, null);
  assert.equal(session.filesDir, null, 'its kept files are not written out');
  open = session.openDatabase({ id: entry.id, title: entry.title });
  session.attach(open);
  assert.deepEqual(bookFile.documents(open).read('note'), { text: SECRET, from: 'linux' });
  assert.equal(bookFile.meta(open).title, 'Q3: plan/draft');
  const kept = bookFile.files(open);
  assert.deepEqual(kept.list().map((item) => item.path), [...KEPT].sort(), 'kept-file paths stay forward-slash book paths');
  for (const name of KEPT) assert.equal(kept.read(name).toString(), name + ' ' + SECRET);
  // Written out on Windows, each name is a valid file name of its own (case differences included).
  const win = platformFor({ platform: 'win32', env: { TEMP: 'C:\\Temp' } });
  const targets = KEPT.map((name) => win.keptFileTarget('C:\\Temp\\adam-x\\book\\files', name));
  for (const name of KEPT) for (const segment of name.split('/')) assert.doesNotMatch(windowsSegment(segment), /[<>:"|?*]|[. ]$|^con$/i);
  assert.equal(new Set(targets).size, KEPT.length);
  assert.equal(new Set(targets.map(win.pathKey)).size, KEPT.length - 1, 'Readme.md and README.md are one name to Windows; materialise gives the second a suffix');
  // Changed and sealed from memory; nothing decrypted reached the runtime folder.
  bookFile.documents(open).write('note', { text: SECRET, from: 'windows' });
  await session.sealNow();
  assert.notDeepEqual(fs.readFileSync(made.file), sealed);
  assert(!holds(windows.runtime.root.dir, SECRET), 'the runtime folder holds no plaintext');
  session.detach(); session.closeDatabase(open); await session.close();
  assert(!holds(dir, SECRET), 'no plaintext anywhere on disk once it is closed');

  // And back on Linux, from the book sealed out of memory.
  session = await reopen(linux, linux.entry(made.id));
  open = session.openDatabase();
  assert.deepEqual(bookFile.documents(open).read('note'), { text: SECRET, from: 'windows' });
  assert.deepEqual(bookFile.integrity(open), ['ok']);
  session.closeDatabase(open); await session.close();
});

test('a plain book is the same file on both platforms; its kept files get platform-valid names when written out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-portable-'));
  const linux = libraryOn(dir, true);
  const made = linux.create({ title: 'Plain' });
  let db = bookFile.openBook(made.file);
  for (const name of KEPT) bookFile.files(db).write(name, name);
  bookFile.closeBook(db);
  // A closed book is one rollback-journal file: no -wal or -shm beside it to copy along.
  assert.deepEqual(fs.readdirSync(path.dirname(made.file)).filter((name) => name.startsWith(path.basename(made.file))), [path.basename(made.file)]);
  const windows = libraryOn(dir, false);
  const session = windows.openPlain(windows.entry(made.id));
  assert.equal(session.inMemory, false, 'only protected books are held in memory');
  assert.equal(session.filesDir, session.runtimeDir);
  db = session.openDatabase();
  const out = bookFile.files(db, { runtimeDir: session.filesDir });
  const first = out.materialise('notes/Readme.md');
  const second = out.materialise('notes/README.md');
  assert.notEqual(first, second);
  assert.equal(fs.readFileSync(second, 'utf8'), 'notes/README.md');
  session.closeDatabase(db);
});

test('an image sealed from a WAL-mode database is refused by SQLite as it is, and opens through openImage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-portable-'));
  const db = bookFile.openBook(path.join(dir, 'b.librorum'), { create: true, title: 'WAL' });
  bookFile.documents(db).write('note', { text: SECRET });
  const image = bookFile.imageOf(db);
  bookFile.closeBook(db);
  assert.deepEqual([image[18], image[19]], [2, 2]);
  const raw = new (require('node:sqlite').DatabaseSync)(':memory:');
  raw.deserialize(image);
  assert.throws(() => raw.prepare('SELECT * FROM meta').all(), /unable to open/);
  const memory = bookFile.openImage(image);
  assert.deepEqual(bookFile.documents(memory).read('note'), { text: SECRET });
  assert.deepEqual([image[18], image[19]], [2, 2], 'the caller\'s bytes are unchanged');
  memory.close();
});
