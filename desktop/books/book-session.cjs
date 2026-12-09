// An open book: where its database file is while it is open, and, for a protected book, keeping
// the sealed file on disk up to date.
//
// Every open book has a runtime folder of its own, in a memory-backed place: the IPC socket and
// descriptors, files materialised for programs that need a real path, and, for a protected book,
// the decrypted database itself. The normal state folder never holds a protected book's plaintext.
//
// A protected book is sealed back to its file shortly after changes (polled, at most every
// delayMs), on lock, book switch and quit. A seal takes a consistent snapshot with SQLite's online
// backup (never a copy of a live WAL file), encrypts it with the key derived at unlock, and writes
// it to a temporary file that is flushed and renamed over the book: a crash leaves the previous
// sealed version or the new one, never a torn file, and loses at most the changes since the last
// seal. The key stays in memory only while the book is open and is zeroed when it closes.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { backup } = require('node:sqlite');
const sealing = require('./book-crypto.cjs');
const { platformFor, current: platform } = require('../runtime/platform.cjs');

// Where runtime folders go: the first usable base the platform offers (platform.cjs
// runtimeBases): on Linux $XDG_RUNTIME_DIR, a per-user tmpfs, then /dev/shm (also memory), then
// the system temporary folder, which may be on disk; on Windows the user's temporary folder, on
// disk. memoryBacked says which it is, and decides where a protected book's decrypted database
// may be (BookSession, below); the access report and LIBRORUM-FORMAT.md say the same.
// ADAM_RUNTIME_DIR overrides it (tests; ADAM_RUNTIME_MEMORY=0 marks it not memory-backed).
// The folder is named after the app's state folder, so two installs (or a check run beside the
// user's own Adam) never touch each other's runtime folders.
function runtimeRoot({ stateDir, env = process.env, platform = null } = {}) {
  const host = platform && typeof platform === 'object' ? platform : platform ? platformFor({ platform, env }) : platformFor({ env });
  const usable = (dir) => { try { return Boolean(dir) && fs.statSync(dir).isDirectory() && (fs.accessSync(dir, fs.constants.W_OK), true); } catch { return false; } };
  const name = 'adam-' + crypto.createHash('sha256').update(host.pathKey(stateDir ?? '')).digest('hex').slice(0, 12);
  const chosen = env.ADAM_RUNTIME_DIR
    ? { dir: path.resolve(env.ADAM_RUNTIME_DIR), memoryBacked: env.ADAM_RUNTIME_MEMORY !== '0', where: 'ADAM_RUNTIME_DIR' }
    : host.runtimeBases(env).find((base) => usable(base.dir)) ?? { dir: os.tmpdir(), memoryBacked: false, where: 'the system temporary folder' };
  const dir = path.join(chosen.dir, name);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);   // no effect on Windows, where the profile's ACL keeps it private
  return { dir, memoryBacked: chosen.memoryBacked, where: chosen.where };
}

// Overwrite a file's bytes before removing it. On tmpfs this only shortens how long the bytes sit
// in freed memory; it is what can be done without help from the file system.
function shred(file) {
  try {
    const size = fs.statSync(file).size;
    const fd = fs.openSync(file, 'r+');
    try { const zeros = Buffer.alloc(Math.min(size, 1 << 20)); for (let at = 0; at < size; at += zeros.length) fs.writeSync(fd, zeros, 0, Math.min(zeros.length, size - at), at); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
  } catch (error) { if (error.code !== 'ENOENT' && error.code !== 'EISDIR') throw error; }
  fs.rmSync(file, { force: true });
}
function wipe(dir) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir, { recursive: true }).map(String).sort().reverse()) {
    const file = path.join(dir, name);
    let stat;
    try { stat = fs.lstatSync(file); } catch { continue; }
    if (stat.isFile()) shred(file);
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

// The runtime folders under one root: one per open book, named by the book's library id (so the
// socket path an outside client was given stays the same for a book across restarts).
class Runtime {
  constructor(root) { this.root = typeof root === 'string' ? { dir: root, memoryBacked: true, where: root } : root; }
  get dir() { return this.root.dir; }
  folder(bookId) {
    if (!/^[A-Za-z0-9-]{1,64}$/.test(bookId)) throw Error('Invalid book id for a runtime folder');
    const dir = path.join(this.root.dir, bookId);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: process.pid, bookId, started: new Date().toISOString() }), { mode: 0o600 });
    return dir;
  }
  // Leftovers of a run that ended without closing its books (a crash, a kill): folders whose owner
  // process is gone. They are wiped, a protected book's decrypted database included. Its sealed
  // file holds everything up to the last seal, a few seconds before the crash at most, and the
  // leftover cannot be sealed again without the key, which died with the process. Folders of a
  // process that is still running are left alone.
  sweep() {
    const swept = [];
    for (const name of fs.existsSync(this.root.dir) ? fs.readdirSync(this.root.dir) : []) {
      const dir = path.join(this.root.dir, name);
      let owner = null;
      try { owner = JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8')); } catch {}
      if (owner && owner.pid !== process.pid && alive(owner.pid)) continue;
      if (owner?.pid === process.pid) continue;
      const decrypted = fs.existsSync(path.join(dir, 'book.sqlite'));
      wipe(dir);
      swept.push({ folder: dir, bookId: owner?.bookId ?? name, decrypted });
    }
    return swept;
  }
}

// Write bytes over a file atomically: a temporary file in the same folder, flushed, renamed.
function replaceFile(file, bytes) {
  const temporary = file + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  try {
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try {
      for (let offset = 0; offset < bytes.length;) {
        const written = fs.writeSync(fd, bytes, offset, bytes.length - offset);
        if (!written) throw Error('Could not finish writing ' + file);
        offset += written;
      }
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    platform.replaceRename(temporary, file);
  } finally { fs.rmSync(temporary, { force: true }); }
  try { const dir = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); } } catch {}
}
const sealBytes = (plain, key, header) => { try { return sealing.seal(plain, { key, header }); } finally { plain.fill(0); } };

class BookSession {
  // entry: the library entry. runtimeDir: its runtime folder. sealed: { key, header } for a
  // protected book. inMemory: hold a protected book's decrypted database in process memory rather
  // than as a file; the library sets it when the runtime folder is not memory-backed (Windows, or
  // a Linux without tmpfs), so the decrypted database never touches the disk on any platform.
  //
  // Where a protected book's decrypted database is while it is open:
  //   in the runtime folder   dbFile, runtimeDir/book.sqlite (memory-backed: tmpfs)
  //   in memory               no file: an in-memory SQLite database (librorum-file openImage),
  //                           and, while that is closed for a moment (an import), image, its bytes
  constructor({ entry, runtimeDir, sealed = null, inMemory = false, image = null, delayMs = 2000, onError = () => {}, onSealed = () => {} }) {
    this.entry = entry;
    this.runtimeDir = runtimeDir;
    this.sealed = sealed;
    this.inMemory = Boolean(sealed) && inMemory;
    this.image = this.inMemory ? image : null;
    this.dbFile = this.inMemory ? null : sealed ? path.join(runtimeDir, 'book.sqlite') : entry.file;
    this.delayMs = delayMs;
    this.onError = onError;
    this.onSealed = onSealed;
    this.timings = [];
  }
  get protected() { return Boolean(this.sealed); }
  // Where kept files may be written out for programs (librorum-file materialise): the runtime
  // folder, except for a protected book held in memory, whose plaintext stays off the disk.
  get filesDir() { return this.inMemory ? null : this.runtimeDir; }
  // Where the decrypted database is, for the access report.
  get decryptedIn() { return !this.sealed ? null : this.inMemory ? 'memory' : 'runtime folder'; }
  // Open the book's database: its file, or a protected book's decrypted copy. A protected book's
  // temporary tables and sorts stay in memory (SQLite would otherwise put them in the system's
  // temporary folder, which may be on disk).
  openDatabase(options = {}) {
    const bookFile = require('./librorum-file.cjs');
    if (this.inMemory) return bookFile.openImage(this.image ?? Buffer.alloc(0), { ...options, create: true });
    const db = bookFile.openBook(this.dbFile, options);
    if (this.sealed) db.exec('PRAGMA temp_store = MEMORY');
    return db;
  }
  // Close a database opened with openDatabase. A book held in memory keeps its bytes (image) until
  // it is opened again or the session closes, when it is sealed from them.
  closeDatabase(db) {
    const bookFile = require('./librorum-file.cjs');
    if (this.inMemory && db?.isOpen) {
      const next = bookFile.imageOf(db);
      this.image?.fill(0);
      this.image = next;
    }
    bookFile.closeBook(db);
  }
  // Start keeping the sealed file up to date from the open database.
  attach(db) {
    clearInterval(this.timer);
    this.db = db;
    if (!this.sealed) return;
    this.sealedAt = this.changes();
    this.timer = setInterval(() => { if (this.changes() !== this.sealedAt) this.sealNow().catch(() => {}); }, this.delayMs);
    this.timer.unref?.();
  }
  // The database closed for a moment (an import writes into it); attach() follows.
  detach() { clearInterval(this.timer); this.timer = null; this.db = null; }
  changes() { try { return this.db?.isOpen ? Number(this.db.prepare('SELECT total_changes() AS n').get().n) : this.sealedAt; } catch { return this.sealedAt; } }
  // One seal of the open database. Seals never overlap: one asked for while another runs follows it.
  sealNow() {
    if (!this.sealed || !this.db?.isOpen) return Promise.resolve();
    // A seal that failed does not stop the ones after it: each is tried on its own.
    this.pending = (this.pending ?? Promise.resolve()).catch(() => {}).then(() => this.sealOpen());
    return this.pending;
  }
  // A consistent copy of the open database's bytes, decrypted, without a file where it would be
  // on disk: serialized from memory, or through SQLite's online backup into the (memory-backed)
  // runtime folder.
  async snapshot(db = this.db) {
    if (this.inMemory) return require('./librorum-file.cjs').imageOf(db);
    const file = path.join(this.runtimeDir, 'seal-' + crypto.randomBytes(4).toString('hex') + '.sqlite');
    try {
      // The online backup copies a consistent snapshot through this connection, in steps, so the
      // event loop is not held for the whole copy.
      await backup(db, file, { rate: 256 });
      return await fs.promises.readFile(file);
    } finally { shred(file); }
  }
  async sealOpen() {
    if (!this.db?.isOpen || !this.sealed) return;
    const changes = this.changes();
    const started = performance.now();
    const next = this.entry.file + '.' + process.pid + '.next';
    try {
      const plain = await this.snapshot();
      const copied = performance.now();
      const size = plain.length;
      const bytes = sealBytes(plain, this.sealed.key, this.sealed.header);
      const sealedAt = performance.now();
      await fs.promises.writeFile(next, bytes, { mode: 0o600 });
      const fd = await fs.promises.open(next, 'r+');
      try { await fd.sync(); } finally { await fd.close(); }
      platform.replaceRename(next, this.entry.file);
      this.sealedAt = changes;
      this.timings.push({ bytes: size, backupMs: copied - started, encryptMs: sealedAt - copied, totalMs: performance.now() - started });
      if (this.timings.length > 20) this.timings.shift();
      this.onSealed(this.timings.at(-1));
    } catch (error) {
      fs.rmSync(next, { force: true });
      this.lastError = error.message;
      this.onError(Error('The protected book could not be sealed to disk: ' + error.message + '. Changes are kept in memory and sealing is retried.'));
      throw error;
    }
  }
  // After the database is closed (closeDatabase): the last seal, then the runtime folder goes and
  // the key is zeroed. If the last seal fails the decrypted copy is kept (in the runtime folder,
  // or in memory), so nothing is lost while Adam runs, and the error says so.
  async close(target = this.entry.file) {
    clearInterval(this.timer);
    this.timer = null;
    await this.pending?.catch(() => {});
    if (this.sealed) {
      try {
        const plain = this.inMemory ? Buffer.from(this.image ?? Buffer.alloc(0)) : fs.readFileSync(this.dbFile);
        if (!plain.length) throw Error('there is no decrypted copy to seal');
        replaceFile(target, sealBytes(plain, this.sealed.key, this.sealed.header));
      } catch (error) {
        throw Error('The protected book could not be sealed when it closed: ' + error.message + '. Its decrypted copy is kept ' +
          (this.inMemory ? 'in memory' : 'in ' + this.runtimeDir) + ' until Adam quits.');
      }
      this.sealed.key.fill(0);
      this.sealed = null;
      this.image?.fill(0);
      this.image = null;
    }
    wipe(this.runtimeDir);
  }
}

module.exports = { runtimeRoot, Runtime, BookSession, wipe, shred, replaceFile };
