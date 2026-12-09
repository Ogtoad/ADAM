function registerAssignments({ add, agents }) {
  const str = { type: 'string' };
  const bool = { type: 'boolean' };
  add(
    'agent.dispatch',
    { prompt: str, commandId: str, parentRunId: str, requireEvidenceApproval: bool, continues: str },
    ['prompt'],
    (args) => agents.dispatch(args),
  );
  add('agent.status', { runId: str }, [], ({ runId }) =>
    runId ? agents.get(runId) : { runs: agents.list() },
  );
  for (const [name, handoff] of [
    ['agent.cancelTurn', false],
    ['agent.cancelHandoff', true],
  ])
    add(name, { runId: str, turnId: str }, ['runId', 'turnId'], (args) =>
      agents.cancel(args, handoff),
    );
  add(
    'agent.confirmTool',
    { runId: str, turnId: str, toolCallId: str, approved: bool },
    ['runId', 'turnId', 'toolCallId', 'approved'],
    (args) => {
      const run = agents.get(args.runId);
      if (!run) throw Error('Unknown assignment');
      agents.confirmTool(run, args);
      return agents.get(args.runId);
    },
  );
}

module.exports = { registerAssignments };
