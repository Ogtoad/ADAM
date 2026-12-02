// The process law, checked against the operating system: after each way an owner can end, the
// process ids are gone from /proc (zombies count as gone only once collected by someone).
const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const path = require('node:path');
const { once } = require('node:events');
const processes = require('./processes.cjs');
const cancel = require('./cancel.cjs');
const { Commands } = require('./commands.cjs');
// These check the operating system itself: on Windows, runtime/windows.test.mjs checks the same law there.
const posixOnly = { skip: processes.platform !== 'posix' && 'checks POSIX processes (sh, /proc, signals); runtime/windows.test.mjs has the Windows equivalents' };

const exited = (child) => child.exitCode !== null || child.signalCode !== null ? Promise.resolve([child.exitCode, child.signalCode]) : once(child, 'exit');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function gone(pids, ms = 3000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (!pids.some(processes.alive)) return true;
    await sleep(25);
  }
  assert.deepEqual(pids.filter(processes.alive), [], 'still running after ' + ms + ' ms');
}
// Read "NAME=pid" lines a process prints until every name has one.
async function pidsFrom(stream, names, ms = 5000) {
  const found = {};
  let text = '';
  const until = Date.now() + ms;
  stream.setEncoding?.('utf8');
  stream.on('data', (chunk) => { text += chunk; });
  while (Date.now() < until) {
    for (const [, name, pid] of text.matchAll(/([A-Z]+)=(\d+)/g)) found[name] = Number(pid);
    if (names.every((name) => found[name])) return found;
    await sleep(20);
  }
  assert.fail('No pids for ' + names.join(', ') + ' in: ' + text);
}
// A tree with every kind of descendant: a background job, nohup, a double fork into a new session.
const TREE = 'sleep 300 & echo BG=$!; nohup sleep 301 >/dev/null 2>&1 & echo NOHUP=$!; ' +
  '(setsid sh -c \'echo ESC=$$; exec sleep 302\' &); echo SH=$$; wait';
const NAMES = ['BG', 'NOHUP', 'ESC', 'SH'];

test('the guard runs here; a tree ends with its owner, grandchildren, nohup and setsid double forks included', posixOnly, async () => {
  assert.equal(processes.guardAvailable(), true, 'python3 runs the guard');
  const owner = new processes.Owner('test');
  const child = processes.launch('sh', ['-c', TREE], { stdio: ['ignore', 'pipe', 'inherit'], owner });
  const pids = Object.values(await pidsFrom(child.stdout, NAMES));
  assert.ok(pids.every(processes.alive));
  await owner.end();
  await gone([child.pid, ...pids]);
  // Adopted after its owner ended: killed at once.
  const late = processes.launch('sleep', ['303'], { stdio: 'ignore', owner });
  await gone([late.pid]);
});

test('a command that exits takes what it left in the background with it', posixOnly, async () => {
  const child = processes.launch('sh', ['-c', 'sleep 304 & echo BG=$!; (setsid sleep 305 & echo ESC=$!)'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const pids = await pidsFrom(child.stdout, ['BG', 'ESC']);
  const [code] = await exited(child);
  assert.equal(code, 0, 'the command\'s own exit code comes through');
  await gone(Object.values(pids));
});

test('a cancelled or timed-out command kills its process tree; one that returns leaves no process it did not hand over', posixOnly, async () => {
  cancel.install();
  const commands = new Commands({ timeoutMs: 300 });
  const principal = { id: 'agent', grants: new Set(['slow', 'quick', 'kept']) };
  const started = {};
  // A raw child_process spawn, as any handler might do: the scope still owns its tree.
  commands.add('slow', {}, [], async () => {
    const child = childProcess.spawn('sh', ['-c', 'sleep 306 & echo BG=$!; wait'], { stdio: ['ignore', 'pipe', 'ignore'] });
    started.slow = { child: child.pid, ...(await pidsFrom(child.stdout, ['BG'])) };
    await sleep(10_000);
  });
  commands.add('quick', {}, [], async () => {
    const child = childProcess.spawn('sh', ['-c', 'sleep 307 & echo BG=$!; wait'], { stdio: ['ignore', 'pipe', 'ignore'] });
    started.quick = { child: child.pid, ...(await pidsFrom(child.stdout, ['BG'])) };
    return 'returned';
  });
  const owner = new processes.Owner('book');
  commands.add('kept', {}, [], () => { started.kept = processes.launch('sleep', ['308'], { stdio: 'ignore', owner }).pid; return 'handed over'; });
  await assert.rejects(commands.call('slow', {}, principal), /did not finish within 0.3 s/);
  await gone(Object.values(started.slow));
  assert.equal(await commands.call('quick', {}, principal), 'returned');
  await gone(Object.values(started.quick));
  assert.equal(await commands.call('kept', {}, principal), 'handed over');
  await sleep(200);
  assert.ok(processes.alive(started.kept), 'a process handed to a longer owner outlives the call');
  await owner.end();
  await gone([started.kept]);
});

test('Adam killed with SIGKILL: the kernel ends every guarded tree within a couple of seconds', posixOnly, async (t) => {
  const script = `
    const processes = require(${JSON.stringify(path.join(__dirname, 'processes.cjs'))});
    const child = processes.launch('sh', ['-c', ${JSON.stringify(TREE)}], { stdio: ['ignore', 'inherit', 'inherit'], scope: true });
    console.log('GUARD=' + child.pid);
    setInterval(() => {}, 1000);`;
  // No systemd scope: the guard alone (the kernel's PR_SET_PDEATHSIG and its parent check) does it.
  const host = childProcess.spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ADAM_PROCESS_SCOPE: '0' } });
  t.after(() => host.kill('SIGKILL'));
  const pids = await pidsFrom(host.stdout, ['GUARD', ...NAMES]);
  assert.ok(Object.values(pids).every(processes.alive));
  host.kill('SIGKILL');
  await exited(host);
  await gone(Object.values(pids), 2500);
});

test('a process that kills its own guard is still ended through its systemd scope, where there is one', { skip: (processes.platform !== 'posix' && 'checks POSIX processes (sh, /proc, signals); runtime/windows.test.mjs has the Windows equivalents') || (!processes.scopeAvailable() && 'no systemd user manager') }, async () => {
  const child = processes.launch('sh', ['-c', '(setsid sleep 309 & echo ESC=$!); echo SH=$$; sleep 0.3; kill -9 $PPID; sleep 310'], { stdio: ['ignore', 'pipe', 'inherit'], scope: true });
  assert.ok(child.unit, 'the tree has a scope');
  const { ESC, SH } = await pidsFrom(child.stdout, ['ESC', 'SH']);
  await exited(child);
  await gone([ESC, SH]);
});

// The guard as it runs on macOS: no subreaper, no parent-death signal, the process table from ps
// (runtime/posix/adam-posix.c, runtime/guard.py). ADAM_GUARD_PORTABLE=1 makes it so on Linux, so
// the same checks run on both. The guard is the native helper where it is built, else guard.py.
const GUARD_ARGV = processes.HELPER ? [processes.HELPER, 'guard'] : ['python3', '-I', processes.GUARD];
const portableGuard = (script, { parent = process.pid } = {}) => childProcess.spawn(GUARD_ARGV[0], [...GUARD_ARGV.slice(1), 'sh', '-c', script],
  { stdio: ['ignore', 'pipe', 'inherit'], detached: true, env: { ...process.env, ADAM_GUARD_PORTABLE: '1', ADAM_GUARD_PARENT: String(parent) } });

test('without a subreaper: a stopped guard ends its group, a nohup and a background job included', posixOnly, async (t) => {
  const guard = portableGuard('sleep 320 & echo BG=$!; nohup sleep 321 >/dev/null 2>&1 & echo NOHUP=$!; (sleep 322 & echo ORPHAN=$!); echo SH=$$; wait');
  t.after(() => { try { process.kill(-guard.pid, 'SIGKILL'); } catch {} });
  const pids = Object.values(await pidsFrom(guard.stdout, ['BG', 'NOHUP', 'ORPHAN', 'SH']));
  assert.ok(pids.every(processes.alive));
  guard.kill('SIGTERM');
  await exited(guard);
  await gone(pids);
});

test('without a subreaper: a command that exits takes its orphans, one in a group of its own that the guard saw included', posixOnly, async (t) => {
  // set -m gives the job a process group of its own, as an interactive shell does; when the shell
  // exits the job is nobody's child, and is found by the group the guard saw it in.
  const guard = portableGuard('set -m; sleep 323 & echo JOB=$!; set +m; (sleep 324 & echo ORPHAN=$!); sleep 1.5; exit 7');
  const pids = await pidsFrom(guard.stdout, ['JOB', 'ORPHAN']);
  t.after(() => { for (const pid of Object.values(pids)) try { process.kill(pid, 'SIGKILL'); } catch {} });
  const [code] = await exited(guard);
  assert.equal(code, 7, 'the command\'s own exit code comes through');
  await gone(Object.values(pids));
});

test('without a parent-death signal: the guard notices that its parent is gone and ends its tree', posixOnly, async (t) => {
  const script = `
    const child = require('node:child_process').spawn(${JSON.stringify(GUARD_ARGV[0])}, [...${JSON.stringify(GUARD_ARGV.slice(1))}, 'sh', '-c', 'sleep 325 & echo BG=$!; echo SH=$$; wait'],
      { stdio: ['ignore', 'inherit', 'inherit'], detached: true, env: { ...process.env, ADAM_GUARD_PORTABLE: '1', ADAM_GUARD_PARENT: String(process.pid) } });
    console.log('GUARD=' + child.pid);
    setInterval(() => {}, 1000);`;
  const host = childProcess.spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => host.kill('SIGKILL'));
  const pids = await pidsFrom(host.stdout, ['GUARD', 'BG', 'SH']);
  host.kill('SIGKILL');
  await exited(host);
  await gone(Object.values(pids), 2500);
});

test('a guard that does not lead its process group leaves that group alone', posixOnly, async (t) => {
  // Not detached: the guard is in this test's own group, which must never be taken for its tree.
  const bystander = childProcess.spawn('sleep', ['326'], { stdio: 'ignore' });
  t.after(() => bystander.kill('SIGKILL'));
  const guard = childProcess.spawn(GUARD_ARGV[0], [...GUARD_ARGV.slice(1), 'sh', '-c', 'sleep 327 & echo BG=$!; wait'],
    { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ADAM_GUARD_PORTABLE: '1', ADAM_GUARD_PARENT: String(process.pid) } });
  const { BG } = await pidsFrom(guard.stdout, ['BG']);
  await sleep(400); // a look at the table has happened
  guard.kill('SIGTERM');
  await exited(guard);
  await gone([BG]);
  assert.ok(processes.alive(bystander.pid), 'a process beside the guard in its parent\'s group is untouched');
});

// Everything above ran with the native helper. The Python guard and terminal are the fallback
// where the helper is not built, so the same checks are run once more with them.
test('the same law holds with the Python guard and terminal, the fallback where the helper is not built',
  { skip: (processes.platform !== 'posix' && 'POSIX only') || (!processes.HELPER && 'the helper is not built: the checks above already ran with Python') || (process.env.ADAM_POSIX_HELPER === '0' && 'this is that run') }, async () => {
    const run = childProcess.spawn(process.execPath, ['--test', __filename, path.join(__dirname, '..', 'runtime', 'runtime.test.mjs')],
      { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ADAM_POSIX_HELPER: '0', NODE_TEST_CONTEXT: undefined } });
    let output = '';
    run.stdout.on('data', (chunk) => { output += chunk; });
    run.stderr.on('data', (chunk) => { output += chunk; });
    const [code] = await once(run, 'close');
    assert.equal(code, 0, output);
    // It ran them, and with Python: none failed, and this test was the one skipped there.
    assert.match(output, /^ℹ pass 1[0-9]$/m, output);
    assert.match(output, /^ℹ fail 0$/m, output);
  });
