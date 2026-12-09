// Emit a synthetic session over the real journal for field checks.
function registerRehearsal({ add, fact }) {
  const timers = new Set();
  const int = { type: 'integer' };
  let rehearsals = 0;
  add('dev.rehearse', { stepMs: int, wake: { type: 'boolean' } }, [], ({ stepMs = 2500, wake = false }) => {
    const runId = 'rehearsal:' + (++rehearsals);
    const base = { runId, host: 'rehearsal', origin: 'rehearsal' };
    const steps = [
      ['session.started', { title: 'A rehearsed session' }],
      ['session.tool', { event: 'started', toolCallId: 'k', tool: 'Run a command' }],
      ['session.tool', { event: 'waiting', toolCallId: 'k', title: 'Run make check' }],
      ['session.tool', { event: 'approved', toolCallId: 'k' }],
      ['session.tool', { event: 'finished', toolCallId: 'k', outcome: 'Ran make check' }],
      ['session.ended', { outcome: 'completed' }],
    ];
    const pause = Math.max(200, Math.min(stepMs, 20000));
    steps.forEach(([type, payload], at) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fact(type, { kind: 'run', id: runId }, { ...base, sequence: at + 1, ...payload,
          ...(wake && (type === 'session.ended' || payload.event === 'waiting') && { wake: true }) });
      }, at * pause);
      timers.add(timer);
      timer.unref?.();
    });
    return { runId, steps: steps.map(([type, payload]) => type + (payload.event ? ' ' + payload.event : '')), everyMs: pause };
  }, 'Rehearse a session: publish a made-up session\'s signals (started, a tool call that waits for approval and is approved, the end), one every stepMs. With wake true the waiting and the end are flagged to wake the assistant, as a followed host set to wake would. For trying the window and the voice by hand.');
  return () => { for (const timer of timers) clearTimeout(timer); timers.clear(); };
}

module.exports = { registerRehearsal };
