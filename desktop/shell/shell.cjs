// Subprocesses that agents launch, each shown in a shell widget on the canvas.
//  - A process started with shell.run runs on the host in a PTY: its output streams to the widget,
//    the user can type into it and stop it. Whether an agent may start one is the workspace's
//    permission, one for every agent: off, ask (the user approves each command in the widget) or allow.
//  - The voice helper's own sandboxed commands are mirrored into one read-only widget.
//
// Each process has an owner (the process law, processes.cjs), shown in its widget: the helper run
// that started it (endsWith "run"), the voice call (endsWith "call"), or the book session
// (endsWith "book": started by the user, a client or a widget, or by a run or call that had
// already ended, or by the book itself for a connection's connector: startedBy "connection").
// When the owner ends, release() stops what it owned, with its whole tree. The user
// may take a process over in its widget (shell.keep, "Keep running"): it is then kept: true, owned
// by the book session, and ends when the book closes. No agent has shell.keep.
//
// What becomes of a command reaches whoever started it without their having to ask at the right
// moment: every change of state (approved, declined, running, ended with its code, stopped, could
// not start) is reported through onStatus, which the workspace hands to the voice call as a note
// (command-notes.cjs) and to a helper run when its provider finishes (agents.cjs); a command that a
// helper the voice dispatched asks approval for reaches the call as well. shell.wait and
// shell.read answer from the process's own record, so an approval and an exit that both happen
// between two reads are still seen: the last state, its exit code and its output stay readable
// after the process is gone. What the starter last saw of its own process is kept too (seen), so a
// state it already read is not reported to it again.
const { documentOf } = require('../books/librorum-file.cjs');
const { randomUUID } = require('node:crypto');

// One setting for every agent's commands: a call's sessions and dispatched helpers run as worker,
// and a voice model that has tools of its own follows the same mode.
const MODES = { worker: ['allow', 'ask', 'off'] };
// A session works unattended, so a new book asks the user for each command it runs.
const DEFAULTS = { worker: 'ask' };
const LIMITS = { command: 4000, title: 120, text: 24000, input: 16 * 1024, live: 12, waitMs: 50000, mirror: 64 * 1024, mirrorCommands: 40 };
const WHO = { voice: 'the voice assistant', worker: 'dispatched helpers' };
const MIRROR_ID = 'shell.voice';
const strip = (text) => text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

function createPermissions({ file, doc, notify = () => {} }) {
  const store = documentOf({ doc, file });
  let current = { ...DEFAULTS };
  try {
    const saved = store.read().commands ?? {};
    for (const who of Object.keys(MODES)) if (MODES[who].includes(saved[who])) current[who] = saved[who];
  } catch {}
  return {
    read: () => ({ commands: { ...current }, options: MODES }),
    mode: () => current.worker,
    set(commands) {
      const next = { ...current };
      for (const [who, mode] of Object.entries(commands ?? {})) {
        if (!MODES[who]) throw Error('permissions.set: there is one setting, worker');
        if (!MODES[who].includes(mode)) throw Error('permissions.set: ' + who + ' must be one of: ' + MODES[who].join(', '));
        next[who] = mode;
      }
      store.write({ commands: next });
      current = next;
      notify({ type: 'permissions.changed', payload: { commands: { ...current } } });
      return { commands: { ...current }, options: MODES };
    },
  };
}

// secrets: { env(names) -> environment variables for wallet credentials allowed for shell, redact(text) }
// runLive(runId): whether that helper run is still going. voiceActive(): whether a voice call is on.
function registerShell({ add, terminal, permissions, root, placePanel, removePanel = () => {}, trackProcess = () => {}, notify = () => {},
  secrets = { env: () => ({}), redact: (text) => text }, runLive = () => false, voiceActive = () => false, onStatus = () => {},
  // reach(process): what lets the command's own scripts hand data to the book: { env, revoke }, or null.
  reach = () => null }) {
  const str = { type: 'string' }, int = { type: 'integer' }, bool = { type: 'boolean' };
  const processes = new Map();
  const waiters = new Map();   // processId -> Set of resolve
  const agentOf = (principal) => (principal?.kind === 'worker' ? 'worker' : principal?.kind === 'voice' ? 'voice' : 'owner');
  const ended = (process) => !['awaiting-approval', 'running'].includes(process.state);
  const changed = (process) => {
    notify({ type: 'shell.changed', payload: { processId: process.id, state: process.state } });
    // Each new state of a command an agent started is reported once, to be passed on to it.
    if (process.kind === 'pty' && process.reported !== process.state) {
      const previous = process.reported;
      process.reported = process.state;
      try { onStatus({ ...summary(process), previous, owner: process.owner }); } catch {}
    }
    if (ended(process)) {
      for (const resolve of waiters.get(process.id) ?? []) resolve();
      waiters.delete(process.id);
    }
  };
  const find = (processId, principal) => {
    const process = processes.get(processId);
    if (!process) throw Error('Unknown process ' + processId + '. Use shell.list.');
    // A worker sees only what it started.
    if (principal?.kind === 'worker' && process.owner !== principal.runId)
      throw Error('No permission for process ' + processId + ': it belongs to another agent');
    return process;
  };
  const summary = (process) => ({
    processId: process.id, command: process.command, cwd: process.cwd, startedBy: process.agent, interactive: process.kind === 'pty',
    state: process.state, ...(process.decision ? { decision: process.decision } : {}), visible: Boolean(process.panelId), endsWith: process.kept ? 'book' : process.endsWith, ...(process.kept ? { kept: true } : {}), ...(process.exitCode != null ? { exitCode: process.exitCode } : {}), ...(process.signal ? { signal: process.signal } : {}),
    ...(process.reason ? { reason: process.reason } : {}), panelId: process.panelId,
  });
  const output = (process) => {
    if (process.kind === 'mirror') return process.commands.map((entry) => '$ ' + entry.command + '\n' + entry.output +
      (entry.exitCode == null ? '' : (entry.output && !entry.output.endsWith('\n') ? '\n' : '') + '[exit ' + entry.exitCode + ']\n')).join('\n');
    if (!process.started) return '';
    // After the exit the output is read from what was kept then, in case the terminal has since
    // let go of the session.
    const raw = process.final ?? Buffer.from(terminal.read(process.id, 0).data, 'base64').toString('utf8');
    return secrets.redact(strip(raw));
  };
  // The agent that started a process has now seen it in this state (seen). The voice assistant may
  // also read a command a helper it dispatched started: what it saw is kept apart (voiceSeen), so
  // its notes (command-notes.cjs) do not repeat it, and the helper's own record is unchanged.
  const saw = (process, principal) => {
    const starter = principal?.kind === 'worker' ? process.agent === 'worker' && process.owner === principal.runId
      : principal?.kind === 'voice' && process.agent === 'voice';
    if (starter) process.seen = process.state;
    if (principal?.kind === 'voice') process.voiceSeen = process.state;
  };
  async function launch(process) {
    // Credentials are read from the wallet now, at launch, and exist only in the process's environment.
    const door = reach(process);
    process.unreach = door?.revoke;
    try { await terminal.start({ sessionId: process.id, cwd: process.cwd, command: process.command, env: { ...(door?.env ?? {}), ...secrets.env(process.credentials) } }); }
    catch (error) { process.unreach?.(); throw error; }
    process.started = true;
    // A command that ended before its start was acknowledged keeps the state its exit gave it.
    if (ended(process)) return;
    process.state = 'running';
    process.startedAt = new Date().toISOString();
    trackProcess({ id: process.id, label: process.title, runState: 'running', cleanup: 'pending' });
    changed(process);
  }
  terminal.on('exit', (event) => {
    const process = processes.get(event.sessionId);
    if (!process || process.kind !== 'pty') return;
    process.started = true;
    try { process.final = Buffer.from(terminal.read(process.id, 0).data, 'base64').toString('utf8'); } catch {}
    process.exitCode = event.code;
    process.signal = event.signal ?? undefined;
    process.state = process.stopRequested ? 'stopped' : event.code === 0 ? 'exited' : 'failed';
    process.endedAt = new Date().toISOString();
    process.unreach?.();
    trackProcess({ id: process.id, runState: process.stopRequested ? 'cancelled' : event.code === 0 ? 'exited' : 'failed', cleanup: 'succeeded' });
    changed(process);
  });

  add(
    'shell.run',
    { command: { type: 'string', maxLength: LIMITS.command }, title: { type: 'string', maxLength: LIMITS.title }, credentials: { type: 'array' }, show: bool },
    ['command'],
    async ({ command, title, credentials = [], show = false }, principal, context) => {
      if (credentials.length > 8 || !credentials.every((name) => typeof name === 'string')) throw Error('shell.run: credentials is a list of up to 8 wallet credential names');
      secrets.env(credentials);   // refuses here, by name, if one is unknown or not allowed for shell
      const agent = agentOf(principal);
      const text = command.trim();
      if (!text) throw Error('shell.run: the command is empty');
      const mode = agent === 'owner' ? 'allow' : permissions.mode();
      if (mode === 'off')
        throw Error('No permission for shell.run: local commands are turned off for ' + WHO[agent] + ' in this workspace (Settings, System)');
      if ([...processes.values()].filter((process) => process.kind === 'pty' && !ended(process)).length >= LIMITS.live)
        throw Error('shell.run: ' + LIMITS.live + ' processes are already running or waiting; stop one first');
      // Its owner: the run or call that asked, while it lasts; otherwise the book session.
      const endsWith = principal?.runId && runLive(principal.runId) ? 'run' : agent === 'voice' && voiceActive() ? 'call' : 'book';
      const process = { id: 'shell.' + randomUUID(), kind: 'pty', command: text, title: (title || text).slice(0, LIMITS.title), cwd: root,
        agent, owner: principal?.runId, endsWith, state: mode === 'ask' ? 'awaiting-approval' : 'running', started: false, credentials };
      processes.set(process.id, process);
      try {
        // A command runs in the background unless someone needs its widget: the user has to
        // approve it there, or the caller asked for it to be shown.
        if (mode === 'ask' || show) await reveal(process);
        if (mode === 'allow') await launch(process);
        // A call cancelled while it was starting the process does not leave it running.
        if (context?.signal?.aborted) { await stop(process, 'The call that started it was cancelled.'); throw context.signal.reason ?? Error('cancelled'); }
        else changed(process);
        if (!process.panelId) notify({ type: 'shell.background', payload: { processId: process.id, title: process.title } });
      } catch (error) {
        processes.delete(process.id);
        if (process.panelId) removePanel(process.panelId);
        throw Error('shell.run: could not start the command: ' + error.message);
      }
      saw(process, principal);
      return { ...summary(process), ...(mode === 'ask' ? { note: 'The user must approve this command in its shell widget before it runs. Call shell.wait with this processId: it returns when the user has decided and the command has ended. Never run the command again to learn its outcome.' } : {}) };
    },
    'Run a local command in the workspace folder. It runs on the user\'s machine in a shell widget on the canvas, where they see its output, can type into it and can stop it. Depending on the workspace\'s permission the command starts at once or waits for the user to approve it in the widget (state awaiting-approval). It runs in the background unless it needs the user: a command waiting for approval gets its widget at once, show: true opens the widget from the start (for something the user should watch or type into), and shell.show opens it later. Returns the processId; follow it with shell.wait or shell.read. The processId is how you learn the outcome: if a read or wait of it fails or times out, read it again (shell.read, or operation.status with the operation id in the error); never run the command again to find out what happened. credentials: names of wallet credentials allowed for shell; each is supplied to the command as the environment variable ADAM_SECRET_<NAME> (and ADAM_SECRET_<NAME>_USERNAME for a login), and its value is masked in the output.',
  );
  // Put a process's widget on the canvas (once), where the user can follow it, type and stop it.
  async function reveal(process) {
    process.panelId = await placePanel({ processId: process.id, title: process.title, command: process.command, startedBy: process.agent,
      interactive: process.kind === 'pty', ...(process.credentials?.length ? { credentials: process.credentials } : {}) },
    process.kind === 'mirror' ? 'panel.shell.voice' : process.panelId);
    return process.panelId;
  }
  add('shell.show', { processId: str }, ['processId'], async ({ processId }, principal) => {
    const process = find(processId, principal);
    await reveal(process);
    return summary(process);
  }, 'Open the shell widget of a background process on the canvas, when the user asks to see it or it needs their input. Its output so far is shown.');
  add('shell.decide', { processId: str, approved: bool }, ['processId', 'approved'], async ({ processId, approved }) => {
    const process = find(processId);
    if (process.state !== 'awaiting-approval' || process.deciding) throw Error('shell.decide: process ' + processId + ' is not waiting for approval');
    process.decision = approved ? 'approved' : 'declined';
    if (!approved) {
      process.state = 'declined';
      process.reason = 'The user declined to run this command.';
      changed(process);
      return summary(process);
    }
    // A second approval while the command is being started is refused above, not started twice.
    process.deciding = true;
    try { await launch(process); }
    catch (error) {
      process.state = 'failed';
      process.reason = 'The command could not be started: ' + error.message;
      changed(process);
    }
    finally { delete process.deciding; }
    return summary(process);
  }, 'Approve or decline a command that is waiting in its shell widget. For the user only.');
  // What to do next, for a process that has not ended.
  const pending = { 'awaiting-approval': 'Still waiting for the user to approve it in its shell widget. Call shell.wait with this processId again; it returns once they decide and the command ends. Do not run the command again.',
    running: 'Still running. Call shell.wait with this processId for its end, or shell.read for output so far.' };
  const read = (process, after = 0) => {
    const all = output(process);
    const from = Math.max(0, Math.min(after, all.length));
    const text = all.slice(from);
    return { ...summary(process), text: text.length > LIMITS.text ? text.slice(-LIMITS.text) : text, truncated: text.length > LIMITS.text, next: all.length,
      ...(pending[process.state] ? { note: pending[process.state] } : {}) };
  };
  // A read or wait that does not answer in time leaves the process alone; the error says how to
  // get its outcome without starting it again.
  const recovery = ({ processId }) => 'The process ' + processId + ' is not affected: call shell.read with processId ' + processId +
    ' for its current state, exit code and output. Do not run the command again.';
  add('shell.read', { processId: str, after: int }, ['processId'], ({ processId, after }, principal) => {
    const process = find(processId, principal);
    const result = read(process, after);
    saw(process, principal);
    return result;
  }, 'Read a process: its state (awaiting-approval, running, exited, failed, stopped or declined), whether the user approved or declined it (decision), exit code, and output so far as text. After the process has ended its final state and output stay readable. Give after (the next value from an earlier read) to get only what is new.',
  { recovery });
  add('shell.wait', { processId: str, timeoutMs: int, after: int }, ['processId'], async ({ processId, timeoutMs = 30000, after }, principal, context) => {
    const process = find(processId, principal);
    if (!ended(process)) {
      await new Promise((resolve) => {
        const set = waiters.get(processId) ?? new Set();
        waiters.set(processId, set);
        const timer = setTimeout(() => { set.delete(done); resolve(); }, Math.max(100, Math.min(timeoutMs, LIMITS.waitMs)));
        timer.unref?.();
        const done = () => { clearTimeout(timer); resolve(); };
        set.add(done);
        // The wait ends at once if the call itself is cancelled; the process is left alone.
        context?.signal?.addEventListener('abort', () => { set.delete(done); done(); }, { once: true });
      });
    }
    const result = { ...read(process, after), timedOut: !ended(process) };
    saw(process, principal);
    return result;
  }, 'Wait until a process ends (at most 50 seconds per call, default 30) and return its state, exit code and output. A wait on a command still waiting for approval returns once the user has approved it and it has ended, or declined it. timedOut true means it is still running or still waiting for approval: call shell.wait again with the same processId, never run the command again.',
  { recovery });
  add('shell.write', { processId: str, text: { type: 'string', maxLength: LIMITS.input } }, ['processId', 'text'], ({ processId, text }, principal) => {
    const process = find(processId, principal);
    if (process.kind !== 'pty') throw Error('shell.write: process ' + processId + ' is not interactive');
    if (process.state !== 'running') throw Error('shell.write: process ' + processId + ' is ' + process.state + ', not running');
    terminal.input(processId, text);
    return { written: text.length };
  }, 'Send input to a running interactive process, as if typed. End a line with \\n.');
  // Stop one process with its whole tree; resolves once it is gone.
  async function stop(process, reason) {
    if (process.state === 'awaiting-approval') {
      process.state = 'declined';
      process.reason = reason ?? 'Withdrawn before it ran.';
      changed(process);
    } else if (process.state === 'running' && process.started) {
      process.stopRequested = true;
      if (reason) process.reason = reason;
      await terminal.stop(process.id);
    }
  }
  add('shell.stop', { processId: str }, ['processId'], async ({ processId }, principal) => {
    const process = find(processId, principal);
    if (process.kind !== 'pty') throw Error('shell.stop: process ' + processId + ' cannot be stopped from here');
    await stop(process);
    return summary(process);
  }, 'Stop a running process, with everything it started, or withdraw one that is still waiting for approval.');
  add('shell.keep', { processId: str }, ['processId'], ({ processId }) => {
    const process = find(processId);
    if (process.kind !== 'pty') throw Error('shell.keep: process ' + processId + ' is not a shell process');
    process.kept = true;
    changed(process);
    return summary(process);
  }, 'Take a process over from the agent that started it: it keeps running when that run or voice call ends, until it is stopped or the book closes. For the user only.');
  // The owner ended (a run, the voice call): what it owned and the user did not keep is stopped.
  function release({ runId, call = false }, reason) {
    const owned = [...processes.values()].filter((process) => process.kind === 'pty' && !process.kept && !ended(process) &&
      (runId ? process.endsWith === 'run' && process.owner === runId : call && process.endsWith === 'call'));
    return Promise.all(owned.map((process) => stop(process, reason))).then(() => owned.map((process) => process.id));
  }
  // A shell widget stays on the canvas across restarts while its process does not. The widget's
  // own calls answer that plainly instead of failing, so an old widget is not an error.
  add('shell.resize', { processId: str, cols: int, rows: int }, ['processId', 'cols', 'rows'], ({ processId, cols, rows }) => {
    const process = processes.get(processId);
    if (process?.kind === 'pty' && process.state === 'running') terminal.resize(processId, rows, cols);
    return {};
  });
  // The widget's own read: raw PTY bytes for the terminal emulator, or the mirrored transcript.
  add('shell.view', { processId: str, after: int }, ['processId'], ({ processId, after = 0 }) => {
    const process = processes.get(processId);
    if (!process) return { processId, state: 'gone', reason: 'This process ended with an earlier session' };
    if (process.kind === 'mirror') return { ...summary(process), text: output(process), revision: process.revision };
    if (!process.started) return { ...summary(process), data: '', next: 0 };
    // Mask over the whole retained output, then cut, so a secret split across two reads is still caught.
    const all = terminal.read(processId, 0);
    const masked = Buffer.from(secrets.redact(Buffer.from(all.data, 'base64').toString('latin1')), 'latin1');
    const from = Math.max(0, Math.min(after, all.end) - all.offset);
    return { ...summary(process), data: masked.subarray(from).toString('base64'), next: all.end, truncated: after < all.offset };
  });
  add('shell.list', {}, [], (_args, principal) => [...processes.values()]
    .filter((process) => principal?.kind !== 'worker' || process.owner === principal.runId).map(summary),
  'List the processes started in this session with their state and exit code.');

  // The voice helper runs its own commands inside its sandbox; they are shown, not controlled.
  async function observe(event) {
    let mirror = processes.get(MIRROR_ID);
    if (event.phase === 'start') {
      if (!mirror) {
        mirror = { id: MIRROR_ID, kind: 'mirror', command: 'Commands run by the voice assistant', title: 'Voice assistant shell', cwd: root,
          agent: 'voice', state: 'running', commands: [], revision: 0 };
        processes.set(MIRROR_ID, mirror);
      }
      mirror.commands.push({ id: event.id, command: String(event.command ?? '').slice(0, LIMITS.command), output: '', exitCode: null });
      while (mirror.commands.length > LIMITS.mirrorCommands) mirror.commands.shift();
      mirror.state = 'running';
      mirror.exitCode = undefined;
      mirror.revision++;
      changed(mirror);
      return;
    }
    const entry = mirror?.commands.find((item) => item.id === event.id);
    if (!entry) return;
    if (event.phase === 'output') entry.output = (entry.output + String(event.text ?? '')).slice(-LIMITS.mirror);
    else if (event.phase === 'end') {
      // The finished item carries the whole output; it replaces what arrived in pieces.
      if (typeof event.output === 'string' && event.output) entry.output = event.output.slice(-LIMITS.mirror);
      entry.exitCode = event.exitCode ?? (event.status === 'completed' ? 0 : 1);
      mirror.exitCode = entry.exitCode;
      mirror.state = mirror.commands.some((item) => item.exitCode == null) ? 'running' : entry.exitCode === 0 ? 'exited' : 'failed';
      if (event.status === 'declined') mirror.reason = 'The sandbox declined the command.';
    }
    mirror.revision++;
    changed(mirror);
  }
  // A process as its starter would read it now: its summary, the end of its output, and the state
  // the starter last saw (for command-notes.cjs and agents.cjs).
  function status(processId, tail = 1500) {
    const process = processes.get(processId);
    if (!process || process.kind !== 'pty') return null;
    let text = '';
    try { text = output(process); } catch {}
    return { ...summary(process), output: text.length > tail ? '…' + text.slice(-tail) : text, seen: process.seen, voiceSeen: process.voiceSeen, owner: process.owner };
  }
  // Someone was shown these processes in their current state another way (the voice assistant
  // reading voice.dispatches or agent.sessions): it counts as their read.
  const shown = (processIds, principal) => { for (const id of processIds) { const process = processes.get(id); if (process?.kind === 'pty') saw(process, principal); } };
  // The commands a helper run started.
  const ofRun = (runId) => [...processes.values()].filter((process) => process.kind === 'pty' && process.agent === 'worker' && process.owner === runId)
    .map((process) => status(process.id));
  // Resolves when a process has ended (or at once if it has), or when signal aborts.
  function settled(processId, signal) {
    const process = processes.get(processId);
    if (!process || ended(process)) return Promise.resolve();
    return new Promise((resolve) => {
      const set = waiters.get(processId) ?? new Set();
      waiters.set(processId, set);
      const done = () => { set.delete(done); signal?.removeEventListener('abort', done); resolve(); };
      set.add(done);
      signal?.addEventListener('abort', done, { once: true });
    });
  }
  // The widgets showing these processes were deleted by the user (with their chapter): each one
  // still running is stopped, with its whole tree, whoever started it.
  function end(processIds, reason) {
    const owned = processIds.map((id) => processes.get(id)).filter((process) => process?.kind === 'pty' && !ended(process));
    return Promise.all(owned.map((process) => stop(process, reason))).then(() => owned.map((process) => process.id));
  }
  // A command the book itself runs (a connection's connector, connections.cjs). It is owned by the
  // book session and keeps one id from run to run, so one widget and one line in Processes follow
  // it. The user approved it once, in Settings; nothing asks again here.
  async function start({ id, command, title, credentials = [] }) {
    const previous = processes.get(id);
    if (previous && !ended(previous)) return summary(previous);
    secrets.env(credentials);   // refuses, by name, a credential that is unknown or not allowed for shell
    terminal.sessions?.delete(id);
    const process = { id, kind: 'pty', command, title: (title || command).slice(0, LIMITS.title), cwd: root, agent: 'connection', endsWith: 'book',
      state: 'running', started: false, credentials, ...(previous?.panelId ? { panelId: previous.panelId } : {}) };
    processes.set(id, process);
    try { await launch(process); }
    catch (error) { if (previous) processes.set(id, previous); else processes.delete(id); throw error; }
    return summary(process);
  }
  return { observe, release, end, start, status, ofRun, settled, shown, list: () => [...processes.values()].map(summary) };
}

module.exports = { MODES, DEFAULTS, LIMITS, MIRROR_ID, createPermissions, registerShell };
