// The book file: one SQLite database that is Adam's own application file format. A book holds
// everything it owns (its document, live journal, voice transcript and memory, run logs, wallet,
// settings and kept files), so it can be copied, backed up or moved as one file. The format is
// described in LIBRORUM-FORMAT.md beside this file; keep the two in step.
//
// Marked as ours with PRAGMA application_id and versioned with PRAGMA user_version. Opening
// checks both: a file that is not an Adam book, or one written in a newer format, is refused by
// name; an older one is brought up to date in place, one numbered migration at a time, each in a
// transaction. The next format change is one more entry in MIGRATIONS.
//
// Journal mode, decided for a file people copy around: while a book is open it runs in WAL mode
// with an exclusive lock (locking_mode=EXCLUSIVE keeps the WAL index in this process's memory, so
// there is no -shm file, and no other process can open the book at the same time). Closing
// checkpoints the WAL into the file and switches back to the rollback journal, so a closed book is
// exactly one file that any SQLite tool reads. A crash leaves a -wal file beside the book; the
// next open folds it back in.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { BookStore } = require('./book-store.cjs');
const { current: platform } = require('../runtime/platform.cjs');

const APPLICATION_ID = 0x484c4942;   // "HLIB"
const SQLITE_MAGIC = Buffer.from('SQLite format 3\u0000', 'latin1');
const SEALED_MAGIC = Buffer.from('HARNESS-LIBRORUM', 'latin1');
const EXTENSION = '.librorum';

// Tables the format itself owns. The live store (live_*), voice memory (voice_turns,
// voice_notes), context links, trigger events and run tables (runs, run_log, actions) are created
// by the modules that use them, in this same database; LIBRORUM-FORMAT.md lists them all.
const MIGRATIONS = [
  { version: 1, what: 'meta, keyed documents, kept files and the document rows', up: (db) => db.exec(`
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS documents (name TEXT PRIMARY KEY, body TEXT NOT NULL, modified TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, bytes BLOB NOT NULL, size INTEGER NOT NULL,
      hash TEXT NOT NULL, modified TEXT NOT NULL);
    ${BookStore.legacySchema()}`) },
  { version: 2, what: 'each chapter as one text', up: (db) => BookStore.toText(db) },
  { version: 3, what: 'flowing text: the page cuts that layout made are dropped', up: (db) => {
    if (db.prepare("SELECT 1 FROM pragma_table_info('chapter') WHERE name='cuts'").get()) BookStore.toFlow(db);
  } },
  { version: 4, what: 'ordered chapter blocks and reading positions', up: (db) => {
    BookStore.toOrderedBlocks(db);
    if (!db.prepare("SELECT 1 FROM pragma_table_info('chapter') WHERE name='block_id'").get())
      db.exec('ALTER TABLE chapter ADD COLUMN block_id TEXT; UPDATE chapter SET block_id=reading_block');
  } },
  { version: 5, what: 'shared widget resources and independent placements', up: require('../widgets/resources.cjs').migrateResources },
  { version: 6, what: 'pages go: a chapter is its blocks, a widget is anchored to a block', up: (db) => BookStore.toBlocks(db) },
  { version: 7, what: 'canvases: a chapter keeps the layout of each of its canvases', up: (db) => BookStore.toCanvases(db) },
  { version: 8, what: 'a block keeps when it was made and when its content last changed', up: (db) => BookStore.toBlockTimes(db) },
  { version: 9, what: 'pages of blocks: each page a canvas of boxes with places of their own; no columns, no flowing text', up: (db) => BookStore.toNodes(db) },
  { version: 10, what: 'a widget stays in the book when its last view is closed', up: (db) => db.exec('DROP TRIGGER IF EXISTS release_widget_resource; DROP TRIGGER IF EXISTS release_changed_widget_resource;') },
];
const FORMAT = MIGRATIONS.at(-1).version;

const named = (message, code) => Object.assign(Error(message), { code });
const pragma = (db, name) => Object.values(db.prepare('PRAGMA ' + name).get())[0];

function head(file, length = 16) {
  const fd = fs.openSync(file, 'r');
  try { const bytes = Buffer.alloc(length); return bytes.subarray(0, fs.readSync(fd, bytes, 0, length, 0)); } finally { fs.closeSync(fd); }
}
// What kind of file this is, from its first bytes: plain (SQLite), sealed, or something else.
function kindOf(file) {
  let bytes;
  try { bytes = head(file); } catch (error) { if (error.code === 'ENOENT') return 'missing'; throw error; }
  if (!bytes.length) return 'empty';
  if (bytes.subarray(0, SEALED_MAGIC.length).equals(SEALED_MAGIC)) return 'sealed';
  if (bytes.equals(SQLITE_MAGIC)) return 'plain';
  return 'foreign';
}

function migrate(db, from) {
  for (const step of MIGRATIONS.filter((item) => item.version > from)) {
    db.exec('BEGIN IMMEDIATE');
    try {
      step.up(db);
      db.exec('PRAGMA user_version = ' + step.version);
      db.exec('COMMIT');
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw named('The book could not be updated to format ' + step.version + ' (' + step.what + '): ' + error.message + '. The file is unchanged.', 'MIGRATION_FAILED');
    }
  }
}

const meta = (db) => Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((row) => [row.key, row.value]));
function setMeta(db, values) {
  const put = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [key, value] of Object.entries(values)) if (value !== undefined) put.run(key, String(value));
}

// Open a book file. create: make it if there is none (id and title name the new book).
// Read-only imports and inspections can also read a version 1 source without migrating it.
function openBook(file, { create = false, readOnly = false, id, title, appVersion = '0' } = {}) {
  const kind = kindOf(file);
  if (kind === 'missing' && !create) throw named('There is no book file at ' + file, 'MISSING');
  if (kind === 'sealed') throw named('The book at ' + file + ' is protected by a password; unlock it first', 'SEALED');
  if (kind === 'foreign') throw named(file + ' is not an Adam book', 'NOT_A_LIBRORUM');
  if (kind === 'missing' || kind === 'empty') fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  let db;
  try { db = new DatabaseSync(file, readOnly ? { readOnly: true } : {}); }
  catch (error) { throw named('The book at ' + file + ' could not be opened: ' + error.message, 'UNREADABLE'); }
  // A new book is private to the user; SQLite gives its -wal file the same mode. (No effect on
  // Windows, where the folder's ACL decides; platform.cjs.)
  if (kind === 'missing' || kind === 'empty') try { fs.chmodSync(file, 0o600); } catch {}
  try {
    if (!readOnly) {
      // Before anything touches the file: one process at a time, and no -shm file.
      db.exec('PRAGMA locking_mode = EXCLUSIVE');
      try { db.exec('PRAGMA journal_mode = WAL'); }
      catch (error) { throw /locked|busy/i.test(error.message) ? named('The book at ' + file + ' is open in another Adam', 'BUSY') : error; }
      db.exec('PRAGMA synchronous = FULL');
    }
    return ready(db, { label: 'The book at ' + file, readOnly, create, id, title, appVersion, onFresh: () => fs.chmodSync(file, 0o600) });
  } catch (error) {
    try { db.close(); } catch {}
    throw error;
  }
}

// A book held in memory: its whole database image, decrypted, in an in-memory SQLite database
// that never has a file (a protected book where the runtime folder is not memory-backed, as on
// Windows; book-session.cjs). Temporary tables and sorts stay in memory too. imageOf(db) is its
// bytes again, for sealing. An image's header may say WAL (a book sealed from a WAL-mode
// database, as Linux seals are): an in-memory database cannot be WAL, and SQLite refuses such an
// image, so the copy given to SQLite is marked as a rollback-journal database first, which is what
// SQLite itself does when it leaves WAL mode. The caller's bytes are not changed.
function openImage(bytes, { create = false, id, title, appVersion = '0', label = 'The protected book' } = {}) {
  const image = Buffer.from(bytes);
  if (image.length >= 100 && image.subarray(0, 16).equals(SQLITE_MAGIC) && image[18] === 2 && image[19] === 2) image[18] = image[19] = 1;
  const db = new DatabaseSync(':memory:');
  try {
    if (image.length) db.deserialize(new Uint8Array(image.buffer, image.byteOffset, image.byteLength));
    db.exec('PRAGMA temp_store = MEMORY');
    return ready(db, { label, create: create || !image.length, id, title, appVersion });
  } catch (error) {
    try { db.close(); } catch {}
    throw error.code ? error : named(label + ' could not be read: ' + error.message, 'UNREADABLE');
  } finally { image.fill(0); }
}
const imageOf = (db) => { const bytes = db.serialize(); return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength); };

// The checks and updates every open book gets, a file or an image: ours, not newer, migrated.
function ready(db, { label, readOnly = false, create = false, id, title, appVersion = '0', onFresh = () => {} }) {
  const application = pragma(db, 'application_id');
  const version = pragma(db, 'user_version');
  const fresh = application === 0 && version === 0 && !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table'").get();
  if (fresh) {
    if (readOnly || !create) throw named(label + ' is an empty database, not an Adam book', 'NOT_A_LIBRORUM');
    db.exec('PRAGMA application_id = ' + APPLICATION_ID);
    onFresh();
  } else if (application !== APPLICATION_ID) throw named(label + ' is a SQLite database but not an Adam book', 'NOT_A_LIBRORUM');
  if (version > FORMAT) throw named(label + ' is in format ' + version + ', newer than this Adam reads (' + FORMAT + '). Update Adam to open it.', 'NEWER_FORMAT');
  if (version < FORMAT) {
    if (readOnly && version >= 1) return db;
    if (readOnly) throw named(label + ' is in an older format (' + version + '); open it once in Adam to update it', 'OLDER_FORMAT');
    migrate(db, version);
  }
  if (!readOnly) {
    const now = new Date().toISOString();
    const known = meta(db);
    setMeta(db, { id: known.id ?? id ?? crypto.randomUUID(), title: known.title ?? title ?? 'Book', created: known.created ?? now,
      format: FORMAT, written_by: appVersion });
  }
  return db;
}

// Close a book so that it is one file again: the WAL folded in, the rollback journal back on.
function closeBook(db) {
  if (!db?.isOpen) return;
  try {
    if (!db.isTransaction) {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      db.exec('PRAGMA journal_mode = DELETE');
    }
  } finally { db.close(); }
}

// What a book file says about itself without opening it for writing: for a plain book its meta
// row, for a sealed one the plaintext header (see book-crypto.cjs). Never throws for a file that
// is merely unreadable; says why instead.
function inspect(file) {
  const kind = kindOf(file);
  if (kind === 'missing') return { missing: true };
  if (kind === 'sealed') {
    try {
      const { header } = require('./book-crypto.cjs').parse(fs.readFileSync(file));
      return { protected: true, id: header.book?.id, title: header.book?.title, format: header.book.format };
    } catch (error) { return { protected: true, unreadable: error.message }; }
  }
  if (kind !== 'plain') return { unreadable: file + ' is not an Adam book' };
  let db;
  try {
    db = openBook(file, { readOnly: true });
    const known = meta(db);
    return { protected: false, id: known.id, title: known.title, format: Number(known.format), created: known.created };
  } catch (error) { return { protected: false, unreadable: error.message, code: error.code }; }
  finally { try { db?.close(); } catch {} }
}

// ---------- keyed documents ----------
// Settings and small state that were JSON files: one row each (name, JSON body, modified). A write
// is one statement, so it is atomic on its own and part of any transaction around it.
function documents(db) {
  const get = db.prepare('SELECT body FROM documents WHERE name = ?');
  const put = db.prepare(`INSERT INTO documents (name, body, modified) VALUES (?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET body = excluded.body, modified = excluded.modified`);
  const del = db.prepare('DELETE FROM documents WHERE name = ?');
  const store = {
    // undefined when there is no such document.
    read: (name) => { const row = get.get(name); return row ? JSON.parse(row.body) : undefined; },
    write: (name, value) => { put.run(name, JSON.stringify(value), new Date().toISOString()); },
    remove: (name) => Number(del.run(name).changes) > 0,
    names: () => db.prepare('SELECT name FROM documents ORDER BY name').all().map((row) => row.name),
    // One document, in the shape the modules use: read() throws ENOENT when there is none, as
    // reading the JSON file they had did, so their own defaults apply unchanged.
    of: (name) => ({
      read: () => { const value = store.read(name); if (value === undefined) throw named('No document ' + name, 'ENOENT'); return value; },
      write: (value) => store.write(name, value),
    }),
  };
  return store;
}
// The same interface over a JSON file, for modules used outside a book (their tests).
function fileDocument(file) {
  return {
    read: () => JSON.parse(fs.readFileSync(file, 'utf8')),
    write: (value) => {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2), { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
    },
  };
}
const documentOf = ({ doc, file }) => doc ?? fileDocument(file);

// ---------- kept files ----------
// What were folders of files (HTTP Archives, recordings, large results, widget libraries) are rows
// of one table: a relative path, the bytes, their size and SHA-256, and when they changed.
// materialise(path) writes one out to the book's runtime folder for a program that needs a real
// file (an agent's shell grepping a result); that copy is gone when the book closes.
const clean = (name) => {
  const text = String(name ?? '').replace(/\\/g, '/');
  if (!text || text.startsWith('/') || text.split('/').some((part) => !part || part === '.' || part === '..') || text.length > 400)
    throw Error('Invalid kept file path ' + JSON.stringify(name));
  return text;
};
const bytesOf = (value) => Buffer.isBuffer(value) ? value : value instanceof Uint8Array ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : Buffer.from(String(value), 'utf8');
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
function writeOut(target, bytes) {
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  fs.writeFileSync(target + '.tmp', bytes, { mode: 0o600 });
  platform.replaceRename(target + '.tmp', target);
  return target;
}

function files(db, { runtimeDir = null, platform: host = platform } = {}) {
  const put = db.prepare(`INSERT INTO files (path, bytes, size, hash, modified) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(path) DO UPDATE SET bytes = excluded.bytes, size = excluded.size, hash = excluded.hash, modified = excluded.modified`);
  const get = db.prepare('SELECT bytes FROM files WHERE path = ?');
  const stat = db.prepare('SELECT size, hash, modified FROM files WHERE path = ?');
  const out = new Map();   // name -> where it was materialised, until it is written again
  const store = {
    write(name, value) { const bytes = bytesOf(value); put.run(clean(name), bytes, bytes.length, sha256(bytes), new Date().toISOString()); out.delete(clean(name)); },
    read(name) {
      const row = get.get(clean(name));
      if (!row) throw named('No kept file ' + name, 'ENOENT');
      return bytesOf(row.bytes);
    },
    exists: (name) => Boolean(stat.get(clean(name))),
    stat: (name) => stat.get(clean(name)) ?? null,
    list: (prefix = '') => db.prepare("SELECT path, size, hash, modified FROM files WHERE substr(path, 1, length(?)) = ? ORDER BY path").all(prefix, prefix),
    remove: (name) => { out.delete(clean(name)); return Number(db.prepare('DELETE FROM files WHERE path = ?').run(clean(name)).changes) > 0; },
    removePrefix: (prefix) => Number(db.prepare('DELETE FROM files WHERE substr(path, 1, length(?)) = ?').run(prefix, prefix).changes),
    // A real file with the same bytes, in the runtime folder; null where there is none (tests, and
    // a protected book whose runtime folder is not memory-backed: its plaintext is not written
    // out). The book's name is kept as it is; the file's name is made valid on this platform
    // (platform.cjs keptFileTarget), and on a case-insensitive one two names that differ only in
    // case get files of their own.
    materialise(name) {
      if (!runtimeDir) return null;
      const key = clean(name);
      const known = out.get(key);
      if (known && fs.existsSync(known)) return known;
      let target = host.keptFileTarget(path.join(runtimeDir, 'files'), key);
      const taken = [...out].find(([other, at]) => other !== key && host.samePath(at, target));
      if (taken) { const ext = path.extname(target); target = target.slice(0, target.length - ext.length) + '~' + sha256(Buffer.from(key)).slice(0, 8) + ext; }
      writeOut(target, store.read(name));
      out.set(key, target);
      return target;
    },
  };
  return store;
}
// The same interface over a folder, for modules used outside a book (their tests).
function folderFiles(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const at = (name) => path.join(dir, clean(name));
  const walk = (prefix) => fs.readdirSync(dir, { recursive: true }).map(String).map((name) => name.replace(/\\/g, '/'))
    .filter((name) => name.startsWith(prefix) && !name.endsWith('.tmp') && fs.statSync(path.join(dir, name)).isFile()).sort();
  return {
    write: (name, value) => { writeOut(at(name), bytesOf(value)); },
    read: (name) => { try { return fs.readFileSync(at(name)); } catch (error) { if (error.code === 'ENOENT') throw named('No kept file ' + name, 'ENOENT'); throw error; } },
    exists: (name) => fs.existsSync(at(name)),
    stat: (name) => { try { const s = fs.statSync(at(name)); return { size: s.size, modified: s.mtime.toISOString() }; } catch { return null; } },
    list: (prefix = '') => walk(prefix).map((name) => { const s = fs.statSync(path.join(dir, name)); return { path: name, size: s.size, modified: s.mtime.toISOString() }; }),
    remove: (name) => { const there = fs.existsSync(at(name)); fs.rmSync(at(name), { force: true }); return there; },
    removePrefix: (prefix) => { const found = walk(prefix); for (const name of found) fs.rmSync(path.join(dir, name), { force: true }); return found.length; },
    materialise: (name) => at(name),
  };
}

// A kept-file store seen from inside one folder of it: paths are relative to prefix.
function within(store, prefix) {
  const at = (name) => prefix + name;
  return {
    write: (name, value) => store.write(at(name), value),
    read: (name) => store.read(at(name)),
    exists: (name) => store.exists(at(name)),
    stat: (name) => store.stat(at(name)),
    list: (sub = '') => store.list(at(sub)).map((item) => ({ ...item, path: item.path.slice(prefix.length) })),
    remove: (name) => store.remove(at(name)),
    removePrefix: (sub) => store.removePrefix(at(sub)),
    materialise: (name) => store.materialise(at(name)),
  };
}

// A copy of the open book as one consistent file elsewhere (Save a copy…). VACUUM INTO reads a
// snapshot through the open connection, so a live WAL book is copied whole and consistent.
function copyTo(db, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  fs.rmSync(target, { force: true });
  db.prepare('VACUUM INTO ?').run(target);
  fs.chmodSync(target, 0o600);
}

function integrity(db) { return db.prepare('PRAGMA integrity_check').all().map((row) => Object.values(row)[0]); }

module.exports = { APPLICATION_ID, FORMAT, EXTENSION, SEALED_MAGIC, kindOf, openBook, openImage, imageOf, closeBook, inspect, meta, setMeta,
  documents, fileDocument, documentOf, files, folderFiles, within, copyTo, integrity, sha256 };
