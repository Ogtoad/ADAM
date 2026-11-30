const actions = new Map([
  ['chat/turnStarted', 'running'],
  ['chat/toolCallStart', 'running'],
  ['chat/toolCallReady', 'running'],
  ['chat/toolCallConfirmed', 'running'],
  ['chat/toolCallComplete', 'running'],
  ['chat/turnComplete', 'complete'],
  ['chat/error', 'error'],
  ['chat/turnCancelled', 'cancelled'],
]);
const runStates = { complete: 'exited', error: 'failed', cancelled: 'cancelled' };

function createManagedProjector({ sources, adapters, agents, scope, host, onOutput }) {
  sources.db.exec(`
    CREATE TABLE IF NOT EXISTS live_managed_cursor (
      workspace_id TEXT PRIMARY KEY, sequence INTEGER NOT NULL
    );
  `);
  const checkpoint = sources.db.prepare('SELECT sequence FROM live_managed_cursor WHERE workspace_id=?');
  const advance = sources.db.prepare(`
    INSERT INTO live_managed_cursor VALUES (?,?)
    ON CONFLICT(workspace_id) DO UPDATE SET sequence=excluded.sequence
  `);
  const currentPosition = () => checkpoint.get(scope.workspaceId)?.sequence ?? 0;
  const fact = (run, type, payload) => sources.publish(host, {
    type, scope, subject: { kind: 'run', id: run.runId }, payload,
  });

  function projectAction(run, envelope) {
    const { action, channel, serverSeq } = envelope;
    if (serverSeq <= currentPosition()) return;
    const state = actions.get(action.type);
    if (state) {
      const origin = { protocol: 'ahp', channel, sequence: serverSeq, action: action.type };
      const tool = action.toolCallId ? { id: action.toolCallId, ...(action.toolName ? { name: action.toolName } : {}) } : null;
      fact(run, 'agent.changed', { runId: run.runId, state, origin, ...(tool ? { tool } : {}) });
      if (action.type === 'chat/turnComplete') {
        fact(run, 'worker.result.ready', { runId: run.runId, state, origin,
          result: { kind: 'worker.result', id: run.runId } });
      }
    }
    advance.run(scope.workspaceId, serverSeq);
  }

  function projectRun(run) {
    // A run is a provider call in the host, with no process tree to tear down, so its row
    // carries no cleanup state: its run state is the whole story.
    const entry = { id: run.runId, kind: 'subagent', label: run.prompt.trim().slice(0, 160),
      runState: runStates[run.state] ?? 'running', taskId: run.runId,
      ...(run.parentRunId ? { parentRunId: run.parentRunId } : {}),
      // What it is doing now (thinking, calling a tool, waiting for approval), for the live list.
      ...(typeof agents.activity === 'function' ? { activity: agents.activity(run) } : {}),
      ...(run.state === 'complete' ? { result: { kind: 'worker.result', id: run.runId } } : {}),
      ...(run.state === 'error' && run.error ? { detail: run.error.slice(-1024) } : {}) };
    adapters.setProcess(entry);
  }

  function reconcile() {
    const earliest = currentPosition();
    const latest = agents.seq();
    if (latest < earliest) throw new Error('AHP action store restarted behind the workspace projection');
    const runs = new Map(agents.db.prepare('SELECT id,body FROM runs').all()
      .map(({ id, body }) => [id, JSON.parse(body)]));
    const runsByChannel = new Map([...runs.values()].flatMap((run) => [[run.chatUri, run], [run.sessionUri, run]]));
    sources.transaction(() => {
      for (const { seq, channel, action } of agents.db.prepare('SELECT seq,channel,action FROM actions WHERE seq>? ORDER BY seq').iterate(earliest)) {
        const run = runsByChannel.get(channel);
        if (!run) throw new Error('AHP action has no owning session');
        projectAction(run, { serverSeq: seq, channel, action: JSON.parse(action) });
      }
      for (const run of runs.values()) projectRun(run);
    });
  }

  function project(run, envelope) {
    // A callback can be interrupted after AHP commits. Recover the omitted actions before
    // acknowledging a later action and derive the source rows from current session state.
    if (envelope && envelope.serverSeq > currentPosition() + 1) reconcile();
    sources.transaction(() => {
      if (envelope) projectAction(run, envelope);
      projectRun(run);
    });
    if (envelope?.action.type === 'chat/delta') onOutput?.({
      type: 'agent.output', subject: { kind: 'run', id: run.runId },
      payload: { runId: run.runId, channel: envelope.channel, sequence: envelope.serverSeq },
    });
  }

  return { project, reconcile };
}

module.exports = { createManagedProjector };
