// Helper runs on a subscription route in the real workspace: a voice follow-up continues the
// Codex thread of the task it follows, unrelated work starts a thread of its own, and a book with
// a password keeps no thread for later.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { Library } = require('../../books/library.cjs');
const { Runtime } = require('../../books/book-session.cjs');
const { BooksHost } = require('../../books/books-host.cjs');
const { createWorkspace } = require('../../app/workspace.cjs');

class Terminal extends EventEmitter { sessions = new Map(); close() {} }

// One Codex app-server stand-in: threads it was told to persist can be resumed.
class FakeCodex extends EventEmitter {
  closed = false; requests = []; persisted = new Set(); n = 0;
  async initialize() {}
  async request(method, params) {
    this.requests.push({ method, params });
    if (method === 'account/read') return { account: { type: 'chatgpt' } };
    if (method === 'model/list') return { data: [{ id: 'alternate', supportedReasoningEfforts: ['low', 'high'] }] };
    if (method === 'thread/start') { const id = 'thread-' + ++this.n; if (!params.ephemeral) this.persisted.add(id); return { thread: { id } }; }
    if (method === 'thread/resume') { if (!this.persisted.has(params.threadId)) throw Error('no rollout'); return { thread: { id: params.threadId } }; }
    if (method === 'turn/start') {
      const turnId = 'turn-' + ++this.n;
      setTimeout(() => {
        this.emit('notice', 'thread/tokenUsage/updated', { threadId: params.threadId, turnId, tokenUsage: { last: { inputTokens: 2000, cachedInputTokens: this.persisted.has(params.threadId) ? 1500 : 0, outputTokens: 3 }, total: {} } });
        this.emit('notice', 'turn/completed', { threadId: params.threadId, turn: { id: turnId, status: 'completed', items: [{ type: 'agentMessage', text: 'Done.' }] } });
      }, 5);
      return { turn: { id: turnId } };
    }
    return {};
  }
  close() { this.closed = true; }
}

async function until(read) {
  for (let i = 0; i < 300; i += 1) { const value = read(); if (value) return value; await delay(10); }
  assert.fail('not observed');
}

test('voice follow-ups continue their task\'s Codex thread; new work and protected books do not keep one', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-helper-sessions-'));
  const root = path.join(dir, 'project');
  fs.mkdirSync(root);
  const runtime = new Runtime(path.join(dir, 'run'));
  fs.mkdirSync(runtime.dir, { recursive: true });
  const library = new Library({ dir: path.join(dir, 'state', 'libraries', 'key'), runtime, kdf: { N: 2 ** 10, r: 8, p: 1 } });
  const codex = new FakeCodex();
  const made = [];
  let books;
  const sessionPurge = require('../providers/provider-sessions.cjs').createSessionPurge({ codexClient: () => codex, claudeHome: path.join(dir, 'claude-config') });
  books = new BooksHost({ library, kdf: { N: 2 ** 10, r: 8, p: 1 }, sessionPurge, openWorkspace: async ({ db, session, entry }) => {
    const workspace = await createWorkspace({ book: { db, entry }, runtimeDir: session.runtimeDir, books, settings: { root }, browser: null,
      send: () => {}, terminal: new Terminal(), codexClient: () => codex });
    workspace.describeVoice({ tools: {} });
    made.push(Object.assign(workspace, { bookDb: db }));
    return workspace;
  } });
  t.after(() => books.close());
  await books.start();
  const ws = () => made.at(-1);
  const dispatch = async (args) => {
    const { dispatchId } = await ws().callAsVoice('voice.dispatch', { speakResult: false, ...args });
    const run = await until(() => ws().agents.list().find((r) => r.origin === dispatchId && ['complete', 'error', 'cancelled'].includes(r.state)));
    return { dispatchId, run };
  };
  const threadCalls = () => codex.requests.filter((r) => r.method === 'thread/start' || r.method === 'thread/resume');

  const first = await dispatch({ assignment: 'Draft the index page' });
  assert.equal(first.run.state, 'complete', first.run.error);
  assert.equal(first.run.providerSession.id, 'thread-1');
  assert.equal(threadCalls().at(-1).params.ephemeral, false);

  const next = await dispatch({ assignment: 'Now add a summary to it', continues: first.dispatchId });
  assert.equal(next.run.continues, first.run.runId);
  assert.deepEqual([threadCalls().at(-1).method, threadCalls().at(-1).params.threadId], ['thread/resume', 'thread-1']);
  assert.equal(next.run.providerSession.resumed, true);
  // Continuing the first dispatch again follows the task to its latest run.
  const third = await dispatch({ assignment: 'And fix the title', continues: first.dispatchId });
  assert.equal(third.run.continues, next.run.runId);

  ws().agents.log(first.run.runId, 'event', 'Tool result lookup PRIVATE-512');
  const other = await dispatch({ assignment: 'Something unrelated' });
  assert.equal(threadCalls().at(-1).method, 'thread/start');
  assert.doesNotMatch(JSON.stringify(codex.requests.filter(r => r.method === 'turn/start').at(-1).params.input), /PRIVATE-512/);
  assert.equal(other.run.providerSession.id, 'thread-' + (codex.n - 1));
  await assert.rejects(ws().callAsVoice('voice.dispatch', { assignment: 'x', continues: 'voice-tool-unknown' }), /No helper run of dispatch voice-tool-unknown/);

  // The measurements are kept with the book: counts only.
  const samples = ws().bookDb.prepare("SELECT body FROM documents WHERE name='cache-metrics'").get();
  const kept = JSON.parse(samples.body).samples;
  assert.deepEqual(kept.map((s) => [s.route, s.kind]), [['codex', 'fresh'], ['codex', 'continuation'], ['codex', 'continuation'], ['codex', 'fresh']]);
  assert.doesNotMatch(samples.body, /index page|summary/);

  // With a password the book keeps nothing with Codex: the follow-up runs on an ephemeral thread.
  // Setting it deletes the threads the book kept, through the app-server, and forgets their ids.
  const protectedNow = await books.call('book.setPassword', { password: 'correct horse battery' });
  const deleted = codex.requests.filter((r) => r.method === 'thread/delete').map((r) => r.params.threadId);
  assert.deepEqual(deleted.sort(), ['thread-1', other.run.providerSession.id].sort());
  assert.deepEqual([protectedNow.sessions.removed, protectedNow.sessions.failed], [2, []]);
  assert.ok(ws().agents.list().every((run) => !run.providerSession), 'no run names a provider session any more');
  ws().agents.log(other.run.runId, 'event', 'Tool result lookup PRIVATE-972');
  const locked = await dispatch({ assignment: 'One more step', continues: other.dispatchId });
  const recovered = JSON.stringify(codex.requests.filter(r => r.method === 'turn/start').at(-1).params.input);
  assert.match(recovered, /PRIVATE-972/);
  assert.doesNotMatch(recovered, /PRIVATE-512/);
  assert.equal(locked.run.state, 'complete', locked.run.error);
  assert.equal(threadCalls().at(-1).method, 'thread/start');
  assert.equal(threadCalls().at(-1).params.ephemeral, true);
  assert.equal(locked.run.providerSession, undefined, 'the follow-up starts afresh and keeps nothing');
  const start = args => ws().callAsVoice('sessions.dispatch', { instruction: 'Test selection', speakResult: false, ...args });
  const selected = await start({ model: 'alternate', effort: 'high' });
  const done = await until(() => ws().agents.list().find(r => r.origin === selected.id && r.state === 'complete'));
  assert.deepEqual(done.selection, { provider: 'codex', model: 'alternate', effort: 'high' });
  assert.equal(threadCalls().at(-1).params.model, 'alternate');
  assert.equal(codex.requests.filter(r => r.method === 'turn/start').at(-1).params.effort, 'high');
  const more = await start({ continues: selected.id });
  await until(() => ws().agents.list().find(r => r.origin === more.id && r.state === 'complete'));
  assert.equal(codex.requests.filter(r => r.method === 'turn/start').at(-1).params.effort, 'high');
  // A session started in a scope has the tools of that kind of task only, and is told how to write on the page.
  await assert.rejects(start({ scope: 'everything' }), /Invalid sessions.dispatch.scope/);
  const scoped = await start({ scope: 'system' });
  const scopedRun = await until(() => ws().agents.list().find(r => r.origin === scoped.id && r.state === 'complete'));
  const granted = ws().agents.workerTools.grants(scopedRun);
  assert.ok(granted.includes('shell.run') && !granted.includes('canvas.write') && !granted.includes('widget.create'), granted.join());
  // Several sessions start in one call; one that cannot start does not stop the others.
  const several = await ws().callAsVoice('sessions.dispatch', { speakResult: false, tasks: [{ instruction: 'First of two', scope: 'page' }, { instruction: '' }, { instruction: 'Second of two', scope: 'system' }] });
  assert.deepEqual(several.started.map((one) => (one.error ? 'error' : one.state)), ['running', 'error', 'running']);
  assert.match(several.started[1].error, /Assignment is empty/);
  await until(() => several.started.filter((one) => one.id).every((one) => ws().agents.list().find(r => r.origin === one.id && r.state === 'complete')));
  const before = ws().agents.list().length;
  await assert.rejects(start({ model: 'alternate', effort: 'max' }), /Unsupported effort/);
  assert.equal(ws().agents.list().length, before);

});
