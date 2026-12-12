// THE PROCESS LAW: no process Adam starts survives its owner.
//
// Every process Adam starts has an owner, and dies, with everything it started in turn
// (children, grandchildren, a shell's background jobs, double forks, setsid), when that owner ends:
//
//   owner                           ends when                                   what kills it
//   a command call (cancel.cjs)     it is cancelled, times out, or returns      the scope kills every process
//                                   leaving a process nobody adopted            started in it that is still running
//   a helper run                    it completes, fails, is cancelled, reaches  its scope (agents.cjs) and
//                                   its deadline, or its book closes            shell.cjs releasing what it owns
//   the voice call                  the call ends                               shell.cjs releasing what it owns
//   the book session                the book is closed, locked or switched,     workspace.close: terminals, shell
//                                   the window closes, the app quits            processes, MCP servers, Codex
//   Adam itself                  it crashes or is killed, SIGKILL included   the kernel (below)
//
// A call that returns at once and leaves a process running on purpose (shell.run, a terminal, an
// MCP server, the Codex app-server) hands it to a longer owner: the run or voice call that asked
// for it, else the book session. A process a helper or the voice started is the user's only when
// the user takes it over in its shell widget ("Keep running", shell.keep): it then belongs to the
// book session and ends when the book closes.
//
// The kernel does the part no cleanup code can do after a crash. Every process tree is started
// under a guard, which the operating system's layer provides (runtime/platform/, chosen in its
// index.cjs; why each part is what it is: runtime/PLATFORMS.md):
//   Linux    runtime/posix/adam-posix, or where it is not built runtime/guard.py (Python; a
//            terminal's program is its own guard, terminal.py in Python): a child subreaper, so nothing below it can
//            escape to init by double-forking or setsid, that gets SIGTERM when Adam dies
//            (PR_SET_PDEATHSIG) and also watches for a changed parent, and that ends its whole tree
//            when its command exits, when it is told to stop, or when Adam is gone. Each tree also
//            gets a process group of its own, which killTree signals as a last resort. Where a
//            systemd user manager runs, long-lived trees are also put in a transient scope (a
//            cgroup) of their own, killed when the owner ends and swept at the next start: defence
//            in depth for a process that kills its guard. Without systemd that last case is not
//            covered.
//   Windows  runtime/win/adam-win.exe (for commands and terminals alike): the command runs in a
//            Job Object with kill-on-close and no breakaway, which the helper ends when the command
//            exits, when it is told to stop, or when Adam's process ends (it waits on it); and
//            the kernel ends the job when the helper itself is killed.
// Neither covers work handed to a service outside the tree (systemd-run, at, the Task Scheduler,
// WMI, an already running tmux server); PLATFORMS.md says what a determined process can still do.
//
// Every spawn site refers here; spawn through launch() (or execFile()) rather than child_process.
const childProcess = require('node:child_process');
const platform = require('./platform/index.cjs');

const { trees } = platform;
const GUARD = trees.guardPath;
const GRACE_MS = 1500;

// The state folder's key, so the next start of the same Adam finds what it left (sweep()).
const configure = (options) => trees.configure(options);

// Start a process tree under the law. options: child_process.spawn's, plus
//   guard   true (default): run it under the guard; 'self': the program is a guard of its own (the
//           pty helpers), told to end its tree by its own protocol; false: no guard
//   scope   true to put the tree in a systemd scope of its own where there is one (Linux)
//   owner   an Owner (below) that ends it; a launch with no owner belongs to the command call
//           under way, if there is one (cancel.cjs), and must be stopped by its caller otherwise.
function launch(command, args = [], { guard = true, scope = false, owner = null, env = process.env, stdio, ...options } = {}) {
  const how = trees.prepare(command, args, { guard, scope, env, cwd: options.cwd, stdio });
  const cancel = require('./cancel.cjs');
  const start = () => childProcess.spawn(how.file, how.args, { ...options, ...how.options });
  // With an owner, the call that happened to start it is not its owner.
  const child = owner ? cancel.detached(start) : start();
  Object.assign(child, { guarded: how.guarded, self: Boolean(how.self), unit: how.unit, stopTree: () => killTree(child) });
  how.started?.(child);
  if (owner) owner.adopt(child);
  return child;
}
// child_process.execFile under the law, for short-lived commands (git, gh). Its timeout and
// signal options stop the guard, which ends the whole tree.
function execFile(file, args = [], options = {}, callback) {
  if (typeof options === 'function') { callback = options; options = {}; }
  const how = trees.prepareExec(file, args, options);
  const child = childProcess.execFile(how.file, how.args, how.options, callback);
  child.guarded = how.guarded;
  how.started?.(child);
  return child;
}
execFile[require('node:util').promisify.custom] = (file, args, options = {}) => {
  let child;
  const done = new Promise((resolve, reject) => {
    child = execFile(file, args, options, (error, stdout, stderr) => (error ? reject(Object.assign(error, { stdout, stderr })) : resolve({ stdout, stderr })));
  });
  return Object.assign(done, { child });
};

// End a process tree and resolve once it is gone: the guard is asked first (it ends its own
// tree), then after a grace period whatever is left is killed outright.
function killTree(target, { graceMs = GRACE_MS } = {}) {
  return trees.endTree(target, { graceMs });
}

// An owner of processes: a book session, a helper run, a voice call. end() kills what it holds
// and resolves when all of it is gone; a process adopted after the end is killed at once.
class Owner {
  constructor(name) { this.name = name; this.children = new Set(); this.ended = null; }
  adopt(child) {
    if (this.ended) { killTree(child); return child; }
    this.children.add(child);
    child.once('exit', () => this.children.delete(child));
    return child;
  }
  release(child) { this.children.delete(child); }
  end(reason = 'its owner ended') {
    this.ended ??= reason;
    return Promise.all([...this.children].map((child) => killTree(child))).then(() => undefined);
  }
}

// What an Adam of this state folder left and did not get to end (Linux: scopes of trees whose
// guard was killed in a crash): stopped at the next start.
const sweep = () => trees.sweep();

module.exports = { GUARD, HELPER: trees.helper ?? null, launch, execFile, killTree, Owner, configure, sweep, platform: platform.name, mergeEnv: platform.mergeEnv,
  descendants: (pid) => trees.descendants(pid), alive: (pid) => trees.alive(pid),
  guardAvailable: () => trees.guardAvailable(), scopeAvailable: () => trees.scopeAvailable() };
