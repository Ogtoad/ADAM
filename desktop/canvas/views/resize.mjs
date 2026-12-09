// Column-snapped resizing: every panel in a column has a handle on one side edge. Dragging it
// shows an outline of where the panel will land, snapped to whole columns, and releasing
// keeps that width in the panel's placement (columnSpan, and column when the left edge moved).
// Height: a handle along the bottom edge. Dragging it changes the height of the panel's body as
// the pointer moves (the page re-flows on release), and releasing keeps it in the placement
// (height). A double click on it lets the panel take the height of its content again.
import { layoutHeld, layoutKeyName } from '../../ui/keys.mjs';
import { pageRect, unscaled } from '../layout/scale.mjs';
import { ADJUSTERS, MAX_SPAN, draggedHeight, resizedStart, snapSpan } from '../layout/layout.mjs';

const columnsOf = canvas => [...canvas.querySelectorAll(':scope > .column')];

// The content edges of a column, in viewport pixels.
export function edges(column) {
  const rect = pageRect(column);
  const style = getComputedStyle(column);
  const left = rect.left + (Number.parseFloat(style.paddingLeft) || 0);
  const right = rect.left + column.clientLeft + column.clientWidth - (Number.parseFloat(style.paddingRight) || 0);
  return { left, right };
}

// Which side the handle is on: the right edge, unless the panel already reaches the last column
// of its page. start: the panel's first column in the view; per: the columns of a page (a panel
// is never wider than its page, so its page's columns are the room it has).
export function placeHandle(node, start, span, columns, per = columns) {
  node.dataset.start = String(start);
  node.dataset.span = String(span);
  node.dataset.per = String(per);
  const onPage = ((start - 1) % per) + 1;
  node.dataset.handle = onPage + span - 1 >= per && per > 1 ? 'start' : 'end';
}

export function attachResize(node, { canvas, onResize }) {
  const handle = document.createElement('div');
  handle.className = 'span-handle';
  handle.title = 'Hold ' + layoutKeyName() + ' and drag to make this panel wider or narrower, by whole columns';
  handle.setAttribute('aria-hidden', 'true');
  node.append(handle);
  handle.addEventListener('pointerdown', event => {
    // Sizing is a layout gesture: like moving, it needs Ctrl held (the handle shows then).
    if (event.button !== 0 || !layoutHeld(event)) return;
    let columns = columnsOf(canvas);
    if (columns.length < 2) return;
    event.preventDefault();
    event.stopPropagation();
    const start = Number(node.dataset.start) || 1;
    const span = Number(node.dataset.span) || 1;
    const side = node.dataset.handle === 'start' ? 'start' : 'end';
    const first = edges(columns[0]);
    const second = edges(columns[1]);
    const width = first.right - first.left;
    const pitch = second.left - first.left;
    // The edge that stays put while the other one is dragged.
    const anchor = side === 'end' ? edges(columns[start - 1]).left : edges(columns[start + span - 2]).right;
    // The room is the panel's own page: from its column to the page's last, or back to its first.
    const per = Math.max(1, Number(node.dataset.per) || columns.length);
    const onPage = ((start - 1) % per) + 1;
    const room = side === 'end' ? per - onPage + 1 : onPage + span - 1;
    const max = Math.min(MAX_SPAN, room);
    const ghost = document.createElement('div');
    ghost.className = 'span-ghost';
    const label = document.createElement('span');
    ghost.append(label);
    canvas.append(ghost);
    let next = span;
    let box = pageRect(node);
    const paint = () => {
      // A re-render while dragging rebuilds the canvas and drops the outline: put it back, and
      // measure against the columns that are there now, not the ones the drag began with.
      if (!ghost.isConnected) canvas.append(ghost);
      if (!columns[0].isConnected) { const now = columnsOf(canvas); if (now.length === columns.length) columns = now; }
      const from = side === 'end' ? start : start + span - next;
      const canvasBox = pageRect(canvas);
      if (node.isConnected) box = pageRect(node);
      const left = edges(columns[from - 1]).left;
      const right = edges(columns[from + next - 2]).right;
      ghost.style.left = Math.round(left - canvasBox.left) + 'px';
      ghost.style.width = Math.round(right - left) + 'px';
      ghost.style.top = Math.round(box.top - canvasBox.top) + 'px';
      ghost.style.height = Math.round(box.height) + 'px';
      label.textContent = next === 1 ? 'One column' : next + ' columns';
      ghost.dataset.changed = String(next !== span);
    };
    paint();
    // The outline is put back when the re-render happens, not at the next move of the pointer:
    // held still, a drag had no outline left (the page is laid out again whenever the window
    // reports its pages, which a drag does not wait for).
    const kept = new MutationObserver(() => { if (!ghost.isConnected) paint(); });
    kept.observe(canvas, { childList: true });
    const pointerId = event.pointerId;
    try { handle.setPointerCapture(pointerId); } catch {}
    node.dataset.resizing = 'true';
    document.body.classList.add('resizing');
    const move = ev => {
      if (ev.pointerId !== pointerId) return;
      next = snapSpan(Math.abs(unscaled(ev.clientX) - anchor), width, pitch, max);
      paint();
    };
    const stop = ev => {
      if (ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', stop, true);
      document.removeEventListener('pointercancel', stop, true);
      window.removeEventListener('blur', stop);
      kept.disconnect();
      ghost.remove();
      delete node.dataset.resizing;
      document.body.classList.remove('resizing');
      if (ev.type !== 'pointerup' || next === span) return;
      // Kept as the column on its page, which is what a placement counts in.
      onResize({ column: resizedStart(onPage, span, next, side), columnSpan: next });
    };
    // On the document, not the handle: a re-render while dragging may move the panel and
    // release the pointer capture.
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', stop, true);
    document.addEventListener('pointercancel', stop, true);
    window.addEventListener('blur', stop, { once: true });
  });
  return handle;
}

// The bottom edge. minimum: the least body height of this kind of panel. preview(height) shows a
// height while dragging (null: as the placement has it); onResize({ height }) keeps one;
// onFit() goes back to the content's own height.
export function attachHeightResize(node, { minimum = ADJUSTERS.panel.size.min, preview, onResize, onFit }) {
  const handle = document.createElement('div');
  handle.className = 'height-handle';
  handle.title = 'Hold ' + layoutKeyName() + ' and drag to change this panel\'s height; ' + layoutKeyName() + ' and double-click to fit its content';
  handle.setAttribute('aria-hidden', 'true');
  node.append(handle);
  handle.addEventListener('dblclick', event => { if (!layoutHeld(event)) return; event.preventDefault(); event.stopPropagation(); onFit(); });
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !layoutHeld(event)) return;
    const body = node.querySelector(':scope > .panel-body');
    if (!body) return;
    event.preventDefault();
    event.stopPropagation();
    const start = pageRect(body).height;
    const from = event.clientY;
    const limits = { min: Math.max(minimum, ADJUSTERS.panel.size.min), max: ADJUSTERS.panel.size.max };
    let next = Math.round(start);
    let moved = false;
    const pointerId = event.pointerId;
    try { handle.setPointerCapture(pointerId); } catch {}
    node.dataset.resizing = 'true';
    document.body.classList.add('resizing', 'resizing-height');
    const move = ev => {
      if (ev.pointerId !== pointerId) return;
      // A click without movement is not a resize (and may be the first half of a double click).
      if (!moved && Math.abs(ev.clientY - from) < 2) return;
      moved = true;
      next = draggedHeight(start, unscaled(ev.clientY - from), limits);
      handle.dataset.height = next + ' px';
      preview(next);
    };
    const stop = ev => {
      if (ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', stop, true);
      document.removeEventListener('pointercancel', stop, true);
      window.removeEventListener('blur', stop);
      delete node.dataset.resizing;
      delete handle.dataset.height;
      document.body.classList.remove('resizing', 'resizing-height');
      if (!moved) return;
      if (ev.type === 'pointerup' && next !== Math.round(start)) onResize({ height: next });
      else preview(null);
    };
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', stop, true);
    document.addEventListener('pointercancel', stop, true);
    window.addEventListener('blur', stop, { once: true });
  });
  return handle;
}
