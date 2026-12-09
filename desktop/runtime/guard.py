"""The process guard: the kernel's half of the process law (desktop/runtime/processes.cjs).

Run as `python3 -I guard.py COMMAND [ARG...]`, it starts COMMAND as its child and stays its parent
until the end. It is a child subreaper (PR_SET_CHILD_SUBREAPER), so everything COMMAND starts, at
any depth, stays below the guard even when it double-forks or calls setsid: an orphan is reparented
to the guard, not to init. The whole tree dies, and the guard exits with COMMAND's exit code, when

- COMMAND exits (whatever it left running in the background dies with it),
- the guard is asked to stop (SIGTERM, SIGINT or SIGHUP from Adam), or
- Adam goes away, however it ends, a crash or SIGKILL included: the kernel sends the guard
  SIGTERM when its parent dies (PR_SET_PDEATHSIG), and the guard also notices a changed parent
  on its own within a quarter of a second, should that signal not come.

terminal.py imports this module and does the same for a PTY's shell.

What can still escape: a process that kills the guard itself with SIGKILL (its tree is then
reparented to the next subreaper or init; Adam's systemd scope, where there is one, still holds
it), and work handed to a service outside the tree (systemd-run, at, a terminal multiplexer server
that was already running, D-Bus activation).

macOS has neither a subreaper nor a parent-death signal, and no /proc. There the guard reads the
process table from ps, and its tree is: its descendants, its own process group when it leads one
(Adam starts it that way), and every process group a descendant has been seen in. An orphan is
reparented to launchd, but it keeps its group, so a double fork, nohup and a shell's background
jobs are still found. What escapes on macOS beyond the list above: a process that leaves for a new
session or group and loses its parent before the guard's next look (once a second).
"""

import ctypes
import os
import select
import signal
import subprocess
import sys
import time

PR_SET_PDEATHSIG = 1
PR_SET_CHILD_SUBREAPER = 36
STOP_SIGNALS = (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)


# Whether this is a system without /proc (macOS): no subreaper, no parent-death signal, and the
# process table from ps. ADAM_GUARD_PORTABLE=1 makes the guard behave so on Linux too, which is how
# the tests check the macOS half where there is no Mac.
USE_PS = os.environ.pop("ADAM_GUARD_PORTABLE", "") == "1" or not os.path.isdir("/proc/self")
_groups = set()  # ps: the process groups the tree has been seen in
_looked = 0.0


def table():
    """pid -> (parent, process group) of every process, from ps. Without ps itself, which is this
    guard's child while it runs, and without zombies: they are gone but for their parent's wait."""
    try:
        ps = subprocess.Popen(["ps", "-A", "-o", "pid=", "-o", "ppid=", "-o", "pgid=", "-o", "stat="], stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        out = ps.communicate(timeout=5)[0]
    except (OSError, subprocess.SubprocessError):
        return {}
    found = {}
    for line in out.splitlines():
        try:
            pid, ppid, pgid, state = line.split()[:4]
            if not state.startswith(b"Z") and int(pid) != ps.pid:
                found[int(pid)] = (int(ppid), int(pgid))
        except ValueError:
            continue
    return found


def ps_tree():
    """The tree without a subreaper: descendants, and whoever is in a group the tree was seen in."""
    global _groups
    processes = table()
    me = os.getpid()
    processes.pop(me, None)
    children = {}
    for pid, (ppid, _) in processes.items():
        children.setdefault(ppid, []).append(pid)
    found, stack = set(), [me]
    while stack:
        for pid in children.get(stack.pop(), ()):
            if pid not in found:
                found.add(pid)
                stack.append(pid)
    # A group this guard is in without leading it is its parent's: never part of the tree.
    mine = os.getpgrp()
    seen = {processes[pid][1] for pid in found} | ({mine} if mine == me else set())
    if mine != me:
        seen.discard(mine)
    members = {pid for pid, (_, pgid) in processes.items() if pgid in _groups or pgid in seen}
    # A group with nobody left is forgotten: its number may be given to someone else.
    _groups = {processes[pid][1] for pid in members} | ({mine} if mine == me else set())
    return sorted(found | members)


def watch(every=1.0):
    """Note the groups the tree is in now, so an orphan is still found later. Nothing where the
    kernel keeps orphans below the guard."""
    global _looked
    if USE_PS and time.monotonic() - _looked >= every:
        ps_tree()
        _looked = time.monotonic()


def protect():
    """Become a subreaper and ask for SIGTERM when the parent dies. Returns the parent's pid, to
    check later; Adam passes its own in ADAM_GUARD_PARENT, so a parent that died before the
    request was made is noticed too."""
    expected = int(os.environ.pop("ADAM_GUARD_PARENT", "0") or 0) or os.getppid()
    # What systemd-run needed and the command was not given.
    for name in filter(None, os.environ.pop("ADAM_GUARD_UNSET", "").split(",")):
        os.environ.pop(name, None)
    if USE_PS:
        return expected  # not Linux: the parent check and the process groups do the work
    try:
        libc = ctypes.CDLL(None, use_errno=True)
        libc.prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0)
        libc.prctl(PR_SET_PDEATHSIG, int(signal.SIGTERM), 0, 0, 0)
    except (OSError, AttributeError):
        pass
    return expected


def parent_gone(expected):
    return os.getppid() != expected


def tree():
    """Every process of this guard's tree: its descendants, read from /proc (or see ps_tree)."""
    if USE_PS:
        return ps_tree()
    children = {}
    for name in os.listdir("/proc"):
        if not name.isdigit():
            continue
        try:
            with open("/proc/" + name + "/stat", "rb") as handle:
                data = handle.read()
            ppid = int(data[data.rindex(b")") + 2:].split()[1])
        except (OSError, ValueError, IndexError):
            continue
        children.setdefault(ppid, []).append(int(name))
    found, stack = [], [os.getpid()]
    while stack:
        for pid in children.get(stack.pop(), ()):
            found.append(pid)
            stack.append(pid)
    return found


def first(*values):
    """The first value that is not None (a wait status of 0 is a status)."""
    return next((value for value in values if value is not None), None)


def reap(keep=None):
    """Collect every exited child; returns the wait status of `keep` if it was among them."""
    status = None
    while True:
        try:
            pid, value = os.waitpid(-1, os.WNOHANG)
        except ChildProcessError:
            return status
        if pid == 0:
            return status
        if pid == keep:
            status = value


def kill_all(grace=0.5, keep=None):
    """End the whole tree: SIGTERM, a moment to finish, then SIGKILL until nothing is left."""
    status = None
    for pid in tree():
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
    deadline = time.monotonic() + grace
    while time.monotonic() < deadline:
        status = first(reap(keep), status)
        if not tree():
            return status
        time.sleep(0.02)
    for _ in range(500):
        left = tree()
        if not left:
            break
        for pid in left:
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        status = first(reap(keep), status)
        time.sleep(0.01)
    return first(reap(keep), status)


def exit_code(status):
    if status is None:
        return 1
    code = os.waitstatus_to_exitcode(status)
    return code if code >= 0 else 128 - code


def main(argv):
    if not argv:
        print("guard: give a command to run", file=sys.stderr)
        return 2
    expected = protect()
    # Signals arrive as bytes on a pipe, which the loop below waits on with a timeout (macOS has no
    # sigtimedwait). The pipe is not inherited by the command.
    stopped = []
    wake_in, wake_out = os.pipe()
    os.set_blocking(wake_in, False)
    os.set_blocking(wake_out, False)
    for number in (signal.SIGCHLD,) + STOP_SIGNALS:
        signal.signal(number, lambda signum, frame: stopped.append(signum) if signum in STOP_SIGNALS else None)
    signal.set_wakeup_fd(wake_out, warn_on_full_buffer=False)
    pid = os.fork()
    if pid == 0:
        signal.set_wakeup_fd(-1)
        for number in (signal.SIGCHLD,) + STOP_SIGNALS:
            signal.signal(number, signal.SIG_DFL)
        try:
            os.execvp(argv[0], argv)
        except OSError as error:
            print("guard: " + argv[0] + ": " + error.strerror, file=sys.stderr)
            os._exit(127)
    # The guard holds no end of the command's stdin or stdout: those belong to it alone.
    null = os.open(os.devnull, os.O_RDWR)
    os.dup2(null, 0)
    os.dup2(null, 1)
    os.close(null)
    status = None
    while True:
        if not stopped:
            select.select([wake_in], [], [], 0.25)
        try:
            os.read(wake_in, 4096)
        except BlockingIOError:
            pass
        status = first(reap(pid), status)
        if status is not None:
            return exit_code(first(kill_all(keep=pid), status))
        if stopped or parent_gone(expected):
            return exit_code(first(kill_all(keep=pid), status))
        watch()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
