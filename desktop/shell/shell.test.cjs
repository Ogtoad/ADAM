const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Commands } = require('../access/commands.cjs');
const { createPermissions, registerShell, MIRROR_ID } = require('./shell.cjs');

class FakeTerminal extends EventEmitter {
  sessions = new Map();
  async start({ sessionId, cwd, command }) {
    if (command.includes('cannot-start')) throw Error('PTY helper failed to start');
    this.sessions.set(sessionId, { cwd, command, output: Buffer.alloc(0), input: '' });
  }
  print(sessionId, text) { const s = this.sessions.get(sessionId); s.output = Buffer.concat([s.output, Buffer.from(text)]); }
  read(sessionId, offset = 0) { const s = this.sessions.get(sessionId); return { data: s.output.subarray(offset).toString('base64'), end: s.output.length, gap: false }; }
  input(sessionId, text) { this.sessions.get(sessionId).input += text; }
  resize() {}
  stop(sessionId) { this.sessions.get(sessionId).stopped = true; this.emit('exit', { sessionId, code: 129, signal: null }); }
  finish(sessionId, code) { this.emit('exit', { sessionId, code, signal: null }); }
}

function setup(t, modes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-shell-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const events = [], panels = [], tracked = [];
  const permissions = createPermissions({ file: path.join(dir, 'permissions.json'), notify: (event) => events.push(event) });
  if (modes) permissions.set(modes);
  const terminal = new FakeTerminal();
  const commands = new Commands();
  const shell = registerShell({
    add: (...args) => commands.add(...args), terminal, permissions, root: '/work', notify: (event) => events.push(event),
    placePanel: async (config, id = 'panel.' + panels.length) => { if (!panels.some((p) => p.id === id)) panels.push({ id, config }); return id; },
    removePanel: (id) => panels.splice(panels.findIndex((p) => p.id === id), 1),
    trackProcess: (entry) => tracked.push(entry),
  });
  const grants = new Set(commands.handlers.keys());
  const as = (principal) => (name, args = {}) => commands.call(name, args, { grants, ...principal });
  return { dir, terminal, shell, panels, tracked, events, permissions,
    voice: as({ id: 'voice', kind: 'voice' }), owner: as({ id: 'local-owner' }),
    worker: (runId) => as({ id: runId, kind: 'worker', runId }) };
}

test('an allowed command runs at once in a shell widget, streams output, takes input and reports its exit', async (t) => {
  const { terminal, panels, tracked, voice } = setup(t, { worker: 'allow' });
  const started = await voice('shell.run', { command: ' npm test ', title: 'Tests' });
  assert.equal(started.state, 'running');
  assert.equal(started.interactive, true);
  assert.equal(started.visible, false);
  assert.deepEqual(panels, [], 'an allowed command runs in the background');
  assert.equal((await voice('shell.show', { processId: started.processId })).visible, true);
  await voice('shell.show', { processId: started.processId });
  assert.equal(panels.length, 1, 'shown once, on request');
  assert.deepEqual(panels[0].config, { processId: started.processId, title: 'Tests', command: 'npm test', startedBy: 'voice', interactive: true });
  assert.equal((await voice('shell.run', { command: 'npm run dev', show: true })).visible, true, 'or from the start when asked');
  assert.equal(terminal.sessions.get(started.processId).cwd, '/work');
  assert.deepEqual(tracked[0], { id: started.processId, label: 'Tests', runState: 'running', cleanup: 'pending' });
  terminal.print(started.processId, 'one\r\n\x1b[32mtwo\x1b[0m\r\nContinue? ');
  const first = await voice('shell.read', { processId: started.processId });
  assert.equal(first.text, 'one\ntwo\nContinue? ', 'agents get plain text');
  assert.deepEqual(await voice('shell.write', { processId: started.processId, text: 'y\n' }), { written: 2 });
  assert.equal(terminal.sessions.get(started.processId).input, 'y\n');
  const waiting = voice('shell.wait', { processId: started.processId, after: first.next, timeoutMs: 5000 });
  terminal.print(started.processId, 'done\r\n');
  terminal.finish(started.processId, 3);
  const ended = await waiting;
  assert.deepEqual([ended.state, ended.exitCode, ended.text, ended.timedOut], ['failed', 3, 'done\n', false]);
  await assert.rejects(voice('shell.write', { processId: started.processId, text: 'x' }), /is failed, not running/);
  assert.equal((await voice('shell.wait', { processId: started.processId })).timedOut, false);
});

test('with ask the command waits for the user in its widget; declining and approving both reach the agent', async (t) => {
  const { terminal, voice, owner } = setup(t);
  const asked = await voice('shell.run', { command: 'rm -rf build' });
  assert.equal(asked.state, 'awaiting-approval');
  assert.equal(asked.visible, true, 'it needs the user, so its widget is there');
  assert.match(asked.note, /approve/);
  assert.equal(terminal.sessions.size, 0, 'nothing runs before approval');
  assert.equal((await voice('shell.wait', { processId: asked.processId, timeoutMs: 100 })).timedOut, true);
  const declined = await owner('shell.decide', { processId: asked.processId, approved: false });
  assert.equal(declined.state, 'declined');
  assert.match((await voice('shell.read', { processId: asked.processId })).reason, /declined/);
  await assert.rejects(owner('shell.decide', { processId: asked.processId, approved: true }), /not waiting for approval/);

  const second = await voice('shell.run', { command: 'ls' });
  assert.equal((await owner('shell.decide', { processId: second.processId, approved: true })).state, 'running');
  assert.equal(terminal.sessions.get(second.processId).command, 'ls');
  assert.equal((await voice('shell.stop', { processId: second.processId })).processId, second.processId);
  assert.equal((await voice('shell.read', { processId: second.processId })).state, 'stopped');
  const broken = await voice('shell.run', { command: 'cannot-start' });
  assert.match((await owner('shell.decide', { processId: broken.processId, approved: true })).reason, /could not be started: PTY helper failed/);
});

test('permission off refuses by name, a new book asks before a session runs a command, one set to allow runs them without approval, and a worker only reaches its own processes', async (t) => {
  const { voice, worker, permissions, panels } = setup(t, { worker: 'off' });
  await assert.rejects(voice('shell.run', { command: 'ls' }), /No permission for shell\.run: local commands are turned off for the voice assistant/);
  assert.equal(panels.length, 0);
  await assert.rejects(worker('run-0')('shell.run', { command: 'ls' }), /turned off for dispatched helpers/);
  permissions.set({ worker: 'allow' });
  assert.throws(() => permissions.set({ worker: 'sometimes' }), /worker must be one of: allow, ask, off/);
  const mine = await worker('run-1')('shell.run', { command: 'make' });
  assert.notEqual(mine.state, 'awaiting-approval', 'no approval is asked');
  assert.equal(mine.startedBy, 'worker');
  await assert.rejects(worker('run-2')('shell.read', { processId: mine.processId }), /No permission for process .* belongs to another agent/);
  assert.deepEqual(await worker('run-2')('shell.list'), []);
  assert.equal((await worker('run-1')('shell.list')).length, 1);
  await assert.rejects(voice('shell.read', { processId: 'shell.nope' }), /Unknown process shell\.nope/);
  // The widget of a process from an earlier session asks quietly; an agent asking is still told.
  const { owner } = setup(t);
  assert.deepEqual(await owner('shell.view', { processId: 'shell.old' }), { processId: 'shell.old', state: 'gone', reason: 'This process ended with an earlier session' });
  assert.deepEqual(await owner('shell.resize', { processId: 'shell.old', cols: 80, rows: 24 }), {});
  assert.deepEqual(createPermissions({ file: path.join(os.tmpdir(), 'missing-permissions.json') }).read().commands, { worker: 'ask' });
});

test('the voice helper\'s own commands are mirrored into one read-only widget', async (t) => {
  const { shell, panels, voice, owner } = setup(t);
  await shell.observe({ phase: 'start', id: 'c1', command: 'git status' });
  await shell.observe({ phase: 'output', id: 'c1', text: 'On branch ' });
  await shell.observe({ phase: 'end', id: 'c1', exitCode: 0, status: 'completed', output: 'On branch main\n' });
  await shell.observe({ phase: 'start', id: 'c2', command: 'false' });
  assert.equal((await owner('shell.view', { processId: MIRROR_ID })).state, 'running');
  await shell.observe({ phase: 'end', id: 'c2', exitCode: 1, status: 'failed' });
  assert.equal(panels.length, 0, 'mirrored in the background');
  assert.equal((await owner('shell.show', { processId: MIRROR_ID })).visible, true);
  assert.equal(panels.length, 1);
  assert.equal(panels[0].config.interactive, false);
  const view = await owner('shell.view', { processId: MIRROR_ID });
  assert.equal(view.text, '$ git status\nOn branch main\n[exit 0]\n\n$ false\n[exit 1]\n');
  assert.deepEqual([view.state, view.exitCode], ['failed', 1]);
  await assert.rejects(voice('shell.write', { processId: MIRROR_ID, text: 'x' }), /not interactive/);
});

// The process law with real terminals, checked against /proc: a run's processes end with the run,
// the voice's with the call, a process the user kept with the book.
test('a run\'s and a call\'s shell processes die with them, grandchildren included, unless the user kept one', { skip: require('../runtime/processes.cjs').platform !== 'posix' && 'checks POSIX processes (sh, /proc, signals); runtime/windows.test.mjs has the Windows equivalents' }, async (t) => {
  const { TerminalSessions } = await import('../runtime/terminal.mjs');
  const processes = require('../runtime/processes.cjs');
  const terminal = new TerminalSessions({ shell: '/bin/sh' });
  t.after(() => terminal.close());
  const commands = new Commands();
  const live = new Set(['run-1', 'run-2']);
  let call = true;
  const permissions = createPermissions({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'adam-shell-')), 'p.json') });
  permissions.set({ worker: 'allow' });
  const shell = registerShell({ add: (...args) => commands.add(...args), terminal, permissions, root: os.tmpdir(), placePanel: async () => 'panel.x',
    runLive: (runId) => live.has(runId), voiceActive: () => call });
  const grants = new Set(commands.handlers.keys());
  const tree = 'sleep 330 & echo BG=$!; (setsid sh -c \'echo ESC=$$; exec sleep 331\' &); echo SH=$$; wait';
  // A worker may only ask, so its commands are approved by the user here, as in its widget.
  const start = async (principal) => {
    const started = await commands.call('shell.run', { command: tree }, { grants, ...principal });
    if (started.state === 'awaiting-approval') await commands.call('shell.decide', { processId: started.processId, approved: true }, { id: 'local-owner', grants });
    let pids;
    for (let n = 0; n < 200 && !(pids && pids.SH && pids.ESC && pids.BG); n++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      pids = Object.fromEntries([...Buffer.from(terminal.read(started.processId).data, 'base64').toString().matchAll(/([A-Z]+)=(\d+)/g)].map(([, k, v]) => [k, Number(v)]));
    }
    return { ...started, pids: [terminal.sessions.get(started.processId).pid, ...Object.values(pids)] };
  };
  const gone = async (pids) => { for (let n = 0; n < 120 && pids.some(processes.alive); n++) await new Promise((resolve) => setTimeout(resolve, 25)); return !pids.some(processes.alive); };
  const ofRun = await start({ id: 'run-1', kind: 'worker', runId: 'run-1' });
  const keptOne = await start({ id: 'run-2', kind: 'worker', runId: 'run-2' });
  const ofCall = await start({ id: 'voice', kind: 'voice' });
  assert.deepEqual([ofRun.endsWith, keptOne.endsWith, ofCall.endsWith], ['run', 'run', 'call']);
  assert.ok([...ofRun.pids, ...keptOne.pids, ...ofCall.pids].every(processes.alive));
  assert.equal((await commands.call('shell.keep', { processId: keptOne.processId }, { id: 'local-owner', grants })).endsWith, 'book');
  live.clear();
  await shell.release({ runId: 'run-1' }, 'run ended');
  await shell.release({ runId: 'run-2' }, 'run ended');
  assert.ok(await gone(ofRun.pids), 'the run\'s tree is gone');
  assert.ok(keptOne.pids.every(processes.alive), 'the kept one runs on');
  call = false;
  await shell.release({ call: true }, 'call ended');
  assert.ok(await gone(ofCall.pids), 'the call\'s tree is gone');
  // A run that has already ended owns nothing new: what it starts belongs to the book.
  const late = await commands.call('shell.run', { command: 'true' }, { grants, id: 'run-1', kind: 'worker', runId: 'run-1' });
  assert.equal(late.endsWith, 'book');
  // The book closing ends the rest.
  await terminal.close();
  assert.ok(await gone(keptOne.pids), 'the kept one ends with the book');
});

test('there is one command setting, Ask by default, which a voice model with tools follows too; a stored voice mode is ignored and gone with the next save', async (t) => {
  const { voice, permissions } = setup(t);
  assert.deepEqual(permissions.read(), { commands: { worker: 'ask' }, options: { worker: ['allow', 'ask', 'off'] } });
  assert.equal((await voice('shell.run', { command: 'ls' })).state, 'awaiting-approval');
  permissions.set({ worker: 'allow' });
  assert.equal((await voice('shell.run', { command: 'ls' })).state, 'running');
  assert.throws(() => permissions.set({ voice: 'allow' }), /there is one setting, worker/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-shell-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'permissions.json');
  fs.writeFileSync(file, JSON.stringify({ commands: { voice: 'allow', worker: 'off' } }));
  const old = createPermissions({ file });
  assert.deepEqual(old.read().commands, { worker: 'off' });
  assert.equal(old.mode(), 'off');
  old.set({ worker: 'ask' });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).commands, { worker: 'ask' });
});
