// Attention: where on the page something is happening, said by whatever knows and heard by
// whatever wants to look. The page says a block arrived or was rewritten; a panel says its rows
// changed or its process wrote; an effect says something was pointed out; the document says the
// user clicked. The voice card's eye listens and turns that way (voice.mjs); nothing that speaks
// here knows the eye exists, and a new listener needs nothing from the speakers.
//
// This is presentation only and stays in the window: nothing here is recorded. What the host and
// the assistants should know of a change is in the journal already (canvas.updated, a source's
// entries, widget.responded).
//
//   attend({ node, kind, by })     something at an element
//   attend({ point, kind })        something at a place in the viewport ({ x, y }, px)
//
// kind, most pressing first (KINDS): what the listener weighs one look against another by.
//   needs-you    waiting for the user (an approval)
//   pointed      someone pointed this out (an effect: show, highlight, focus, select)
//   arrived      it is new on the page
//   work         it is being written or run right now (text rewritten, a process's output)
//   updated      a live value in it changed (a source row, a widget value)
//   interacted   the user did something here (a click)
// by: who caused it, where known ({ kind: 'voice' | 'worker' | 'host' | 'client' | 'user' }).
//
// The same kind at the same element again within `quiet` ms is one thing, not several (a stream
// of output is one look): it is dropped. A place, a pointing and a need are never dropped.
export const KINDS = ['needs-you', 'pointed', 'arrived', 'work', 'updated', 'interacted'];
const ALWAYS = new Set(['needs-you', 'pointed']);
export const rank = kind => { const at = KINDS.indexOf(kind); return at < 0 ? KINDS.length : at; };

export function createAttention({ now = () => performance.now(), quiet = 2500 } = {}) {
  const listeners = new Set();
  const last = new WeakMap();   // node -> { kind: time }
  return {
    // Answers whether it was passed on to the listeners.
    attend({ node = null, point = null, kind, by = null } = {}) {
      if (!KINDS.includes(kind) || (!node && !point)) return false;
      if (node && !ALWAYS.has(kind)) {
        const t = now();
        const seen = last.get(node) ?? {};
        if (t - (seen[kind] ?? -Infinity) < quiet) return false;
        last.set(node, { ...seen, [kind]: t });
      }
      for (const listener of [...listeners]) {
        try { listener({ node, point, kind, by }); } catch { /* one listener's fault is not the speaker's */ }
      }
      return true;
    },
    // Returns what stops the listening.
    on(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}

// The page's own.
export const attention = createAttention();
