// The voice widget's log: the shape it hangs in under the circle, and whether it follows new lines.
//
// The widget is a keyhole: a round head that holds the oscilloscope (the voice itself) and the
// call state, and a narrower rectangular stem under it that holds the log. The stem starts just
// under the line, inside the head, and leaves the circle where the circle is as wide as the stem;
// that join is the keyhole's neck, and the head's shoulders standing out past the stem are what
// make the two parts read as one object rather than a circle and a box. Neither part has an
// edge: both are as black as the page, and the text wrapping around them (voice-wrap.mjs) is
// what draws the contour. Expanded, the stem grows wider and several times taller, still
// narrower than the head so the shoulders stay.

// Proportions, as fractions of the circle's diameter. The compact stem is about three quarters
// of the head: wide enough for a dozen words of the log's small type, narrow enough that the
// shoulders stand clear by an eighth of the diameter on each side. Its foot has only a slight
// rounding, so it reads as a rectangle, not a second bubble.
const LOG_TOP = .6;
const CORNER = .06;
const TAIL = { compact: { height: .62, width: .74 }, expanded: { height: 2.2, width: .88 } };

// The circle's diameter for a window this wide (the same rule the CSS clamp used).
export const voiceSize = viewport => Math.round(Math.min(204, Math.max(168, viewport * .15)));

// The widget's outline for a circle of `size` px. `room` is the most height the whole widget may
// take; an expanded tail shrinks to fit it, but never below the compact one. With the log hidden
// there is no tail at all.
export function voiceShape(size, { expanded = false, show = 'essential', room = Infinity } = {}) {
  const logTop = Math.round(LOG_TOP * size);
  const corner = Math.round(CORNER * size);
  if (show === 'none') return { size, logTop, tail: 0, tailWidth: 0, corner: 0 };
  const wanted = expanded ? TAIL.expanded : TAIL.compact;
  const compact = Math.round(TAIL.compact.height * size);
  const tail = Math.max(compact, Math.min(Math.round(wanted.height * size), Math.floor(room - size)));
  return { size, logTop, tail, tailWidth: Math.round(wanted.width * size), corner };
}

// The shape's measurements as CSS variables on the widget, which the stylesheet lays the log out by.
export function applyVoiceShape(node, shape) {
  node.style.setProperty('--voice-size', shape.size + 'px');
  node.style.setProperty('--voice-log-top', shape.logTop + 'px');
  node.style.setProperty('--voice-tail', shape.tail + 'px');
  node.style.setProperty('--voice-corner', shape.corner + 'px');
  node.style.setProperty('--voice-tail-width', (shape.tailWidth || Math.round(shape.size * TAIL.compact.width)) + 'px');
}

// Whether a scrolled view is showing its end, within `slack` px.
export const atEnd = ({ scrollTop, scrollHeight, clientHeight }, slack = 24) => scrollHeight - scrollTop - clientHeight <= slack;

// Keeps a scrolling log on its newest lines while the reader is at the end. Once they scroll back
// it leaves the view where they put it, counts what arrives meanwhile, and keeps their place when
// old lines are dropped from the top; scrolling back to the end follows again.
// `view` is anything with scrollTop, scrollHeight and clientHeight (the log element); `limit` is
// the most lines the log keeps, so the count of unseen ones never passes it.
export function follower(view, changed = () => {}, limit = Infinity) {
  let following = true;
  let unseen = 0;
  const tell = () => changed({ following, unseen });
  return {
    get following() { return following; },
    get unseen() { return unseen; },
    // The reader scrolled (or the view scrolled itself to the end).
    scrolled() {
      const now = atEnd(view);
      if (now === following && !(now && unseen)) return;
      following = now;
      if (following) unseen = 0;
      tell();
    },
    // Lines were added at the end.
    added(count = 1) {
      if (following) { view.scrollTop = view.scrollHeight; return; }
      unseen = Math.min(limit, unseen + count);
      tell();
    },
    // Old lines `px` tall were dropped from the top.
    removedAbove(px) {
      if (!following && px > 0) view.scrollTop = Math.max(0, view.scrollTop - px);
    },
    // The view changed size or was refilled: stay at the end if that is where the reader was.
    settle() { if (following) view.scrollTop = view.scrollHeight; },
    // Jump to the newest lines and follow them.
    toEnd() {
      view.scrollTop = view.scrollHeight;
      const was = following && !unseen;
      following = true;
      unseen = 0;
      if (!was) tell();
    },
  };
}
