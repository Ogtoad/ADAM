// Pointing: what the voice assistant (or a helper) is pointing out on the page, kept marked for
// as long as it is being talked about. A highlight is a flash; a pointing stays.
//
// The `point` effect marks a block or panel `pointed` (canvas.css), and the mark is held:
//   - while the voice speaks, and a moment after it stops (`linger`: the gaps between words and
//     sentences are shorter than that), but never less than `least`;
//   - when nothing is said about it (nobody spoke between the pointing and now), for `alone`;
//   - never longer than `most`.
// A few things can be pointed out at once ("this table and that paragraph"): `limit`; one more
// lets the oldest go. Pointing at the same thing again starts its time again.
//
// pointingMachine() is the timing alone, on an explicit clock, so it can be tested without a
// page; `pointing` runs it on the page's elements. voice.mjs tells it when the voice speaks, and
// draws the card's tick towards what is pointed at.
export const TIMING = { least: 1800, linger: 900, alone: 6000, most: 20000, limit: 3 };

export function pointingMachine({ timing = TIMING } = {}) {
  const T = timing;
  const held = new Map();   // key -> { at, spoken }, oldest first
  let speaking = false;
  let silentFrom = -Infinity;
  const endOf = ({ at, spoken }) => {
    if (speaking) return at + T.most;
    const end = spoken ? Math.max(at + T.least, silentFrom + T.linger) : at + T.alone;
    return Math.min(end, at + T.most);
  };
  // Lets go of what is due at `t`; answers what was let go.
  function advance(t) {
    const gone = [];
    for (const [key, point] of held) if (t >= endOf(point)) { held.delete(key); gone.push(key); }
    return gone;
  }
  return {
    // Point at `key` at time `t`. Answers what was let go to make room.
    point(key, t) {
      const gone = advance(t);
      held.delete(key);
      held.set(key, { at: t, spoken: speaking });
      while (held.size > T.limit) { const oldest = held.keys().next().value; held.delete(oldest); gone.push(oldest); }
      return gone;
    },
    // The voice began or stopped speaking at `t`.
    speech(now, t) {
      if (now === speaking) return;
      speaking = now;
      if (speaking) for (const point of held.values()) point.spoken = true;
      else silentFrom = t;
    },
    release(key) { return held.delete(key); },
    advance,
    get held() { return [...held.keys()]; },
    // When something is next due to be let go (null: nothing held).
    wake() { return held.size ? Math.min(...[...held.values()].map(endOf)) : null; },
  };
}

// The page's own: elements are the keys. on(listener) hears the elements held, newest last, each
// time that changes.
function createPointing() {
  const machine = pointingMachine();
  const listeners = new Set();
  const now = () => performance.now();
  let timer = null;
  const tell = () => { for (const listener of [...listeners]) { try { listener(machine.held); } catch {} } };
  const drop = nodes => { for (const node of nodes) node.classList?.remove('pointed'); };
  function settle() {
    clearTimeout(timer);
    // What left the page meanwhile is let go with what is due.
    const gone = machine.advance(now());
    for (const node of machine.held) if (!node.isConnected) { machine.release(node); gone.push(node); }
    drop(gone);
    if (gone.length) tell();
    const wake = machine.wake();
    if (wake !== null) timer = setTimeout(settle, Math.max(0, wake - now()) + 1);
  }
  return {
    point(node) {
      if (!node?.classList) return;
      drop(machine.point(node, now()));
      node.classList.add('pointed');
      tell();
      settle();
    },
    speech(speaking) { machine.speech(Boolean(speaking), now()); settle(); },
    get held() { return machine.held; },
    on(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}
export const pointing = createPointing();
