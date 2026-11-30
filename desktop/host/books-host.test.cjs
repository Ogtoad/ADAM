// Switching books with the real workspace: each book is a whole workspace of its own, and the one
// that closes is closed completely before the next opens.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const bookFile = require('./librorum-file.cjs');
const { Library } = require('./library.cjs');
const { Runtime } = require('./book-session.cjs');
const { BooksHost } = require('./books-host.cjs');
const { createWorkspace } = require('./workspace.cjs');

const kdf = { N: 2 ** 10, r: 8, p: 1 };
const SECRET = 'Only in book A: aubergine telescope';
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'adam-switch-'));
const everything = (dir) => Buffer.concat(fs.readdirSync(dir, { recursive: true }).map((name) => path.join(dir, String(name)))
  .filter((file) => fs.existsSync(file) && fs.statSync(file).isFile()).map((file) => fs.readFileSync(file)));

// A terminal stand-in that records being closed (the app's is runtime/terminal.mjs).
class Terminal extends EventEmitter {
  constructor() { super(); this.sessions = new Map(); this.closed = false; }
  close() { this.closed = true; }
}

function app() {
  const dir = temp();
  const root = path.join(dir, 'project');
  fs.mkdirSync(root);
  const runtime = new Runtime(path.join(dir, 'run'));
  fs.mkdirSync(runtime.dir, { recursive: true });
  const library = new Library({ dir: path.join(dir, 'state', 'libraries', 'key'), runtime, kdf });
  const made = [];
  let books;
  books = new BooksHost({ library, kdf, openWorkspace: async ({ db, session, entry }) => {
    const terminal = new Terminal();
    const workspace = await createWorkspace({ book: { db, entry }, runtimeDir: session.runtimeDir, books, settings: { root }, browser: null,
      send: () => {}, terminal });
    workspace.describeVoice({ tools: { remember: 'memory.remember', recall: 'memory.recall' } });
    made.push({ workspace, terminal, db, runtimeDir: session.runtimeDir, socket: workspace.api.socket, entry: entry() });
    return workspace;
  } });
  return { dir, root, library, books, made };
}

test('switching books: nothing of book A is readable from book B, and A\'s workspace is closed completely first', async (t) => {
  const { dir, books, made } = app();
  t.after(() => books.close());
  await books.start();
  const a = made[0];
  // Book A gets its text into the document, the voice memory, the journal, a kept result and its wallet.
  await books.call('canvas.write', { markdown: SECRET });
  await a.workspace.callAsVoice('memory.remember', { text: SECRET });
  a.workspace.voiceMemory.record({ call: 'call-1', role: 'user', text: SECRET });
  a.workspace.sources.publish({ id: 'node-host', kind: 'host' }, { type: 'voice.state', subject: { kind: 'panel', id: 'panel.voice' }, scope: { workspaceId: 'workspace' }, payload: { said: SECRET } });
  await books.call('wallet.save', { name: 'A login', kind: 'token', secret: 'a-secret-value', allow: ['shell'] });
  const kept = await a.workspace.callAsVoice('canvas.search', { text: 'aubergine' });
  assert.equal(kept.matches, 1);
  assert.ok(fs.existsSync(a.socket), 'A\'s local API is listening');

  const b = await books.call('book.create', { title: 'Book B' });
  assert.equal(books.entry.id, b.bookId);
  // A is closed: its commands refuse, its socket and runtime folder are gone, its database is
  // closed, its terminals were stopped.
  await assert.rejects(a.workspace.call('canvas.read', {}), /closed: the workspace switched to "Book B"/);
  assert.equal(a.db.isOpen, false);
  assert.equal(a.terminal.closed, true);
  assert.ok(!fs.existsSync(a.socket) && !fs.existsSync(a.runtimeDir));
  // B has none of it: not in its document, its memory, its journal, its wallet, or its file.
  const bw = made[1];
  assert.notEqual(bw.workspace, a.workspace);
  assert.equal((await books.call('canvas.search', { text: 'aubergine' })).matches, 0);
  assert.doesNotMatch(JSON.stringify(await bw.workspace.callAsVoice('memory.recall', {})), /aubergine/);
  assert.doesNotMatch(JSON.stringify(await books.call('changes.search', { text: 'aubergine' })), /aubergine/);
  assert.deepEqual((await books.call('wallet.names', {})).map((item) => item.name), []);
  assert.ok(!fs.readFileSync(books.library.entry(b.bookId).file).includes(Buffer.from('aubergine')), 'B\'s file holds none of A');
  // A's file holds all of it, and comes back whole.
  assert.ok(fs.readFileSync(a.entry.file).includes(Buffer.from('aubergine')));
  await books.call('book.open', { bookId: a.entry.id });
  assert.equal((await books.call('canvas.search', { text: 'aubergine' })).matches, 1);
  assert.deepEqual((await books.call('wallet.names', {})).map((item) => item.name), ['A login']);
  assert.match(JSON.stringify(await made[2].workspace.callAsVoice('memory.recall', {})), /aubergine/);
  // Each closed book is one file; the library holds the list and nothing else.
  await books.close();
  assert.deepEqual(fs.readdirSync(path.dirname(a.entry.file)).sort(), [path.basename(a.entry.file), path.basename(books.library.entry(b.bookId).file), 'library.json'].sort());
  assert.ok(!everything(path.join(dir, 'state')).toString('latin1').includes('a-secret-value'), 'the wallet keeps its values encrypted');
});

// Every way an agent reaches the workspace: the voice's tool map, a helper's tools (its broker, its
// MCP attachment, its widgets), the owner's local client and what Sharing can give outside clients,
// the access report of each, and the registry itself. Not one of them may switch, lock, unlock,
// protect, copy or import a book, or read another one.
test('no agent tool list holds a book-switching, password, file, import or deleting operation', async (t) => {
  const { books, made } = app();
  t.after(() => books.close());
  await books.start();
  const { USER, AGENT } = require('./books-host.cjs');
  const { workerTools } = require('./workspace.cjs');
  const { VOICE_COMMANDS } = require('./voice-tools.cjs');
  const forbidden = ['book.open', 'book.create', 'book.lock', 'book.unlock', 'book.setPassword', 'book.removePassword', 'book.openFile', 'book.saveCopy',
    'book.import', 'book.importCancel', 'book.sources', 'book.assets', 'book.notices', 'book.delete', 'chapter.delete'];
  assert.deepEqual([...USER].filter((name) => !AGENT.has(name)).sort(), [...forbidden].sort(), 'every user-only book command is checked');
  assert.deepEqual([...AGENT].sort(), ['book.list', 'book.rename']);
  const workspace = made[0].workspace;
  workspace.describeVoice({ tools: { ...VOICE_COMMANDS } });
  const sharing = await workspace.call('sharing.read', {});
  const lists = {
    'voice tool map (names)': Object.keys(VOICE_COMMANDS), 'voice tool map (operations)': Object.values(VOICE_COMMANDS),
    'voice tools given to the model': workspace.voiceTools(VOICE_COMMANDS).map((tool) => VOICE_COMMANDS[tool.name]),
    'helper tools': workerTools,
    'owner client tools': Object.keys(workspace.api.tools),
    'sharing scope choices': sharing.shareable.tools,
    ...Object.fromEntries(['voice', 'worker', 'client'].map((who) => ['access report: ' + who, workspace.access.report(who).tools.map((tool) => tool.operation ?? tool.tool)])),
  };
  for (const [where, names] of Object.entries(lists)) {
    assert.ok(names.length > 10, where + ' is listed');
    for (const name of forbidden) assert.ok(!names.includes(name), name + ' is in the ' + where);
  }
  // Reordering chapters is for everyone (deleting one is the user's, in the forbidden list).
  for (const [where, names] of Object.entries(lists)) {
    if (!where.startsWith('access report') && !['sharing scope choices', 'voice tool map (names)'].includes(where)) assert.ok(names.includes('chapter.move'), 'chapter.move is missing from the ' + where);
  }
  for (const name of forbidden) {
    // Not registered in the workspace at all: even the owner's full grant reaches nothing, so every
    // agent (voice, helper, widget, client) gets the registry's own answer.
    await assert.rejects(workspace.call(name, {}), new RegExp('^Error: Unknown operation ' + name.replace('.', '\\.') + '$'));
    await assert.rejects(workspace.callAsVoice(name, {}), new RegExp('^Error: Unknown operation ' + name.replace('.', '\\.') + '$'));
    assert.throws(() => books.agentCall(name, {}), (error) => error.code === 'UNKNOWN_OPERATION');
  }
  for (const who of ['voice', 'worker', 'client']) assert.equal(workspace.access.report(who).books.switch.permitted, false);
  // What agents keep: the list (titles and which is open) and renaming this book.
  const listed = await workspace.callAsVoice('book.list', {});
  assert.deepEqual(Object.keys(listed.books[0]).sort(), ['bookId', 'current', 'protected', 'title']);
  await workspace.callAsVoice('book.rename', { title: 'Renamed by the voice' });
  assert.equal(books.entry.title, 'Renamed by the voice');
  assert.equal(made.length, 1, 'nothing reopened');
});

test('a helper run still working when its book closes is cancelled and recorded as such', async (t) => {
  const { books, made } = app();
  t.after(() => books.close());
  await books.start();
  const agents = made[0].workspace.agents;
  const run = await agents.dispatch({ prompt: 'Work until the book closes' });
  assert.ok(!['complete', 'error', 'cancelled'].includes(agents.get(run.runId).state), 'still working when the book closes');
  await books.call('book.create', { title: 'Next' });
  const db = bookFile.openBook(made[0].entry.file, { readOnly: true });
  const ended = db.prepare('SELECT body FROM runs').all().map((row) => JSON.parse(row.body)).find((item) => item.runId === run.runId);
  db.close();
  assert.equal(ended.state, 'cancelled');
  assert.equal(ended.errorType, 'bookClosed');
  assert.match(ended.error, /was closed: the workspace switched to "Next"/);
});
