function registerCallSignals({ add, relay, wakeListener, fact }) {
  const str = { type: 'string' };
  // The call's state as the window knows it (voice-state.mjs), published each time it
  // changes: the call, what is coming from the user (speech as the service detects it, then its
  // recognition; never what was said), the assistant's voice, and a helper's work. Whoever
  // follows signals (a widget, a trigger, an outside client) can tell listening from hearing.
  const voiceStates = { call: ['none', 'connecting', 'live', 'muted'], input: ['silent', 'speech', 'recognising', 'recognised', 'routed'],
    output: ['silent', 'speaking'], work: ['idle', 'thinking', 'tool', 'waiting'], decision: ['work', 'replace', 'cancel', 'hold', 'presentation', 'conversation'] };
  // What a helper hands to the voice is a signal of its own session's making, flagged to wake:
  // the call listens for it (wake-listener.cjs) and is woken with it at once. The tool answers
  // once the call has taken it.
  const tellings = new Map();   // signal id -> how its tool call is answered
  wakeListener.listen({ id: 'call', name: 'What a helper tells the call', types: ['call.told'], delayMs: 0,
    wake(events) {
      for (const { payload } of events) {
        const speak = payload.speak === true;
        const voiceRelay = relay();
        const done = !voiceRelay ? Promise.resolve(false)
          : Promise.resolve(voiceRelay.tell ? voiceRelay.tell({ text: payload.text, speak, runId: payload.runId }) : speak ? voiceRelay.say(payload.text) : voiceRelay.note(payload.text)).then(() => true, () => false);
        done.then((told) => { tellings.get(payload.id)?.(told); tellings.delete(payload.id); });
      }
    } });
  add('call.report', { text: str, speak: { type: 'boolean' } }, ['text'], async (a, principal) => {
    const voiceRelay = relay();
    if (!voiceRelay) throw Error('There is no voice call now.');
    const speak = a.speak === true;
    const id = require('node:crypto').randomUUID();
    const told = await new Promise((resolve) => {
      const timer = setTimeout(() => { if (tellings.delete(id)) resolve(false); }, 10000);
      timer.unref?.();
      tellings.set(id, told => { clearTimeout(timer); resolve(told); });
      try { fact('call.told', { kind: 'call', id: 'voice' }, { id, text: String(a.text).slice(0, 4000), speak, wake: true, ...(principal?.runId && { runId: principal.runId }) }); }
      catch { tellings.get(id)?.(false); tellings.delete(id); }
    });
    return { told, spoken: told && speak, ...(String(a.text).length > 4000 ? { changes: ['The text was ' + String(a.text).length + ' characters and only the first 4000 were handed over: say the rest in a second call, or shorter.'] } : {}) };
  }, 'Report to the voice call: hand it something. It wakes the voice with it. speak true: something the voice should say to the user now: your answer to what they asked, a correction, a question only the user can answer, or that the work will take a while. speak false (the default): context the voice should know and keeps to itself. On a call, this is how you speak. In the Mitosis workflow, a turn the user waits on that ends without one has its final message said instead; the orchestrator\'s final message is never said. Fails when there is no call.');
  // A session of a call confirms it read what it was given and that there is nothing for it to
  // do or say: a call of its own, so that "nothing" is not a word in its answer to be recognised.
  add('call.pass', { reason: { type: 'string', maxLength: 300 } }, [], (a, principal) => {
    const voiceRelay = relay();
    if (!voiceRelay) throw Error('There is no voice call now.');
    if (!voiceRelay.pass) throw Error('This call has no helper that follows it.');
    return { passed: voiceRelay.pass({ reason: String(a.reason ?? '').slice(0, 300), runId: principal?.runId }) === true };
  }, 'On a call, say that this turn is not yours to act on, and end it: you want to wait (work is under way and its result will come to you), you have nothing to add to what was said or done (the voice handled it, it was small talk, the user already heard the answer), or there is nothing to start. reason: a few words on which and why, for the record. It is never said aloud and changes nothing. It is not a report: what you did is told with call.report or your answer. Call it instead of writing that you have nothing, then end your turn.');
  add('voice.status', Object.fromEntries(Object.entries(voiceStates).map(([key, values]) => [key, { type: 'string', enum: values }])),
    ['call', 'input', 'output', 'work'], (state) => { fact('voice.state', { kind: 'panel', id: 'panel.voice' }, state); return { published: true }; });
  return () => {
    for (const finish of tellings.values()) finish(false);
    tellings.clear();
  };
}

module.exports = { registerCallSignals };
