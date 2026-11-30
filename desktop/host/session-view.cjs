// Live visibility of agent sessions for whoever orchestrates them: the session tree (who asked,
// parent and children), what each is doing now, and a way to follow one as it happens. The same
// records AHP serves over the socket; these are the tool-call face of them, for models that
// cannot hold a subscription (the voice helper, a worker, an outside MCP client).
const terminal = new Set(['complete', 'error', 'cancelled']);

// shown(processIds, principal): the caller was shown these commands waiting for approval.
function createSessionView({ agents, shown = () => {} }) {
  const tail = (text, max) => { const value = String(text ?? ''); return value.length > max ? '…' + value.slice(-max) : value; };
  function node(run, { detail = false, principal } = {}) {
    const tools = (run.tools ?? []).filter((tool) => tool.toolName !== 'workspace.recent');
    // A command waiting for the user's approval is what such a session is waiting on.
    const asked = agents.awaitingApproval?.(run) ?? [];
    if (asked.length && principal) shown(asked.map((command) => command.processId), principal);
    return {
      runId: run.runId, sessionUri: run.sessionUri, role: run.role, title: run.prompt.trim().slice(0, 120),
      state: run.state, activity: agents.activity(run), started: run.created, lastActivity: run.modifiedAt ?? run.created,
      ...(run.parentRunId ? { parentRunId: run.parentRunId } : {}), ...(run.origin ? { origin: run.origin } : {}),
      toolCalls: tools.length,
      ...(asked.length ? { awaitingApproval: asked } : {}),
      ...(run.error ? { error: run.error } : {}),
      ...(detail ? {
        tools: tools.slice(-30).map((tool) => ({ tool: tool.displayName || tool.toolName, status: tool.status, ...(tool.pastTenseMessage ? { outcome: tool.pastTenseMessage } : {}) })),
        output: tail(run.output, 2000),
      } : run.output ? { outputTail: tail(run.output, 200) } : {}),
    };
  }
  // Which runs a caller may see: an orchestrator (the user, the voice helper, a client allowed to
  // see sessions) sees them all; a worker sees itself and the helpers it started.
  const visible = (principal) => (run) => principal?.kind !== 'worker' || run.runId === principal.runId || run.parentRunId === principal.runId;

  function tree({ runId, origin, running = false, limit = 30 } = {}, principal) {
    const all = agents.list().filter(visible(principal));
    const children = new Map();
    for (const run of all) if (run.parentRunId) children.set(run.parentRunId, [...(children.get(run.parentRunId) ?? []), run]);
    const build = (run, detail) => ({ ...node(run, { detail, principal }), children: (children.get(run.runId) ?? []).reverse().map((child) => build(child, false)) });
    if (runId) {
      const run = all.find((item) => item.runId === runId);
      if (!run) throw Error('Unknown session ' + runId + '. agent.sessions without runId lists the sessions you can see.');
      return build(run, true);
    }
    const roots = all.filter((run) => !run.parentRunId || !all.some((item) => item.runId === run.parentRunId))
      .filter((run) => (!origin || run.origin === origin) && (!running || !terminal.has(run.state) || (children.get(run.runId) ?? []).some((child) => !terminal.has(child.state))))
      .slice(0, Math.max(1, Math.min(limit, 100)));
    // Sessions one request created (the runs of one voice dispatch) are grouped.
    const groups = [];
    for (const run of roots) {
      const key = run.origin ?? run.runId;
      let group = groups.find((item) => item.key === key);
      if (!group) groups.push(group = { key, ...(run.origin ? { origin: run.origin } : {}), sessions: [] });
      group.sessions.push(build(run, false));
    }
    for (const group of groups) group.sessions.reverse();
    return { groups: groups.map(({ key, ...group }) => group), running: all.filter((run) => !terminal.has(run.state)).length,
      ...(groups.length ? {} : { note: running ? 'Nothing is running.' : 'No sessions yet.' }) };
  }

  // A session's activity since a cursor, condensed: tool calls starting and finishing, text as it
  // streams (merged), children added and ending, and the end with its result or error.
  async function follow({ runId, after = 0, waitSeconds = 0, limit = 200 }, principal, signal) {
    const run = agents.get(runId);
    if (!run || !visible(principal)(run)) throw Error('Unknown session ' + runId + '. agent.sessions lists the sessions you can see.');
    const channels = [run.chatUri, run.sessionUri];
    let actions = agents.actionsSince(channels, after, limit);
    const wait = Math.max(0, Math.min(waitSeconds, 25));
    if (!actions.length && wait && !terminal.has(run.state)) {
      await new Promise((resolve) => {
        const done = () => { clearTimeout(timer); agents.off('action', seen); signal?.removeEventListener('abort', done); resolve(); };
        const seen = (envelope) => { if (channels.includes(envelope.channel)) setTimeout(done, 100); };
        const timer = setTimeout(done, wait * 1000);
        agents.on('action', seen);
        signal?.addEventListener('abort', done, { once: true });
      });
      actions = agents.actionsSince(channels, after, limit);
    }
    const events = [];
    for (const { serverSeq, action } of actions) {
      const last = events.at(-1);
      if (action.type === 'chat/delta') {
        if (last?.type === 'text') { last.text += action.content; last.seq = serverSeq; } else events.push({ seq: serverSeq, type: 'text', text: action.content });
        continue;
      }
      const entry = {
        'chat/turnStarted': () => ({ type: 'started', prompt: action.message?.text?.slice(0, 400) }),
        'chat/toolCallStart': () => ({ type: 'tool.started', tool: action.displayName || action.toolName, toolCallId: action.toolCallId }),
        'chat/toolCallReady': () => (action.confirmationTitle ? { type: 'tool.waiting', toolCallId: action.toolCallId, title: action.confirmationTitle } : null),
        'chat/toolCallConfirmed': () => ({ type: action.approved ? 'tool.approved' : 'tool.declined', toolCallId: action.toolCallId }),
        'chat/toolCallComplete': () => ({ type: action.result?.success ? 'tool.finished' : 'tool.failed', toolCallId: action.toolCallId, outcome: action.result?.pastTenseMessage }),
        'chat/turnComplete': () => ({ type: 'completed' }),
        'chat/turnCancelled': () => ({ type: 'cancelled' }),
        'chat/error': () => ({ type: 'failed', error: action.part?.error?.message }),
        'session/childAdded': () => ({ type: 'child.added', child: action.child?.resource?.replace('ahp-session:/', ''), title: action.child?.title }),
        'session/childUpdated': () => ({ type: 'child.' + (action.changes?.state ?? 'updated'), child: action.child?.replace('ahp-session:/', ''), ...(action.changes?.error ? { error: action.changes.error } : {}) }),
      }[action.type]?.();
      if (entry) events.push({ seq: serverSeq, ...entry });
    }
    for (const event of events) if (event.type === 'text' && event.text.length > 4000) event.text = '…' + event.text.slice(-4000);
    const current = agents.get(runId);
    const asked = agents.awaitingApproval?.(current) ?? [];
    if (asked.length && principal) shown(asked.map((command) => command.processId), principal);
    return { runId, state: current.state, activity: agents.activity(current), ...(asked.length ? { awaitingApproval: asked } : {}), events, cursor: actions.at(-1)?.serverSeq ?? after,
      done: terminal.has(current.state), ...(terminal.has(current.state) && current.state === 'complete' ? { result: tail(current.output, 4000) } : {}),
      ...(current.error ? { error: current.error } : {}) };
  }
  return { tree, follow, node };
}

function registerSessionView({ add, view }) {
  const str = { type: 'string' };
  const int = { type: 'integer' };
  add('agent.sessions', { runId: str, origin: str, running: { type: 'boolean' }, limit: int }, [], (a, principal) => view.tree(a, principal),
    'The agent sessions you can see as a tree: each with its state, what it is doing now (thinking, calling a tool, writing its answer, waiting for approval; awaitingApproval lists a command it started that waits for the user to approve it in its shell widget), its tool calls and the end of its output, and its children. Sessions one request created are grouped by origin; a voice dispatch\'s origin is its dispatchId. runId gives one session in detail; running true only what is still going.');
  add('agent.follow', { runId: str, after: int, waitSeconds: int, limit: int }, ['runId'], (a, principal, context) => view.follow(a, principal, context?.signal),
    'Follow one session live: what happened since the cursor of your previous call (tool calls starting and finishing, text as it streams, children added and ending, completion with its result, failure with its error), with a new cursor. waitSeconds (at most 25) waits for something new when nothing has happened yet. Call again with the cursor until done is true.',
    { timeoutMs: 40_000 });
}

module.exports = { createSessionView, registerSessionView };
