import { EventEmitter, once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';

// The process law (host/processes.cjs): each session is a process tree owned by these sessions.
// The pseudoterminal comes from the system's layer (platform/index.cjs: terminal.py on Linux,
// runtime/win/adam-win.exe and ConPTY on Windows), which guards its own tree and ends it when
// Adam dies; stop() and close() end the whole tree and resolve once it is gone.
const require = createRequire(import.meta.url);
const processes = require('../host/processes.cjs');
const { pty, mergeEnv } = require('./platform/index.cjs');

export class ByteHistory {
  constructor(limit = 128 * 1024) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid retention limit');
    this.limit = limit;
    this.bytes = Buffer.alloc(0);
    this.end = 0;
  }

  append(data) {
    const offset = this.end;
    this.end += data.length;
    this.bytes = Buffer.concat([this.bytes, data]).subarray(-this.limit);
    return { offset, end: this.end };
  }

  read(offset = 0) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > this.end) {
      throw new RangeError('Invalid stream offset');
    }
    const earliest = this.end - this.bytes.length;
    return {
      offset: Math.max(offset, earliest),
      end: this.end,
      earliest,
      gap: offset < earliest,
      data: this.bytes.subarray(Math.max(0, offset - earliest)).toString('base64'),
      encoding: 'base64',
    };
  }
}

function dimensions(rows, columns) {
  if (![rows, columns].every((value) => Number.isInteger(value) && value > 0 && value <= 1000)) {
    throw new RangeError('Invalid terminal dimensions');
  }
}

export class TerminalSessions extends EventEmitter {
  constructor({ historyBytes = 128 * 1024, shell = pty.defaultShell() } = {}) {
    super();
    this.sessions = new Map();
    this.historyBytes = historyBytes;
    this.shell = shell;
    this.owner = new processes.Owner('terminal sessions');
  }

  // Without a command the session is the user's interactive shell; with one it runs that command
  // (through /bin/sh on Linux, through the given shell on Windows) and ends when it does, with its
  // exit code.
  async start({ sessionId = randomUUID(), cwd, rows = 24, columns = 80, command, env = {} } = {}) {
    dimensions(rows, columns);
    if (command !== undefined && (typeof command !== 'string' || !command.trim() || command.length > 8000)) throw new Error('Invalid command');
    if (typeof sessionId !== 'string' || !sessionId || this.sessions.has(sessionId)) {
      throw new Error('Invalid or existing terminal session ID');
    }
    if (this.sessions.size >= 32) {
      const ended = [...this.sessions].find(([, session]) => !session.running);
      if (!ended) throw new Error('Terminal session limit reached');
      this.sessions.delete(ended[0]);
    }
    const history = new ByteHistory(this.historyBytes);
    if (this.owner.ended) throw new Error('Terminal sessions are closed');
    const how = pty.launch({ rows, columns, shell: this.shell, command, env: mergeEnv(pty.environment(this.shell), env) });
    const child = processes.launch(how.file, how.args, {
      cwd, env: how.env, stdio: ['pipe', 'pipe', 'pipe'], guard: 'self', scope: true, owner: this.owner,
    });
    const session = { child, history, running: true, ended: null, pid: child.pid };
    this.sessions.set(sessionId, session);
    child.stdin.on('error', () => {});
    child.stderr.resume();
    child.stdout.on('data', (data) => {
      const offsets = session.history.append(data);
      this.emit('output', { sessionId, stream: 'pty', ...offsets, encoding: 'base64', data: data.toString('base64') });
    });
    const ready = createInterface({ input: child.stdio[2] });
    const start = Promise.race([
      once(ready, 'line').then(([line]) => {
        if (line !== 'ready') throw new Error('PTY helper failed to start: ' + line);
      }),
      once(child, 'close').then(() => { throw new Error('PTY helper exited before initialization'); }),
      once(child, 'error').then(([error]) => { throw error; }),
    ]);
    child.once('close', (code, signal) => {
      session.running = false;
      session.ended = { sessionId, code, signal };
      this.emit('exit', session.ended);
    });
    try {
      await start;
    } catch (error) {
      this.sessions.delete(sessionId);
      await processes.killTree(child);
      throw error;
    } finally {
      ready.close();
    }
    return { sessionId, rows, columns, stream: 'pty' };
  }

  read(sessionId, offset = 0) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error('Unknown terminal session');
    return { sessionId, stream: 'pty', ...session.history.read(offset), running: session.running, ended: session.ended };
  }

  send(sessionId, command) {
    const session = this.sessions.get(sessionId);
    if (!session?.running) throw new Error('Terminal session is not running');
    const stream = session.child.stdin;
    if (stream.writableLength > 64 * 1024) throw new Error('Terminal input queue is full');
    stream.write(pty.encode(command));
  }

  input(sessionId, text) {
    if (typeof text !== 'string' || Buffer.byteLength(text) > 16 * 1024) {
      throw new RangeError('Invalid terminal input');
    }
    this.send(sessionId, { text });
  }

  resize(sessionId, rows, columns) {
    dimensions(rows, columns);
    this.send(sessionId, { rows, columns });
  }

  // Ends the session's whole tree; resolves once it is gone. The bridge hangs the shell up first,
  // and is killed with its tree should it not finish in time.
  stop(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session?.running) throw new Error('Terminal session is not running');
    try { this.send(sessionId, { stop: true }); } catch {}
    return processes.killTree(session.child, { graceMs: 3000 });
  }

  // Every session ends, with everything it started; resolves once all of it is gone.
  close() {
    // A session has ended for its listeners once its child has closed, which comes a moment after
    // the process is gone: close waits for that too, so no exit is reported after it resolves.
    const closed = [...this.sessions.values()].filter((session) => session.running).map((session) => {
      try { session.child.stdin.end(); } catch {}
      return Promise.race([once(session.child, 'close'), new Promise((resolve) => setTimeout(resolve, 2000).unref())]).catch(() => {});
    });
    return this.owner.end('the terminal sessions closed').then((result) => Promise.all(closed).then(() => result));
  }
}
