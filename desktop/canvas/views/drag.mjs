// Moving things by dragging, one mechanism for all of them. A kind of draggable says what can be
// grabbed (grab: from a press, the thing or nothing), where it may be dropped (targets: each one
// accepts a point or not, and says how to show the drop) and what dropping does (each target's
// drop). The mechanism does the rest:
//
//   - a press only becomes a drag once the pointer has moved a few pixels (THRESHOLD), so a click,
//     or a plain Ctrl press, moves nothing;
//   - pointer capture once the press is a drag, so the drag follows the pointer anywhere in the
//     window (a click or a double click still goes to what was pressed);
//   - the drop indicator: a line where the thing will go ([data-drop] with --drop-at, as the
//     columns have had for panels; data-drop="x" for a row such as the page strip), or the thing it
//     will be dropped onto ([data-drop-target]); a target may also open something when the pointer
//     rests on it (spring: the chapter list, while a page is dragged over the chapter selector);
//   - auto-scroll when the pointer is near the edge of a scrolling container (a column, a menu);
//   - cancel: Escape, releasing Ctrl when the drag began with it, the window losing focus, the
//     pointer being taken away; nothing moves and everything shown is cleared;
//   - the click that ends a drag is swallowed, so the thing dragged is not also activated;
//   - a ghost: a still copy of the thing follows the pointer above everything (.drag-ghost), while
//     the thing itself stays where it is, dimmed ([data-dragging]), until the drop. The real node
//     is never moved during a drag, so a widget's frame does not reload and a terminal keeps its
//     state; a kind that wants no ghost says ghost: false.
//
// What is draggable while Ctrl is held is shown by the Ctrl outlines (outlines.mjs, layout.css).
// The pure parts (where in a list a point falls, which target takes it, one drag's states) are
// exported for tests; installDrag wires them to the page.

import { isLayoutKey, layoutHeld } from '../../ui/keys.mjs';

export const THRESHOLD = 5;   // px the pointer moves before a press is a drag
const EDGE = 36;              // px from a scrolling container's edge where it scrolls by itself
const SPRING_MS = 450;        // ms the pointer rests on a target before it opens
export const GHOST_MAX = { width: 380, height: 280 };   // px a ghost is at most; a larger thing is shown smaller
const STYLED_MAX = 600;       // elements whose look a ghost copies, at most

// How much a ghost of a thing this size is scaled down to stay within max (1: not at all).
export function ghostScale(width, height, max = GHOST_MAX) {
  if (!(width > 0) || !(height > 0)) return 1;
  return Math.min(1, max.width / width, max.height / height);
}

// Where the ghost's top left corner goes for a pointer at point: the spot that was grabbed (grab,
// from the thing's top left) stays under the pointer, at the ghost's scale.
export function ghostPosition(point, grab, scale = 1) {
  return { x: Math.round(point.x - grab.x * scale), y: Math.round(point.y - grab.y * scale) };
}

// A still copy of a node, looking as it does where it is: each element keeps its computed style
// (the copy lives outside the places whose rules styled it), a frame is an empty box of its size
// (a copy must not load it again), a canvas its current picture. Nothing in it is focusable.
function ghostOf(node) {
  const copy = node.cloneNode(true);
  const from = [node, ...node.querySelectorAll('*')];
  const to = [copy, ...copy.querySelectorAll('*')];
  from.forEach((source, index) => {
    const target = to[index];
    if (!target || target.nodeType !== Node.ELEMENT_NODE) return;
    if (index < STYLED_MAX) {
      const style = getComputedStyle(source);
      let text = '';
      for (const name of style) text += name + ':' + style.getPropertyValue(name) + ';';
      target.setAttribute('style', text);
    }
    target.removeAttribute('id');
    target.removeAttribute('contenteditable');
    target.removeAttribute('tabindex');
    if (source.tagName === 'IFRAME' || source.tagName === 'WEBVIEW' || source.tagName === 'VIDEO') {
      const box = document.createElement('div');
      box.className = 'drag-ghost-frame';
      box.style.width = source.offsetWidth + 'px';
      box.style.height = source.offsetHeight + 'px';
      target.replaceWith(box);
    } else if (source.tagName === 'CANVAS') {
      try { target.getContext('2d')?.drawImage(source, 0, 0); } catch {}
    }
  });
  // In the ghost, at its top left, whatever placed it on the page.
  for (const [name, value] of [['position', 'relative'], ['left', '0'], ['top', '0'], ['margin', '0'], ['transform', 'none'], ['translate', 'none'], ['opacity', '1']])
    copy.style.setProperty(name, value);
  return copy;
}

// Where a point falls in a run of boxes ({ left, top, width, height }): the index to insert before,
// 0..boxes.length. axis 'y' for a column of boxes; 'x' for a row, which may wrap onto more rows
// (the row is the one the point is in, or the nearest).
export function insertionIndex(boxes, point, axis = 'y') {
  if (!boxes.length) return 0;
  if (axis === 'y') {
    const index = boxes.findIndex(box => point.y < box.top + box.height / 2);
    return index === -1 ? boxes.length : index;
  }
  const distance = box => point.y < box.top ? box.top - point.y : point.y > box.top + box.height ? point.y - box.top - box.height : 0;
  const nearest = Math.min(...boxes.map(distance));
  const row = boxes.map((box, index) => ({ box, index })).filter(({ box }) => distance(box) === nearest);
  const found = row.find(({ box }) => point.x < box.left + box.width / 2);
  return found ? found.index : row.at(-1).index + 1;
}

// An item at index from, dropped before index before (from insertionIndex): its new index once it is
// taken out of the list, or -1 when that is where it already is.
export function moveIndex(from, before) {
  const to = before > from ? before - 1 : before;
  return to === from ? -1 : to;
}

// The first target that takes the point, with what it said about the drop; null when none does.
export function resolveDrop(targets, source, point) {
  for (const target of targets) {
    const drop = target.accept(source, point);
    if (drop) return { ...drop, target };
  }
  return null;
}

// One drag, apart from the page: pressed → dragging → done. move(point) starts the drag past the
// threshold and then finds the drop; release() drops (only a drag that started, onto a target that
// took it); cancel() ends it with nothing dropped. Each ends it once.
export function createDrag({ origin, threshold = THRESHOLD, resolve, start = () => {}, over = () => {}, drop = () => {}, cancelled = () => {}, end = () => {} }) {
  let phase = 'pressed';
  let current = null;
  const finish = () => { const dragged = phase === 'dragging'; phase = 'done'; end(dragged); return dragged; };
  return {
    get phase() { return phase; },
    get current() { return current; },
    move(point) {
      if (phase === 'pressed') {
        if (Math.hypot(point.x - origin.x, point.y - origin.y) < threshold) return;
        phase = 'dragging';
        start(point);
      }
      if (phase !== 'dragging') return;
      current = resolve(point);
      over(current, point);
    },
    release() {
      if (phase === 'done') return null;
      const dropped = finish() ? current : null;
      if (dropped) drop(dropped);
      return dropped;
    },
    cancel(reason) {
      if (phase === 'done') return;
      if (finish()) cancelled(reason);
    },
  };
}

// The nearest ancestor of node that scrolls vertically and has more to show.
function scroller(node) {
  for (let at = node; at && at !== document.body; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (/(auto|scroll)/.test(style.overflowY) && at.scrollHeight > at.clientHeight + 1) return at;
  }
  return null;
}

// kinds: [{ name, grab(event) → source | null, targets: [{ accept(source, point) → drop | null,
// drop(source, drop) }], ghost?: false (no copy follows the pointer), start?(source),
// end?(source), preview?(source, drop | null): lay the page out as the drop would leave it (null:
// as it is) }]. A source is { node, count?, ... } (count: how many things move with it); a drop may carry mark: { node, at, axis }, onto: node,
// spring: { key, run }. Returns { active() } (whether a drag is under way) and cancel().
export function installDrag({ kinds }) {
  let active = null;
  const marks = new Set();
  const clear = () => {
    for (const node of marks) { delete node.dataset.drop; delete node.dataset.dropTarget; node.style.removeProperty('--drop-at'); }
    marks.clear();
  };
  const show = drop => {
    const wanted = new Set([drop?.mark?.node, drop?.onto].filter(Boolean));
    for (const node of marks) if (!wanted.has(node)) { delete node.dataset.drop; delete node.dataset.dropTarget; node.style.removeProperty('--drop-at'); marks.delete(node); }
    if (drop?.mark) {
      // Set on every move: a render may have cleared it in between.
      drop.mark.node.dataset.drop = drop.mark.axis === 'x' ? 'x' : 'y';
      drop.mark.node.style.setProperty('--drop-at', Math.round(drop.mark.at) + 'px');
      marks.add(drop.mark.node);
    }
    if (drop?.onto) { drop.onto.dataset.dropTarget = 'true'; marks.add(drop.onto); }
  };

  const swallowClick = () => {
    const stop = event => { event.preventDefault(); event.stopImmediatePropagation(); };
    window.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
  };

  function begin(kind, source, event) {
    const origin = { x: event.clientX, y: event.clientY };
    const node = source.node;
    let ghost = null;
    let grab = { x: 0, y: 0 };
    let scale = 1;
    const lift = () => {
      if (kind.ghost === false) return;
      const box = node.getBoundingClientRect();
      grab = { x: origin.x - box.left, y: origin.y - box.top };
      scale = ghostScale(box.width, box.height);
      ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.dataset.kind = kind.name;
      // More than the thing under the pointer moves (a heading's part, a selection): the copy says how many.
      if (source.count > 1) ghost.dataset.count = String(source.count);
      ghost.setAttribute('aria-hidden', 'true');
      ghost.inert = true;
      ghost.style.width = box.width + 'px';
      ghost.style.height = box.height + 'px';
      ghost.append(ghostOf(node));
      document.body.append(ghost);
    };
    const follow = point => {
      if (!ghost) return;
      const at = ghostPosition(point, grab, scale);
      ghost.style.transform = `translate(${at.x}px, ${at.y}px) scale(${scale})`;
    };
    let springTimer = null;
    let springKey = null;
    const spring = drop => {
      const key = drop?.spring?.key ?? null;
      if (key === springKey) return;
      clearTimeout(springTimer);
      springKey = key;
      if (key) springTimer = setTimeout(() => { drop.spring.run(); if (active) active.drag.move(active.point); }, SPRING_MS);
    };
    const drag = createDrag({
      origin,
      resolve: point => resolveDrop(kind.targets, source, point),
      start: point => {
        try { node.setPointerCapture(active.pointerId); } catch {}
        document.body.classList.add('dragging');
        lift();
        follow(point);
        node.dataset.dragging = 'true';
        kind.start?.(source);
      },
      over: (drop, point) => {
        follow(point);
        // A kind that lays the page out as it would be (preview) needs no line: the page shows it.
        show(kind.preview && drop && !drop.onto ? { ...drop, mark: null } : drop);
        spring(drop);
        kind.preview?.(source, drop);
      },
      drop: drop => { Promise.resolve().then(() => drop.target.drop(source, drop)).catch(error => kind.failed?.(error)); },
      end: dragged => {
        clearTimeout(springTimer);
        cancelAnimationFrame(active?.frame);
        document.removeEventListener('pointermove', onMove, true);
        document.removeEventListener('pointerup', onUp, true);
        document.removeEventListener('pointercancel', onCancel, true);
        try { node.releasePointerCapture?.(active.pointerId); } catch {}
        clear();
        ghost?.remove();
        ghost = null;
        delete node.dataset.dragging;
        document.body.classList.remove('dragging');
        kind.preview?.(source, null);
        if (dragged) swallowClick();
        kind.end?.(source);
        active = null;
      },
    });
    active = { kind, source, drag, pointerId: event.pointerId, ctrl: layoutHeld(event), point: origin, frame: 0 };
    // No text selection, native drag or focus change from this press; its click still comes, to
    // what was pressed (the pointer is held only once the press is a drag: start).
    event.preventDefault();
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onCancel, true);
  }

  // Near the edge of a scrolling container the container scrolls, and the drop is found again.
  const autoScroll = () => {
    if (!active || active.drag.phase !== 'dragging') return;
    const { point } = active;
    const under = document.elementsFromPoint(point.x, point.y).find(node => node !== active.source.node && !active.source.node.contains(node));
    const box = under && scroller(under);
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const step = point.y < rect.top + EDGE ? -(rect.top + EDGE - point.y) / 3 : point.y > rect.bottom - EDGE ? (point.y - rect.bottom + EDGE) / 3 : 0;
    if (!step) return;
    box.scrollTop += Math.max(-14, Math.min(14, step));
    active.drag.move(point);
    active.frame = requestAnimationFrame(autoScroll);
  };
  function onMove(event) {
    if (!active || event.pointerId !== active.pointerId) return;
    // Ctrl let go where its keyup was not seen (another window): the next move says so.
    if (active.ctrl && !layoutHeld(event)) { active.drag.cancel('ctrl'); return; }
    active.point = { x: event.clientX, y: event.clientY, shift: event.shiftKey === true };
    active.drag.move(active.point);
    cancelAnimationFrame(active.frame);
    if (active?.drag.phase === 'dragging') active.frame = requestAnimationFrame(autoScroll);
  }
  function onUp(event) { if (active && event.pointerId === active.pointerId) active.drag.release(); }
  function onCancel(event) { if (active && event.pointerId === active.pointerId) active.drag.cancel('pointer'); }

  document.addEventListener('pointerdown', event => {
    if (active || event.button !== 0 || !event.isPrimary) return;
    for (const kind of kinds) {
      const source = kind.grab(event);
      if (source) { begin(kind, source, event); return; }
    }
  }, true);
  window.addEventListener('keydown', event => {
    if (!active) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      active.drag.cancel('escape');
    }
  }, true);
  window.addEventListener('keyup', event => { if (active?.ctrl && isLayoutKey(event)) active.drag.cancel('ctrl'); }, true);
  window.addEventListener('blur', () => active?.drag.cancel('blur'));
  document.addEventListener('visibilitychange', () => { if (document.hidden) active?.drag.cancel('hidden'); });
  return { active: () => Boolean(active), cancel: () => active?.drag.cancel('asked') };
}
