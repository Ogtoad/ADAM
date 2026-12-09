// The app's books: which book is open, and the commands that change that (list, create, rename,
// open, open a file, save a copy, set/change/remove a password, lock, unlock, import).
//
// A book is the whole workspace. Opening another book closes the running workspace (voice call
// ended, helper runs cancelled and recorded as such, sources, scheduler, MCP servers, browser
// sessions, terminals and shell processes, the local API socket; see workspace.close) and the
// book's database, seals a protected book and removes its runtime folder, then opens a new
// workspace on the other book's file and has the renderer load its state again. A protected book
// that is closed has no workspace at all: until it is unlocked only its title shows ("locked").
//
// Two ways in. call() is the user's own window (the footer book menu, the page menu): only it
// opens, creates, deletes, locks or unlocks a book, sets or removes a password, opens a book file,
// saves a copy or imports, and it answers once the change is done. agentCall() is the book tools of
// agents (the voice, helpers, widget scripts, outside clients, triggered work): they get only what
// is about the book they are in (book.list: titles and which is open; book.rename of this book).
// Nothing an agent calls can close the book it works in, so no agent can end its own voice call,
// runs or processes by switching books.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const bookFile = require('./librorum-file.cjs');
const sealing = require('./book-crypto.cjs');
const { titleOf } = require('./library.cjs');
const { shred, wipe } = require('./book-session.cjs');
const sessionsOf = require('../agents/providers/provider-sessions.cjs');

const named = (message, code) => Object.assign(Error(message), { code });
// What the user's side may call here; everything else goes to the open workspace.
const USER = new Set(['book.notices', 'book.list', 'book.create', 'book.rename', 'book.open', 'book.openFile', 'book.saveCopy', 'book.setPassword',
  'book.removePassword', 'book.lock', 'book.unlock', 'book.sources', 'book.assets', 'book.import', 'book.importCancel', 'book.delete', 'chapter.delete']);
// What agents may call (through the workspace's book tools): nothing that switches, closes,
// unlocks, copies or reads another book.
const AGENT = new Set(['book.list', 'book.rename']);
// What a book is, for the access report and Settings: everything below is in its one file, and
// for a protected book sealed while it is closed. OUTSIDE is what is not.
const HOLDS = 'its document (chapters, pages, widgets), the live journal, the voice transcript and memory, context links, trigger events, helper runs and their logs, ' +
  'the Secrets Wallet, connections, MCP servers, sharing grants, API contracts and utilities, triggers, schedules, permissions, browser recordings and HTTP Archives, ' +
  'kept results, widget types and libraries, workspace settings and model routes';
const OUTSIDE = [
  'the library\'s list of books: each book\'s title, whether it is protected, its file path and when it was created, changed and last opened',
  'a sealed book\'s plaintext header: its id, title, format version and the scrypt parameters and salt',
  'exports the user saved (Markdown, HTML, PDF), where they were saved',
  'process memory while the book is open (its decrypted pages, the key, the window showing it), which the system may page to swap; a protected book\'s decrypted database is in a memory-backed runtime folder where the system has one (Linux) and otherwise in process memory (Windows), so on both it is never written to a file on disk, but swap, a Windows page file or hibernation file may still hold pages of it',
  'the user-level app profile: the Codex sign-in profile (CODEX_HOME) with Codex\'s own logs, the Claude CLI\'s sign-in and its own logs, voice settings, which project folder is open, and the app window\'s Chromium profile',
  'for a book without a password, its conversations kept so they can continue: a worker run\'s Codex thread (CODEX_HOME/sessions) or Claude Code session (~/.claude/projects and its per-session folders). The Codex voice call itself starts an ephemeral thread. ' +
    'When a password is set, and when a protected book is deleted, every one of them the book stored an id for is deleted where the provider keeps it (Codex through its app-server\'s thread/delete, Claude Code by the files named by the session id) and the ids are cleared; the outcome is told to the user, naming any that could not be removed. A protected book\'s runs and voice helper keep none (ephemeral Codex threads, Claude Code without session persistence)',
  'what is sent to model providers, and what agents write into the project folder itself',
  'disk blocks of a book from before it was protected (on SSDs and copy-on-write file systems they may survive being overwritten)',
];

class BooksHost {
  // library: a Library. openWorkspace({ db, session, entry }) -> workspace: the app makes one.
  // beforeStop(): the app's own part of closing a workspace (end the voice call, close renderer
  // subscriptions). switched(): the renderer should load its state again.
  // vault: the app's secret vault (the OS keyring), for secrets carried from one book to another.
  // sessionPurge: { purge(entries) } (provider-sessions.cjs), which deletes provider sessions where
  // Codex and Claude Code keep them; without one none can be deleted, and the outcome says so.
  constructor({ library, openWorkspace, beforeStop = async () => {}, switched = async () => {}, notify = () => {}, appVersion = '0', kdf = sealing.DEFAULT_KDF,
    vault = require('../wallet/wallet.cjs').PLAIN, defaultTitle = 'Book 1', sessionPurge = null }) {
    Object.assign(this, { library, openWorkspaceFn: openWorkspace, beforeStop, switched, notify, appVersion, kdf, vault, defaultTitle, sessionPurge });
    this.current = null;     // { entry, session, db, workspace } or { entry, locked: true }
    this.queue = Promise.resolve();
    this.notices = [];
  }
  // A line for the user that must outlive the window reloading on a book (an import that
  // reopened it): kept until the window asks for it (book.notices), and sent now as well.
  tell(message) {
    const item = { id: randomUUID(), message, at: Date.now() };
    this.notices.push(item);
    this.notify({ type: 'book.notice', payload: { id: item.id, message } });
  }
  get workspace() { return this.current?.workspace ?? null; }
  get entry() { return this.current?.entry ?? null; }
  // One change of book at a time, in order.
  enqueue(fn) {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => {});
    return run;
  }
  idle() { return this.queue; }

  // ---------- opening and closing ----------
  async start(file) {
    return this.enqueue(async () => {
      const { library } = this;
      if (file) {
        try { await this.switchTo(library.addFile(file)); return; }
        catch (error) { this.tell('Could not open ' + file + ': ' + error.message); }
      }
      const listed = library.list();
      let entry = listed.find((item) => item.id === library.current && !item.missing) ?? listed.find((item) => !item.missing);
      if (!entry) entry = library.create({ title: this.defaultTitle ?? 'Book 1' });
      entry = library.entry(entry.id);
      library.setCurrent(entry.id);
      if (entry.protected) this.current = { entry, locked: true };
      else {
        try { await this.startSession(library.openPlain(entry)); }
        catch (error) {
          this.current = { entry, failed: error.message };
          this.tell('Could not restore ' + entry.title + ': ' + error.message + '. Open another book from the library.');
        }
      }
    });
  }
  async startSession(session) {
    const { entry } = session;
    let db;
    try {
      db = session.openDatabase({ appVersion: this.appVersion, id: entry.id, title: entry.title });
      bookFile.setMeta(db, { title: entry.title });
      session.attach(db);
      this.current = { entry, session, db, workspace: null };
      this.current.workspace = await this.openWorkspaceFn({ db, session, entry: () => this.library.entry(entry.id) });
    } catch (error) {
      if (db?.isOpen) session.closeDatabase(db);
      await session.close().catch(() => {});
      this.current = { entry, locked: entry.protected, failed: error.message };
      throw error;
    }
    this.library.setCurrent(entry.id);
  }
  // Close the open workspace and its database. keepSession: leave the runtime folder (and a
  // protected book's decrypted copy and key) for the caller to use; otherwise seal and wipe.
  async stopCurrent({ reason = null, keepSession = false } = {}) {
    const open = this.current;
    if (!open || open.locked || !open.session) return null;
    this.current = { entry: open.entry, closing: true };
    try { await this.beforeStop(); } catch {}
    try { await open.workspace?.close({ reason }); }
    catch (error) { this.notify({ type: 'book.error', payload: { message: 'The workspace did not close cleanly: ' + error.message } }); }
    // A protected book is sealed once more from the open database before it closes, so the seal
    // at close only has the last moment to add.
    if (open.session.sealed) await open.session.sealNow().catch(() => {});
    open.session.detach();
    try { open.session.closeDatabase(open.db); }
    catch (error) {
      // Serializing an in-memory book may fail before its image exists. Retain the DB for retry.
      this.current = open;
      throw error;
    }
    if (!keepSession) {
      try { await open.session.close(); }
      catch (error) {
        // The last seal failed: the session keeps the only copy of what was not sealed (its key
        // and decrypted database), and the next unlock of this book continues from it.
        this.unsealed = open.session;
        this.current = { entry: open.entry, locked: Boolean(open.entry.protected), failed: error.message };
        throw error;
      }
    }
    this.current = { entry: open.entry, locked: Boolean(open.entry.protected) };
    return open.session;
  }
  // Quit: the open book is closed and sealed.
  async close(recoveryFile) {
    return this.enqueue(async () => {
      this.importing?.end();
      if (this.unsealed) {
        await this.unsealed.close(recoveryFile);
        this.unsealed = null;
      }
      return this.stopCurrent();
    });
  }
  async switchTo(entry) {
    const from = this.entry;
    this.importing?.end();
    await this.stopCurrent({ reason: 'The book "' + (from?.title ?? '') + '" was closed: the workspace switched to "' + entry.title + '".' });
    this.library.setCurrent(entry.id);
    if (entry.protected) this.current = { entry, locked: true };
    else await this.startSession(this.library.openPlain(entry));
    await this.switched();
  }
  requireOpen(what) {
    if (!this.current?.session) throw named('The book "' + (this.entry?.title ?? '') + '" is locked; unlock it to ' + what + '.', 'LOCKED');
    return this.current;
  }

  // ---------- the two ways in ----------
  // The user's own window: answered once everything is done. from: { window: true } when the
  // call is the window's own (main.cjs), so the workspace knows the user's editing from a tool's.
  async call(name, args = {}, from = undefined) {
    if (USER.has(name)) return this.enqueue(() => this.run(name, args));
    await this.idle();
    if (this.workspace) return this.workspace.call(name, args, from);
    return this.lockedCall(name, args);
  }
  // An agent's book tool (books-commands.cjs): only what is about the open book, answered at once.
  agentCall(name, args = {}) {
    if (!AGENT.has(name)) throw named('Unknown operation ' + name, 'UNKNOWN_OPERATION');
    if (name === 'book.list') return { books: this.library.list(this.current?.session ? this.entry.id : null)
      .map((item) => ({ bookId: item.id, title: item.title, current: this.current?.entry?.id === item.id, protected: Boolean(item.protected) })) };
    if (!this.current?.session) throw named('The book is locked', 'LOCKED');
    return this.rename(this.entry.id, args.title);
  }
  // A locked book has no workspace: it shows its title and nothing else, and says how to unlock it.
  lockedCall(name) {
    const { entry } = this.current ?? {};
    if (!entry) throw named('No book is open', 'NO_BOOK');
    if (name === 'canvas.read') return {
      id: 'workspace', revision: 0, pageId: 'locked', bookId: entry.id, chapterId: null,
      pages: [{ id: 'locked', blocks: [{ id: 'locked.text', kind: 'paragraph', align: 'left', runs: [] }] }], panels: [],
      book: { id: entry.id, title: entry.title, protected: Boolean(entry.protected) }, chapters: [], locked: { bookId: entry.id, title: entry.title, ...(!entry.protected && this.current.failed ? { error: this.current.failed } : {}) },
    };
    if (this.current.failed) throw named('The book "' + entry.title + '" could not be opened: ' + this.current.failed, 'OPEN_FAILED');
    throw named(name + ': the book "' + entry.title + '" is locked; the user unlocks it with its password from the chapter button in the footer.', 'LOCKED');
  }
  subscribe(request, send) { return this.workspace ? this.workspace.subscribe(request, send) : () => {}; }

  // ---------- the commands ----------
  view(item) {
    const open = this.current?.entry?.id === item.id;
    return { bookId: item.id, title: item.title, protected: Boolean(item.protected), current: open,
      ...(item.protected ? { locked: !(open && this.current.session) } : {}), ...(item.missing ? { missing: true } : {}),
      // Where its file is, and whether the library made it (deleting the book deletes such a file).
      file: item.file, inLibrary: this.library.holds(item),
      created: item.created, ...(item.modified ? { modified: item.modified } : {}), lastOpened: item.lastOpened };
  }
  // The user's commands, one at a time (call() queues them).
  async run(name, args) {
    const { library } = this;
    switch (name) {
      case 'book.notices': return this.notices.splice(0).filter((item) => Date.now() - item.at < 60_000).map(({ id, message }) => ({ id, message }));
      case 'book.list': return { books: library.list(this.current?.session ? this.entry.id : null).map((item) => this.view(item)) };
      case 'book.create': {
        const entry = library.create({ title: args.title ?? 'Book ' + (library.state.books.length + 1) });
        const open = args.open !== false;
        if (open) await this.switchTo(entry);
        return { bookId: entry.id, title: entry.title, open };
      }
      case 'book.rename': return this.rename(args.bookId ?? this.entry?.id, args.title);
      case 'book.open': {
        const entry = library.entry(args.bookId);
        library.usable(entry);
        if (entry.id === this.entry?.id && !this.current.failed) return { bookId: entry.id, title: entry.title, ...(this.current.session ? {} : { locked: true }) };
        await this.switchTo(entry);
        return { bookId: entry.id, title: entry.title, ...(entry.protected ? { locked: true, note: 'The book is protected by a password; it shows locked until it is unlocked from the chapter button in the footer.' } : {}) };
      }
      case 'book.openFile': {
        if (typeof args.file !== 'string') throw Error('book.openFile: give the book file');
        const entry = library.addFile(args.file);
        if (entry.id !== this.entry?.id || this.current.failed) await this.switchTo(entry);
        return { bookId: entry.id, title: entry.title, file: entry.file };
      }
      case 'book.saveCopy': return this.saveCopy(args.file);
      case 'book.delete': return this.deleteBook(args);
      // A chapter of the open book, with its pages and widgets: not a workspace command (no grant
      // reaches it), so only the user's window deletes one (books-commands.cjs).
      case 'chapter.delete': return this.requireOpen('delete a chapter').workspace.deleteChapter(args);
      case 'book.setPassword': return this.setPassword(args);
      case 'book.removePassword': return this.removePassword(args);
      case 'book.lock': return this.lock();
      case 'book.unlock': return this.unlock(args);
      case 'book.sources': case 'book.assets': case 'book.import': case 'book.importCancel': {
        const plan = await this.importer().plan(name, args);
        return plan.after ? plan.after() : plan.result;
      }
      default: throw Error('Unknown operation ' + name);
    }
  }
  rename(bookId, title) {
    const text = titleOf(title);
    const entry = this.library.entry(bookId);
    if (entry.id === this.entry?.id && this.current.session) {
      this.library.rename(entry.id, text);
      bookFile.setMeta(this.current.db, { title: text });
      // A protected book's header carries its title: the next seal writes it.
      if (this.current.session.sealed) { this.current.session.sealed.header.book.title = text; this.current.session.sealNow().catch(() => {}); }
      this.workspace?.retitle(text);
      return { bookId: entry.id, title: text };
    }
    if (entry.protected) throw named('The book "' + entry.title + '" is locked; unlock it to rename it (its title is sealed with it).', 'LOCKED');
    this.library.usable(entry);
    const db = bookFile.openBook(entry.file, { appVersion: this.appVersion });
    try { bookFile.setMeta(db, { title: text }); new (require('./book-store.cjs').BookStore)(db).setTitle(text); } finally { bookFile.closeBook(db); }
    this.library.rename(entry.id, text);
    return { bookId: entry.id, title: text };
  }
  // Delete a book: it leaves the library, and its file is deleted when the library made it (in the
  // library folder); a book opened from elsewhere is only taken off the list, its file left alone.
  // A protected book needs its password, checked against its file. The open book is closed first,
  // and the most recently opened other book opens in its place; the only book cannot be deleted.
  async deleteBook({ bookId, password } = {}) {
    const { library } = this;
    const entry = library.entry(bookId ?? this.entry?.id);
    const others = library.list().filter((item) => item.id !== entry.id);
    const open = entry.id === this.entry?.id;
    const next = others.filter((item) => !item.missing).sort((a, b) => String(b.lastOpened ?? '').localeCompare(String(a.lastOpened ?? '')))[0];
    if (open && !next) throw named('"' + entry.title + '" is the only book' + (others.length ? ' that can be opened' : '') + '; a book cannot be deleted while it is the only one. Make or open another book first.', 'ONLY_BOOK');
    const present = fs.existsSync(entry.file);
    // A protected book's conversations that providers still keep (ids it stored before it was
    // protected) are deleted with it.
    let stored = [];
    if (entry.protected && present) {
      if (typeof password !== 'string' || !password) throw named('"' + entry.title + '" is protected: give its password to delete it', 'PASSWORD_REQUIRED');
      const check = await sealing.unseal(fs.readFileSync(entry.file), password);
      check.key.fill(0);
      try { stored = open && this.current.db?.isOpen ? sessionsOf.collect(this.current.db) : this.sessionsInSealed(check.plain); }
      finally { check.plain.fill(0); }
    }
    if (open) await this.switchTo(library.entry(next.id));
    const removed = library.remove(entry.id);
    const sessions = stored.length ? await this.purgeSessions(stored) : null;
    if (sessions) this.tell('Deleted the book "' + entry.title + '". ' + sessions.message);
    return { bookId: entry.id, title: entry.title, file: removed.file, fileDeleted: removed.deleted && present, ...(sessions ? { sessions } : {}),
      ...(removed.deleted ? {} : { note: 'The book was taken off the list; its file was opened from elsewhere and stays at ' + removed.file + '.' }),
      ...(open ? { opened: { bookId: next.id, title: next.title } } : {}) };
  }
  // A copy of the open (or locked) book as one file elsewhere. A plain book is copied plain; a
  // protected one stays sealed with the same password. The copy is a book of its own: it gets
  // its own id.
  async saveCopy(file) {
    if (typeof file !== 'string' || !path.isAbsolute(file)) throw Error('book.saveCopy: give an absolute file path');
    const target = file.endsWith(bookFile.EXTENSION) ? file : file + bookFile.EXTENSION;
    if (this.current?.entry && path.resolve(target) === path.resolve(this.current.entry.file)) throw Error('book.saveCopy: that is the book itself');
    const { entry, session, db } = this.current ?? {};
    if (!entry) throw named('No book is open', 'NO_BOOK');
    const id = randomUUID();
    if (!session) {
      fs.copyFileSync(entry.file, target);
      return { saved: target, protected: true, note: 'A locked book is copied as it is on disk, sealed with the same password.' };
    }
    if (session.sealed) {
      // A protected book's copy is made in memory and sealed there: no decrypted file anywhere.
      const header = { ...session.sealed.header, book: { ...session.sealed.header.book, id } };
      const plain = await session.snapshot(db);
      let bytes;
      try {
        const copy = bookFile.openImage(plain, { appVersion: this.appVersion });
        try { bookFile.setMeta(copy, { id }); bytes = bookFile.imageOf(copy); } finally { copy.close(); }
        fs.writeFileSync(target, sealing.seal(bytes, { key: session.sealed.key, header }), { mode: 0o600 });
      } finally { plain.fill(0); bytes?.fill(0); }
      return { saved: target, protected: true };
    }
    const scratch = path.join(session.runtimeDir, 'copy-' + id + '.sqlite');
    try {
      bookFile.copyTo(db, scratch);
      const copy = bookFile.openBook(scratch, { appVersion: this.appVersion });
      try { bookFile.setMeta(copy, { id }); } finally { bookFile.closeBook(copy); }
      fs.copyFileSync(scratch, target);
    } finally { shred(scratch); }
    return { saved: target, protected: false };
  }
  async setPassword({ password, current }) {
    sealing.checkPassword(password);
    const open = this.requireOpen('set its password');
    const { entry, session } = open;
    if (session.sealed) {
      // A new password: the old one must be given; the book gets a new salt and key, sealed now.
      if (current === undefined) throw Error('Give the book\'s current password to change it');
      const check = await sealing.unseal(fs.readFileSync(entry.file), current);
      check.key.fill(0); check.plain.fill(0);
      const next = await sealing.newKey(password, this.kdf, { id: entry.id, title: entry.title, format: bookFile.FORMAT });
      const old = session.sealed;
      session.sealed = next;
      try { await session.sealNow(); } catch (error) { session.sealed = old; next.key.fill(0); throw Error('The password was not changed: ' + error.message); }
      old.key.fill(0);
      // A book protected before Adam removed its sessions on protection may still name some.
      const sessions = await this.purgeSessions(sessionsOf.collect(open.db), () => sessionsOf.clear(open.db));
      if (sessions.removed || sessions.failed.length) this.tell('The password was changed. ' + sessions.message);
      return { bookId: entry.id, protected: true, changed: true, sessions };
    }
    // From plain to protected: the workspace closes so its file is one consistent file, the file
    // is sealed (library.protect) and the workspace reopens on the decrypted copy in the runtime folder.
    await this.stopCurrent({ reason: 'The book is being protected with a password.' });
    let sealed;
    try { sealed = await this.library.protect(entry, password); }
    catch (error) { await this.startSession(this.library.openPlain(entry)); await this.switched(); throw error; }
    await this.startSession(sealed);
    // What the book's conversations left with the providers while it had no password goes now.
    const sessions = await this.purgeSessions(sessionsOf.collect(this.current.db), () => sessionsOf.clear(this.current.db));
    this.tell('The book is protected by a password. ' + sessions.message);
    await this.switched();
    return { bookId: entry.id, protected: true, sessions };
  }
  // Delete provider sessions a book stored ids for, after forgetting the ids (forget()). Answers
  // { removed, gone, failed: [{ provider, id, owner, error }], message }.
  async purgeSessions(entries, forget = () => {}) {
    try { forget(); } catch {}
    const report = !entries.length ? { removed: [], gone: [], failed: [] }
      : this.sessionPurge ? await this.sessionPurge.purge(entries).catch((error) => ({ removed: [], gone: [], failed: entries.map((entry) => ({ ...entry, error: error.message })) }))
        : { removed: [], gone: [], failed: entries.map((entry) => ({ ...entry, error: 'Adam has no way to reach the provider here' })) };
    const brief = (entry) => ({ provider: entry.provider, id: entry.id, owner: entry.owner, ...(entry.error ? { error: entry.error } : {}) });
    return { removed: report.removed.length + report.gone.length, ...(report.gone.length ? { alreadyGone: report.gone.length } : {}),
      failed: report.failed.map(brief), message: sessionsOf.describe(report) };
  }
  // The provider sessions a closed protected book names, read from its decrypted bytes in a
  // runtime folder of their own, wiped at once.
  sessionsInSealed(plain) {
    const dir = this.library.runtime.folder('purge-' + randomUUID().slice(0, 8));
    const file = path.join(dir, 'book.sqlite');
    try {
      fs.writeFileSync(file, plain, { mode: 0o600 });
      const db = new (require('node:sqlite').DatabaseSync)(file, { readOnly: true });
      try { return sessionsOf.collect(db); } finally { db.close(); }
    } catch { return []; }
    finally { wipe(dir); }
  }
  async removePassword({ current }) {
    const { entry, session } = this.requireOpen('remove its password');
    if (!session.sealed) throw Error('This book has no password');
    const check = await sealing.unseal(fs.readFileSync(entry.file), current);
    check.key.fill(0); check.plain.fill(0);
    await this.stopCurrent({ reason: 'The book\'s password is being removed.', keepSession: true });
    let plain;
    try { plain = this.library.unprotect(session); }
    catch (error) {
      // Nothing was replaced: the book is still protected, and is sealed and locked again.
      await session.close().catch(() => { this.unsealed = session; });
      this.current = { entry, locked: true };
      await this.switched();
      throw Error('The password was not removed; the book is unchanged and locked. ' + error.message);
    }
    await this.startSession(plain);
    await this.switched();
    return { bookId: entry.id, protected: false };
  }
  async lock() {
    const { entry, session } = this.requireOpen('lock it');
    if (!session.sealed) throw Error('Only a book with a password can be locked');
    this.importing?.end();
    await this.stopCurrent({ reason: 'The book was locked.' });
    await this.switched();
    return { bookId: entry.id, locked: true };
  }
  async unlock({ bookId, password }) {
    const entry = this.library.entry(bookId ?? this.entry?.id);
    if (entry.id === this.entry?.id && this.current.session) return { bookId: entry.id, title: entry.title };
    // The password is checked before anything closes: a wrong one changes nothing.
    const opened = await this.library.unseal(entry, password);
    await this.stopCurrent({ reason: 'The workspace switched to "' + entry.title + '".' });
    let session;
    // A close whose last seal failed left this book's newer decrypted copy with its session: that is
    // continued (the password was checked above) rather than overwritten from the older sealed file.
    const left = this.unsealed?.entry.id === entry.id ? this.unsealed : null;
    try {
      if (left) { opened.key.fill(0); opened.plain.fill(0); this.unsealed = null; session = left; }
      else session = await this.library.openSealed(entry, { ...opened, password });
    }
    catch (error) { this.current = { entry, locked: true }; await this.switched(); throw error; }
    await this.startSession(session);
    await this.switched();
    return { bookId: entry.id, title: entry.title };
  }
  // The open book as the access report gives it.
  scope() {
    const entry = this.entry;
    if (!entry) return null;
    const root = this.library.runtime.root;
    return { bookId: entry.id, title: entry.title, file: entry.file, protected: Boolean(entry.protected), holds: HOLDS,
      sealedWhileClosed: entry.protected ? 'all of it: the whole book file is encrypted (scrypt + AES-256-GCM) while it is closed or locked' : 'no: this book has no password; its file is plain',
      ...(entry.protected ? { whileOpen: (this.library.inMemory
        ? 'decrypted only in Adam\'s process memory (an in-memory database: ' + root.where + ' is not memory-backed, so nothing decrypted is written there, nor are its kept files written out for programs)'
        : 'decrypted only in the runtime folder ' + root.dir + ' (' + root.where + ', memory-backed)') +
        ', sealed again a few seconds after each change and on lock, switch and quit' } : {}),
      outside: OUTSIDE };
  }
  importer() { return (this.importing ??= require('./book-import.cjs').createImporter({ host: this })); }
}

module.exports = { BooksHost, USER, AGENT };
