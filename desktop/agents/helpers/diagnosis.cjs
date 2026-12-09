function registerRunDiagnosis({ add, agents, models, sources, user, scope, send }) {
  const str = { type: 'string' };
  const int = { type: 'integer' };
  // Why a delegated run ended the way it did: where it stopped, the error, what it had done,
  // and what changed in the workspace meanwhile, so a failure can be explained and a retry judged.
  const tail = (text, max) => { const value = String(text ?? ''); return value.length > max ? '…' + value.slice(-max) : value; };
  function diagnose(runId) {
    const run = agents.get(runId);
    if (!run) throw Error('Unknown run ' + runId + '. Use agent.status to list runs.');
    const tools = (run.tools ?? []).map((tool) => ({ tool: tool.toolName, status: tool.status, ...(tool.pastTenseMessage ? { outcome: tool.pastTenseMessage } : {}) }));
    const lastTool = tools.at(-1);
    const ended = ['complete', 'error', 'cancelled'].includes(run.state);
    const stage = !ended ? (run.inferenceActive ? 'still running: the model is working' : 'still running')
      : run.state === 'complete' ? 'finished'
        : run.errorType === 'deadline' ? 'ran out of time'
          : run.cancelRequested || run.state === 'cancelled' ? 'cancelled' + (lastTool ? ' after ' + lastTool.tool : '')
            : run.admission === 'pending' ? 'before it started: ' + (run.errorType === 'modelUnavailable' ? 'no provider is configured for helpers' : 'it was never started')
              : lastTool ? 'after its tool call ' + tools.length + ' (' + lastTool.tool + ', ' + lastTool.status + ')'
                : run.output ? 'while writing its answer' : 'before the provider produced any output';
    const since = Date.parse(run.created);
    const changes = sources.recent(user, { selector: { scope }, limit: 200 })
      .filter((event) => Date.parse(event.utcTime) >= since && ['source.entry.changed', 'canvas.updated'].includes(event.type))
      .slice(0, 40).map((event) => ({ time: event.utcTime, type: event.type, ...(event.subject?.sourceId ? { sourceId: event.subject.sourceId, entryId: event.subject.entryId, op: event.payload?.op } : {}) }));
    const canChangeFiles = models.stepsBy(run.route ?? run.role, run.selection) === 'provider';
    return {
      runId, role: run.role, assignment: run.prompt.slice(0, 600), state: run.state, stage,
      ...(run.error ? { error: run.error, errorType: run.errorType } : {}),
      started: run.created, ...(run.modifiedAt ? { lastActivity: run.modifiedAt } : {}),
      // Where it ran: in Adam's own process, on the provider routed for its role.
      ranOn: models.routeFor(run.route ?? run.role, run.selection) + ', in Adam\'s own process' + (models.routeFor(run.route ?? run.role, run.selection) !== 'openai' && models.stepsBy(run.route ?? run.role, run.selection) === 'adam' ? ', each step run by Adam' : ''),
      tools, toolCalls: tools.filter((tool) => tool.tool !== 'workspace.recent').length, output: tail(run.output, 1500),
      // The run's last recorded events, in order; agent.logs has the whole log.
      events: agents.logTail(runId, 'events', 15).map((entry) => entry.at.slice(11, 19) + ' ' + entry.text.slice(0, 300)),
      changedMeanwhile: changes,
      limits: canChangeFiles ? 'A helper works in the workspace folder with its provider\'s own file and command tools, and in Adam through its tools (canvas, widgets, sources, shell.run with approval).'
        : 'This helper\'s model has no file or command tools of its own; it acts only through its Adam tools (canvas, widgets, sources, shell.run with approval).',
      retry: run.state === 'complete' ? 'Not needed.'
        : run.errorType === 'deadline' ? 'It ran out of time; a smaller or clearer assignment may finish.'
          : /sandbox|file|script|folder|directory/i.test(run.prompt) && !canChangeFiles ? 'If the assignment was to change files, retrying the same way will fail again: do it with your own shell or run_command instead.'
            : run.errorType === 'hostRestart' || run.errorType === 'hostShutdown' ? 'Adam stopped while it worked; the same assignment can be dispatched again.'
              : 'The same assignment may fail the same way; read the error and the run\'s log (agent.logs) first.',
    };
  }
  add('agent.diagnose', { runId: str }, ['runId'], ({ runId }) => diagnose(runId),
    'Explain how a delegated run ended: the stage it stopped at, the specific error, the provider it ran on, the tools it called and their outcome, the end of its output and its last logged events, what changed in the workspace while it ran, what such a helper cannot do, and whether a retry makes sense.');
  add('agent.logs', { runId: str, stream: { type: 'string', enum: ['all', 'events', 'output'] }, after: int, limit: int }, ['runId'], ({ runId, stream = 'all', after = 0, limit = 200 }) => {
    if (!agents.get(runId)) throw Error('Unknown run ' + runId + '. Use agent.status to list runs.');
    const page = agents.logs(runId, { stream, after, limit });
    return { runId, stream, total: page.total, next: page.next,
      entries: page.entries.map((entry) => ({ seq: entry.seq, at: entry.at, stream: entry.stream, text: entry.text })),
      ...(page.total ? {} : { note: 'Nothing was logged for this run on that stream.' }) };
  }, 'Read a delegated run\'s full log, kept in the workspace: events (dispatched, started, the provider call, each tool call and its result, how it ended) and the text it wrote, in order with times. stream narrows it (all, events, output); after and limit page through it using next.');
  add('agent.show', { runId: str }, ['runId'], ({ runId }) => {
    const run = agents.get(runId);
    if (!run) throw Error('Unknown run ' + runId + '. Use agent.status to list runs.');
    send({ type: 'run.attention', payload: { runId, label: run.prompt?.slice(0, 120) ?? 'Managed worker', reason: 'Shown on request' } });
    return { runId, shown: true };
  }, 'Open the panel of a delegated run on the canvas, when the user asks to see what it is doing. Runs otherwise work in the background.');
  return diagnose;
}

module.exports = { registerRunDiagnosis };
