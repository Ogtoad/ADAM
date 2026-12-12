// The real workspace with no window, for unit tests of what the host does by itself: a new book
// in a folder of its own, its pages blank, closed and removed when the test ends.
//
//   const workspace = await require('../test/headless.cjs').openWorkspace(t);
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

// A terminal that opens nothing (the app's is runtime/terminal.mjs).
class NoTerminal extends EventEmitter {
  constructor() { super(); this.sessions = new Map(); }
  close() {}
}

// terminal: true gives it the app's terminal, for what runs commands.
async function openWorkspace(t, { template = 'Blank', terminal = false } = {}) {
  const bookFile = require('../books/librorum-file.cjs');
  const { createWorkspace } = require('../app/workspace.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-headless-'));
  for (const folder of ['project', 'run']) fs.mkdirSync(path.join(dir, folder));
  const db = bookFile.openBook(path.join(dir, 'book.librorum'), { create: true, title: 'Test' });
  const workspace = await createWorkspace({ book: { db, entry: () => ({ id: 'book', title: 'Test' }) }, runtimeDir: path.join(dir, 'run'),
    settings: { root: path.join(dir, 'project') }, browser: null, send: () => {},
    terminal: terminal ? new (await import('../runtime/terminal.mjs')).TerminalSessions() : new NoTerminal() });
  t.after(async () => { await workspace.close(); try { db.close(); } catch {} fs.rmSync(dir, { recursive: true, force: true }); });
  await workspace.call('template.default', { name: template });
  return workspace;
}

// Until the check answers with something.
async function until(check, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 200));
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
}

module.exports = { openWorkspace, until };
