// The process law on Windows, checked against the operating system: the same owners and endings as
// host/processes.test.cjs and runtime.test.mjs check on Linux. Each tree is made of Node processes
// (Windows has no sh or sleep): a plain child, a DETACHED_PROCESS child, and an orphan whose own
// parent has already exited (out of reach of taskkill /T, which follows parent ids). Runs only on
// Windows, with runtime/win/adam-win.exe built (node desktop/runtime/win/build.cjs).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const processes = require('../host/processes.cjs');
const windows = processes.platform === 'windows';
const skip = !windows ? 'Windows only: checks Job Objects, ConPTY and console control events (on Linux, runtime.test.mjs and host/processes.test.cjs check the same law)'
  : !processes.guardAvailable() ? 'runtime/win/adam-win.exe is not built: run node desktop/runtime/win/build.cjs first' : false;
const options = { skip, timeout: 60000 };

const dir = windows ? fs.mkdtempSync(path.join(os.tmpdir(), 'adam-win-test-')) : os.tmpdir();
const TREE = path.join(dir, 'tree.cjs');
const HOLD = path.join(dir, 'hold.cjs');
if (windows) {
  fs.writeFileSync(HOLD, "process.on('SIGBREAK', () => { if (process.argv[2]) require('fs').writeFileSync(process.argv[2], 'stopped'); process.exit(0); });\nsetInterval(() => {}, 1000);\n");
  fs.writeFileSync(TREE, `const { spawn } = require('child_process');
const hold = [${JSON.stringify(HOLD)}];
const bg = spawn(process.execPath, hold, { stdio: 'ignore' });
const detached = spawn(process.execPath, hold, { stdio: 'ignore', detached: true });
detached.unref();
const mid = spawn(process.execPath, ['-e', 'const c = require("child_process").spawn(process.execPath, ' + JSON.stringify(hold) + ', { stdio: "ignore", detached: true }); c.unref(); console.log("ORPHAN=" + c.pid); setTimeout(() => process.exit(0), 100)'], { stdio: ['ignore', 'pipe', 'ignore'] });
mid.stdout.on('data', (data) => process.stdout.write(data));
console.log('BG=' + bg.pid + ' DETACHED=' + detached.pid + ' ME=' + process.pid);
if (process.argv[2] === 'exit') mid.on('exit', () => setTimeout(() => process.exit(5), 300));
else setInterval(() => {}, 1000);
`);
}
const NAMES = ['BG', 'DETACHED', 'ORPHAN', 'ME'];
// By name: in a terminal's output a name can follow straight on an escape sequence's last letter.
const pidsIn = (text, names = NAMES) => Object.fromEntries([...text.matchAll(new RegExp('(' + names.join('|') + ')=(\\d+)', 'g'))].map(([, name, pid]) => [name, Number(pid)]));
async function pidsFrom(read, names = NAMES, ms = 15000) {
  for (const until = Date.now() + ms; Date.now() < until; await delay(30)) {
    const found = pidsIn(read(), names);
    if (names.every((name) => found[name])) return found;
  }
  assert.fail('No pids for ' + names.join(', ') + ' in: ' + read());
}
const collect = (stream) => { let text = ''; stream.setEncoding('utf8'); stream.on('data', (chunk) => { text += chunk; }); return () => text; };
async function gone(pids, ms = 5000) {
  for (const until = Date.now() + ms; Date.now() < until; await delay(25)) if (!pids.some(processes.alive)) return;
  assert.deepEqual(pids.filter(processes.alive), [], 'still running after ' + ms + ' ms');
}
const exited = (child) => child.exitCode !== null || child.signalCode !== null ? Promise.resolve([child.exitCode, child.signalCode]) : once(child, 'exit');

test('Windows: a tree ends with its owner, detached children and orphans included; one adopted after the end is killed at once', options, async () => {
  const owner = new processes.Owner('test');
  const child = processes.launch(process.execPath, [TREE], { stdio: ['ignore', 'pipe', 'inherit'], owner });
  assert.equal(child.guarded, true);
  const pids = Object.values(await pidsFrom(collect(child.stdout)));
  assert.ok(pids.every(processes.alive));
  await owner.end();
  await gone([child.pid, ...pids]);
  const late = processes.launch(process.execPath, [HOLD], { stdio: 'ignore', owner });
  await gone([late.pid]);
});

test('Windows: a command that exits takes what it left running with it, and its exit code comes through', options, async () => {
  const child = processes.launch(process.execPath, [TREE, 'exit'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const pids = await pidsFrom(collect(child.stdout));
  const [code] = await exited(child);
  assert.equal(code, 5);
  await gone(Object.values(pids));
});

test('Windows: stopping asks first (CTRL_BREAK reaches the command), then the job ends the rest', options, async () => {
  const marker = path.join(dir, 'stopped-' + Date.now());
  const owner = new processes.Owner('test');
  const child = processes.launch(process.execPath, [HOLD, marker], { stdio: 'ignore', owner });
  await delay(1500);   // Node installs its SIGBREAK handler
  await owner.end();
  await gone([child.pid]);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'stopped', 'the command was given the chance to finish');
});

test('Windows: a cancelled or timed-out command kills its tree; a raw child_process spawn in a handler is ended with taskkill', options, async () => {
  const cancel = require('../host/cancel.cjs');
  const { Commands } = require('../host/commands.cjs');
  cancel.install();
  const commands = new Commands({ timeoutMs: 1500 });
  const principal = { id: 'agent', grants: new Set(['slow', 'raw']) };
  const started = {};
  commands.add('slow', {}, [], async () => {
    const child = processes.launch(process.execPath, [TREE], { stdio: ['ignore', 'pipe', 'ignore'] });
    started.slow = [child.pid, ...Object.values(await pidsFrom(collect(child.stdout)))];
    await delay(20000);
  });
  commands.add('raw', {}, [], async () => {
    // Through the module object, as a handler's code would: the import above was bound before cancel.install().
    const child = require('node:child_process').spawn(process.execPath, ['-e', `require('child_process').spawn(process.execPath, [${JSON.stringify(HOLD)}], { stdio: 'ignore' }); setInterval(() => {}, 1000)`], { stdio: 'ignore' });
    started.raw = child.pid;
    await delay(20000);
  });
  await assert.rejects(commands.call('slow', {}, principal), /did not finish within 1.5 s/);
  await gone(started.slow);
  await assert.rejects(commands.call('raw', {}, principal), /did not finish within 1.5 s/);
  await gone([started.raw]);
});

test('Windows: Adam killed (TerminateProcess) leaves nothing running: each helper ends its job when its parent ends', options, async (t) => {
  const script = `
    const processes = require(${JSON.stringify(require.resolve('../host/processes.cjs'))});
    const child = processes.launch(process.execPath, [${JSON.stringify(TREE)}], { stdio: ['ignore', 'inherit', 'inherit'] });
    console.log('GUARD=' + child.pid);
    setInterval(() => {}, 1000);`;
  const host = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => host.kill());
  const pids = await pidsFrom(collect(host.stdout), ['GUARD', ...NAMES]);
  host.kill();
  await exited(host);
  await gone(Object.values(pids), 3000);
});

test('Windows: a process that kills its own guard takes its tree down with it (the job closes with the helper)', options, async () => {
  const child = processes.launch(process.execPath, [TREE], { stdio: ['ignore', 'pipe', 'inherit'] });
  const pids = await pidsFrom(collect(child.stdout));
  process.kill(child.pid);   // TerminateProcess on the helper, as any process of the same user could
  await gone(Object.values(pids), 3000);
});

test('Windows: a .cmd shim found by bare name gets its arguments exactly, metacharacters and quotes included', options, async () => {
  const bin = fs.mkdtempSync(path.join(dir, 'bin '));
  fs.writeFileSync(path.join(bin, 'echoargs.cmd'), `@"${process.execPath}" -e "console.log(JSON.stringify(process.argv.slice(1)))" %*\r\n`);
  const args = ['plain', 'two words', 'a&b|c<d>e', 'say "hi"', '100%', '^caret', '(paren)', '!bang!', 'C:\\trailing\\'];
  const { stdout } = await require('node:util').promisify(processes.execFile)('echoargs', args, { env: { ...process.env, PATH: bin + ';' + process.env.PATH } });
  assert.deepEqual(JSON.parse(stdout), args);
  assert.throws(() => processes.launch('echoargs', ['one\ntwo'], { env: { ...process.env, PATH: bin } }), (error) => error.code === 'ADAM_BATCH_ARGUMENT');
});

test('Windows terminal: input, output, measured resize through ConPTY, Ctrl+C, and stop', options, async (t) => {
  const { TerminalSessions } = await import('./terminal.mjs');
  const sessions = new TerminalSessions({ shell: process.env.ComSpec });
  t.after(() => sessions.close());
  const text = (id) => Buffer.from(sessions.read(id).data, 'base64').toString();
  const until = async (check, tries = 400) => { for (let n = 0; n < tries; n++) { if (check()) return; await delay(30); } assert.fail('not seen; output: ' + JSON.stringify(text(sessionId).slice(-500))); };
  const { sessionId } = await sessions.start();
  sessions.input(sessionId, 'echo marker-%OS%\r');
  await until(() => text(sessionId).includes('marker-Windows_NT'));
  sessions.resize(sessionId, 33, 101);
  sessions.input(sessionId, 'powershell -NoLogo -NoProfile -Command "\'SIZE=\' + [Console]::WindowWidth + \'x\' + [Console]::WindowHeight"\r');
  // (PowerShell's first start on a build machine can take longer than the twelve seconds the
  // other steps are given: it was still starting when this gave up.)
  await until(() => text(sessionId).includes('SIZE=101x33'), 2000);
  sessions.input(sessionId, 'ping -n 100 127.0.0.1\r');
  await delay(1500);
  sessions.input(sessionId, '\x03');
  sessions.input(sessionId, 'echo after-ctrl-c\r');
  await until(() => /after-ctrl-c[\s\S]*after-ctrl-c/.test(text(sessionId)));
  const exit = once(sessions, 'exit');
  await sessions.stop(sessionId);
  await exit;
  assert.equal(sessions.read(sessionId).running, false);
});

test('Windows terminal: stopping a shell ends its whole tree; a command session ends with its shell, background jobs included; closing ends every tree', options, async (t) => {
  const { TerminalSessions } = await import('./terminal.mjs');
  const sessions = new TerminalSessions({ shell: process.env.ComSpec });
  t.after(() => sessions.close());
  const text = (id) => Buffer.from(sessions.read(id).data, 'base64').toString();
  const first = await sessions.start();
  sessions.input(first.sessionId, `start /b "" "${process.execPath}" "${TREE}"\r`);
  const pids = Object.values(await pidsFrom(() => text(first.sessionId)));
  const helper = sessions.sessions.get(first.sessionId).pid;
  await sessions.stop(first.sessionId);
  await gone([helper, ...pids]);
  // The shell exits while a background job still holds the console: the session ends anyway.
  const second = await sessions.start({ command: `start /b "" "${process.execPath}" "${TREE}" & ping -n 3 127.0.0.1 >nul & exit 3` });
  const left = Object.values(await pidsFrom(() => text(second.sessionId)));
  const [ended] = await once(sessions, 'exit');
  assert.equal(ended.code, 3);
  await gone(left);
  const third = await sessions.start();
  sessions.input(third.sessionId, `start /b "" "${process.execPath}" "${TREE}"\r`);
  const more = Object.values(await pidsFrom(() => text(third.sessionId)));
  await sessions.close();
  await gone([sessions.sessions.get(third.sessionId).pid, ...more]);
  await assert.rejects(sessions.start(), /closed/);
});

test('Windows terminal: the host killed leaves no terminal process', options, async (t) => {
  const runtime = fileURLToPath(new URL('./terminal.mjs', import.meta.url));
  const script = `
    const { TerminalSessions } = await import(${JSON.stringify('file:///' + runtime.replace(/\\/g, '/'))});
    const sessions = new TerminalSessions({ shell: process.env.ComSpec });
    const { sessionId } = await sessions.start();
    console.log('HELPER=' + sessions.sessions.get(sessionId).pid);
    sessions.on('output', () => process.stdout.write(Buffer.from(sessions.read(sessionId).data, 'base64').toString().replace(/\\s+/g, ' ') + '\\n'));
    sessions.input(sessionId, ${JSON.stringify(`start /b "" "${process.execPath}" "${TREE}"\r`)});`;
  const host = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => host.kill());
  const pids = await pidsFrom(collect(host.stdout), ['HELPER', ...NAMES]);
  host.kill();
  await gone(Object.values(pids), 3000);
});
