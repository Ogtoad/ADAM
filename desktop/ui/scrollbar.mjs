// The scrollbar component: one track for any scrollable area, drawn as a stack of short
// horizontal bars (segments) when the theme shows it, with the segments of the part in view lit.
//
//   - It is a sibling laid over the area's right edge (over the gutter its native scrollbar keeps),
//     so nothing in the area moves when it appears, and code that refills the area cannot remove it.
//   - A theme decides whether it is drawn: `.h-scrollbar` is not displayed by default (`dark` keeps
//     its thin native bar); a theme that displays it gets the segments, and the area's native bar
//     turns transparent ([data-scrollbar="segmented"], canvas.css), keeping its gutter.
//   - Clicking or dragging along the track jumps to that part; the wheel over it scrolls the area.
//   - It is a role="scrollbar" for the area (aria-controls, aria-valuenow in percent) and takes
//     the keyboard: arrows, Page Up/Down, Home, End.
//   - follow: a live log follows new output while the reader is at the bottom and keeps their
//     place once they scroll up (in any theme).
//
// The geometry is pure and exported for tests; attachScrollbar wires it to an area. An area is a
// scrolling element, or anything with the same three numbers (a view: position, total, visible).

const PITCH = 7;        // px from one segment to the next
const MIN_SEGMENTS = 4;
const MAX_SEGMENTS = 160;
const LINE = 40;        // px an arrow key scrolls
const END_SLACK = 4;    // px from the end that still counts as at the end

// How many segments a track of this length holds.
export function segmentCount(length, pitch = PITCH) {
  return Math.max(MIN_SEGMENTS, Math.min(MAX_SEGMENTS, Math.floor(Math.max(0, length) / pitch)));
}

// The lit segments for a view: [from, to), at least one, covering the part in view.
export function litSegments({ position, total, visible }, count) {
  if (!(total > visible) || count <= 0) return { from: 0, to: count };
  const start = Math.max(0, Math.min(position, total - visible));
  let from = Math.floor(start / total * count);
  let to = Math.ceil((start + visible) / total * count);
  from = Math.max(0, Math.min(count - 1, from));
  to = Math.max(from + 1, Math.min(count, to));
  return { from, to };
}

// Where to scroll so that the part a segment stands for is in the middle of the view.
export function positionFor(index, count, { total, visible }) {
  const max = Math.max(0, total - visible);
  const middle = (Math.max(0, Math.min(count - 1, index)) + .5) / count * total;
  return Math.round(Math.max(0, Math.min(max, middle - visible / 2)));
}

// The segment under a point along the track (offset from its top, in px).
export function segmentAt(offset, length, count) {
  return Math.max(0, Math.min(count - 1, Math.floor(offset / Math.max(1, length) * count)));
}

// How far through the area the view is, 0 to 100 (aria-valuenow).
export function valueNow({ position, total, visible }) {
  const max = total - visible;
  return max > 0 ? Math.round(Math.max(0, Math.min(1, position / max)) * 100) : 0;
}

// The position a key takes the view to, or null for a key the scrollbar does not take.
// line: how far an arrow goes, in the view's units (px for an element, a row for a terminal).
export function keyPosition(key, { position, total, visible }, line = LINE) {
  const max = Math.max(0, total - visible);
  const page = Math.max(line, visible * .9);
  const next = { ArrowDown: position + line, ArrowUp: position - line, PageDown: position + page, PageUp: position - page, Home: 0, End: max }[key];
  return next === undefined ? null : Math.round(Math.max(0, Math.min(max, next)));
}

export const atEnd = ({ position, total, visible }, slack = END_SLACK) => total - position - visible <= slack;

// ---------- the component ----------
const live = new Set();
let ids = 0;
let themeWatch = null;
function watchTheme() {
  if (themeWatch || typeof MutationObserver !== 'function') return;
  // A theme switch puts theme-<name> on <html>: whether segments are drawn may change.
  themeWatch = new MutationObserver(() => { for (const bar of live) bar.restyle(); });
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}

const domView = area => ({
  position: () => area.scrollTop,
  total: () => area.scrollHeight,
  visible: () => area.clientHeight,
  scrollTo: value => { area.scrollTop = value; },
  scrollBy: delta => { area.scrollTop += delta; },
  subscribe(changed) {
    const onScroll = () => changed('scroll');
    area.addEventListener('scroll', onScroll, { passive: true });
    const sizes = new ResizeObserver(() => changed('size'));
    sizes.observe(area);
    const content = new MutationObserver(() => changed('content'));
    content.observe(area, { childList: true, subtree: true, characterData: true });
    return () => { area.removeEventListener('scroll', onScroll); sizes.disconnect(); content.disconnect(); };
  },
});

const bars = new WeakMap();

// Give an area the scrollbar. Options:
//   view      the three numbers and scrollTo/scrollBy/subscribe, when the area is not a plain
//             scrolling element (a terminal emulator)
//   follow    keep a live log at its end while the reader is there
//   label     what the scrollbar scrolls, for assistive technology
//   when()    whether the track may show at all (the voice log only when expanded)
//   onContent(called when the content's height changed)
//   place     where the track goes: 'after' the area (default) or 'inside' it, first
// Calling it again on the same area returns the same scrollbar.
export function attachScrollbar(area, options = {}) {
  const existing = bars.get(area);
  if (existing) { existing.connect(); return existing; }
  watchTheme();
  const view = options.view ?? domView(area);
  const track = document.createElement('div');
  track.className = 'h-scrollbar';
  track.contentEditable = 'false';
  track.tabIndex = 0;
  track.setAttribute('role', 'scrollbar');
  track.setAttribute('aria-orientation', 'vertical');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  if (!area.id) area.id = 'scroll-area-' + (++ids);
  track.setAttribute('aria-controls', area.id);
  track.setAttribute('aria-label', options.label ?? area.getAttribute('aria-label') ?? 'Scroll');
  track.dataset.scrollable = 'false';
  let segments = [];
  let segmented = false;
  let styled = false;   // whether the theme's say (segments or the native bar) has been read
  let following = true;
  let lastTotal = -1;
  let frame = 0;
  let unsubscribe = null;
  const numbers = () => ({ position: view.position(), total: view.total(), visible: view.visible() });

  function place() {
    if (track.isConnected) return;
    if (options.place === 'inside') area.prepend(track);
    else area.after(track);
  }
  // Lay the track over the area's right edge: over the gutter of its native scrollbar, or just
  // inside the edge when there is none.
  function position() {
    const host = track.offsetParent;
    if (!host) return;
    const gutter = Math.max(0, area.offsetWidth - area.clientWidth - 2 * area.clientLeft);
    const width = gutter >= 4 ? gutter : 8;
    // From the boxes as drawn, so an area moved by a transform (the voice log) is followed too.
    const a = area.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    let left = a.left - h.left - host.clientLeft + host.scrollLeft + area.clientLeft + area.clientWidth;
    const top = a.top - h.top - host.clientTop + host.scrollTop + area.clientTop;
    if (gutter < 4) left -= width;
    const style = track.style;
    style.left = Math.round(left) + 'px';
    style.top = Math.round(top) + 'px';
    style.width = width + 'px';
    style.height = Math.max(0, area.clientHeight) + 'px';
  }
  function paint(view) {
    const count = segmentCount(area.clientHeight);
    if (segments.length !== count) {
      segments = Array.from({ length: count }, () => {
        const bar = document.createElement('span');
        bar.className = 'h-scrollbar-segment';
        return bar;
      });
      track.replaceChildren(...segments);
    }
    const { from, to } = litSegments(view, count);
    segments.forEach((bar, index) => bar.classList.toggle('is-active', index >= from && index < to));
  }
  function update(reason) {
    frame = 0;
    // Out of the page (a panel on another page, a column gone): nothing to show, and nothing
    // holds it here; it comes back with its area (its size changes as it is shown again).
    if (!area.isConnected) { live.delete(bar); return; }
    live.add(bar);
    place();
    if (!styled && track.isConnected) {
      styled = true;
      segmented = getComputedStyle(track).display !== 'none';
      area.dataset.scrollbar = segmented ? 'segmented' : 'native';
    }
    const now = numbers();
    if (options.follow) {
      if (reason === 'scroll') following = atEnd(now);
      else if (following && now.total !== lastTotal && !atEnd(now)) { view.scrollTo(now.total); now.position = view.position(); }
    }
    if (now.total !== lastTotal && lastTotal !== -1) options.onContent?.(now);
    lastTotal = now.total;
    const scrollable = now.total > now.visible + 1 && (options.when?.() ?? true);
    track.dataset.scrollable = String(scrollable);
    track.setAttribute('aria-valuenow', String(valueNow(now)));
    if (!segmented || !scrollable) return;
    position();
    paint(now);
  }
  let pendingReason = 'size';
  const schedule = (reason = 'size') => {
    // A scroll by the reader decides whether a log follows; it is never lost to another change.
    if (reason === 'scroll' || pendingReason !== 'scroll') pendingReason = reason;
    if (frame) return;
    frame = requestAnimationFrame(() => { const why = pendingReason; pendingReason = 'size'; update(why); });
  };
  // Read again whether the theme shows the segments (on the next frame, when it applies).
  function restyle() {
    styled = false;
    schedule();
  }

  // Click or drag along the track: the view jumps to the part under the pointer.
  const jump = event => {
    const rect = track.getBoundingClientRect();
    const count = segmentCount(area.clientHeight);
    view.scrollTo(positionFor(segmentAt(event.clientY - rect.top, rect.height, count), count, numbers()));
    schedule('scroll');
  };
  track.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    track.focus({ preventScroll: true });
    try { track.setPointerCapture(event.pointerId); } catch {}
    track.dataset.pressed = 'true';
    jump(event);
    const move = ev => { if (ev.pointerId === event.pointerId) jump(ev); };
    const up = ev => {
      if (ev.pointerId !== event.pointerId) return;
      delete track.dataset.pressed;
      track.removeEventListener('pointermove', move);
      track.removeEventListener('pointerup', up);
      track.removeEventListener('pointercancel', up);
    };
    track.addEventListener('pointermove', move);
    track.addEventListener('pointerup', up);
    track.addEventListener('pointercancel', up);
  });
  track.addEventListener('wheel', event => { event.preventDefault(); view.scrollBy(event.deltaY); schedule('scroll'); }, { passive: false });
  track.addEventListener('keydown', event => {
    const next = keyPosition(event.key, numbers(), view.line);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    view.scrollTo(next);
    schedule('scroll');
  });

  function connect() {
    if (unsubscribe) return;
    unsubscribe = view.subscribe(reason => schedule(reason));
    live.add(bar);
    place();
    restyle();
  }
  function disconnect() {
    unsubscribe?.();
    unsubscribe = null;
    live.delete(bar);
    cancelAnimationFrame(frame);
    frame = 0;
  }
  const bar = {
    track, area, connect, disconnect, restyle,
    update: () => schedule('size'),
    get following() { return following; },
    // Whether there is more than fits: the area scrolls now.
    get scrollable() { const now = numbers(); return now.total > now.visible + 1; },
    // Back to the end and following again (a log's "newer lines" button).
    toEnd() { following = true; view.scrollTo(view.total()); schedule('scroll'); },
  };
  bars.set(area, bar);
  connect();
  return bar;
}

export const scrollbarOf = area => bars.get(area) ?? null;
