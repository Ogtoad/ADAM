// The library of one project folder: which book files there are and which one is current. It holds
// nothing else; everything a book owns is in its file (librorum-file.cjs).
//
//   <app state>/libraries/<folder key>/library.json   the list (below)
//   <app state>/libraries/<folder key>/<id>.librorum    the books made here (a book opened from
//                                                     elsewhere stays where it is)
//
// An entry is { id, file, title, protected, created, modified, lastOpened }. The title and the
// protected flag are kept here so the list can be shown without opening any book: they are the
// only things about a protected book that stay readable while it is locked (its sealed file's
// plaintext header carries the same two, see book-crypto.cjs). A listed file that has gone
// missing stays in the list, marked missing, until it is found again or removed.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const bookFile = require('./librorum-file.cjs');
const sealing = require('./book-crypto.cjs');
const { BookSession, replaceFile, shred, wipe } = require('./book-session.cjs');
const { current: platform } = require('./platform.cjs');

const named = (message, code) => Object.assign(Error(message), { code });
const titleOf = (value, what = 'book') => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) throw Error('Give the ' + what + ' a title');
  if (text.length > 200) throw Error('The ' + what + ' title is longer than 200 characters');
  return text;
};
// Overwrite a file's bytes where it is, without removing it: the plaintext of a book that is
// being sealed, just before the sealed file is renamed over it.
function zeroInPlace(file) {
  const size = fs.statSync(file).size;
  const fd = fs.openSync(file, 'r+');
  try { const zeros = Buffer.alloc(Math.min(size, 1 << 20)); for (let at = 0; at < size; at += zeros.length) fs.writeSync(fd, zeros, 0, Math.min(zeros.length, size - at), at); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
}

class Library {
  // dir: the library folder. runtime: a Runtime (book-session.cjs). kdf: scrypt cost (tests).
  constructor({ dir, runtime, kdf = sealing.DEFAULT_KDF, appVersion = '0', delayMs = 2000, onSealError = () => {} }) {
    this.dir = dir;
    this.runtime = runtime;
    this.kdf = kdf;
    this.appVersion = appVersion;
    this.delayMs = delayMs;
    this.onSealError = onSealError;
    this.file = path.join(dir, 'library.json');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.state = this.exists() ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : { version: 1, current: null, books: [] };
    this.recover();
  }
  exists() { return fs.existsSync(this.file); }
  save() { replaceFile(this.file, Buffer.from(JSON.stringify(this.state, null, 2))); }
  // A password was being set when Adam stopped: the sealed file was complete (it is only
  // renamed once it is), so it takes the place of the plain one. Partial seals are removed.
  recover() {
    for (const entry of this.state.books) {
      const pending = entry.file + '.sealing';
      if (fs.existsSync(pending)) {
        if (bookFile.kindOf(pending) === 'sealed' && entry.protected) platform.replaceRename(pending, entry.file);
        else fs.rmSync(pending, { force: true });
      }
      const dir = path.dirname(entry.file);
      // .plain: a password was being removed and the plain copy never took the sealed file's place.
      try { for (const name of fs.readdirSync(dir)) if (name.startsWith(path.basename(entry.file) + '.') && /\.(next|tmp|plain)$/.test(name)) fs.rmSync(path.join(dir, name), { force: true }); } catch {}
    }
  }
  get current() { return this.state.current; }
  entry(id) {
    const found = this.state.books.find((item) => item.id === id);
    if (!found) throw named('Unknown book ' + id + '. Use book.list.', 'UNKNOWN_BOOK');
    return found;
  }
  // The list, with what each file says about itself now. openId: the book that is open (its file
  // is locked by this process and its title is the open workspace's).
  list(openId = null) {
    return this.state.books.map((entry) => {
      const missing = !fs.existsSync(entry.file);
      if (!missing && entry.id !== openId) {
        const seen = bookFile.inspect(entry.file);
        if (!seen.unreadable && seen.title) Object.assign(entry, { title: seen.title, protected: Boolean(seen.protected) });
      }
      let modified;
      try { modified = fs.statSync(entry.file).mtime.toISOString(); } catch {}
      return { ...entry, ...(modified ? { modified } : {}), missing };
    });
  }
  setCurrent(id) { this.entry(id).lastOpened = new Date().toISOString(); this.state.current = id; this.save(); }
  add(entry) { this.state.books.push(entry); this.save(); return entry; }
  // A new, empty book file with defaults; the workspace fills in the rest when it first opens it.
  create({ title, id = randomUUID(), file } = {}) {
    const text = titleOf(title ?? 'Book ' + (this.state.books.length + 1));
    const target = file ?? path.join(this.dir, id + bookFile.EXTENSION);
    const db = bookFile.openBook(target, { create: true, id, title: text, appVersion: this.appVersion });
    bookFile.closeBook(db);
    const now = new Date().toISOString();
    return this.add({ id, file: target, title: text, protected: false, created: now, modified: now, lastOpened: null });
  }
  // A book file from anywhere (Open a .librorum file…). Listed where it is; not copied.
  addFile(file) {
    const target = path.resolve(file);
    const listed = this.state.books.find((entry) => platform.samePath(entry.file, target));
    if (listed) return listed;
    const seen = bookFile.inspect(target);
    if (seen.missing) throw named('There is no file at ' + target, 'MISSING');
    if (seen.unreadable) throw named(seen.unreadable, seen.code ?? 'NOT_A_LIBRORUM');
    const now = new Date().toISOString();
    return this.add({ id: randomUUID(), file: target, title: seen.title ?? path.basename(target, bookFile.EXTENSION), protected: Boolean(seen.protected),
      created: seen.created ?? now, modified: now, lastOpened: null });
  }
  // Whether a book's file is one this library made (in its folder) rather than one opened from elsewhere.
  holds(entry) { return platform.samePath(path.dirname(path.resolve(entry.file)), this.dir); }
  // Take a book out of the list. Its file goes too when it is in the library folder; a file opened
  // from elsewhere stays where it is. Returns what became of the file.
  remove(id) {
    const entry = this.entry(id);
    const deleteFile = this.holds(entry);
    this.state.books = this.state.books.filter((item) => item.id !== id);
    if (this.state.current === id) this.state.current = null;
    this.save();
    if (deleteFile) for (const suffix of ['', '-wal', '-shm', '-journal', '.sealing']) fs.rmSync(entry.file + suffix, { force: true });
    return { file: entry.file, deleted: deleteFile };
  }
  rename(id, title) { const entry = this.entry(id); entry.title = titleOf(title); this.save(); return entry; }
  usable(entry) {
    if (!fs.existsSync(entry.file))
      throw named('The book file of "' + entry.title + '" is missing: ' + entry.file + '. If it was moved, open it from its new place with Open a .librorum file….', 'MISSING');
  }

  // ---------- sessions ----------
  // A plain book opens where its file is.
  openPlain(entry) {
    this.usable(entry);
    if (entry.protected) throw named('The book "' + entry.title + '" is protected by a password', 'PROTECTED');
    return new BookSession({ entry, runtimeDir: this.runtime.folder(entry.id), delayMs: this.delayMs });
  }
  // Check a password and decrypt a protected book: the plaintext and the key, or Wrong password,
  // with nothing written anywhere either way.
  async unseal(entry, password) {
    this.usable(entry);
    if (!entry.protected) throw named('The book "' + entry.title + '" has no password', 'NOT_PROTECTED');
    const sealed = fs.readFileSync(entry.file);
    return sealing.unseal(sealed, password);
  }
  // Whether a protected book's decrypted database is held in memory rather than in the runtime
  // folder: when that folder is not memory-backed (Windows; book-session.cjs).
  get inMemory() { return !this.runtime.root.memoryBacked; }
  // A protected book opened with its decrypted bytes: they go to its runtime folder only when that
  // is memory-backed, and otherwise stay in memory.
  async openSealed(entry, { plain, key, header }) {
    const runtimeDir = this.runtime.folder(entry.id);
    const session = new BookSession({ entry, runtimeDir, sealed: { key, header }, inMemory: this.inMemory, image: this.inMemory ? Buffer.from(plain) : null,
      delayMs: this.delayMs, onError: this.onSealError });
    try { if (!session.inMemory) fs.writeFileSync(session.dbFile, plain, { mode: 0o600 }); }
    catch (error) { key.fill(0); wipe(runtimeDir); throw error; }
    finally { plain.fill(0); }
    return session;
  }
  // Seal a plain, closed book with a new password. The plain file is replaced only once the sealed
  // one is written, flushed and read back; its bytes are zeroed first. On SSDs and copy-on-write
  // file systems old blocks of the plain file may survive anyway: only a book that was protected
  // from its creation never had plaintext on disk.
  async protect(entry, password) {
    this.usable(entry);
    const next = await sealing.newKey(password, this.kdf, { id: entry.id, title: entry.title, format: bookFile.FORMAT });
    const runtimeDir = this.runtime.folder(entry.id);
    const session = new BookSession({ entry, runtimeDir, sealed: next, inMemory: this.inMemory, delayMs: this.delayMs, onError: this.onSealError });
    const pending = entry.file + '.sealing';
    try {
      if (session.inMemory) session.image = fs.readFileSync(entry.file);
      else { fs.copyFileSync(entry.file, session.dbFile); fs.chmodSync(session.dbFile, 0o600); }
      const plain = session.inMemory ? Buffer.from(session.image) : fs.readFileSync(session.dbFile);
      const sealed = sealing.seal(plain, next);
      const back = sealing.unsealWithKey(sealed, next.key);
      if (!back.equals(plain)) throw Error('the sealed copy does not read back the same');
      back.fill(0); plain.fill(0);
      const fd = fs.openSync(pending, 'w', 0o600);
      try { fs.writeSync(fd, sealed); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      entry.protected = true;
      this.save();
      zeroInPlace(entry.file);
      platform.replaceRename(pending, entry.file);
    } catch (error) {
      fs.rmSync(pending, { force: true });
      if (entry.protected && bookFile.kindOf(entry.file) !== 'sealed') {
        // Zeroed but not replaced: the runtime copy is the book; put it back.
        if (session.inMemory && session.image) fs.writeFileSync(entry.file, session.image);
        else if (!session.inMemory && fs.existsSync(session.dbFile)) fs.copyFileSync(session.dbFile, entry.file);
        entry.protected = false;
        this.save();
      }
      next.key.fill(0);
      session.image?.fill(0);
      wipe(runtimeDir);
      throw Error('The password was not set; the book is unchanged. ' + error.message);
    }
    return session;
  }
  // A protected book whose workspace is closed becomes a plain file again, from its decrypted copy.
  unprotect(session) {
    const { entry } = session;
    const pending = entry.file + '.plain';
    try {
      if (session.inMemory) fs.writeFileSync(pending, session.image, { mode: 0o600 });
      else fs.copyFileSync(session.dbFile, pending);
      fs.chmodSync(pending, 0o600);
      // Opened for writing: Windows refuses to flush a handle opened for reading only.
      const fd = fs.openSync(pending, 'r+'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      platform.replaceRename(pending, entry.file);
    } catch (error) {
      // No plain copy is left beside the sealed file, which is untouched.
      fs.rmSync(pending, { force: true });
      throw error;
    }
    session.image?.fill(0);
    session.image = null;
    entry.protected = false;
    this.save();
    session.sealed.key.fill(0);
    session.sealed = null;
    wipe(session.runtimeDir);
    return this.openPlain(entry);
  }
}

module.exports = { Library, titleOf, zeroInPlace };
