// Waking on signals. A signal whose payload says `wake: true` is one its publisher flags as worth
// waking for; it wakes nobody by itself. Whoever wants to be woken listens: a listener names the
// signal types it listens for and holds its own rule, what counts and what is to be done about
// it. So a trigger on a signal lives with its subscriber, not in a list of its own.
//
//   listener: { id, name, types: ['session.tool', …], accepts?(event) -> boolean,
//               from?(event) -> where it came from, instruction(events) -> what to do,
//               inCall?: false when a voice call in progress is told some other way,
//               delayMs?: its own gathering time (0: each signal is handed over at once),
//               wake?(events): it is woken itself with the signals as they are, instead of
//               the assistant being given an instruction }
//
// Flagged signals a listener accepts are gathered for a moment per listener and subject, so a
// burst is one waking, and handed to `deliver` (triggers.cjs `signal`): with the workspace idle
// that starts a turn, with a turn running it reaches that turn. Only the host publishes signals,
// so only the host's own code can flag one.
const LIMITS = { payloadChars: 400, delayMs: 3000 };
const trim = (payload) => JSON.parse(JSON.stringify(payload ?? {}, (key, value) => (typeof value === 'string' && value.length > LIMITS.payloadChars ? value.slice(0, LIMITS.payloadChars) + '…' : value)));

function createWakeListener({ sources, user, scope, deliver, listeners = [], delayMs = LIMITS.delayMs }) {
  const held = new Map();   // listener id + subject -> { listener, events, timer }
  let closed = false;
  function flush(key) {
    const batch = held.get(key);
    held.delete(key);
    if (closed || !batch?.events.length) return;
    const { listener, events } = batch;
    if (typeof listener.wake === 'function') { try { listener.wake(events); } catch {} return; }
    try {
      deliver({ id: listener.id, name: listener.name, from: listener.from?.(events[0]) ?? events[0].type, time: events[0].utcTime,
        instruction: listener.instruction(events),
        events: events.map((event) => ({ eventId: event.eventId, type: event.type, subject: event.subject, time: event.utcTime, payload: trim(event.payload) })) },
      { inCall: listener.inCall !== false });
    } catch {}
  }
  function receive(event) {
    if (closed || event?.payload?.wake !== true) return;
    for (const listener of listeners) {
      if (!listener.types.includes(event.type)) continue;
      try { if (listener.accepts && !listener.accepts(event)) continue; } catch { continue; }
      const key = listener.id + ' ' + (event.subject?.kind ?? '') + ':' + (event.subject?.id ?? '');
      const batch = held.get(key) ?? { listener, events: [], timer: null };
      held.set(key, batch);
      batch.events.push(event);
      const wait = listener.delayMs ?? delayMs;
      if (wait <= 0) { flush(key); continue; }
      batch.timer ??= setTimeout(() => flush(key), wait);
      batch.timer.unref?.();
    }
  }
  const stop = sources.subscribe(user, { selector: { scope }, start: { mode: 'live' } }, (frame) => { if (frame.kind === 'event') receive(frame.event); });
  return {
    listen(listener) {
      if (closed) throw Error('Wake listener closed');
      if (listeners.some(active => active.id === listener.id)) throw Error('Duplicate wake listener: ' + listener.id);
      listeners.push(listener);
      return () => {
        const at = listeners.indexOf(listener);
        if (at >= 0) listeners.splice(at, 1);
        for (const [key, batch] of held) {
          if (batch.listener === listener) { clearTimeout(batch.timer); held.delete(key); }
        }
      };
    },
    listening: () => listeners.map(({ id, name, types }) => ({ id, name, types: [...types] })),
    pending: () => held.size,
    close() { closed = true; stop(); for (const batch of held.values()) clearTimeout(batch.timer); held.clear(); },
  };
}

const wakeEvents = Object.freeze({ kind: 'event', type: 'adam.wake/v1' });
module.exports = { createWakeListener, wakeEvents, LIMITS };
