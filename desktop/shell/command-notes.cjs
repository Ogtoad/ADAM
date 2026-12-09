// What becomes of a command reaches the voice call without the assistant's asking, at the right
// moment, as a developer note tied to the command:
//
//   ADAM_COMMAND {"processId":"shell.…","command":"git status …","state":"exited","decision":"approved","exitCode":0,"output":"…","note":"…"}
//
// A command has a starter, and the call hears about two kinds:
//  - the voice assistant's own commands: when the user approves or declines one in its shell widget,
//    and when it ends (starting it told the assistant the rest);
//  - commands of a helper the voice dispatched (the helper run, or a helper it started, belongs to a
//    voice.dispatch): once such a command waits for the user's approval the assistant could not
//    know why the work is waiting, so the call hears that it waits, then the decision and its end.
//    The note also carries startedBy "helper", the dispatchId, the start of the assignment and the
//    runId. Helper commands that run without asking are the helper's own business: its result
//    reports them. When the dispatch is cancelled its notes stop, those not yet sent included.
//
// A change is held for a moment (settleMs) so that an approval followed at once by the command's end
// is one note with the outcome, not two. The note is built from the process as it is when it is
// sent, so it is never older than what the process shows. It is not sent when the assistant has
// already seen that state (its own read or wait of the process, or a listing that showed it waiting,
// voiceSeen), nor twice for the same state. A note for a call that is no longer active is kept,
// newest per command, and handed to the next call while it is still news, marked late: a helper's
// command only while its dispatch is still running (once it has ended its ADAM_RESULT says the rest).
const LIMITS = { kept: 10, command: 80, assignment: 120, output: 1500 };

// voice: { active(), note(text) -> whether the call took it }. status(processId): the process as
// shell.cjs reports it now, with voiceSeen (the state the assistant last saw) and output (its tail).
// toolName(operation): the assistant's own name for a host operation (shell.wait -> wait_process).
// dispatchOf(process): for a command a helper started, the voice dispatch that helper belongs to,
// { dispatchId, assignment, runId, state: running | done | failed | cancelled }, or null.
function createCommandNotes({ voice, status, toolName = (operation) => operation, settleMs = 250, dispatchOf = () => null }) {
  const timers = new Map();      // processId -> timer of a change not yet sent
  const sent = new Map();        // processId -> the state last handed to a call
  const kept = new Map();        // processId -> true: a change that found no active call
  // Whose command this is for the call: { voice: true }, { dispatch }, or null (not the call's).
  const starter = (process) => {
    if (process.startedBy === 'voice') return { voice: true };
    if (process.startedBy !== 'worker') return null;
    const dispatch = dispatchOf(process);
    return dispatch && dispatch.state !== 'cancelled' ? { dispatch } : null;
  };
  // Nothing to say: the process is gone, it is no longer the call's, or the assistant knows its state.
  const quiet = (processId, late) => {
    const current = status(processId);
    if (!current || current.voiceSeen === current.state || sent.get(processId) === current.state) return true;
    const who = starter(current);
    return !who || (late && who.dispatch && who.dispatch.state !== 'running');
  };
  const voiceAdvice = (process) => {
    const wait = toolName('shell.wait'), read = toolName('shell.read');
    if (process.state === 'running') return 'The user approved your command and it is running now. Use ' + wait + ' with this processId to learn how it ends; do not ask for approval again or run it again.';
    if (process.state === 'declined') return process.decision === 'declined'
      ? 'The user declined your command in its shell widget; it did not run. Tell the user and go on without it; do not run it again unless they ask.'
      : 'Your command was withdrawn before it ran: ' + (process.reason ?? 'it is no longer waiting') + ' Do not assume it ran.';
    const how = process.decision === 'approved' ? 'The user approved your command and it ' : 'Your command ';
    if (process.state === 'exited') return how + 'finished with exit code 0. Its output is below (' + read + ' with this processId has all of it). Carry on with what you were doing; do not run it again or ask for approval again.';
    if (process.state === 'failed') return how + (process.exitCode != null ? 'finished with exit code ' + process.exitCode : 'could not run' + (process.reason ? ': ' + process.reason : '')) +
      '. Its output is below. Tell the user what happened before deciding whether to try something else.';
    if (process.state === 'stopped') return how + 'was stopped before it finished' + (process.reason ? ': ' + process.reason : '') + '. Its output so far is below.';
    return 'Your command is now ' + process.state + '.';
  };
  const helperAdvice = (process) => {
    const again = ' Do not run the command yourself or dispatch the assignment again.';
    const result = ' The helper carries on, and its result reaches you as usual.';
    if (process.state === 'awaiting-approval') return 'A helper doing the assignment you dispatched (dispatchId below) started this command, and it is waiting for the user to approve or decline it in its shell widget on the canvas; ' +
      'the helper\'s work waits until they decide. Tell the user briefly what the work is waiting for. Only the user can approve it there: never say that you approved it or that it was approved before this note says so.' + again;
    if (process.state === 'running') return 'The user approved the helper\'s command in its shell widget and it is running now.' + result + again;
    if (process.state === 'declined') return process.decision === 'declined'
      ? 'The user declined the helper\'s command in its shell widget; it did not run.' + result + ' Do not run it yourself or dispatch the work again unless the user asks.'
      : 'The helper\'s command was withdrawn before it ran: ' + (process.reason ?? 'it is no longer waiting') + result;
    const how = process.decision === 'approved' ? 'The user approved the helper\'s command and it ' : 'The helper\'s command ';
    if (process.state === 'exited') return how + 'finished with exit code 0.' + result + again;
    if (process.state === 'failed') return how + (process.exitCode != null ? 'finished with exit code ' + process.exitCode : 'could not run' + (process.reason ? ': ' + process.reason : '')) + '.' + result + again;
    if (process.state === 'stopped') return how + 'was stopped before it finished' + (process.reason ? ': ' + process.reason : '') + '.' + result;
    return 'The helper\'s command is now ' + process.state + '.' + result;
  };
  const clip = (text, max) => (text.length > max ? text.slice(0, max) + '…' : text);
  const noteOf = (process, who, late) => {
    const output = process.state === 'running' || process.state === 'declined' || process.state === 'awaiting-approval' ? undefined : String(process.output ?? '').slice(-LIMITS.output);
    const dispatch = who.dispatch;
    return 'ADAM_COMMAND ' + JSON.stringify({ processId: process.processId, command: clip(process.command, LIMITS.command), state: process.state,
      ...(process.decision ? { decision: process.decision } : {}), ...(process.exitCode != null ? { exitCode: process.exitCode } : {}),
      ...(process.signal ? { signal: process.signal } : {}), ...(process.reason ? { reason: process.reason } : {}),
      ...(output !== undefined ? { output } : {}),
      ...(dispatch ? { startedBy: 'helper', dispatchId: dispatch.dispatchId, assignment: clip(String(dispatch.assignment ?? ''), LIMITS.assignment), runId: dispatch.runId } : {}),
      ...(late ? { late: true } : {}), note: dispatch ? helperAdvice(process) : voiceAdvice(process) });
  };
  async function send(processId, late) {
    if (quiet(processId, late)) { kept.delete(processId); return true; }
    const process = status(processId);
    if (!voice.active()) { kept.set(processId, true); trim(); return false; }
    const took = await voice.note(noteOf(process, starter(process), late)).catch(() => false);
    if (took === false) { kept.set(processId, true); trim(); return false; }
    sent.set(processId, process.state);
    kept.delete(processId);
    return true;
  }
  const trim = () => { while (kept.size > LIMITS.kept) kept.delete(kept.keys().next().value); };
  const hold = (processId) => {
    clearTimeout(timers.get(processId));
    const timer = setTimeout(() => { timers.delete(processId); send(processId, false).catch(() => {}); }, settleMs);
    timer.unref?.();
    timers.set(processId, timer);
  };
  return {
    // A state change from shell.cjs (onStatus): only what the assistant does not already know.
    observe(change) {
      const ended = !['awaiting-approval', 'running'].includes(change.state);
      const decided = change.previous === 'awaiting-approval';
      if (change.startedBy === 'voice') {
        // Starting it told the assistant its first state: a decision, and an end, are news.
        if (decided || ended) hold(change.processId);
        return;
      }
      if (change.startedBy !== 'worker' || !starter(change)) return;
      // A helper's command concerns the call once it waits for the user: that, then what follows.
      if (change.state === 'awaiting-approval' || decided || change.decision) hold(change.processId);
    },
    // A call has attached: what it missed, if the assistant has not seen it since.
    async flush() {
      let handed = 0;
      for (const processId of [...kept.keys()]) {
        if (!voice.active()) break;
        if (quiet(processId, true)) { kept.delete(processId); continue; }
        if (await send(processId, true)) handed++;
      }
      return handed;
    },
    pending: () => kept.size + timers.size,
  };
}

module.exports = { createCommandNotes, LIMITS };
