// The Windows layer's logic, checked on any system with fakes: command lines, executable lookup,
// environments, what is spawned and how a tree is ended. What only Windows can show (that the job
// really ends the tree, ConPTY, CTRL_BREAK) is in windows.test.mjs, which runs on Windows.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const command = require('./platform/windows-command.cjs');
const { createWindows } = require('./platform/windows.cjs');
const platform = require('./platform/index.cjs');

// How the Microsoft C runtime splits a command line (CommandLineToArgvW for arguments after the
// first), to check quote() against the reader rather than against itself.
function splitArgs(line) {
  const args = [];
  let i = 0;
  while (i < line.length) {
    while (line[i] === ' ' || line[i] === '\t') i++;
    if (i >= line.length) break;
    let arg = '', quoted = false;
    for (; i < line.length; i++) {
      const ch = line[i];
      if (!quoted && (ch === ' ' || ch === '\t')) break;
      if (ch === '\\') {
        let n = 0;
        while (line[i] === '\\') { n++; i++; }
        if (line[i] === '"') { arg += '\\'.repeat(Math.floor(n / 2)); if (n % 2) arg += '"'; else { quoted = !quoted; } }
        else { arg += '\\'.repeat(n); i--; }
        continue;
      }
      if (ch === '"') { if (quoted && line[i + 1] === '"') { arg += '"'; i++; } else quoted = !quoted; continue; }
      arg += ch;
    }
    args.push(arg);
  }
  return args;
}

test('the platform is chosen in one place and has both interfaces', () => {
  for (const layer of [platform, createWindows()]) {
    for (const name of ['prepare', 'prepareExec', 'endTree', 'alive', 'descendants', 'guardAvailable', 'scopeAvailable', 'configure', 'sweep'])
      assert.equal(typeof layer.trees[name], 'function', layer.name + ' trees.' + name);
    for (const name of ['defaultShell', 'environment', 'launch', 'encode']) assert.equal(typeof layer.pty[name], 'function', layer.name + ' pty.' + name);
    assert.equal(typeof layer.mergeEnv, 'function');
  }
});

test('Windows arguments survive the C runtime\'s splitting: spaces, quotes, backslashes, empty ones', () => {
  const cases = ['plain', '', 'two words', 'say "hi"', 'C:\\dir\\', 'C:\\with space\\', 'a\\\\"b', '\\"', 'tab\there', 'ünïcødé ✓', '-c=1;2'];
  for (const arg of cases) assert.deepEqual(splitArgs(command.quote(arg)), [arg], JSON.stringify(arg));
  assert.deepEqual(splitArgs(command.commandLine('C:\\Program Files\\Git\\cmd\\git.exe', cases, {})).slice(1), cases);
  assert.equal(command.quote('C:\\Program Files\\Git\\cmd\\git.exe'), '"C:\\Program Files\\Git\\cmd\\git.exe"');
});

test('a .cmd shim (npm\'s codex and claude) runs through cmd.exe with every metacharacter escaped twice; a line break is refused by name', () => {
  const line = command.commandLine('C:\\Users\\a b\\AppData\\Roaming\\npm\\codex.cmd', ['app-server', '-c', 'x="file"', 'a&b|c', '100%'], { comspec: 'C:\\Windows\\System32\\cmd.exe' });
  assert.equal(line, 'C:\\Windows\\System32\\cmd.exe /d /s /c "C:\\Users\\a^ b\\AppData\\Roaming\\npm\\codex.cmd ^^^"app-server^^^" ^^^"-c^^^" ^^^"x=\\^^^"file\\^^^"^^^" ^^^"a^^^&b^^^|c^^^" ^^^"100^^^%^^^""');
  assert.ok(command.isBatch('X.BAT') && command.isBatch('y.Cmd') && !command.isBatch('z.exe'));
  assert.throws(() => command.commandLine('x.cmd', ['one\ntwo'], { comspec: 'cmd.exe' }), (error) => error.code === 'ADAM_BATCH_ARGUMENT');
});

test('executables are found along PATH with PATHEXT, a shim included, and never in the current folder', () => {
  const files = new Set(['C:\\Tools\\git.exe', 'C:\\Users\\u\\AppData\\Roaming\\npm\\claude.cmd', 'C:\\work\\evil.exe', 'C:\\work\\bin\\run.bat']);
  const exists = (file) => files.has(file);
  const env = { Path: 'C:\\Tools;"C:\\Users\\u\\AppData\\Roaming\\npm"', PATHEXT: '.COM;.EXE;.BAT;.CMD' };
  assert.equal(command.resolve('git', { env, cwd: 'C:\\work', exists }), 'C:\\Tools\\git.exe');
  assert.equal(command.resolve('GIT.EXE', { env, cwd: 'C:\\work', exists: (f) => exists(f.replace('GIT.EXE', 'git.exe')) }), 'C:\\Tools\\GIT.EXE');
  assert.equal(command.resolve('claude', { env, cwd: 'C:\\work', exists }), 'C:\\Users\\u\\AppData\\Roaming\\npm\\claude.cmd');
  assert.equal(command.resolve('evil', { env, cwd: 'C:\\work', exists }), null, 'not from the current folder');
  assert.equal(command.resolve('bin\\run', { env, cwd: 'C:\\work', exists }), 'C:\\work\\bin\\run.bat');
  assert.equal(command.resolve('missing', { env, cwd: 'C:\\work', exists }), null);
});

test('Windows environments merge by name whatever its case; the essentials a small environment lacks are added', () => {
  assert.deepEqual(command.mergeEnv({ Path: 'a', Foo: '1' }, { PATH: 'b' }, { foo: undefined }), { Path: 'b' });
  const env = command.withEssentials({ PATH: 'x', HOME: 'h' }, { SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\u', Unrelated: 'no' });
  assert.deepEqual(env, { SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\u', PATH: 'x', HOME: 'h' });
  assert.equal(command.getEnv({ ComSpec: 'c' }, 'COMSPEC'), 'c');
});

test('shells: interactive and one command each, for cmd, PowerShell and sh-like shells; an unknown one is refused by name', () => {
  assert.equal(command.shellLine('C:\\Windows\\System32\\cmd.exe'), 'C:\\Windows\\System32\\cmd.exe');
  assert.equal(command.shellLine('C:\\Windows\\System32\\cmd.exe', 'dir & echo "x"'), 'C:\\Windows\\System32\\cmd.exe /d /s /c "dir & echo "x""');
  const ps = command.shellLine('C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'Write-Output "a b"; exit 3');
  const encoded = ps.split(' ').pop();
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), 'Write-Output "a b"; exit 3');
  assert.ok(ps.startsWith('"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo -NoProfile -EncodedCommand '));
  assert.equal(command.shellLine('powershell.exe'), 'powershell.exe -NoLogo');
  assert.deepEqual(splitArgs(command.shellLine('C:\\Git\\bin\\bash.exe', 'echo "$HOME" && ls')), ['C:\\Git\\bin\\bash.exe', '-c', 'echo "$HOME" && ls']);
  assert.throws(() => command.shellLine('C:\\x\\nushell.exe', 'ls'), (error) => error.code === 'ADAM_UNKNOWN_SHELL');
});

const fakeEnv = { SystemRoot: 'C:\\Windows', ComSpec: 'C:\\Windows\\System32\\cmd.exe', Path: 'C:\\Tools;C:\\npm', PATHEXT: '.EXE;.CMD', USERPROFILE: 'C:\\Users\\u' };
const fakeFiles = new Set(['C:\\Adam\\adam-win.exe', 'C:\\Tools\\git.exe', 'C:\\npm\\codex.cmd']);
const windows = (extra = {}) => createWindows({ env: fakeEnv, pid: 4242, helper: 'C:\\Adam\\adam-win.exe', exists: (f) => fakeFiles.has(f), ...extra });

test('a Windows tree is spawned as the helper with the command line in its environment, stdio 3 as its stop channel', () => {
  const layer = windows();
  assert.equal(layer.trees.guardAvailable(), true);
  const how = layer.trees.prepare('codex', ['app-server', '--listen', 'stdio://'], { env: { CODEX_HOME: 'C:\\p', HOME: 'C:\\h', PATH: fakeEnv.Path }, stdio: ['pipe', 'pipe', 'ignore'] });
  assert.equal(how.file, 'C:\\Adam\\adam-win.exe');
  assert.deepEqual(how.args, []);
  assert.deepEqual(how.options.stdio, ['pipe', 'pipe', 'ignore', 'pipe']);
  assert.equal(how.options.windowsHide, true);
  assert.equal(how.options.detached, undefined, 'no DETACHED_PROCESS: the helper keeps a (hidden) console for CTRL_BREAK');
  assert.equal(how.options.env.ADAM_GUARD_MODE, 'guard');
  assert.equal(how.options.env.ADAM_GUARD_PARENT, '4242');
  assert.match(how.options.env.ADAM_GUARD_COMMAND, /^C:\\Windows\\System32\\cmd\.exe \/d \/s \/c "C:\\npm\\codex\.cmd \^\^\^"app-server/);
  assert.equal(how.options.env.SystemRoot, 'C:\\Windows', 'the essentials come along with a small environment');
  assert.equal(how.guarded, true);
  const exec = layer.trees.prepareExec('git', ['status', '--porcelain'], { cwd: 'C:\\w', timeout: 5 });
  assert.equal(exec.options.env.ADAM_GUARD_COMMAND, 'C:\\Tools\\git.exe status --porcelain');
  assert.equal(exec.options.timeout, 5);
  assert.equal(exec.options.stdio, undefined);
  // Not found: spawned as it is, so spawn's own ENOENT reaches the caller and nothing starts.
  const missing = layer.trees.prepare('nope', ['x'], {});
  assert.deepEqual([missing.file, missing.guarded], ['nope', false]);
});

test('a missing Windows helper fails the spawn with a message that says so', () => {
  const layer = windows({ exists: (f) => f !== 'C:\\Adam\\adam-win.exe' && fakeFiles.has(f) });
  assert.equal(layer.trees.guardAvailable(), false);
  const how = layer.trees.prepare('git', [], {});
  const child = new EventEmitter();
  how.started(child);
  const error = Object.assign(Error('spawn C:\\Adam\\adam-win.exe ENOENT'), { code: 'ENOENT', path: 'C:\\Adam\\adam-win.exe' });
  let seen;
  child.on('error', (e) => { seen = e; });
  child.emit('error', error);
  assert.match(seen.message, /Windows process guard .* is missing, so Adam starts no process/);
});

function fakeChild({ guarded = true, self = false, exitsOn = 'stop' } = {}) {
  const child = new EventEmitter();
  Object.assign(child, { pid: 77, exitCode: null, signalCode: null, guarded, self, writes: [], kills: 0 });
  const exit = (code, signal = null) => { child.exitCode = code; child.signalCode = signal; child.emit('exit', code, signal); };
  child.stopChannel = { writable: true, write: (data) => { child.writes.push(data); if (exitsOn === 'stop') setTimeout(() => exit(1), 10); } };
  child.kill = () => { child.kills++; setTimeout(() => exit(null, 'SIGTERM'), 10); return true; };
  return child;
}

test('ending a Windows tree: asked on its stop channel first, killed (closing its job) only if it does not end in time', async () => {
  const layer = windows();
  const polite = fakeChild();
  await layer.trees.endTree(polite, { graceMs: 1000 });
  assert.deepEqual([polite.writes, polite.kills], [['s'], 0]);
  const stubborn = fakeChild({ exitsOn: 'kill' });
  const started = Date.now();
  await layer.trees.endTree(stubborn, { graceMs: 100 });
  assert.deepEqual([stubborn.writes, stubborn.kills, stubborn.signalCode], [['s'], 1, 'SIGTERM']);
  assert.ok(Date.now() - started >= 90);
  // An execFile tree has no channel: killed at once. A pty session was sent its stop frame already.
  const exec = fakeChild();
  exec.stopChannel = null;
  await layer.trees.endTree(exec, { graceMs: 1000 });
  assert.equal(exec.kills, 1);
  const pty = fakeChild({ self: true, exitsOn: 'kill' });
  pty.stopChannel = null;
  await layer.trees.endTree(pty, { graceMs: 50 });
  assert.equal(pty.kills, 1, 'killed after the grace period');
});

test('an unguarded Windows process (a raw spawn in a command handler) is ended with taskkill /T /F', async () => {
  const calls = [];
  let running = true;
  const layer = windows({ spawnTaskkill: (args) => { calls.push(args); running = false; }, kill: (pid) => { if (!running) throw Object.assign(Error('ESRCH'), { code: 'ESRCH' }); } });
  await layer.trees.endTree(Object.assign(new EventEmitter(), { pid: 99, exitCode: null, signalCode: null, guarded: false }), { graceMs: 500 });
  assert.deepEqual(calls, [['/PID', '99', '/T', '/F']]);
  assert.equal(layer.trees.alive(99), false);
});

test('a Windows terminal session: the helper\'s pty mode with the shell\'s command line, and framed input', () => {
  const layer = windows();
  const how = layer.pty.launch({ rows: 33, columns: 101, shell: 'C:\\Windows\\System32\\cmd.exe', command: 'echo hi', env: { A: '1' } });
  assert.equal(how.file, 'C:\\Adam\\adam-win.exe');
  assert.deepEqual([how.env.ADAM_GUARD_MODE, how.env.ADAM_PTY_ROWS, how.env.ADAM_PTY_COLUMNS, how.env.A], ['pty', '33', '101', '1']);
  assert.equal(how.env.ADAM_GUARD_COMMAND, 'C:\\Windows\\System32\\cmd.exe /d /s /c "echo hi"');
  const self = layer.trees.prepare(how.file, how.args, { guard: 'self', env: how.env });
  assert.deepEqual([self.file, self.self, self.guarded, self.options.env.ADAM_GUARD_PARENT], ['C:\\Adam\\adam-win.exe', true, true, '4242']);
  assert.deepEqual([...layer.pty.encode({ text: 'é\r' })], [0x69, 3, 0, 0, 0, 0xc3, 0xa9, 0x0d]);
  assert.deepEqual([...layer.pty.encode({ rows: 33, columns: 101 })], [0x72, 33, 0, 101, 0]);
  assert.deepEqual([...layer.pty.encode({ stop: true })], [0x73]);
  assert.equal(layer.pty.defaultShell(), 'C:\\Windows\\System32\\cmd.exe');
  assert.equal(layer.pty.environment().TERM, undefined);
  assert.equal(layer.pty.environment().SystemRoot, 'C:\\Windows');
});
