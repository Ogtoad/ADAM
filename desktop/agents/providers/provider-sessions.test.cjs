// A book's provider sessions do not outlive its becoming protected: what Codex and Claude Code kept
// of its conversations is deleted where they keep it, found only by the ids the book stored, and
// the ids are forgotten. Both clients are fakes here: a Codex app-server stand-in that answers
// thread/delete as the real one does (verified against codex-cli 0.172.0), and a Claude Code
// config folder in a temporary directory laid out as the CLI lays it out.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');
const sessions = require('./provider-sessions.cjs');
const { Library } = require('../../books/library.cjs');
const { Runtime } = require('../../books/book-session.cjs');
const { BooksHost } = require('../../books/books-host.cjs');
const { createWorkspace } = require('../../app/workspace.cjs');

const kdf = { N: 2 ** 10, r: 8, p: 1 };
const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-provider-sessions-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return dir; };
const until = async (read, ms = 5000) => { const end = Date.now() + ms; for (;;) { const value = await read(); if (value) return value; if (Date.now() > end) assert.fail('not observed'); await delay(10); } };

// The Codex app-server's thread store: rollouts by id. thread/delete removes one, or answers as
// the real one does for an id it does not hold; failing ids answer with an error.
class FakeCodex extends EventEmitter {
  constructor(store) { super(); this.store = store; this.closed = false; }
  async initialize() { if (this.store.unreachable) throw Error('spawn codex ENOENT'); }
  async request(method, params) {
    this.store.requests.push({ method, params });
    if (method === 'thread/delete') {
      if (this.store.failing.has(params.threadId)) throw Error('thread/delete (-32603): Codex could not complete the request.');
      if (!this.store.threads.delete(params.threadId)) throw Error('thread/delete (-32600): No rollout found: Codex keeps no thread by that id.');
      return {};
    }
    if (method === 'thread/start') {
      const id = randomUUID();
      if (!params.ephemeral) this.store.threads.add(id);
      return { thread: { id } };
    }
    if (method === 'thread/resume') { if (!this.store.threads.has(params.threadId)) throw Error('no rollout'); return { thread: { id: params.threadId } }; }
    if (method === 'turn/start') {
      const turnId = randomUUID();
      // A turn holds while the store says so (a run in flight).
      const finish = () => this.emit('notice', 'turn/completed', { threadId: params.threadId, turn: { id: turnId, status: 'completed', items: [{ type: 'agentMessage', text: 'Done.' }] } });
      if (this.store.hold) this.store.held.push(finish); else setTimeout(finish, 5);
      return { turn: { id: turnId } };
    }
    return {};
  }
  close() { this.closed = true; }
}
const codexStore = () => ({ threads: new Set(), failing: new Set(), requests: [], held: [], hold: false });

// A Claude Code config folder with sessions in two project folders, as the CLI writes them.
function claudeHome(dir) {
  const home = path.join(dir, 'claude-config');
  const session = (project, id) => {
    const folder = path.join(home, 'projects', project);
    fs.mkdirSync(path.join(folder, id, 'subagents'), { recursive: true });
    fs.writeFileSync(path.join(folder, id + '.jsonl'), '{"type":"user","message":"secret plan"}\n');
    fs.writeFileSync(path.join(folder, id, 'subagents', 'agent-1.jsonl'), '{}\n');
    for (const kept of ['file-history', 'tasks', 'session-env']) fs.mkdirSync(path.join(home, kept, id), { recursive: true });
    fs.mkdirSync(path.join(home, 'todos'), { recursive: true });
    fs.writeFileSync(path.join(home, 'todos', id + '-agent-' + id + '.json'), '[]');
  };
  return { home, session, has: (id) => fs.readdirSync(home, { recursive: true }).map(String).filter((name) => name.includes(id)) };
}

test('collect and clear: the sessions a book names are its runs\' and its voice helper\'s, and clearing forgets them all', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE runs(id TEXT PRIMARY KEY, command TEXT UNIQUE NOT NULL, body TEXT NOT NULL); CREATE TABLE documents (name TEXT PRIMARY KEY, body TEXT NOT NULL, modified TEXT NOT NULL);');
  const run = (id, providerSession) => db.prepare('INSERT INTO runs VALUES(?,?,?)').run(id, 'c-' + id, JSON.stringify({ runId: id, prompt: 'x', ...(providerSession ? { providerSession } : {}) }));
  run('r1', { provider: 'codex', id: 'thread-a', model: '', fingerprint: 'f' });
  run('r2', { provider: 'codex', id: 'thread-a', model: '', fingerprint: 'f', resumed: true });   // a follow-up in the same thread
  run('r3', { provider: 'claude', id: '0b0e7a52-4c0c-4f5e-9a59-3d8f3f3c1e01', model: '' });
  run('r4', { provider: 'openai', id: null });
  run('r5', null);
  db.prepare('INSERT INTO documents VALUES(?,?,?)').run('voice-helper-thread', JSON.stringify({ threadId: 'thread-voice', fingerprint: 'g' }), 'now');
  assert.deepEqual(sessions.collect(db), [
    { provider: 'codex', id: 'thread-a', owner: 'run r1', runId: 'r1' },
    { provider: 'claude', id: '0b0e7a52-4c0c-4f5e-9a59-3d8f3f3c1e01', owner: 'run r3', runId: 'r3' },
    { provider: 'codex', id: 'thread-voice', owner: 'voice helper' },
  ]);
  assert.equal(sessions.clear(db), 5);
  assert.deepEqual(sessions.collect(db), []);
  assert.ok(db.prepare('SELECT body FROM runs').all().every(({ body }) => !JSON.parse(body).providerSession));
  assert.equal(db.prepare("SELECT body FROM documents WHERE name='voice-helper-thread'").get().body, 'null');
});

test('purge: only the sessions the book named are deleted, a failure is named, an id the provider no longer has counts as gone', async (t) => {
  const dir = temp(t);
  const store = codexStore();
  const claude = claudeHome(dir);
  const mine = randomUUID(), theirs = randomUUID();
  claude.session('-home-user-project', mine);
  claude.session('-home-user-project', theirs);          // the user's own session in the same folder
  claude.session('-home-user-elsewhere', randomUUID());
  store.threads.add('thread-mine').add('thread-voice').add('thread-theirs');
  store.failing.add('thread-voice');
  const purge = sessions.createSessionPurge({ codexClient: () => new FakeCodex(store), claudeHome: claude.home });
  const report = await purge.purge([
    { provider: 'codex', id: 'thread-mine', owner: 'run r1', runId: 'r1' },
    { provider: 'codex', id: 'thread-voice', owner: 'voice helper' },
    { provider: 'codex', id: 'thread-gone', owner: 'run r2', runId: 'r2' },
    { provider: 'claude', id: mine, owner: 'run r3', runId: 'r3' },
    { provider: 'claude', id: '../../projects', owner: 'run r4', runId: 'r4' },
  ]);
  assert.deepEqual(report.removed.map((entry) => entry.id), ['thread-mine', mine]);
  assert.deepEqual(report.gone.map((entry) => entry.id), ['thread-gone']);
  assert.deepEqual(report.failed.map((entry) => [entry.id, entry.owner, entry.error]), [
    ['thread-voice', 'voice helper', 'thread/delete (-32603): Codex could not complete the request.'],
    ['../../projects', 'run r4', 'not a Claude Code session id'],
  ]);
  // Codex was asked about these ids only; the other thread is still there.
  assert.deepEqual(store.requests.map((r) => r.params.threadId), ['thread-mine', 'thread-voice', 'thread-gone']);
  assert.deepEqual([...store.threads].sort(), ['thread-theirs', 'thread-voice']);
  // Every file of the book's Claude session is gone; the user's own sessions are untouched.
  assert.deepEqual(claude.has(mine), []);
  assert.equal(claude.has(theirs).length, 8, claude.has(theirs).join(', '));
  assert.ok(fs.existsSync(path.join(claude.home, 'projects', '-home-user-elsewhere')));
  assert.match(sessions.describe(report), /^Removed 3 conversations of this book that Codex or Claude Code kept outside it \(1 already gone\)\. Could not remove Codex thread thread-voice \(voice helper\): .*; Claude Code session \.\.\/\.\.\/projects \(run r4\): not a Claude Code session id\.$/);
  // Codex out of reach: every thread is named as not removed.
  const away = await sessions.createSessionPurge({ codexClient: () => new FakeCodex({ ...codexStore(), unreachable: true }), claudeHome: claude.home })
    .purge([{ provider: 'codex', id: 'thread-x', owner: 'run r9' }]);
  assert.deepEqual(away.failed.map((entry) => entry.error), ['Codex could not be reached: spawn codex ENOENT']);
});

// The books of one folder with real workspaces, on the fakes.
async function library(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-provider-sessions-'));
  const root = path.join(dir, 'project');
  fs.mkdirSync(root);
  const runtime = new Runtime(path.join(dir, 'run'));
  fs.mkdirSync(runtime.dir, { recursive: true });
  const lib = new Library({ dir: path.join(dir, 'state', 'libraries', 'key'), runtime, kdf });
  const store = codexStore();
  const claude = claudeHome(dir);
  const made = [];
  const sessionPurge = sessions.createSessionPurge({ codexClient: () => new FakeCodex(store), claudeHome: claude.home });
  let books;
  books = new BooksHost({ library: lib, kdf, sessionPurge, openWorkspace: async ({ db, session, entry }) => {
    const workspace = await createWorkspace({ book: { db, entry }, runtimeDir: session.runtimeDir, books, settings: { root }, browser: null,
      send: () => {}, terminal: Object.assign(new EventEmitter(), { sessions: new Map(), close() {} }), codexClient: () => new FakeCodex(store) });
    workspace.describeVoice({ tools: {} });
    made.push(workspace);
    return workspace;
  } });
  t.after(async () => { await books.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  await books.start();
  const ws = () => made.at(-1);
  const dispatch = async (args) => {
    const { dispatchId } = await ws().callAsVoice('voice.dispatch', { speakResult: false, ...args });
    return { dispatchId, run: await until(() => ws().agents.list().find((r) => r.origin === dispatchId && ['complete', 'error', 'cancelled'].includes(r.state))) };
  };
  return { dir, books, store, claude, ws, dispatch };
}

test('setting a password deletes the book\'s provider sessions, reports what could not be, clears the ids, and a later follow-up starts fresh', async (t) => {
  const env = await library(t);
  const first = await env.dispatch({ assignment: 'Draft the index page' });
  const second = await env.dispatch({ assignment: 'Draft the glossary' });
  const codexIds = [first.run.providerSession.id, second.run.providerSession.id];
  assert.ok(codexIds.every((id) => env.store.threads.has(id)), 'the plain book kept its threads');
  // A Claude Code session one run kept, and the voice helper's thread (as earlier calls left them).
  const claudeId = randomUUID();
  env.claude.session('-home-user-project', claudeId);
  const third = await env.dispatch({ assignment: 'Summarise the notes' });
  env.ws().agents.recordSession(third.run.runId, { provider: 'claude', id: claudeId, model: '', fingerprint: 'f' });
  env.store.threads.add('voice-helper-thread-1');
  env.ws().voiceMemory.saveHelperThread({ threadId: 'voice-helper-thread-1', fingerprint: 'g', created: Date.now(), lastActive: Date.now(), ended: 'user' });
  // One of them cannot be removed.
  env.store.failing.add(codexIds[1]);
  const unrelated = randomUUID();
  env.claude.session('-home-user-project', unrelated);

  const result = await env.books.call('book.setPassword', { password: 'correct horse battery' });
  assert.equal(result.protected, true);
  assert.equal(result.sessions.removed, 3);
  assert.deepEqual(result.sessions.failed.map((entry) => [entry.provider, entry.id, entry.owner]), [['codex', codexIds[1], 'run ' + second.run.runId]]);
  assert.match(result.sessions.message, new RegExp('Removed 3 conversations .* Could not remove Codex thread ' + codexIds[1]));
  // The user is told, in a line that outlives the window reloading on the protected book.
  const notices = await env.books.call('book.notices');
  assert.ok(notices.some((notice) => notice.message.startsWith('The book is protected by a password. Removed 3 conversations')), JSON.stringify(notices));
  // Deleted where the providers keep them, by the ids the book stored and no others.
  assert.deepEqual(env.store.requests.filter((r) => r.method === 'thread/delete').map((r) => r.params.threadId).sort(), [...codexIds, 'voice-helper-thread-1'].sort());
  assert.ok(!env.store.threads.has(codexIds[0]) && !env.store.threads.has('voice-helper-thread-1'));
  assert.deepEqual(env.claude.has(claudeId), []);
  assert.equal(env.claude.has(unrelated).length, 8, 'the user\'s own Claude session is untouched');
  // Nothing in the book names a session any more: not the runs, not the helper-thread record.
  assert.ok(env.ws().agents.list().every((run) => !run.providerSession));
  assert.equal(env.ws().voiceMemory.helperThread(), null);
  // A follow-up of the task starts afresh, on an ephemeral thread, and keeps nothing.
  const before = env.store.requests.length;
  const next = await env.dispatch({ assignment: 'Now add a summary to it', continues: first.dispatchId });
  assert.equal(next.run.state, 'complete', next.run.error);
  const threadCalls = env.store.requests.slice(before).filter((r) => r.method === 'thread/start' || r.method === 'thread/resume');
  assert.deepEqual(threadCalls.map((r) => [r.method, r.params.ephemeral]), [['thread/start', true]]);
  assert.equal(next.run.providerSession, undefined);
});

test('a password set while a run is in flight: the run is cancelled, its thread is deleted, and nothing is kept from then on', async (t) => {
  const env = await library(t);
  env.store.hold = true;
  const { dispatchId } = await env.ws().callAsVoice('voice.dispatch', { assignment: 'A long piece of work', speakResult: false });
  const inFlight = await until(() => env.ws().agents.list().find((r) => r.origin === dispatchId && r.providerSession?.id));
  assert.equal(inFlight.state, 'running');
  const threadId = inFlight.providerSession.id;
  assert.ok(env.store.threads.has(threadId), 'its thread is kept while the book has no password');
  const result = await env.books.call('book.setPassword', { password: 'correct horse battery' });
  assert.deepEqual([result.sessions.removed, result.sessions.failed], [1, []]);
  assert.ok(!env.store.threads.has(threadId), 'the in-flight run\'s thread was deleted');
  const after = env.ws().agents.get(inFlight.runId);
  assert.equal(after.state, 'cancelled');
  assert.equal(after.providerSession, undefined);
  // The held turn finishing late changes nothing.
  for (const finish of env.store.held.splice(0)) finish();
  env.store.hold = false;
  const before = env.store.requests.length;
  const later = await env.dispatch({ assignment: 'More work' });
  assert.equal(later.run.state, 'complete', later.run.error);
  const started = env.store.requests.slice(before).filter((r) => r.method === 'thread/start');
  assert.ok(started.length && started.every((r) => r.params.ephemeral === true), 'every thread from now on is ephemeral');
  assert.equal(env.store.threads.size, 0, 'Codex keeps no thread of the book');
  assert.equal(env.ws().agents.get(later.run.runId).providerSession, undefined);
  assert.ok(env.ws().agents.list().every((run) => !run.providerSession?.id));
});

test('deleting a protected book removes the provider sessions it still names, read from its sealed file', async (t) => {
  const env = await library(t);
  // The earlier sessions of a book protected before Adam removed them on protection.
  await env.books.call('book.setPassword', { password: 'correct horse battery' });
  const kept = randomUUID();
  env.claude.session('-home-user-project', kept);
  const run = await env.ws().agents.dispatch({ prompt: 'Old work' });
  await until(() => ['complete', 'error', 'cancelled'].includes(env.ws().agents.get(run.runId).state));
  env.ws().agents.recordSession(run.runId, { provider: 'claude', id: kept, model: '', fingerprint: 'f' });
  env.store.threads.add('old-voice-thread');
  env.ws().voiceMemory.saveHelperThread({ threadId: 'old-voice-thread', fingerprint: 'g' });
  const protectedBook = env.books.entry;
  // Lock it and open another book; delete the locked one with its password.
  await env.books.call('book.lock');
  const other = await env.books.call('book.create', { title: 'Other' });
  assert.equal(env.books.entry.id, other.bookId);
  await assert.rejects(env.books.call('book.delete', { bookId: protectedBook.id, password: 'wrong' }), /Wrong password/);
  assert.equal(env.claude.has(kept).length, 8, 'a wrong password deletes nothing');
  const deleted = await env.books.call('book.delete', { bookId: protectedBook.id, password: 'correct horse battery' });
  assert.equal(deleted.fileDeleted, true);
  assert.deepEqual([deleted.sessions.removed, deleted.sessions.failed], [2, []]);
  assert.deepEqual(env.claude.has(kept), []);
  assert.ok(!env.store.threads.has('old-voice-thread'));
  assert.ok((await env.books.call('book.notices')).some((notice) => notice.message.startsWith('Deleted the book "')));
  // The decrypted copy read for it is gone from the runtime folder.
  assert.deepEqual(fs.readdirSync(env.books.library.runtime.dir).filter((name) => name.startsWith('purge-')), []);
});

test('the sessions of a call are listed, read, steered, stopped and deleted by one id, however each started; deleting one removes what it kept with its provider', async (t) => {
  const env = await library(t);
  const ws = env.ws();
  const tool = (name, args = {}) => ws.callAsVoice(name, args);
  // One that a session started (sessions.dispatch): it has ended and kept its conversation.
  const { id } = await tool('sessions.dispatch', { assignment: 'Draft the index page', speakResult: false });
  const run = await until(() => ws.agents.list().find((r) => r.origin === id && ['complete', 'error', 'cancelled'].includes(r.state)));
  const thread = run.providerSession.id;
  assert.ok(env.store.threads.has(thread));
  await until(async () => (await tool('sessions.list')).sessions.find((one) => one.id === id)?.state === 'done');
  // And two a turn of the call started, as the call names them.
  const asked = [];
  ws.attachVoice({
    note: async () => {}, say: async () => {},
    turns: () => [{ id: 'turn-1', runId: null, state: 'passed', given: 'User: Hello', did: 'Nothing in it.' }, { id: 'turn-2', runId: run.runId, state: 'running', given: 'User: Write a page' }],
    steerTurn: (given) => { asked.push(['steer', given]); return given.id === 'turn-2' ? 'turn-3' : false; },
    cancelTurn: (given) => { asked.push(['stop', given]); return given.id === 'turn-2'; },
    deleteTurn: (given) => { asked.push(['delete', given]); return given.id === 'turn-1' ? { stopped: false } : null; },
  });
  t.after(() => ws.attachVoice(null));
  const { sessions: list } = await tool('sessions.list');
  assert.deepEqual(list.map((one) => [one.id, one.started, one.state]), [['turn-1', 'by the call', 'passed'], ['turn-2', 'by the call', 'running'], [id, 'by a session (sessions.dispatch)', 'done']]);
  assert.equal(list[0].did, 'Nothing in it.');
  assert.equal(list[2].given, 'Draft the index page');
  assert.ok(list[2].result);
  // Read by the same id.
  assert.ok((await tool('sessions.read', { id })).entries.length > 0);
  assert.ok((await tool('sessions.read', { id: 'turn-2', limit: 3 })).entries.length <= 3);
  await assert.rejects(tool('sessions.read', { id: 'turn-9' }), /No session turn-9 to read\. Sessions: turn-1, turn-2, voice-tool-/);
  // Steered: one that could not be told while it works goes on under another id.
  const steered = await tool('sessions.steer', { id: 'turn-2', text: 'In Swedish.' });
  assert.deepEqual([steered.steered, steered.id, steered.replaces], [true, 'turn-3', 'turn-2']);
  assert.equal(asked[0][1].text, 'In Swedish.');
  assert.equal(typeof asked[0][1].done, 'string');
  await assert.rejects(tool('sessions.steer', { id: 'turn-1', text: 'x' }), /turn-1 is not at work any more/);
  await assert.rejects(tool('sessions.steer', { id, text: 'x' }), /has ended \(done\)\. Start the change as its follow-up: sessions\.dispatch with continues/);
  // Stopped.
  assert.deepEqual(await tool('sessions.stop', { id: 'turn-2' }), { stopped: ['turn-2'] });
  assert.match((await tool('sessions.stop', { id })).note, /not running any more \(done\)/);
  await assert.rejects(tool('sessions.stop', { id: 'voice-tool-unknown' }), /No session voice-tool-unknown/);
  // What is no longer in front of anyone is searched: a session by what it was given, and
  // what a change took off the page, which is given back whole.
  assert.equal(list[2].atWork, false);
  assert.equal(list[1].atWork, true);
  const past = await tool('sessions.history', { text: 'index page', of: 'sessions' });
  assert.equal(past.sessions[0].id, run.runId);
  assert.match(past.sessions[0].given, /Draft the index page/);
  assert.ok((await tool('sessions.read', { id: run.runId })).entries.length > 0, 'read by the id the history gives');
  const written = await tool('canvas.write', { markdown: '# Owls\n\nOwls hunt at night with silent wings.' });
  await tool('canvas.erase', { blockIds: written.blockIds });
  const lost = await tool('sessions.history', { text: 'silent wings', of: 'changes' });
  assert.equal(lost.sessions, undefined);
  assert.equal(lost.changes[0].summary, 'removed 2 blocks');
  assert.match(lost.changes[0].was, /silent wings/);
  const whole = await tool('sessions.history', { id: lost.changes[0].id });
  assert.equal(whole.was, '# Owls\n\nOwls hunt at night with silent wings.');
  assert.equal(whole.by, 'voice');
  assert.match((await tool('sessions.history', { text: 'no such words anywhere' })).note, /Nothing has all of those words/);
  await assert.rejects(tool('sessions.history', { id: 'change-99999' }), /No change change-99999/);
  // Deleted: off the list, and its conversation removed at the provider, so nothing continues it.
  assert.deepEqual(await tool('sessions.delete', { id: 'turn-1' }), { deleted: 'turn-1', provider: 'It kept nothing of its own with the provider.' });
  await assert.rejects(tool('sessions.delete', { id: 'turn-9' }), /No session turn-9 to delete/);
  assert.deepEqual(await tool('sessions.delete', { id }), { deleted: id, provider: { removed: 1 } });
  assert.equal(env.store.threads.has(thread), false);
  assert.equal(ws.agents.get(run.runId).providerSession, undefined);
  assert.equal((await tool('sessions.list')).sessions.some((one) => one.id === id), false);
  await assert.rejects(tool('sessions.delete', { id }), /No session voice-tool-/);
});

test('a session that cannot be told more while it works is stopped and goes on knowing the change, however long the change: what it is given again stays within what a run accepts', async (t) => {
  const env = await library(t);
  const ws = env.ws();
  const tool = (name, args = {}) => ws.callAsVoice(name, args);
  // A provider that takes nothing while it works.
  ws.agents.steer = () => false;
  const { id } = await tool('sessions.dispatch', { assignment: 'Draft the index page. ' + 'With every chapter. '.repeat(250), speakResult: false });
  const steered = await tool('sessions.steer', { id, text: 'In Swedish. ' + 'å'.repeat(7900) });
  assert.deepEqual([steered.steered, steered.replaces], [true, id]);
  assert.notEqual(steered.id, id);
  const next = await until(() => ws.agents.list().find((r) => r.origin === steered.id && ['complete', 'error', 'cancelled'].includes(r.state)));
  assert.equal(next.state, 'complete', next.error);
  assert.match(next.prompt, /told this: In Swedish\. å+ \[…\]\nGo on with the assignment[\s\S]*as it was given to you:\nDraft the index page\./);
  assert.ok(Buffer.byteLength(next.prompt) <= 12000);
  const { sessions } = await tool('sessions.list');
  const old = sessions.find((one) => one.id === id);
  assert.equal(old.state, 'continued');
  assert.ok(JSON.stringify(old).includes('Goes on as ' + steered.id + '.'), JSON.stringify(old).slice(-300));
});

test('sessions.dispatch follows a listed call turn to the latest run of its task', async (t) => {
  const env = await library(t);
  const ws = env.ws();
  const first = await ws.coordinate('Draft a title', 'voice-call-a-1', undefined, undefined, undefined, 'assistant');
  assert.equal(first.state, 'complete', first.error);
  const turns = [{ id: 'turn-1', runId: first.runId, state: 'ended', given: first.prompt }];
  ws.attachVoice({ turns: () => turns });
  t.after(() => ws.attachVoice(null));
  const [listed] = (await ws.callAsVoice('sessions.list', {})).sessions;
  const follow = (assignment) => ws.callAsVoice('sessions.dispatch', { assignment, continues: listed.id, speakResult: false });
  let previous = first;
  for (const assignment of ['Shorten the title', 'Use sentence case']) {
    const { id } = await follow(assignment);
    const run = await until(() => ws.agents.list().find((one) => one.origin === id && one.state !== 'running'));
    assert.equal(run.state, 'complete', run.error);
    assert.equal(run.continues, previous.runId);
    assert.equal(run.taskId, first.runId);
    previous = run;
  }
  turns[0] = { id: listed.id, state: 'running' };
  await assert.rejects(follow('Too early'), /still working; use sessions.steer/);
  turns.length = 0;
  await assert.rejects(follow('Gone'), /No helper run for turn-1/);
});

test('orchestrated workers fork a live parent at its recorded position and prune finished work', async t => {
  const env = await library(t), ws = env.ws();
  const reports = [];
  ws.attachVoice({ callId: 'call-orchestrated', orchestrator: true, turns: () => [], finished: r => reports.push(r) });
  env.store.hold = true;
  const tool = (name, args) => ws.callAsVoice(name, args);
  const a = await tool('sessions.dispatch', { taskKey: 'inspect', assignment: 'Inspect the receipt' });
  const parent = await until(() => ws.agents.list().find(r => r.origin === a.id && r.providerSession));
  const attachment = [...ws.api.grants.values()].find(grant => grant.runId === parent.runId);
  assert.ok(attachment.descriptors.has('widget.list'));
  for (const hidden of ['trigger.inbox', 'mcp.tools', 'mcp.call']) assert.equal(attachment.descriptors.has(hidden), false, hidden);
  ws.agents.log(parent.runId, 'event', 'Private result from the receipt: 831');
  const fork = await tool('sessions.fork', { taskKey: 'verify', assignment: 'Verify the receipt', from: a.id });
  assert.equal(fork.parentRun, parent.runId);
  assert.equal(ws.agents.get(parent.runId).state, 'running');
  ws.agents.log(parent.runId, 'event', 'Later result: 764');
  const b = await until(() => ws.agents.list().find(r => r.origin === fork.id && r.providerSession));
  const evidence = await ws.agents.broker({ attemptId: b.runId, operation: 'sessions.read', args: { id: a.id, after: 0 } });
  assert.match(JSON.stringify(evidence), /Private result from the receipt: 831/);
  assert.doesNotMatch(JSON.stringify(evidence), /Later result: 764/);
  const nested = await tool('sessions.fork', { taskKey: 'cross-check', assignment: 'Cross-check the receipt', from: fork.id });
  const c = await until(() => ws.agents.list().find(r => r.origin === nested.id && r.providerSession));
  const inherited = await ws.agents.broker({ attemptId: c.runId, operation: 'sessions.read', args: { id: a.id, after: 0 } });
  assert.match(JSON.stringify(inherited), /Private result from the receipt: 831/);
  assert.doesNotMatch(JSON.stringify(inherited), /Later result: 764/);
  const repeat = await tool('sessions.fork', { taskKey: 'verify', assignment: 'Verify the receipt', from: a.id });
  assert.equal(repeat.id, fork.id);
  assert.equal(ws.agents.list().filter(r => r.origin === fork.id).length, 1);
  assert.equal((await tool('sessions.list', {})).sessions.length, 3);
  env.store.hold = false;
  for (const finish of env.store.held.splice(0)) finish();
  await until(() => reports.length === 3);
  assert.equal((await tool('sessions.list', {})).sessions.length, 0);
  assert.equal((await tool('sessions.list', {includeFinished:true})).sessions.length, 3);
  assert.match(JSON.stringify(await tool('sessions.inbox', {})), /Verify the receipt/);
});


test('automatic subscriptions use the creator role and stop at call replacement', async t => {
  const env = await library(t), ws = env.ws();
  env.store.hold = true;
  const notes = [], updates = [];
  const relay = { callId: 'call-sub', orchestrator: true, turns: () => [], note: async v => notes.push(v),
    sessionUpdate: v => updates.push(v), finished() {} };
  ws.attachVoice(relay);
  const base = relay.callId, origin = 'orchestrator-sub';
  ws.callContext.set(origin, { base, coordinator: {end: 1}, record: ['Coordinate'] });
  const deciding = ws.coordinate('Coordinate', origin, undefined, undefined, undefined, 'assistant');
  const manager = await until(() => ws.agents.list().find(r => r.origin === origin));
  const invoke = (operation, args) => ws.agents.broker({ attemptId: manager.runId, operation, args });
  const a = await invoke('sessions.dispatch', { instruction: 'Check the index' });
  const b = await ws.callAsVoice('voice.dispatch', { assignment: 'Check the price' });
  await until(() => notes.some(n => n.includes(b.dispatchId)) && updates.some(u => u.id === a.id));
  assert.ok(notes.some(n => n.includes(b.dispatchId) && n.includes('started')));
  assert.ok(updates.some(u => u.id === a.id && u.type === 'started'));
  assert.ok(notes.every(n => !n.includes(a.id)));
  assert.ok(updates.every(u => u.id === a.id));
  const child = await invoke('sessions.fork', { from: a.id, instruction: 'Review the index' });
  await until(() => updates.some(u => u.id === child.id && u.type === 'started'));
  // A fork works in its parent's scope unless it is given another: its tools are that scope's.
  const scoped = await invoke('sessions.dispatch', { instruction: 'Look the index up', scope: 'research' });
  await until(() => ws.agents.list().some(r => r.origin === scoped.id));
  const branch = await invoke('sessions.fork', { from: scoped.id, instruction: 'Compare what was found' });
  const other = await invoke('sessions.fork', { from: scoped.id, instruction: 'Write it on the page', scope: 'page' });
  await until(() => [branch.id, other.id].every(id => ws.agents.list().some(r => r.origin === id)));
  const grantsOf = id => ws.agents.workerTools.grants(ws.agents.list().find(r => r.origin === id));
  assert.deepEqual([grantsOf(branch.id).includes('result.search'), grantsOf(branch.id).includes('canvas.erase')], [true, false], 'the parent\'s scope: research');
  assert.equal(grantsOf(other.id).includes('canvas.erase'), true, 'its own scope: page');
  // A session of the call has no tool to subscribe with: whoever starts a session is told of it.
  await assert.rejects(invoke('sessions.subscribe', {id: a.id}), /no grant for it/);
  await assert.rejects(ws.callAsVoice('sessions.subscribe', {id: a.id}), /created by your role/);
  const run = ws.agents.list().find(r => r.origin === a.id);
  ws.agents.appendOutput(run, 'subscribed');
  assert.equal(updates.at(-1).text, 'subscribed');
  ws.attachVoice({...relay, callId: 'call-second'});
  ws.agents.appendOutput(run, 'old-call');
  assert.equal(updates.at(-1).text, 'subscribed');
  await assert.rejects(ws.callAsVoice('sessions.subscribe', {id: b.dispatchId}), /created by your role/);
  env.store.hold = false;
  for (const finish of env.store.held.splice(0)) finish();
  await deciding;
});
