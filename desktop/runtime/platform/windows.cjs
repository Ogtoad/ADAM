// The process and terminal layer on Windows: see index.cjs for the interface and PLATFORMS.md for
// the reasons. Both halves run through runtime/win/adam-win.exe, a small program of Adam's
// own (built by runtime/win/build.cjs):
//   trees  each command runs in a Job Object with kill-on-close that the helper holds; the helper
//          ends the job when the command exits, when Adam asks, when Adam's process ends,
//          and the kernel ends it when the helper itself is killed.
//   pty    the helper's pty mode: a ConPTY pseudoconsole, its command in the same kind of job.
// There are no POSIX signals here. "Stop" is a byte on the helper's stdio 3 (it sends CTRL_BREAK
// to its console, waits half a second, then ends the job); "kill" is TerminateProcess on the
// helper, which closes its job and with it every process in the tree.
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const command = require('./windows-command.cjs');

const HELPER = path.join(__dirname, '..', 'win', 'adam-win.exe');
// CreateProcess takes at most 32767 characters of command line, and an environment variable as many.
const MAX_LINE = 32767;

// Where taskkill is, from the system folder an environment names (a default parameter below cannot
// see what the function's body declares, so this lives out here).
const taskkillPath = (env) => path.win32.join(command.getEnv(env, 'SystemRoot') || 'C:\\Windows', 'System32', 'taskkill.exe');
// deps are injected by tests (platform.test.cjs); the defaults are the real system.
function createWindows({
  spawnTaskkill = (args) => require('../../host/cancel.cjs').detached(() => childProcess.execFile(taskkillPath(process.env), args, { windowsHide: true }, () => {})),
  exists = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } },
  kill = (pid, signal) => process.kill(pid, signal),
  env: ownEnv = process.env,
  pid: ownPid = process.pid,
  helper = process.env.ADAM_WIN_HELPER || HELPER,
  // Finding a program is the host platform layer's (host/platform.cjs): PATH and PATHEXT, and an
  // npm .cmd shim answered as the program it runs, so cmd.exe is needed only for other batch files.
  resolveCommand = require('../../host/platform.cjs').platformFor({ platform: 'win32', env: ownEnv,
    fs: { ...fs, statSync: (file) => ({ isFile: () => exists(file) }) } }).resolveCommand,
} = {}) {
  let available;
  const guardAvailable = () => (available ??= exists(helper));
  const comspec = () => command.getEnv(ownEnv, 'ComSpec') || path.win32.join(command.getEnv(ownEnv, 'SystemRoot') || 'C:\\Windows', 'System32', 'cmd.exe');
  const baseEnv = (env) => command.withEssentials(command.mergeEnv(env ?? ownEnv), ownEnv);
  const checkLine = (line) => {
    if (line.length > MAX_LINE) throw Object.assign(Error('The command line is ' + line.length + ' characters long; Windows takes at most ' + MAX_LINE), { code: 'ADAM_COMMAND_TOO_LONG' });
    return line;
  };
  // A missing helper is a broken installation: the spawn fails with a message that says so, and no
  // command is started unguarded.
  const named = (child) => child.prependListener('error', (error) => {
    if (error.code === 'ENOENT' && String(error.path ?? '').toLowerCase() === helper.toLowerCase())
      error.message = 'The Windows process guard ' + helper + ' is missing, so Adam starts no process (build it with node desktop/runtime/win/build.cjs)';
  });
  const stdioArray = (stdio) => {
    const list = Array.isArray(stdio) ? [...stdio] : Array(3).fill(stdio ?? 'pipe');
    while (list.length < 3) list.push('pipe');
    return list.slice(0, 3);
  };

  // The command line of a guarded command, or null when it cannot be found (then it is spawned as
  // it is, unguarded, so the caller gets spawn's own ENOENT and nothing starts).
  // A batch file (one that is not an npm shim) runs through cmd.exe, quoted by its rules.
  function lineOf(file, args, env, cwd) {
    const found = resolveCommand(file, { env, cwd });
    return found && checkLine(command.commandLine(found.file, [...found.args, ...args], { comspec: comspec() }));
  }

  function prepare(file, args, { guard = true, env, cwd, stdio } = {}) {
    const base = baseEnv(env);
    if (guard === 'self') {
      return { file, args, options: { env: command.mergeEnv(base, { ADAM_GUARD_PARENT: String(ownPid) }), stdio, windowsHide: true },
        guarded: guardAvailable(), self: true, unit: null, started: named };
    }
    const line = guard ? lineOf(file, args, base, cwd) : null;
    if (!line) {
      // Unguarded: still the program the name stands for (spawn itself knows neither PATHEXT nor shims).
      const found = guard ? null : resolveCommand(file, { env: base, cwd });
      const direct = found && !found.batch ? { file: found.file, args: [...found.args, ...args] } : { file, args };
      return { ...direct, options: { env: base, stdio, windowsHide: true }, guarded: false, unit: null };
    }
    return {
      file: helper, args: [], unit: null, guarded: true,
      // stdio 3 is the stop channel.
      options: { env: command.mergeEnv(base, { ADAM_GUARD_MODE: 'guard', ADAM_GUARD_PARENT: String(ownPid), ADAM_GUARD_COMMAND: line }),
        stdio: [...stdioArray(stdio), 'pipe'], windowsHide: true },
      started(child) {
        named(child);
        child.stopChannel = child.stdio?.[3] ?? null;
        child.stopChannel?.on?.('error', () => {});
      },
    };
  }
  // execFile has no extra stdio, so its trees have no stop channel: its timeout and signal kill the
  // helper, which ends the job at once.
  function prepareExec(file, args, options = {}) {
    const base = baseEnv(options.env);
    const line = lineOf(file, args, base, options.cwd);
    if (!line) return { file, args, options: { ...options, env: base, windowsHide: true }, guarded: false };
    return { file: helper, args: [], guarded: true, started: named,
      options: { ...options, env: command.mergeEnv(base, { ADAM_GUARD_MODE: 'guard', ADAM_GUARD_PARENT: String(ownPid), ADAM_GUARD_COMMAND: line }), windowsHide: true } };
  }

  function alive(pid) {
    try { kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
  }
  // Windows keeps no parent map one can read without a native call; the job holds the tree instead.
  const descendants = () => [];

  // End a tree and resolve once it is gone. A guarded tree: asked to stop on its channel (a pty
  // session has been sent its stop frame already), killed after graceMs if it has not ended; the
  // kill closes the job, which ends every process in it. Anything else (a raw spawn a command
  // handler made, a bare pid): taskkill /T /F, which follows parent process ids, so a descendant
  // whose parent has already exited is out of its reach (PLATFORMS.md).
  function endTree(target, { graceMs }) {
    const pid = typeof target === 'number' ? target : target?.pid;
    if (!pid) return Promise.resolve();
    const child = typeof target === 'object' ? target : null;
    const exited = () => child ? child.exitCode !== null || child.signalCode !== null : !alive(pid);
    if (exited()) return Promise.resolve();
    if (!child?.guarded) {
      spawnTaskkill(['/PID', String(pid), '/T', '/F']);
      return until(() => !alive(pid), graceMs);
    }
    const asked = child.stopChannel?.writable ? (child.stopChannel.write('s'), true) : Boolean(child.self);
    if (!asked) try { child.kill(); } catch {}
    return until(exited, graceMs).then(() => {
      if (exited()) return;
      try { child.kill(); } catch {}
      return until(exited, 2000);
    });
  }
  const until = (done, ms) => new Promise((resolve) => {
    const finish = () => { clearInterval(poll); clearTimeout(timer); resolve(); };
    const poll = setInterval(() => { if (done()) finish(); }, 25);
    const timer = setTimeout(finish, ms);
    poll.unref?.(); timer.unref?.();
  });

  const trees = { name: 'windows', guardPath: helper, configure() {}, sweep() {}, guardAvailable, scopeAvailable: () => false,
    prepare, prepareExec, endTree, alive, descendants };

  // The pseudoterminal: the helper's pty mode, framed input on stdin (adam-win.c).
  const TERMINAL_VARIABLES = new Set(['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'COMSPEC', 'USERPROFILE', 'USERNAME', 'USERDOMAIN',
    'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'COMMONPROGRAMFILES',
    'TEMP', 'TMP', 'PSMODULEPATH', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'COMPUTERNAME', 'LANG']);
  const pty = {
    defaultShell: comspec,
    environment: () => command.mergeEnv(Object.fromEntries(Object.entries(ownEnv).filter(([name]) => TERMINAL_VARIABLES.has(name.toUpperCase())))),
    launch({ rows, columns, shell, command: text, env }) {
      const found = path.win32.isAbsolute(shell) ? shell : command.resolve(shell, { env: baseEnv(env), exists }) ?? shell;
      const line = checkLine(command.shellLine(found, text));
      return { file: helper, args: [], env: command.mergeEnv(env, { ADAM_GUARD_MODE: 'pty', ADAM_GUARD_COMMAND: line,
        ADAM_PTY_ROWS: String(rows), ADAM_PTY_COLUMNS: String(columns) }) };
    },
    encode(message) {
      if (message.stop) return Buffer.from('s');
      if ('text' in message) {
        const data = Buffer.from(message.text);
        const head = Buffer.alloc(5);
        head.write('i');
        head.writeUInt32LE(data.length, 1);
        return Buffer.concat([head, data]);
      }
      const frame = Buffer.alloc(5);
      frame.write('r');
      frame.writeUInt16LE(message.rows, 1);
      frame.writeUInt16LE(message.columns, 3);
      return frame;
    },
  };

  return { name: 'windows', trees, pty, mergeEnv: command.mergeEnv };
}

module.exports = { ...createWindows(), createWindows, HELPER };
