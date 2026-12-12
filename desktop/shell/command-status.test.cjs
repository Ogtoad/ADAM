// What becomes of a command an agent started reaches that agent: the regression cases of the
// incident where the user approved a shell command and neither the voice call nor the dispatched
// helper learned of it (the helper finished "waiting for approval"; the voice kept saying so).
// Real terminals throughout; the model providers are fakes.
const nodeTest = require('node:test');
// The commands here are sh text (printf, sleep, exit codes) on a real POSIX terminal. What they
// check, how an agent learns what became of its command, is the same code on every system; the
// Windows terminal and process layer has its own tests (runtime/windows.test.mjs).
const posix = require('../runtime/processes.cjs').platform === 'posix';
const SH = '/bin/sh';
const test = posix ? nodeTest : (name, ...rest) => nodeTest(name, { skip: 'runs sh commands on a POSIX terminal; runtime/windows.test.mjs has the Windows equivalents' }, rest.at(-1));
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const { EventEmitter } = require('node:events');
const { Commands } = require('../access/commands.cjs');
const { createPermissions, registerShell } = require('./shell.cjs');
const { createCommandNotes } = require('./command-notes.cjs');

const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-command-status-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return dir; };
const until = async (check, ms = 5000) => { const end = Date.now() + ms; while (!(await check())) { if (Date.now() > end) throw Error('timed out waiting'); await new Promise((r) => setTimeout(r, 10)); } };
const parse = (note) => JSON.parse(note.slice('ADAM_COMMAND '.length));

// The shell as the workspace wires it, with the voice call's notes, on a real terminal.
async function voiceSetup(t, { timeoutMs, dispatchOf } = {}) {
  const { TerminalSessions } = await import('../runtime/terminal.mjs');
  const terminal = new TerminalSessions({ shell: SH });
  t.after(() => terminal.close());
  const commands = new Commands(timeoutMs ? { timeoutMs } : {});
  const permissions = createPermissions({ file: path.join(temp(t), 'permissions.json') });
  // These tests are about commands that wait for the user's approval, for helpers too.
  permissions.set({ worker: 'ask' });
  const call = { active: true, notes: [] };
  const voice = { active: () => call.active, note: async (text) => { if (!call.active) return false; call.notes.push(text); return true; } };
  const events = [];
  let notes;
  const shell = registerShell({ add: (...args) => commands.add(...args), terminal, permissions, root: os.tmpdir(), placePanel: async () => 'panel.shell',
    notify: (event) => events.push(event), voiceActive: () => call.active, runLive: () => true, onStatus: (change) => notes.observe(change) });
  notes = createCommandNotes({ voice, status: (id) => shell.status(id), settleMs: 60, ...(dispatchOf ? { dispatchOf } : {}),
    toolName: (op) => ({ 'shell.wait': 'wait_process', 'shell.read': 'read_process' })[op] ?? op });
  const grants = new Set(commands.handlers.keys());
  const as = (principal) => (name, args = {}) => commands.call(name, args, { grants, ...principal });
  return { terminal, shell, notes, call, events, permissions, voice: as({ id: 'voice', kind: 'voice' }), user: as({ id: 'local-owner' }),
    worker: (runId) => as({ id: runId, kind: 'worker', runId }) };
}
const approvalsAsked = (events, processId) => events.filter((e) => e.type === 'shell.changed' && e.payload.processId === processId && e.payload.state === 'awaiting-approval').length;

test('voice: approving a command during the call reaches the call as one note with the outcome, also when it exits at once', async (t) => {
  const { voice, user, call, events, terminal } = await voiceSetup(t);
  // The incident's command: the assistant checks the checkout and waits for the user's approval.
  const started = await voice('shell.run', { command: "printf 'On branch main\\nnothing to commit\\n'" });
  assert.equal(started.state, 'awaiting-approval');
  assert.deepEqual(call.notes, [], 'starting it tells the call nothing new');
  // The user approves in the widget; the command finishes immediately. The assistant asks nothing.
  await user('shell.decide', { processId: started.processId, approved: true });
  // A real process is started here: when it ends within the settle window the approval and the
  // exit are one note; on a loaded machine it may end later, and then the exit is a second note.
  await until(() => call.notes.length && parse(call.notes.at(-1)).state === 'exited');
  await new Promise((r) => setTimeout(r, 150));
  assert(call.notes.length <= 2, 'at most the approval and the exit: ' + call.notes.length + ' notes');
  if (call.notes.length === 2) assert.deepEqual([parse(call.notes[0]).state, parse(call.notes[0]).decision], ['running', 'approved']);
  const note = parse(call.notes.at(-1));
  assert.equal(note.processId, started.processId);
  assert.equal(note.command, "printf 'On branch main\\nnothing to commit\\n'");
  assert.deepEqual([note.state, note.decision, note.exitCode], ['exited', 'approved', 0]);
  assert.match(note.output, /On branch main\nnothing to commit/);
  assert.match(note.note, /approved/);
  assert.match(note.note, /do not run it again or ask for approval again/);
  assert.equal(approvalsAsked(events, started.processId), 1, 'no second approval is requested');
  assert.equal(terminal.sessions.size, 1, 'it ran once');
  // Reading it now gives the same final answer, and no further note follows.
  const read = await voice('shell.read', { processId: started.processId });
  assert.deepEqual([read.state, read.exitCode, read.decision], ['exited', 0, 'approved']);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(call.notes.length, 1);
});

test('voice: a command that runs a while gets a note when approved and another when it ends', async (t) => {
  const { voice, user, call } = await voiceSetup(t);
  const started = await voice('shell.run', { command: 'sleep 0.5; echo built; exit 3' });
  await user('shell.decide', { processId: started.processId, approved: true });
  await until(() => call.notes.length === 1);
  const running = parse(call.notes[0]);
  assert.deepEqual([running.processId, running.state, running.decision], [started.processId, 'running', 'approved']);
  assert.match(running.note, /wait_process with this processId/, 'it names the assistant\'s own tool');
  await until(() => call.notes.length === 2);
  const ended = parse(call.notes[1]);
  assert.deepEqual([ended.state, ended.exitCode, ended.decision], ['failed', 3, 'approved']);
  assert.match(ended.output, /built/);
});

test('voice: declining reaches the call; a state the assistant already read is not repeated', async (t) => {
  const { voice, user, call, terminal } = await voiceSetup(t);
  const declined = await voice('shell.run', { command: 'rm -rf build' });
  await user('shell.decide', { processId: declined.processId, approved: false });
  await until(() => call.notes.length === 1);
  const note = parse(call.notes[0]);
  assert.deepEqual([note.processId, note.state, note.decision], [declined.processId, 'declined', 'declined']);
  assert.match(note.note, /declined/);
  assert.equal(note.output, undefined);
  assert.equal(terminal.sessions.size, 0, 'nothing ran');
  // The assistant is waiting on the next one itself: the wait answers, and no note repeats it.
  const waited = await voice('shell.run', { command: 'echo fine' });
  const waiting = voice('shell.wait', { processId: waited.processId, timeoutMs: 5000 });
  await user('shell.decide', { processId: waited.processId, approved: true });
  const result = await waiting;
  assert.deepEqual([result.state, result.exitCode, result.text.trim(), result.timedOut], ['exited', 0, 'fine', false]);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(call.notes.length, 1, 'the wait already told it');
});

test('voice: a change while no call is active reaches the next call once, marked late', async (t) => {
  const { voice, user, call, notes } = await voiceSetup(t);
  const started = await voice('shell.run', { command: 'echo later' });
  call.active = false;
  await user('shell.decide', { processId: started.processId, approved: true });
  await until(() => notes.pending() === 1 && call.notes.length === 0);
  // The command has run to its end while no call is there to hear of it.
  await until(async () => (await user('shell.list', {})).find((item) => item.processId === started.processId)?.state === 'exited');
  await new Promise((r) => setTimeout(r, 100));
  call.active = true;
  // Delivered by this flush, or by the one the command's own exit started a moment before it.
  await notes.flush();
  await until(() => call.notes.length === 1);
  const note = parse(call.notes[0]);
  assert.deepEqual([note.state, note.exitCode, note.late], ['exited', 0, true]);
  assert.equal(await notes.flush(), 0, 'not twice');
});

// A helper the voice dispatched (run-d, of dispatch voice-tool-1): what becomes of a command of its
// that waits for the user reaches the call too, tied to the dispatch and to the command.
function dispatched() {
  const state = { value: 'running' };
  return { state, dispatchOf: (process) => process.owner === 'run-d'
    ? { dispatchId: 'voice-tool-1', assignment: 'Check the repository and report what changed since yesterday, file by file, with the authors of each change', runId: 'run-d', state: state.value } : null };
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

test('dispatched helper: its command waiting, approved and ending reach the call, tied to the dispatch and the command', async (t) => {
  const d = dispatched();
  const { worker, user, call } = await voiceSetup(t, { dispatchOf: d.dispatchOf });
  const helper = worker('run-d');
  const started = await helper('shell.run', { command: 'sleep 0.4; echo changed files: 2' });
  assert.equal(started.state, 'awaiting-approval');
  await until(() => call.notes.length === 1);
  const waiting = parse(call.notes[0]);
  assert.deepEqual([waiting.processId, waiting.command, waiting.state, waiting.startedBy, waiting.dispatchId, waiting.runId],
    [started.processId, 'sleep 0.4; echo changed files: 2', 'awaiting-approval', 'helper', 'voice-tool-1', 'run-d']);
  assert.match(waiting.assignment, /^Check the repository and report what changed/);
  assert.ok(waiting.assignment.length <= 121, 'the start of the assignment');
  assert.equal(waiting.output, undefined);
  assert.match(waiting.note, /waiting for the user to approve or decline it in its shell widget/);
  assert.match(waiting.note, /never say that you approved it/);
  assert.match(waiting.note, /Do not run the command yourself or dispatch the assignment again/);
  // The helper reading its own command is not the assistant knowing it.
  await helper('shell.read', { processId: started.processId });
  await user('shell.decide', { processId: started.processId, approved: true });
  await until(() => call.notes.length === 3);
  const [running, ended] = call.notes.slice(1).map(parse);
  assert.deepEqual([running.processId, running.state, running.decision, running.dispatchId], [started.processId, 'running', 'approved', 'voice-tool-1']);
  assert.match(running.note, /The user approved the helper's command in its shell widget/);
  assert.deepEqual([ended.state, ended.exitCode, ended.decision, ended.startedBy], ['exited', 0, 'approved', 'helper']);
  assert.match(ended.output, /changed files: 2/);
  assert.match(ended.note, /its result reaches you as usual/);
  await delay(150);
  assert.equal(call.notes.length, 3, 'nothing twice');
});

test('dispatched helper: an approval and an immediate exit are one note where they fall together; a command run without asking is the helper\'s own', async (t) => {
  const d = dispatched();
  const { worker, user, call, permissions } = await voiceSetup(t, { dispatchOf: d.dispatchOf });
  const helper = worker('run-d');
  const started = await helper('shell.run', { command: "printf 'clean\\n'" });
  await until(() => call.notes.length === 1);
  await user('shell.decide', { processId: started.processId, approved: true });
  await until(() => parse(call.notes.at(-1)).state === 'exited');
  await delay(150);
  // A real process: on a loaded machine it may end after the settle window, then it is two notes.
  assert.ok(call.notes.length <= 3);
  assert.deepEqual([parse(call.notes.at(-1)).decision, parse(call.notes.at(-1)).exitCode], ['approved', 0]);
  const before = call.notes.length;
  permissions.set({ worker: 'allow' });
  const free = await helper('shell.run', { command: 'echo no approval needed' });
  await until(async () => (await helper('shell.read', { processId: free.processId })).state === 'exited');
  await delay(150);
  assert.equal(call.notes.length, before, 'a command that never waited for the user is reported by the helper\'s result, not a note');
  // A command of a helper that no dispatch of the voice belongs to is not the call's either.
  permissions.set({ worker: 'ask' });
  await worker('run-other')('shell.run', { command: 'echo elsewhere' });
  await delay(150);
  assert.equal(call.notes.length, before);
});

test('dispatched helper: declining reaches the call; what the assistant saw itself is not repeated', async (t) => {
  const d = dispatched();
  const { worker, user, voice, call, terminal } = await voiceSetup(t, { dispatchOf: d.dispatchOf });
  const helper = worker('run-d');
  const started = await helper('shell.run', { command: 'rm -rf node_modules' });
  await until(() => call.notes.length === 1);
  await user('shell.decide', { processId: started.processId, approved: false });
  await until(() => call.notes.length === 2);
  const declined = parse(call.notes[1]);
  assert.deepEqual([declined.processId, declined.state, declined.decision, declined.dispatchId], [started.processId, 'declined', 'declined', 'voice-tool-1']);
  assert.equal(declined.output, undefined);
  assert.match(declined.note, /The user declined the helper's command in its shell widget; it did not run/);
  assert.equal(terminal.sessions.size, 0, 'nothing ran');
  // The assistant reads the next one itself while it waits: the waiting note is not sent.
  const second = await helper('shell.run', { command: 'echo second' });
  const read = await voice('shell.read', { processId: second.processId });
  assert.equal(read.state, 'awaiting-approval');
  await delay(150);
  assert.equal(call.notes.length, 2, 'it read that state itself');
  await user('shell.decide', { processId: second.processId, approved: true });
  await until(() => call.notes.length > 2 && parse(call.notes.at(-1)).state === 'exited');
  assert.ok(call.notes.slice(2).every((note) => parse(note).processId === second.processId && parse(note).state !== 'awaiting-approval'));
});

test('dispatched helper: once the dispatch is cancelled its command notes stop, a held one included', async (t) => {
  const d = dispatched();
  const { worker, user, call } = await voiceSetup(t, { dispatchOf: d.dispatchOf });
  const helper = worker('run-d');
  const started = await helper('shell.run', { command: 'echo never' });
  await until(() => call.notes.length === 1);
  d.state.value = 'cancelled';
  // The run ending withdraws its command (shell.release); the call hears nothing more of it.
  await user('shell.stop', { processId: started.processId });
  await delay(150);
  assert.equal(call.notes.length, 1);
  // A change still held when the dispatch is cancelled is dropped too.
  d.state.value = 'running';
  const held = await helper('shell.run', { command: 'echo held' });
  d.state.value = 'cancelled';
  await delay(150);
  assert.equal(call.notes.length, 1);
  assert.ok(!call.notes.some((note) => note.includes(held.processId)));
});

test('dispatched helper: with no call active the newest state reaches the next call while the dispatch runs, and not after it ended', async (t) => {
  const d = dispatched();
  const { worker, user, call, notes } = await voiceSetup(t, { dispatchOf: d.dispatchOf });
  const helper = worker('run-d');
  call.active = false;
  const started = await helper('shell.run', { command: 'echo later' });
  await delay(120);
  await user('shell.decide', { processId: started.processId, approved: true });
  await until(async () => (await user('shell.read', { processId: started.processId })).state === 'exited');
  await delay(150);
  assert.equal(notes.pending(), 1, 'kept once, newest per command');
  call.active = true;
  assert.equal(await notes.flush(), 1);
  const late = parse(call.notes[0]);
  assert.deepEqual([late.processId, late.state, late.decision, late.exitCode, late.late, late.dispatchId], [started.processId, 'exited', 'approved', 0, true, 'voice-tool-1']);
  assert.equal(await notes.flush(), 0, 'not twice');
  // Kept while no call was on, but the dispatch has ended since: its result says the rest.
  call.active = false;
  await helper('shell.run', { command: 'echo after' });
  await delay(150);
  d.state.value = 'done';
  call.active = true;
  assert.equal(await notes.flush(), 0);
  assert.equal(call.notes.length, 1);
});

test('a status wait that times out names the process and how to recover; the command is not rerun', async (t) => {
  const { worker, user, terminal } = await voiceSetup(t, { timeoutMs: 150 });
  const helper = worker('run-timeout');
  const started = await helper('shell.run', { command: "printf 'recovered\\n'" });
  assert.equal(started.state, 'awaiting-approval');
  assert.match(started.note, /shell\.wait with this processId/);
  // The wait outlives the call's own time limit (here 150 ms): the caller gets an error, not silence.
  const error = await helper('shell.wait', { processId: started.processId, timeoutMs: 5000 }).then(() => null, (e) => e);
  assert.ok(error, 'the wait answered with an error');
  assert.match(error.message, /did not finish within 0\.15 s/);
  assert.match(error.message, /operation op-[0-9a-f]+/);
  assert.ok(error.message.includes('The process ' + started.processId + ' is not affected'));
  assert.ok(error.message.includes('call shell.read with processId ' + started.processId));
  assert.match(error.message, /Do not run the command again/);
  // Approval and exit both happen before the helper looks again; its read has the outcome.
  await user('shell.decide', { processId: started.processId, approved: true });
  await until(async () => (await helper('shell.read', { processId: started.processId })).state === 'exited');
  const read = await helper('shell.read', { processId: started.processId });
  assert.deepEqual([read.exitCode, read.text.trim(), read.decision], [0, 'recovered', 'approved']);
  assert.equal(terminal.sessions.size, 1, 'it ran once, from the approval');
});

// A dispatched helper on a fake Codex that reaches Adam the real way: through its run's MCP
// attachment and the stdio bridge (mcp-client.cjs), so every call goes through the run's broker.
class HelperCodex extends EventEmitter {
  constructor(script, turns) { super(); this.script = script; this.turns = turns; this.closed = false; }
  async initialize() {}
  async request(method, params) {
    if (method === 'thread/start') { this.config = params.config; return { thread: { id: 'thread-' + this.turns.length } }; }
    if (method === 'turn/start') {
      const prompt = params.input[0].text;
      this.turns.push({ prompt, config: this.config });
      setImmediate(() => this.turn(params.threadId, prompt).catch((error) => this.emit('notice', 'turn/completed', { threadId: params.threadId, turn: { status: 'failed', error: { message: error.message } } })));
      return { turn: { id: 'turn', status: 'inProgress', items: [] } };
    }
    return {};
  }
  async turn(threadId, prompt) {
    const server = this.config.mcp_servers.adam;
    const bridge = childProcess.spawn(server.command, server.args, { env: { ...process.env, ...server.env }, stdio: ['pipe', 'pipe', 'inherit'] });
    this.bridge = bridge;
    let buffer = '', next = 1;
    const waiting = new Map();
    bridge.stdout.on('data', (chunk) => {
      buffer += chunk;
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        const message = JSON.parse(buffer.slice(0, at)); buffer = buffer.slice(at + 1);
        waiting.get(message.id)?.(message); waiting.delete(message.id);
      }
    });
    const rpc = (method, params) => new Promise((resolve) => { const id = next++; waiting.set(id, resolve); bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake-codex', version: '0' } });
    const call = async (name, args) => {
      const answer = await rpc('tools/call', { name: name.replace(/\./g, '_'), arguments: args });
      const text = answer.result?.content?.[0]?.text ?? '';
      if (answer.result?.isError || answer.error) return { error: text || answer.error?.message };
      return JSON.parse(text);
    };
    try {
      const reply = await this.script({ call, prompt, turn: this.turns.length });
      this.emit('notice', 'turn/completed', { threadId, turn: { status: 'completed', items: [{ type: 'agentMessage', text: reply }] } });
    } finally { bridge.stdin.end(); }
  }
  async close() { this.closed = true; this.bridge?.kill(); }
}

async function helperWorkspace(t, script) {
  const { TerminalSessions } = await import('../runtime/terminal.mjs');
  const { createWorkspace } = require('../app/workspace.cjs');
  const bookFile = require('../books/librorum-file.cjs');
  const dir = temp(t);
  const root = path.join(dir, 'project');
  const runtimeDir = path.join(dir, 'run');
  fs.mkdirSync(root);
  fs.mkdirSync(runtimeDir);
  const db = bookFile.openBook(path.join(dir, 'book.librorum'), { create: true, title: 'Test' });
  const terminal = new TerminalSessions({ shell: SH });
  const events = [];
  const turns = [];
  const codexes = [];
  const workspace = await createWorkspace({ book: { db, entry: () => ({ id: 'book', title: 'Test' }) }, runtimeDir, settings: { root }, browser: null,
    send: (event) => events.push(event), terminal, codexClient: () => { const codex = new HelperCodex(script, turns); codexes.push(codex); return codex; } });
  t.after(async () => { await workspace.close(); try { db.close(); } catch {} });
  // These tests are about a helper's command waiting for the user's approval.
  await workspace.call('permissions.set', { commands: { worker: 'ask' } });
  const finished = (runId) => until(() => ['complete', 'error', 'cancelled'].includes(workspace.agents.get(runId)?.state), 20000).then(() => workspace.agents.get(runId));
  const approve = (processId, approved = true) => workspace.call('shell.decide', { processId, approved });
  return { workspace, events, turns, terminal, finished, approve, waitingFor: () => events.filter((e) => e.type === 'shell.changed' && e.payload.state === 'awaiting-approval').map((e) => e.payload.processId) };
}

test('helper: a batch is several tool calls as one, each run and recorded by itself, and one that carries the final answer ends the run with no further step', async (t) => {
  const seen = [];
  const env = await helperWorkspace(t, async ({ call }) => {
    seen.push(await call('batch', { calls: [{ tool: 'canvas.write', arguments: { markdown: '# Batch\n\nOne.' } }, { tool: 'read', arguments: { outline: true, layout: true } },
      { tool: 'nope.tool', arguments: {} }, { tool: 'batch', arguments: { calls: [] } }], done: 'Too early.' }));
    seen.push(await call('batch', { stopOnError: true, calls: [{ tool: 'canvas.erase', arguments: { blockIds: ['gone'] } }, { tool: 'canvas.write', arguments: { markdown: 'Never.' } }] }));
    // The names a provider's client shows the tools under are taken as well.
    seen.push(await call('batch', { calls: [{ tool: 'mcp__adam__canvas_write', arguments: { markdown: 'By its client name.' } }, { tool: 'canvas_write', arguments: { markdown: 'By its alias.' } }] }));
    seen.push(await call('batch', { calls: [{ tool: 'canvas.write', arguments: { markdown: 'Two.' } }], done: 'Wrote both.' }));
    // The provider would go on: the run does not wait for it.
    await new Promise(() => {});
  });
  await env.workspace.call('template.default', { name: 'Blank' });
  const run = await env.workspace.agents.dispatch({ prompt: 'Write two things.' });
  const done = await env.finished(run.runId);
  assert.equal(done.state, 'complete', done.error);
  assert.equal(done.output, 'Wrote both.');
  const [first, second] = seen;
  assert.deepEqual(seen[2].results.map((one) => [one.tool, one.result.outcome]), [['canvas.write', 'done'], ['canvas.write', 'done']]);
  // What was refused is in the run's log under the name as it was asked for.
  assert.ok(env.workspace.agents.logs(run.runId).entries.some((line) => /Tool call refused nope\.tool/.test(line.text)), 'the refusal is logged');
  assert.match(first.results[2].because, /No tool of yours has this name[\s\S]*canvas\.write/);
  assert.deepEqual(first.results.map((one) => [one.tool, one.outcome ?? one.result.outcome]), [['canvas.write', 'done'], ['read', 'done'], ['nope.tool', 'failed'], ['batch', 'failed']]);
  assert.equal(first.outcome, 'done_with_changes', 'a batch done in part says so');
  assert.equal(first.results[0].result.blockIds.length, 2);
  assert.ok(Array.isArray(first.results[1].result.outline) && Array.isArray(first.results[1].result.layout.pages));
  // A call failed, so the answer written before it ran does not end the run.
  assert.match(first.notEnded, /A call failed/);
  assert.deepEqual(second.results.map((one) => [one.outcome, one.because.slice(0, 22)]), [['failed', 'Unknown block gone. Us'], ['failed', 'Not run: an earlier ca']]);
  assert.equal(second.outcome, 'failed');
  // Each call of a batch is a tool call of the run by itself.
  assert.deepEqual(done.tools.map((tool) => tool.toolName).filter((name) => name !== 'workspace.recent'), ['canvas.write', 'read', 'canvas.erase', 'canvas.write', 'canvas.write', 'canvas.write']);
  const text = (await env.workspace.call('page.read', {})).nodes.flatMap((node) => node.blocks ?? []).map((block) => block.text).join('|');
  assert.match(text, /Batch\|One\.\|By its client name\.\|By its alias\.\|Two\./);
  assert.doesNotMatch(text, /Never/);
  // One read reaches the rest of what the book keeps as well: a search of it, its sources, and what was there before.
  const wide = await env.workspace.call('read', { find: { text: 'Batch' }, sources: true, outline: true, selection: true });
  assert.ok(wide.found && Array.isArray(wide.sources) && Array.isArray(wide.outline) && 'selection' in wide, Object.keys(wide).join());
  assert.match(JSON.stringify(wide.found), /Batch/);
});

test('helper: approved while the helper is active, the command exits at once, and the helper reads the outcome and completes', async (t) => {
  let approvedAndExited;
  const gate = new Promise((resolve) => { approvedAndExited = resolve; });
  const seen = [];
  const env = await helperWorkspace(t, async ({ call }) => {
    const started = await call('shell.run', { command: "printf 'HEAD 1a2b3c on main\\nclean\\n'", title: 'Inspect checkout' });
    seen.push(started.state);
    seen.push((await call('shell.read', { processId: started.processId })).state);
    // The user approves and the command finishes between this check and the next.
    await gate;
    const after = await call('shell.read', { processId: started.processId });
    seen.push(after.state);
    return 'Checkout read: exit ' + after.exitCode + '. ' + after.text.trim();
  });
  const run = await env.workspace.agents.dispatch({ prompt: 'Inspect the checkout and report it.' });
  await until(() => env.waitingFor().length === 1);
  const [processId] = env.waitingFor();
  await env.approve(processId);
  await until(() => env.workspace.call('shell.list', {}).then((list) => list.find((p) => p.processId === processId)?.state === 'exited'));
  approvedAndExited();
  const ended = await env.finished(run.runId);
  assert.deepEqual(seen, ['awaiting-approval', 'awaiting-approval', 'exited']);
  assert.equal(ended.state, 'complete');
  assert.match(ended.output, /Checkout read: exit 0\. HEAD 1a2b3c on main\nclean/);
  assert.equal(env.turns.length, 1, 'it finished in its own turn; no follow-up was needed');
  assert.deepEqual(ended.tools.map((tool) => tool.toolName), ['workspace.recent', 'shell.run', 'shell.read', 'shell.read']);
  assert.ok(ended.tools.every((tool) => tool.status === 'completed'), 'every call was answered');
  assert.equal(env.waitingFor().length, 1, 'approval was asked once');
  // Codex waits longer for an Adam tool call than Adam takes to answer one (its own limit is
  // 60 s by default, less than a long shell.wait and the way to it): no call is left unanswered.
  assert.ok(env.turns[0].config.mcp_servers.adam.tool_timeout_sec * 1000 > new Commands().timeoutMs);
  assert.ok(require('./shell.cjs').LIMITS.waitMs < 60000, 'one wait answers inside a common 60 s client limit');
});

test('helper: a wait started before approval returns once the user approves and the command ends', async (t) => {
  const env = await helperWorkspace(t, async ({ call }) => {
    const started = await call('shell.run', { command: 'echo waited' });
    const waited = await call('shell.wait', { processId: started.processId, timeoutMs: 20000 });
    return 'state ' + waited.state + ' exit ' + waited.exitCode + ': ' + waited.text.trim();
  });
  const run = await env.workspace.agents.dispatch({ prompt: 'Run it.' });
  await until(() => env.waitingFor().length === 1);
  await new Promise((r) => setTimeout(r, 200));
  await env.approve(env.waitingFor()[0]);
  const ended = await env.finished(run.runId);
  assert.equal(ended.state, 'complete');
  assert.match(ended.output, /state exited exit 0: waited/);
});

test('helper: one that finishes while its command waits for approval is not complete until it has the outcome', async (t) => {
  // The incident: the provider launched the command, saw awaiting-approval, and answered at once.
  const env = await helperWorkspace(t, async ({ call, prompt, turn }) => {
    if (turn === 1) {
      const started = await call('shell.run', { command: "printf 'repo ok\\n'" });
      return 'The command ' + started.processId + ' is waiting for approval.';
    }
    const outcome = JSON.parse(prompt.match(/Adam, since then: (\[.*\])\n/)[1])[0];
    return 'Continued: the checkout says "' + outcome.output.trim() + '" (exit ' + outcome.exitCode + ').';
  });
  const run = await env.workspace.agents.dispatch({ prompt: 'Inspect the repository.' });
  await until(() => env.turns.length === 1 && env.workspace.agents.logs(run.runId).entries.some((e) => /Waiting for the user's decision/.test(e.text)));
  assert.equal(env.workspace.agents.get(run.runId).state, 'running', 'the run waits for the user');
  const [processId] = env.waitingFor();
  await env.approve(processId);
  const ended = await env.finished(run.runId);
  assert.equal(ended.state, 'complete');
  assert.equal(env.turns.length, 2, 'the provider was given the outcome once');
  assert.match(env.turns[1].prompt, /This is the final outcome of the command you started; do not run it again/);
  assert.ok(ended.output.includes('[Adam: command ' + processId + " (printf 'repo ok\\n') was approved and finished with exit code 0."));
  assert.match(ended.output, /Continued: the checkout says "repo ok" \(exit 0\)\./);
  assert.equal(env.waitingFor().length, 1, 'approval was asked once');
});

test('helper: one whose deadline comes while its command still waits says so, and the command is withdrawn', async (t) => {
  const env = await helperWorkspace(t, async ({ call }) => {
    const started = await call('shell.run', { command: 'echo never' });
    return 'Waiting for ' + started.processId;
  });
  const run = await env.workspace.agents.dispatch({ prompt: 'Run it.', deadline: Date.now() + 1500 });
  const ended = await env.finished(run.runId);
  const [processId] = env.waitingFor();
  assert.equal(ended.state, 'error');
  assert.equal(ended.errorType, 'deadline');
  assert.ok(ended.error.includes('still waiting for the user to approve command ' + processId + ' (echo never)'), ended.error);
  assert.match(ended.error, /withdrawn with the run and did not run/);
  await until(() => env.workspace.call('shell.list', {}).then((list) => list.find((p) => p.processId === processId)?.state === 'declined'));
});

// The same through the real workspace: the voice dispatches the work, the helper (a fake Codex that
// reaches Adam through its run's MCP attachment) runs a command that waits for the user.
async function voiceDispatch(t, script) {
  const env = await helperWorkspace(t, script);
  const notes = [];
  env.workspace.attachVoice({ say: async (text) => { notes.push('SAID ' + text); }, note: async (text) => { notes.push(text); } });
  t.after(() => env.workspace.attachVoice(null));
  const commandNotes = (processId) => notes.filter((note) => note.startsWith('ADAM_COMMAND ')).map(parse).filter((note) => !processId || note.processId === processId);
  return { ...env, notes, commandNotes };
}

test('voice dispatch: the call hears that the helper\'s command waits, what the user decided and how it ended; the dispatch shows what it waits for', async (t) => {
  const env = await voiceDispatch(t, async ({ call }) => {
    const started = await call('shell.run', { command: "printf 'on branch main\\n'" });
    const waited = await call('shell.wait', { processId: started.processId, timeoutMs: 20000 });
    return 'The checkout is ' + waited.text.trim() + ' (exit ' + waited.exitCode + ').';
  });
  const { dispatchId } = await env.workspace.callAsVoice('voice.dispatch', { assignment: 'Check which branch the checkout is on', speakResult: false });
  await until(() => env.commandNotes().length === 1, 15000);
  const [waiting] = env.commandNotes();
  assert.deepEqual([waiting.state, waiting.startedBy, waiting.dispatchId, waiting.assignment, waiting.command],
    ['awaiting-approval', 'helper', dispatchId, 'Check which branch the checkout is on', "printf 'on branch main\\n'"]);
  const run = env.workspace.agents.get(waiting.runId);
  assert.equal(run.origin, dispatchId);
  // Asked what the work is waiting for, the assistant can read it without a note.
  const [entry] = (await env.workspace.callAsVoice('voice.dispatches', {})).filter((item) => item.id === dispatchId);
  assert.match(entry.waiting, /for the user to approve the command printf 'on branch main\\n' \(shell\.[0-9a-f-]+\) in its shell widget; only the user can approve it/);
  assert.deepEqual(entry.sessions[0].awaitingApproval, [{ processId: waiting.processId, command: "printf 'on branch main\\n'" }]);
  assert.match(entry.sessions[0].activity, /^waiting for the user to approve its command shell\.[0-9a-f-]+ \(printf 'on branch main\\n'\) in its shell widget$/);
  const tree = await env.workspace.callAsVoice('agent.sessions', { origin: dispatchId });
  assert.deepEqual(tree.groups[0].sessions[0].awaitingApproval, [{ processId: waiting.processId, command: "printf 'on branch main\\n'" }]);
  await env.approve(waiting.processId);
  const ended = await env.finished(waiting.runId);
  assert.equal(ended.state, 'complete', ended.error);
  await until(() => env.notes.some((note) => note.startsWith('ADAM_RESULT ') && note.includes(dispatchId)), 10000);
  await until(() => env.commandNotes(waiting.processId).some((note) => note.state === 'exited'));
  const states = env.commandNotes(waiting.processId).map((note) => note.state);
  assert.equal(states[0], 'awaiting-approval');
  assert.ok(['exited', 'running,exited'].includes(states.slice(1).join(',')), states.join(','));
  const exited = env.commandNotes(waiting.processId).at(-1);
  assert.deepEqual([exited.decision, exited.exitCode, exited.dispatchId], ['approved', 0, dispatchId]);
  assert.match(exited.output, /on branch main/);
  assert.equal(env.waitingFor().length, 1, 'approval was asked once');
  assert.match(JSON.parse(env.notes.find((note) => note.startsWith('ADAM_RESULT ')).slice('ADAM_RESULT '.length)).output, /The checkout is on branch main \(exit 0\)\./);
});

test('voice dispatch: cancelled while its helper\'s command waits, the call hears no more of that command', async (t) => {
  const env = await voiceDispatch(t, async ({ call }) => {
    const started = await call('shell.run', { command: 'echo never' });
    await call('shell.wait', { processId: started.processId, timeoutMs: 20000 });
    return 'Done.';
  });
  const { dispatchId } = await env.workspace.callAsVoice('voice.dispatch', { assignment: 'Run the slow thing', speakResult: false });
  await until(() => env.commandNotes().length === 1, 15000);
  const [waiting] = env.commandNotes();
  // Cancelled as the assistant does it: by its own tool, for that dispatch.
  await assert.rejects(env.workspace.callAsVoice('voice.cancel', { dispatchId: 'voice-tool-unknown' }), /No dispatch voice-tool-unknown/);
  assert.deepEqual(await env.workspace.callAsVoice('voice.cancel', { dispatchId }), { cancelled: [dispatchId] });
  const ended = await env.finished(waiting.runId);
  assert.equal(ended.state, 'cancelled');
  await until(() => env.workspace.call('shell.list', {}).then((list) => list.find((p) => p.processId === waiting.processId)?.state === 'declined'));
  await until(() => env.notes.some((note) => note.startsWith('ADAM_RESULT ') && note.includes(dispatchId)), 10000);
  // Nothing is left to cancel: said, not an error.
  assert.deepEqual(await env.workspace.callAsVoice('voice.cancel', {}), { cancelled: [], note: 'Nothing dispatched was running.' });
  assert.match((await env.workspace.callAsVoice('voice.cancel', { dispatchId })).note, /not running any more \(cancelled\)/);
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual(env.commandNotes().map((note) => note.state), ['awaiting-approval'], 'the withdrawal is not a note; the cancelled result says it');
  assert.match(env.notes.find((note) => note.startsWith('ADAM_RESULT ')), /Cancelled by the user/);
});
