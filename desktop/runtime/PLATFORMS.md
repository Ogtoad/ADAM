# Processes and terminals on Linux and Windows

Adam's process and terminal layer, and why each part is what it is. The law it serves is at the top
of `desktop/runtime/processes.cjs`: no process outlives its owner (a command call, a helper run, the voice
call, the book session, Adam itself). Facts below were checked on 2026-11-30 against the packages and
documentation named; versions matter, so check again before changing a choice.

## The layer

`runtime/platform/index.cjs` is the one place that picks the system's implementation; nothing else asks
which system it runs on for processes or terminals. App and feature code never tests `process.platform`:
it asks this layer or `runtime/platform.cjs`. Build, packaging and check scripts (`desktop/packaging/**`,
any `build.cjs`, `desktop/dev/**`, `desktop/test/**`) are exempt and may test it directly. Two interfaces (described in that file):

- `trees`: start a process tree with an owner and end all of it (`prepare`, `prepareExec`, `endTree`,
  `alive`, `descendants`, `sweep`). `runtime/processes.cjs` builds `launch`, `execFile`, `killTree` and
  `Owner` on it, and every spawn site uses those.
- `pty`: a pseudoterminal session (`launch`, `encode`, `environment`, `defaultShell`), run as a tree that
  guards itself. `runtime/terminal.mjs` builds `TerminalSessions` on it.

| | Linux (`posix.cjs`) | Windows (`windows.cjs`, `windows-command.cjs`) |
|---|---|---|
| guard | `runtime/posix/adam-posix`, guard mode; `runtime/guard.py` (Python 3) where it is not built | `runtime/win/adam-win.exe`, guard mode |
| pseudoterminal | `adam-posix`, pty mode; `runtime/terminal.py` (`pty`, `termios`, Python 3) where it is not built | `adam-win.exe`, pty mode (ConPTY) |
| what holds the tree | subreaper: orphans stay below the guard | Job Object, kill-on-close, no breakaway |
| Adam killed | `PR_SET_PDEATHSIG` + a parent check every 0.25 s | the helper waits on a handle to Adam's process |
| guard killed | systemd user scope, where one runs | the kernel closes the job, which kills the tree |
| stop | SIGTERM to the tree, 0.5 s, SIGKILL | CTRL_BREAK to the command's process group (pty: CTRL_CLOSE), 0.5 s, TerminateJobObject |
| kill (after `graceMs`) | SIGKILL to group, descendants, scope | TerminateProcess on the helper: its job closes |
| a raw spawn nobody guarded | SIGTERM/SIGKILL to group and `/proc` descendants | `taskkill /PID n /T /F` |
| left from a crash | scopes swept at the next start | nothing can be left: no sweep needed |

## macOS

macOS uses the Linux column's programs (`posix.cjs`, `adam-posix`, else `guard.py` and `terminal.py`) with what its kernel lacks left out. Written on 2026-12-02 without a Mac and checked on Linux by making the guard behave as it does there (`ADAM_GUARD_PORTABLE=1`). The workflow has since run the native helper's tests on a Mac (a hosted Apple Silicon runner, two runs): the guard's four pass in both; the terminal's passed once and failed once. Nothing else here has been confirmed on a Mac.

| | macOS |
|---|---|
| guard and pseudoterminal | the same `adam-posix`, built on a Mac (or on Linux with `zig cc`); else `guard.py` and `terminal.py` with Python 3 from Xcode's Command Line Tools or Homebrew |
| what holds the tree | nothing in the kernel. The guard takes as its tree: its descendants, its own process group (Adam starts it as a group leader), and every group it has seen a descendant in. The helper looks ten times a second (`sysctl`); the Python guard once a second (`ps`) |
| Adam killed | the guard's parent check every 0.25 s; there is no parent-death signal |
| guard killed | nothing ends the tree: there is no scope. Adam still kills the group when it ends the tree itself |
| descendants, for Adam's own kill | `ps -A -o pid= -o ppid=` |
| waiting for a signal | a wake-up pipe and `select` (there is no `sigtimedwait`); the same code now runs on Linux |

- **What is found.** An orphan is reparented to launchd, but it keeps its process group. So a background job, `nohup`, a double fork, and an interactive shell's jobs (each a group of its own, seen while the shell lived) are all ended.
- **What escapes, beyond the Linux list.** A process that starts a new session or group and loses its parent between two looks (a tenth of a second with the helper, a second with Python): `(setsid sleep 300 &)` from a script. On Linux the subreaper catches it; on macOS nothing does.
- **Python.** `/usr/bin/python3` is a stand-in until the Command Line Tools are installed, and running it opens a dialog offering to install them. Adam does not run it where `xcode-select -p` fails; it says once that there are no terminals and no guard, and what to install.
- **The shell** in a terminal is a login shell (`-i -l`), as in Terminal, and the bridge waits on the pseudoterminal with `select`, not kqueue.
- **The native helper** removes the Python requirement. It does not close the escape above: macOS has no subreaper for it to use either. Its macOS half differs from what the Linux tests run in one function, the reading of the process table (`sysctl` with `KERN_PROC_ALL`), which has not been compiled or run.

## Decisions

### Pseudoterminal

Candidates considered:

1. **node-pty** (Microsoft, MIT). Version 1.1.0 (latest stable; 1.2.0 in beta) is an N-API module
   (`node-addon-api`), so its binary does not depend on Electron's ABI. It ships prebuilt binaries for
   win32-x64, win32-arm64, darwin-x64 and darwin-arm64, and **none for Linux**: its install script runs
   `node-gyp rebuild` there, which needs Python, make and a C++ compiler on the build machine. The
   published win32-x64 prebuilds are 30 MB, almost all `.pdb` debug files; the runtime files are about
   1.3 MB (`pty.node`, `conpty.node`, `conpty_console_list.node`, winpty) plus a bundled `conpty.dll` and
   `OpenConsole.exe` (ConPTY 1.23). Native modules cannot run from inside an asar archive, so they would
   have to ship unpacked.
   What decided against it: **it does not keep the process law.** On Windows it ends a session by killing
   the processes attached to its console (`conpty_console_list`); it uses no Job Object, so a process
   started detached, in a new console, or as a GUI program, outlives the session, and nothing ends the
   tree if Adam is killed while such a process runs. Adam would need a Job Object helper beside it
   anyway, and then the pseudoconsole is a small addition to that helper.
2. **A small helper of our own** (chosen for Windows): `runtime/win/adam-win.c`, about 380 lines of C
   against kernel32 only, no C runtime, built into a 12 KB `adam-win.exe`. One program does both
   halves (guard and pty), so a terminal's tree is in a job exactly like any other tree. ConPTY
   (`CreatePseudoConsole`, Windows 10 version 1809 or later) is looked up at run time, so an older
   Windows gets a named error instead of a failure to load.
3. **Keep Python on Linux** (chosen on 2026-11-30, replaced on 2026-12-02 by 4). `terminal.py` and
   `guard.py` are verified by the tests here and use only the standard library. Moving Linux to
   node-pty would add a compiler to the Linux build and still need `guard.py`'s subreaper (node-pty
   does not keep orphans in the tree either). Python is not an option on Windows: it is not installed there.
4. **One helper of our own for Linux and macOS** (chosen): `runtime/posix/adam-posix.c`, about 470
   lines of C against the C library alone, with a guard mode and a pty mode like `adam-win.exe`, and
   the same input frames on stdin as that helper, so the three systems share one terminal protocol.
   What changed the earlier choice is macOS, where Python is not installed: a helper was needed
   there, and written for both it brings Linux three things. No Python on the user's machine. A
   guarded command starts faster (no interpreter in front of it: the test of a command that exits took
   22 ms here where it took 74 to 99 ms with Python). And the macOS program is the Linux program but for how it
   reads the process table, so the Linux tests check most of it. `guard.py` and `terminal.py`
   stay as the fallback for a checkout or a package where the helper was not built, and the tests
   run with both.

### Ending a tree with its owner on Windows

- **What Node 24 and Electron 43 provide:** Electron 43.8 runs Node 24.22 (N-API 10). Node has no Job
  Object API; `child.kill()` on Windows is `TerminateProcess` on that one process; `detached` maps to
  `DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP`. Node's built-in FFI (`node:ffi`) arrived in Node 26.1
  and is still experimental, so it is not available to Electron 43. So Job Objects need native code.
- **Job Objects** (chosen): a job with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` and no `BREAKAWAY_OK` flags.
  Since Windows 8 jobs nest, and a process started by a process in a job is in that job; a child leaves
  only if the job allows breakaway, which ours does not. Closing the last handle of a kill-on-close job
  terminates every process in it and in its child jobs. The command is created suspended and put in the
  job before it runs (the standard way to close that race), then resumed.
- **Through what:** a helper executable of our own (chosen), rather than a native Node module (needs a
  build per Electron ABI unless written with N-API, and the job handle would live in Adam's process:
  one crash-and-restart could not keep trees apart), PowerShell with `Add-Type` (compiles C# at each
  start, 0.5 s or more per process, and is often blocked by policy), or `taskkill /T` alone (follows
  parent process ids, so an orphan whose parent has exited is missed, and it does nothing when Adam is
  killed). `taskkill /T /F` remains as the fallback for a raw `child_process` spawn a command handler
  made, which no guard holds.
- **What replaces the parent-death signal:** the helper opens a `SYNCHRONIZE` handle to Adam's process
  (pid in `ADAM_GUARD_PARENT`) as it starts and waits on it with the command and its stop channel. A
  process handle is signalled when the process ends however it ends, `TerminateProcess` included; no
  polling. If the helper is killed instead, the kernel closes its job handle and the job ends the tree.
- **Stop and kill without signals:** "stop" is one byte on the helper's stdio 3 (a pipe libuv passes in
  the C runtime's `lpReserved2` slot; the helper reads it from `GetStartupInfoW`). The helper then sends
  `CTRL_BREAK_EVENT` to its console's processes (Node programs see it as `SIGBREAK`; the default action
  ends the process), waits up to 0.5 s for the job to empty, and ends the job. "Kill" is `TerminateProcess`
  on the helper. An `execFile` tree (git, gh) has no stdio 3, so its timeout and `killTree` kill at once.
  A terminal's stop is a frame on the helper's stdin: it closes the pseudoconsole (attached processes get
  `CTRL_CLOSE_EVENT`), waits up to 0.5 s, ends the job. The close runs on a thread of its own and the terminal's output is read to its end even when nobody takes it: before Windows 11 24H2 `ClosePseudoConsole` waits for an undrained console, and the helper must end the job and exit regardless, at once when Adam is gone. Ctrl+C typed in a terminal is byte 0x03 to ConPTY,
  which turns it into `CTRL_C_EVENT` for the console's processes, as a real console does.
- **Exit codes:** the helper exits with the command's own exit code (32 bits; Windows status codes such as
  0xC0000005 come through as large positive numbers in Node). A tree ended by stop or kill exits 1, as
  libuv's own kill does; Node then reports the signal it was asked to send, if any.

### Command lines, shims, environments, shells (`windows-command.cjs`)

- A Windows process gets one command-line string. Adam builds it (`quote()`, the C runtime's rules) and
  hands it to the helper in `ADAM_GUARD_COMMAND`, so the helper parses nothing and re-quotes nothing;
  the helper removes its variables from the environment before the command starts. 32767 characters at
  most (CreateProcess's limit), refused above that by name.
- **`.cmd` and `.bat`** (npm installs `codex` and `claude` as `codex.cmd` and `claude.cmd`): Node refuses
  to spawn them without a shell since CVE-2024-27980 (EINVAL), because cmd.exe's parsing cannot be
  escaped by the C runtime's rules. Adam runs them as `cmd.exe /d /s /c "..."` with every argument
  quoted and its cmd metacharacters escaped with `^` twice (cmd reads the line once for `/c` and again
  where the batch file passes `%*` on). This is the cross-spawn package's scheme (MIT), reimplemented in
  a few lines rather than added as a dependency. An argument with a line break cannot reach a batch file
  intact and is refused by name (`ADAM_BATCH_ARGUMENT`).
- **Finding the executable:** bare names are looked up along the caller's `PATH` with `PATHEXT` (a name
  with an extension is used as given). Unlike cmd.exe, the current folder is not searched: a command an
  agent runs must not pick up a file it just wrote there. A name not found is spawned as it is, so spawn's
  own ENOENT reaches the caller and nothing starts (as on Linux). A missing `adam-win.exe` makes the
  spawn fail with a message that names it: Adam never starts a Windows process unguarded.
- **Environment variable case:** names are case-insensitive on Windows, but a plain copy of
  `process.env` is not: `{ ...process.env, PATH: x }` can hold both `Path` and `PATH`. `mergeEnv` merges
  by name regardless of case (later wins, first spelling kept). A small environment (as `agents/voice/codex.cjs`
  builds) also gets the variables Windows programs need and a caller would not think of, from Adam's
  own: `SystemRoot` (without it Winsock and the crypto libraries fail), `windir`, `ComSpec`, `PATHEXT`,
  `TEMP`/`TMP`, `USERPROFILE` (Windows' HOME), `APPDATA`, `LOCALAPPDATA`, `ProgramData`, the program
  folders.
- **Shells:** the shell is chosen by the host (`platform.shell`, see `desktop/app/electron/PLATFORMS.md`) and passed to
  `TerminalSessions`; the layer only knows how each kind runs. cmd: interactive as is, a command as
  `/d /s /c "command"`. PowerShell (powershell.exe, pwsh.exe): interactive with `-NoLogo`, a command as
  `-NoLogo -NoProfile -EncodedCommand <UTF-16LE base64>`, so no quoting rule can interfere; its exit code
  follows PowerShell's own `-Command` rules. sh-like (Git Bash's bash.exe and the like): `-i`, or
  `-c command`. Any other shell can run interactively but not run a command: refused by name
  (`ADAM_UNKNOWN_SHELL`). On Linux a command still runs through `/bin/sh` whatever the shell.
- **Consoles:** helpers are spawned with `windowsHide` and not `detached`: under Adam (a program
  without a console) each gets a hidden console of its own that its command inherits, so console
  programs open no window. Started from a console program (the tests under Node), a helper shares
  that program's console. The command therefore runs in a process group of its own, and the stop's
  CTRL_BREAK goes to that group only, never to whatever else is on the console. Terminal resize is `ResizePseudoConsole`.

### What it costs the packaged build

- Linux and macOS: `adam-posix`, about 28 KB on Linux, built from `runtime/posix/adam-posix.c` by
  `runtime/posix/build.cjs` with the system's C compiler, into `resources/app/runtime/posix/`
  (or point `ADAM_POSIX_HELPER` at one; `ADAM_POSIX_HELPER=0` uses Python). It is not committed.
  Without it, Python 3 on the user's machine; if `python3` cannot run either, terminals do
  not start and trees are started without the guard (Adam still ends them by process group and descendants,
  and a systemd scope, where there is one, is swept at the next start; but nothing ends such a tree at
  the moment Adam is killed).
- Windows: `adam-win.exe`, 12 KB, built from `runtime/win/adam-win.c` by `runtime/win/build.cjs`
  with clang, lld and llvm-dlltool (any LLVM; on Linux with Wine's or mingw-w64's headers, on Windows
  with the Windows SDK's). No C runtime, no DLL besides kernel32, no compiler on the user's machine.
  The packaging builds it into the Windows package at `resources/app/runtime/win/`, outside any asar archive
  (or point `ADAM_WIN_HELPER` at it). It is not committed (`.gitignore`); signing it with the app is
  advisable, since unsigned helpers that create processes attract antivirus heuristics.
- No new npm dependency on either system.

## What a determined process can still do

Linux:
- Kill its guard with SIGKILL: the tree is reparented to the next subreaper or init. The systemd scope,
  where a user manager runs, still holds it; without systemd it escapes.
- Hand work to a service outside the tree: `systemd-run --user`, `at`, an already running tmux or screen
  server, D-Bus activation. None of these are in the tree.
- Use ptrace or `/proc/<pid>/mem` on the guard (same user, unless `ptrace_scope` forbids it).

Windows:
- Killing the helper does not help it: the job closes with the helper.
- Open the helper with `PROCESS_DUP_HANDLE` (allowed for the same user at the same integrity level),
  duplicate the job handle into itself, and so keep the job alive after the helper ends; with that handle
  it could also change the job's limits to allow breakaway. The parent-handle wait still makes the helper
  call `TerminateJobObject` when Adam ends, but a process that holds the handle and has broken away
  first is out of reach.
- Hand work to a service outside the job: the Task Scheduler (`schtasks`), WMI (`Win32_Process.Create`,
  started by WmiPrvSE), a COM out-of-process server, a Windows service, an already running program asked
  to open something (a browser tab, `explorer`), a UWP app activation, or WSL (Linux processes in the WSL
  VM are not Windows processes in the job).
- A process given a grace period can ignore CTRL_BREAK (or CTRL_CLOSE for its 0.5 s): it is then ended
  by the job without running its cleanup.

Both: work given to another machine, or to a program that was already running before the command, is
outside any tree.

## Verified, tested with fakes, unverified

- **Verified on Linux**: the whole Linux side through the layer: `npm test`,
  `runtime.test.mjs` repeatedly, the real-app check; `ps` shows nothing left.
- **Tested with fakes on any system** (`runtime/platform.test.mjs`): command-line quoting against a
  C-runtime splitter, `.cmd` escaping, PATH/PATHEXT lookup, environment merging, shell command lines, what
  the Windows layer spawns, the stop-then-kill sequence, the taskkill fallback, the pty frames.
- **Smoke-run under Wine** (Wine 11, not Windows; it says nothing about Job Objects or ConPTY on Windows):
  the helper loads, runs a command in guard mode with its exit code passed through and its variables
  removed, refuses to start when its parent is gone, and in pty mode runs cmd.exe with input, output and
  stop working.
- **Not yet confirmed by hand on Windows** (the workflow runs these tests on a Windows runner): everything in `runtime/windows.test.mjs` (job ends trees with
  detached children and orphans, CTRL_BREAK grace, Adam killed, helper killed, `.cmd` arguments,
  ConPTY resize and Ctrl+C, terminal trees, host killed), whether `windowsHide` gives the helper a hidden
  console in a packaged Electron app (no flashing windows), and the build with the Windows SDK's headers.
  To run them on Windows: build the helper (`node desktop/runtime/win/build.cjs`, or build it on Linux
  and copy it to `desktop/runtime/win/`), then `npm test`. The Linux-only tests skip there with a stated
  reason, and tests that need an `sh` shell skip when none is on `PATH` (Git for Windows provides one).
