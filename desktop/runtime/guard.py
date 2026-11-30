"""The process guard: the kernel's half of the process law (desktop/host/processes.cjs).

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
"""

import ctypes
import os
import signal
import sys
import time

PR_SET_PDEATHSIG = 1
PR_SET_CHILD_SUBREAPER = 36
STOP_SIGNALS = (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)


def protect():
    """Become a subreaper and ask for SIGTERM when the parent dies. Returns the parent's pid, to
    check later; Adam passes its own in ADAM_GUARD_PARENT, so a parent that died before the
    request was made is noticed too."""
    expected = int(os.environ.pop("ADAM_GUARD_PARENT", "0") or 0) or os.getppid()
    # What systemd-run needed and the command was not given.
    for name in filter(None, os.environ.pop("ADAM_GUARD_UNSET", "").split(",")):
        os.environ.pop(name, None)
    try:
        libc = ctypes.CDLL(None, use_errno=True)
        libc.prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0)
        libc.prctl(PR_SET_PDEATHSIG, int(signal.SIGTERM), 0, 0, 0)
    except (OSError, AttributeError):
        pass  # not Linux: the parent check below still applies
    return expected


def parent_gone(expected):
    return os.getppid() != expected


def tree():
    """Every descendant of this process, read from /proc."""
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
    signal.pthread_sigmask(signal.SIG_BLOCK, (signal.SIGCHLD,) + STOP_SIGNALS)
    pid = os.fork()
    if pid == 0:
        signal.pthread_sigmask(signal.SIG_SETMASK, ())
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
        received = signal.sigtimedwait((signal.SIGCHLD,) + STOP_SIGNALS, 0.25)
        status = first(reap(pid), status)
        if status is not None:
            return exit_code(first(kill_all(keep=pid), status))
        if (received and received.si_signo in STOP_SIGNALS) or parent_gone(expected):
            return exit_code(first(kill_all(keep=pid), status))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
