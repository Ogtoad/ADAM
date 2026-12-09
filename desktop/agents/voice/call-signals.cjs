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
  add('call.tell', { text: str, speak: { type: 'boolean' } }, ['text'], async (a, principal) => {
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
    return { told, spoken: told && speak };
  }, 'Hand the voice call something. It wakes the voice with it. speak true: something the voice should say to the user now: your answer to what they asked, a correction, a question only the user can answer, or that the work will take a while. speak false (the default): context the voice should know and keeps to itself. On a call, this is the only way anything of yours is said aloud. Fails when there is no call.');
  // A session of a call confirms it read what it was given and that there is nothing for it to
  // do or say: a call of its own, so that "nothing" is not a word in its answer to be recognised.
  add('helper.pass', { reason: { type: 'string', maxLength: 300 } }, [], (a, principal) => {
    const voiceRelay = relay();
    if (!voiceRelay) throw Error('There is no voice call now.');
    if (!voiceRelay.pass) throw Error('This call has no helper that follows it.');
    return { passed: voiceRelay.pass({ reason: String(a.reason ?? '').slice(0, 300), runId: principal?.runId }) === true };
  }, 'On a call, confirm that you read what you were given this turn and that nothing in it is for you to do or say (the voice handled it, or it was small talk). reason: a few words on why, for the record. Then end your turn. Call it instead of saying so in your answer: an answer is read as work done. A request the voice handed to you is done or handed on, not passed; a handed-over fragment that is no request is passed.');
  add('voice.status', Object.fromEntries(Object.entries(voiceStates).map(([key, values]) => [key, { type: 'string', enum: values }])),
    ['call', 'input', 'output', 'work'], (state) => { fact('voice.state', { kind: 'panel', id: 'panel.voice' }, state); return { published: true }; });
  return () => {
    for (const finish of tellings.values()) finish(false);
    tellings.clear();
  };
}

module.exports = { registerCallSignals };
