"""PTY bridge for Linux and macOS. All policy and retention are owned by the Node host.

The process law (desktop/runtime/processes.cjs) holds here as in guard.py, whose functions this uses:
the bridge is a child subreaper and gets SIGTERM when Adam dies, so the shell and everything it
starts (background jobs, nohup, double forks, setsid) die when the session is stopped, when the
shell exits, when the host closes its end, and when Adam crashes or is killed.

macOS (see guard.py for its process tree): the shell is a login shell, as in Terminal there, since
an app started from Finder has no PATH to hand down; and the terminal is waited on with select,
which macOS supports for a pseudoterminal where kqueue has not always.
"""

import errno
import fcntl
import json
import os
import pty
import selectors
import signal
import struct
import sys
import termios
import time

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import guard  # noqa: E402


def resize(fd, rows, columns):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, columns, 0, 0))


rows, columns = map(int, sys.argv[1:3])
expected_parent = guard.protect()
stop_requested = False


def on_stop(signum, frame):
    global stop_requested
    stop_requested = True


for stop_signal in guard.STOP_SIGNALS:
    signal.signal(stop_signal, on_stop)
gate_in, gate_out = os.pipe()
pid, master = pty.fork()
if pid == 0:
    os.close(gate_out)
    for stop_signal in guard.STOP_SIGNALS:
        signal.signal(stop_signal, signal.SIG_DFL)
    if os.read(gate_in, 1) != b"1":
        os._exit(125)
    os.close(gate_in)
    shell = sys.argv[3]
    if len(sys.argv) > 4:
        os.execv("/bin/sh", ["/bin/sh", "-c", sys.argv[4]])
    os.execv(shell, [shell, "-i"] + (["-l"] if sys.platform == "darwin" else []))

os.close(gate_in)
resize(master, rows, columns)
os.write(gate_out, b"1")
os.close(gate_out)
print("ready", file=sys.stderr, flush=True)
os.set_blocking(master, False)

with (selectors.SelectSelector if sys.platform == "darwin" else selectors.DefaultSelector)() as selector:
    selector.register(master, selectors.EVENT_READ, "terminal")
    selector.register(0, selectors.EVENT_READ, "host")
    commands = bytearray()
    pending = bytearray()
    stopping = False
    shell_status = None
    ended_at = None
    got_output = False
    while not stopping:
        # Orphans of the session are this bridge's children now: collect them as they end.
        shell_status = guard.first(guard.reap(pid), shell_status)
        if stop_requested or guard.parent_gone(expected_parent):
            break
        guard.watch()
        # The shell itself has ended: the session is over, whatever it left running. Its
        # hang-up usually closes the terminal too, but a background job that still holds the
        # terminal open must not keep the session alive: read what is left for a moment, then end.
        if shell_status is not None:
            if ended_at is None:
                ended_at = time.monotonic()
            elif not got_output or time.monotonic() - ended_at > 0.5:
                break
        got_output = False
        selector.modify(master, selectors.EVENT_READ | (selectors.EVENT_WRITE if pending else 0), "terminal")
        for event, mask in selector.select(0.05 if shell_status is not None else 0.25):
            if event.data == "terminal":
                if mask & selectors.EVENT_READ:
                    try:
                        data = os.read(master, 65536)
                    except BlockingIOError:
                        data = None
                    except OSError as error:
                        if error.errno != errno.EIO:
                            raise
                        data = b""
                    if data == b"":
                        stopping = True
                        break
                    if data:
                        got_output = True
                        sys.stdout.buffer.write(data)
                        sys.stdout.buffer.flush()
                if pending and mask & selectors.EVENT_WRITE:
                    try:
                        written = os.write(master, pending)
                    except BlockingIOError:
                        written = 0
                    del pending[:written]
                continue
            piece = os.read(0, 65536)
            if not piece:
                stopping = True
                break
            commands.extend(piece)
            if len(commands) > 128 * 1024:
                stopping = True
                break
            while (newline := commands.find(b"\n")) >= 0:
                command = json.loads(commands[:newline])
                del commands[:newline + 1]
                if command.get("stop"):
                    stopping = True
                    break
                if "text" in command:
                    data = command["text"].encode()
                    if len(pending) + len(data) > 128 * 1024:
                        os.write(2, b"Terminal input queue is full\n")
                        continue
                    pending.extend(data)
                else:
                    resize(master, command["rows"], command["columns"])

# The shell hangs up with its terminal; it has half a second to go, then the whole tree is ended
# (its background jobs too, and whatever escaped its session).
os.close(master)
status = shell_status
for _ in range(20):
    if status is not None:
        break
    status = guard.reap(pid)
    if status is None:
        time.sleep(0.025)
status = guard.first(guard.kill_all(grace=0.2, keep=pid), status)
if status is None:
    try:
        _, status = os.waitpid(pid, 0)
    except ChildProcessError:
        status = 0
sys.exit(guard.exit_code(status))
