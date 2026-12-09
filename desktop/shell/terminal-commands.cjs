function registerTerminal({ add, terminal, settings, adapters, agents }) {
  const str = { type: 'string' };
  const int = { type: 'integer' };
  add('terminal.open', { sessionId: str }, [], async ({ sessionId }) => {
    // A session that is running is reused; one that ended (or is unknown after a restart) starts
    // again under the same id, so the panel that shows it keeps working.
    const known = sessionId ? terminal.sessions.get(sessionId) : null;
    if (known?.running) return { sessionId };
    if (known) terminal.sessions.delete(sessionId);
    const meta = await terminal.start({ cwd: settings.root, sessionId });
    adapters.upsertProcess({
      id: meta.sessionId,
      label: 'User shell',
      runState: 'running',
      cleanup: 'pending',
    });
    return meta;
  });
  add('terminal.read', { sessionId: str, after: int }, ['sessionId'], ({ sessionId, after }) => {
    const run = agents.get(sessionId);
    if (run) {
      const buffer = Buffer.from(run.output || run.error || '');
      const offset = Math.max(0, Math.min(after || 0, buffer.length));
      return {
        text: buffer.subarray(offset).toString(),
        next: buffer.length,
        truncated: false,
        exited: run.state !== 'running',
      };
    }
    const r = terminal.read(sessionId, after || 0);
    return {
      text: Buffer.from(r.data, 'base64').toString(),
      next: r.end,
      truncated: r.gap,
      exited: !r.running,
    };
  });
  add('terminal.write', { sessionId: str, text: str }, ['sessionId', 'text'], (a) =>
    terminal.input(a.sessionId, a.text),
  );
  add(
    'terminal.resize',
    { sessionId: str, cols: int, rows: int },
    ['sessionId', 'cols', 'rows'],
    (a) => terminal.resize(a.sessionId, a.rows, a.cols),
  );
  add('terminal.stop', { sessionId: str }, ['sessionId'], (a) => terminal.stop(a.sessionId));
}

module.exports = { registerTerminal };
