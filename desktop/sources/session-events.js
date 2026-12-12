// What an AHP action says happened in a session, in one vocabulary for everyone who follows
// sessions: the tool-call face (agents/helpers/session-view.cjs, agent.follow) and the journal
// (managed-projector.js, the session.* signals). Text as it streams (chat/delta) is not here:
// each of them merges it its own way.
const bare = (uri) => uri?.replace('ahp-session:/', '');
const events = {
  'chat/turnStarted': (action) => ({ type: 'started', prompt: action.message?.text?.slice(0, 400) }),
  'chat/toolCallStart': (action) => ({ type: 'tool.started', tool: action.displayName || action.toolName, toolCallId: action.toolCallId }),
  'chat/toolCallReady': (action) => (action.confirmationTitle ? { type: 'tool.waiting', toolCallId: action.toolCallId, title: action.confirmationTitle } : null),
  'chat/toolCallConfirmed': (action) => ({ type: action.approved ? 'tool.approved' : 'tool.declined', toolCallId: action.toolCallId }),
  'chat/toolCallComplete': (action) => ({ type: action.result?.success ? 'tool.finished' : 'tool.failed', toolCallId: action.toolCallId, outcome: action.result?.pastTenseMessage }),
  'chat/turnComplete': () => ({ type: 'completed' }),
  'chat/turnCancelled': () => ({ type: 'cancelled' }),
  'chat/error': (action) => ({ type: 'failed', error: action.part?.error?.message }),
  'session/childAdded': (action) => ({ type: 'child.added', child: bare(action.child?.resource), title: action.child?.title }),
  'session/childUpdated': (action) => ({ type: 'child.' + (action.changes?.state ?? 'updated'), child: bare(action.child), ...(action.changes?.error ? { error: action.changes.error } : {}) }),
};
const sessionEvent = (action) => events[action?.type]?.(action) ?? null;

// The signals a session's events are journaled as, and which signal an event is.
//   session.started   it began                                  { title }
//   session.tool      a tool call: event started | waiting | approved | declined | finished | failed
//                                                               { event, toolCallId, tool?, title?, outcome? }
//   session.child     a helper it started: event added | <state> { event, child, title?, error? }
//   session.command   a shell command it started (shell/shell.cjs; not an AHP action, published by the
//                     workspace): event started | waiting (for the user's approval) | approved |
//                     declined | ended                          { event, processId, state?, exitCode?, panelId? }
//   session.ended     outcome completed | cancelled | failed    { outcome, error? }
// Every payload has runId, role, sequence (the AHP action's), and parentRunId and origin where the
// session has them (a voice dispatch's origin is its dispatchId).
const SESSION_SIGNALS = ['session.started', 'session.tool', 'session.child', 'session.command', 'session.ended'];
const clip = (text, max) => (typeof text === 'string' && text ? text.slice(0, max) : undefined);
function sessionSignal(action) {
  const event = sessionEvent(action);
  if (!event) return null;
  const { type, prompt, ...rest } = event;
  const body = Object.fromEntries(Object.entries({ ...rest, title: clip(rest.title, 160), outcome: clip(rest.outcome, 240), error: clip(rest.error, 400) })
    .filter(([, value]) => value !== undefined));
  if (type === 'started') return { type: 'session.started', payload: {} };
  if (type.startsWith('tool.')) return { type: 'session.tool', payload: { event: type.slice(5), ...body } };
  if (type.startsWith('child.')) return { type: 'session.child', payload: { event: type.slice(6), ...body } };
  return { type: 'session.ended', payload: { outcome: type, ...body } };
}

// What a new state of a session's shell command is, as session.command's payload.
function commandSignal({ processId, state, previous, exitCode, panelId }) {
  const event = state === 'awaiting-approval' ? 'waiting' : state === 'declined' ? 'declined'
    : state === 'running' ? (previous === 'awaiting-approval' ? 'approved' : 'started') : 'ended';
  return { event, processId, ...(event === 'ended' ? { state, ...(exitCode != null ? { exitCode } : {}) } : {}), ...(panelId ? { panelId } : {}) };
}

module.exports = { commandSignal, sessionEvent, sessionSignal, SESSION_SIGNALS };
