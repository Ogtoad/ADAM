// Results of work the voice assistant dispatched. Every dispatch ends in exactly one report to
// the assistant: spoken, or as an ADAM_RESULT note. If no call is active when the work ends,
// or the report cannot be handed over, it is kept and delivered when the next call attaches,
// so a finished or failed dispatch is never silent.
const LIMITS = { kept: 20, text: 8192 };

function createVoiceResults({ voice, notify = () => {} }) {
  const waiting = [];
  const note = (report, late) => 'ADAM_RESULT ' + JSON.stringify({ dispatchId: report.dispatchId,
    ...(report.error ? { error: report.error } : { output: report.output }), ...(late ? { late: true, assignment: report.assignment } : {}) });
  async function hand(report, late) {
    if (!voice.active()) return false;
    try {
      // A result that arrives late is a note: the assistant decides how to bring it up.
      const sent = report.speak && !report.error && !late ? await voice.say(report.output, report.callId) : await voice.note(note(report, late));
      return sent !== false;
    } catch { return false; }
  }
  return {
    // report: { dispatchId, assignment, output } or { dispatchId, assignment, error }, with speak.
    async deliver(report) {
      const clean = { ...report, ...(report.output !== undefined ? { output: String(report.output || 'The work finished without output.').slice(0, LIMITS.text) } : {}),
        ...(report.error !== undefined ? { error: String(report.error || 'The work failed.').slice(0, 2000) } : {}) };
      const delivered = await hand(clean, false);
      // Whoever manages the work on the call hears of its end too (the call's helper).
      voice.finished?.(clean);
      if (!delivered) {
        waiting.push(clean);
        while (waiting.length > LIMITS.kept) waiting.shift();
      }
      notify({ type: 'voice.dispatch.finished', subject: { kind: 'dispatch', id: clean.dispatchId },
        payload: { dispatchId: clean.dispatchId, ok: !clean.error, delivered, summary: (clean.error ?? clean.output).slice(0, 160) } });
      return { delivered };
    },
    // A call has attached: hand over what finished while nobody was listening.
    async flush() {
      let handed = 0;
      while (waiting.length && voice.active()) {
        const report = waiting[0];
        if (!(await hand(report, true))) break;
        waiting.shift();
        handed++;
      }
      return handed;
    },
    waiting: () => waiting.length,
  };
}

module.exports = { createVoiceResults };
