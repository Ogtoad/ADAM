const { randomUUID } = require('node:crypto');

async function coordinate(
  { agents, waitResult, send },
  prompt,
  commandId = randomUUID(),
  signal,
  beforeAdmission,
  // continues: the run of the task this assignment follows up, if it is one.
  continues = null,
  // route: the model route of the run, when not its role's own ('wake').
  route = null,
  selection = null,
) {
  const runs = [];
  const stopping = new Map();
  function cancel() {
    for (const { runId, turnId } of runs) {
      const current = agents.get(runId);
      if (!current || stopping.has(runId)) continue;
      if (current.state !== 'running') continue;
      // ManagedAgents records the cancellation and aborts the run's provider call.
      stopping.set(
        runId,
        agents.cancel({ runId, turnId }, true).catch(() => {}),
      );
    }
  }
  async function start(assignment) {
    if (beforeAdmission) await beforeAdmission();
    signal?.throwIfAborted();
    const run = await agents.dispatch(assignment);
    runs.push(run);
    if (signal?.aborted) cancel();
    signal?.throwIfAborted();
    return run;
  }

  signal?.throwIfAborted();
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    // One run does the assignment: the worker has the tools, so nothing plans for it first.
    const worker = await start({ prompt, commandId: 'work-' + commandId, ...(continues ? { continues } : {}), ...(route ? { route } : {}), ...(selection ? { selection } : {}) });
    signal?.throwIfAborted();
    send({
      type: 'worker.dispatched',
      subject: { kind: 'run', id: worker.runId },
      payload: { runId: worker.runId, label: prompt },
    });
    const result = await waitResult(worker.runId, signal);
    signal?.throwIfAborted();
    return result;
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (signal?.aborted) await Promise.all(stopping.values());
  }
}

module.exports = { coordinate };
