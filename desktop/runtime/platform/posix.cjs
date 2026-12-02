// The process and terminal layer on Linux and macOS: see index.cjs for the interface and
// PLATFORMS.md for the reasons.
//   trees  runtime/guard.py in front of each command (a child subreaper with PR_SET_PDEATHSIG and a
//          parent check), a process group per tree, /proc for descendants, and a systemd user scope
//          around long-lived trees where a user manager runs.
//   pty    runtime/terminal.py (pty.fork, termios), which is its own guard.
// Both are one native program where it has been built, runtime/posix/adam-posix (guard and pty
// modes, the same behaviour, no Python); the Python ones are the fallback where it has not.
// macOS has no subreaper, parent-death signal, /proc or systemd: the guard keeps its tree by
// process group and its own parent check, and descendants are read from ps.
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const RUNTIME = path.join(__dirname, '..');
const GUARD = path.join(RUNTIME, 'guard.py');
const TERMINAL = path.join(RUNTIME, 'terminal.py');
// The native helper: ADAM_POSIX_HELPER names another one, or is 0 to use Python.
const canRun = (file) => { try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch { return false; } };
const HELPER = process.env.ADAM_POSIX_HELPER === '0' ? null
  : [process.env.ADAM_POSIX_HELPER, path.join(RUNTIME, 'posix', 'adam-posix')].filter(Boolean).find(canRun) ?? null;
// The command's arguments are passed as they are (systemd-run would expand $VARIABLES otherwise;
// a systemd too old for the flag has no scopes here).
const SCOPE_ARGS = ['--user', '--scope', '--quiet', '--collect', '--expand-environment=no'];
let python;   // whether python3 runs the guard here (checked once)
let systemd;  // whether a systemd user manager can give a tree a scope (checked once)
let unitPrefix = 'adam-' + process.pid;

const cancelFree = (fn) => require('../../host/cancel.cjs').detached(fn);
const signalAll = (pids, signal) => { for (const pid of pids) try { process.kill(pid, signal); } catch {} };
const killUnit = (unit) => cancelFree(() => childProcess.execFile('systemctl', ['--user', 'kill', '--signal=SIGKILL', unit + '.scope'], () => {}));

function configure({ prefix } = {}) { if (prefix) unitPrefix = 'adam-' + String(prefix).replace(/[^A-Za-z0-9]/g, '').slice(0, 24); }
// macOS: /usr/bin/python3 is a stand-in until Xcode's Command Line Tools are installed, and
// running it opens a dialog offering to install them. It is run only where the tools are.
function pythonIsStandIn({ platform = process.platform, env = process.env, exists = fs.existsSync, run = childProcess.spawnSync } = {}) {
  if (platform !== 'darwin') return false;
  const first = String(env.PATH ?? '').split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, 'python3')).find((file) => exists(file));
  return first === '/usr/bin/python3' && run('xcode-select', ['-p'], { stdio: 'ignore', timeout: 5000 }).status !== 0;
}
function guardAvailable() {
  if (python !== undefined) return python;
  if (process.env.ADAM_PROCESS_GUARD === '0') return (python = false);
  if (HELPER) return (python = true);
  if (pythonIsStandIn()) {
    console.warn('Adam: Python 3 is not installed, so there are no terminals and processes run without the process guard. Install Xcode\'s Command Line Tools (xcode-select --install) or Python 3.');
    return (python = false);
  }
  const probe = childProcess.spawnSync('python3', ['-I', '-c', 'import ctypes'], { stdio: 'ignore', timeout: 5000 });
  // Without Python there is no guard: trees still end with their owner through their process group,
  // but one that leaves its group can outlive it. Said once, where the person starting Adam reads it.
  if (probe.status !== 0) console.warn('Adam: python3 was not found, so processes run without the process guard. Install Python 3.');
  return (python = probe.status === 0);
}
function scopeAvailable() {
  if (systemd !== undefined) return systemd;
  if (process.platform !== 'linux' || process.env.ADAM_PROCESS_SCOPE === '0') return (systemd = false);
  const probe = childProcess.spawnSync('systemd-run', [...SCOPE_ARGS, '--', 'true'], { stdio: 'ignore', timeout: 5000 });
  return (systemd = probe.status === 0);
}

// Every process's children: from /proc (Linux), else from ps (macOS).
function childTable({ readdir = fs.readdirSync, run = childProcess.spawnSync } = {}) {
  const children = new Map();
  const add = (ppid, pid) => { if (!children.has(ppid)) children.set(ppid, []); children.get(ppid).push(pid); };
  let names;
  try { names = readdir('/proc'); } catch {
    const listed = run('ps', ['-A', '-o', 'pid=', '-o', 'ppid='], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    for (const line of String(listed.stdout ?? '').split('\n')) {
      const [pid, ppid] = line.trim().split(/\s+/).map(Number);
      if (Number.isInteger(pid) && Number.isInteger(ppid)) add(ppid, pid);
    }
    return children;
  }
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    let stat;
    try { stat = fs.readFileSync('/proc/' + name + '/stat', 'latin1'); } catch { continue; }
    add(Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]), Number(name));
  }
  return children;
}
// The process ids below pid.
function descendants(pid, table = childTable()) {
  const children = table;
  const found = [];
  const stack = [pid];
  while (stack.length) for (const child of children.get(stack.pop()) ?? []) { found.push(child); stack.push(child); }
  return found;
}
// Whether a process exists and is not a zombie waiting to be collected.
function alive(pid) {
  try {
    const stat = fs.readFileSync('/proc/' + pid + '/stat', 'latin1');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch (error) {
    if (error.code !== 'ENOENT' || fs.existsSync('/proc/self')) return false;
    try { process.kill(pid, 0); return true; } catch { return false; }
  }
}

// Whether a command can be run at all. One that cannot is spawned as it is, without a guard, so the
// caller gets spawn's own ENOENT error and no process is started.
function runnable(command, { env = process.env, cwd } = {}) {
  const can = (file) => { try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch { return false; } };
  if (command.includes('/')) return can(path.resolve(cwd ?? process.cwd(), command));
  return String(env.PATH ?? '').split(path.delimiter).filter(Boolean).some((dir) => can(path.join(dir, command)));
}

// The environment of a tree: the guard learns its parent, and systemd-run gets what it needs to
// reach the user manager; the guard takes those away again before the command runs.
function treeEnv(env, unit) {
  const added = unit ? ['XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS'].filter((name) => env[name] === undefined && process.env[name] !== undefined) : [];
  return { ...env, ...Object.fromEntries(added.map((name) => [name, process.env[name]])), ADAM_GUARD_PARENT: String(process.pid),
    ...(added.length ? { ADAM_GUARD_UNSET: added.join(',') } : {}) };
}

// How a tree is started: the guard in front of the command, a scope around both where wanted.
// guard: true (guard.py), 'self' (the program guards itself: terminal.py), false.
function prepare(command, args, { guard = true, scope = false, env = process.env, cwd, stdio } = {}) {
  if (!runnable(command, { env, cwd })) return { file: command, args, options: { env, stdio, detached: true }, guarded: false, unit: null };
  let argv = [command, ...args];
  const guarded = guard === true ? guardAvailable() : guard === 'self' && guardAvailable();
  if (guard === true && guarded) argv = HELPER ? [HELPER, 'guard', ...argv] : ['python3', '-I', GUARD, ...argv];
  const unit = scope && scopeAvailable() ? unitPrefix + '-' + randomUUID().slice(0, 8) : null;
  if (unit) argv = ['systemd-run', ...SCOPE_ARGS, '--unit=' + unit, '--', ...argv];
  return { file: argv[0], args: argv.slice(1), options: { env: treeEnv(env, unit), stdio, detached: true }, guarded, unit,
    // Whatever is left in the tree's scope when its guard is gone (one that killed the guard) goes too.
    started: (child) => { if (unit) child.once('exit', () => killUnit(unit)); } };
}
// For child_process.execFile (git, gh): its timeout and signal options stop the guard, which ends
// the whole tree.
function prepareExec(file, args, options = {}) {
  const how = prepare(file, args, { guard: true, env: options.env ?? process.env, cwd: options.cwd });
  return { file: how.file, args: how.args, options: { ...options, env: { ...(options.env ?? process.env), ADAM_GUARD_PARENT: String(process.pid) }, detached: true }, guarded: how.guarded };
}

// End a process tree and resolve once it is gone: the guard is asked first (it ends its own tree),
// then after a grace period the process group, every descendant still found and the tree's scope
// are killed outright.
function endTree(target, { graceMs }) {
  const pid = typeof target === 'number' ? target : target?.pid;
  if (!pid) return Promise.resolve();
  const child = typeof target === 'object' ? target : null;
  const exited = () => child ? child.exitCode !== null || child.signalCode !== null : !alive(pid);
  const unit = child?.unit;
  const below = descendants(pid);
  if (!exited()) {
    // A guarded tree is the guard's to end; anything else gets SIGTERM throughout.
    if (child?.guarded) signalAll([pid], 'SIGTERM');
    else signalAll([-pid, pid, ...below], 'SIGTERM');
  }
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      clearInterval(poll);
      const left = [pid, ...below, ...descendants(pid)].filter(alive);
      signalAll([-pid, ...left], 'SIGKILL');
      if (unit) killUnit(unit);
      resolve();
    };
    const timer = setTimeout(finish, graceMs);
    const poll = setInterval(() => { if (exited() && !below.some(alive)) finish(); }, 25);
    timer.unref?.(); poll.unref?.();
  });
}

// Scopes left by an Adam of this state folder that did not get to end them (a crash that also
// killed a guard): stopped at the next start.
function sweep() {
  if (!scopeAvailable()) return;
  childProcess.spawnSync('systemctl', ['--user', 'kill', '--signal=SIGKILL', unitPrefix + '-*.scope'], { stdio: 'ignore', timeout: 5000 });
}

const trees = { name: 'posix', guardPath: GUARD, helper: HELPER, configure, sweep, guardAvailable, scopeAvailable, prepare, prepareExec, endTree, alive, descendants,
  childTable, pythonIsStandIn };

// The pseudoterminal: the helper's pty mode reads the frames adam-win.exe reads on Windows;
// terminal.py speaks JSON lines on stdin. Both relay the terminal on stdout.
function frame(message) {
  if (message.stop) return Buffer.from('s');
  if ('text' in message) {
    const data = Buffer.from(message.text);
    const head = Buffer.alloc(5);
    head.write('i');
    head.writeUInt32LE(data.length, 1);
    return Buffer.concat([head, data]);
  }
  const resize = Buffer.alloc(5);
  resize.write('r');
  resize.writeUInt16LE(message.rows, 1);
  resize.writeUInt16LE(message.columns, 3);
  return resize;
}
const shellVariables = new Set(['HOME', 'USER', 'LOGNAME', 'PATH', 'LANG', 'LANGUAGE', 'XDG_CONFIG_HOME',
  'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME', 'XDG_RUNTIME_DIR', 'TMPDIR']);
const pty = {
  defaultShell: () => process.env.SHELL || '/bin/sh',
  environment(shell) {
    const inherited = Object.entries(process.env).filter(([name]) => shellVariables.has(name) || name.startsWith('LC_'));
    return { ...Object.fromEntries(inherited), SHELL: shell, TERM: 'xterm' };
  },
  // Without a command, the shell runs interactively; with one, /bin/sh runs it.
  launch: ({ rows, columns, shell, command, env }) => ({ file: HELPER ?? 'python3', args: [...(HELPER ? ['pty'] : ['-I', TERMINAL]), String(rows), String(columns), shell, ...(command ? [command] : [])], env }),
  encode: (message) => (HELPER ? frame(message) : JSON.stringify(message) + '\n'),
};

const mergeEnv = (...layers) => Object.assign({}, ...layers);

module.exports = { name: 'posix', trees, pty, mergeEnv };
