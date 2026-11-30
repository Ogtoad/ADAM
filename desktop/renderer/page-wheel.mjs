// Turning pages with the wheel: over a part of the page that does not scroll, a wheel notch down
// goes to the next page and a notch up to the one before. Where something under the pointer
// scrolls (a tall panel, a log, an overflowing column) or takes the wheel itself (a terminal),
// the wheel is that thing's and no page turns.
//
// wheelTurner() decides when wheel movement amounts to a turn: a mouse sends one notch of about
// 100 pixels, a trackpad many small deltas and then a tail of inertia. Movement adds up to a
// notch; after a turn the rest of that gesture is let go, and the next turn waits a moment, so
// one swipe turns one page.
export const NOTCH = 100;      // pixels of wheel movement that make one turn
export const REST_MS = 350;    // after a turn, how long further movement is taken as the same gesture
export const GAP_MS = 400;     // a pause this long starts a new gesture: what had added up is dropped

export function wheelTurner({ notch = NOTCH, restMs = REST_MS, gapMs = GAP_MS } = {}) {
  let sum = 0;
  let last = -Infinity;
  let turned = -Infinity;
  // pixels: the wheel's vertical movement (down positive); now: a clock in milliseconds.
  // Answers 1 (next page), -1 (the page before) or 0.
  return function feed(pixels, now) {
    if (now - last > gapMs || Math.sign(pixels) !== Math.sign(sum)) sum = 0;
    last = now;
    if (now - turned < restMs) return 0;
    sum += pixels;
    if (Math.abs(sum) < notch) return 0;
    const direction = Math.sign(sum);
    sum = 0;
    turned = now;
    return direction;
  };
}

// Wheel movement in pixels, whatever unit the device reports it in.
export const wheelPixels = event => (event.deltaMode === 1 ? event.deltaY * 33 : event.deltaMode === 2 ? event.deltaY * 400 : event.deltaY);

// Whether something from node up to root scrolls vertically or takes the wheel itself.
// scrolls(element): whether that element is an area that scrolls now (its own scrollbar's word,
// or its overflow); owns: a selector for surfaces that handle the wheel themselves.
export function wheelIsTaken(node, root, { scrolls, owns }) {
  for (let element = node?.nodeType === 1 ? node : node?.parentElement; element && element !== root.parentElement; element = element.parentElement) {
    if (owns && element.matches?.(owns)) return true;
    if (scrolls(element)) return true;
    if (element === root) break;
  }
  return false;
}
