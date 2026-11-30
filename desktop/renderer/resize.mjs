// Column-snapped resizing: every panel in a column has a handle on one side edge. Dragging it
// shows an outline of where the panel will land, snapped to one or two columns, and releasing
// keeps that width in the panel's placement (columnSpan, and column when the left edge moved).
import { MAX_SPAN, resizedStart, snapSpan } from './layout.mjs';

const columnsOf = canvas => [...canvas.querySelectorAll(':scope > .column')];

// The content edges of a column, in viewport pixels.
function edges(column) {
  const rect = column.getBoundingClientRect();
  const style = getComputedStyle(column);
  const left = rect.left + (Number.parseFloat(style.paddingLeft) || 0);
  const right = rect.left + column.clientLeft + column.clientWidth - (Number.parseFloat(style.paddingRight) || 0);
  return { left, right };
}

// Which side the handle is on: the right edge, unless the panel already reaches the last column.
export function placeHandle(node, start, span, columns) {
  node.dataset.start = String(start);
  node.dataset.span = String(span);
  node.dataset.handle = start + span - 1 >= columns && columns > 1 ? 'start' : 'end';
}

export function attachResize(node, { canvas, onResize }) {
  const handle = document.createElement('div');
  handle.className = 'span-handle';
  handle.title = 'Drag to make this panel one or two columns wide';
  handle.setAttribute('aria-hidden', 'true');
  node.append(handle);
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const columns = columnsOf(canvas);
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
    const room = side === 'end' ? columns.length - start + 1 : start + span - 1;
    const max = Math.min(MAX_SPAN, room);
    const ghost = document.createElement('div');
    ghost.className = 'span-ghost';
    const label = document.createElement('span');
    ghost.append(label);
    canvas.append(ghost);
    let next = span;
    const paint = () => {
      // A re-render while dragging rebuilds the canvas and drops the outline: put it back.
      if (!ghost.isConnected) canvas.append(ghost);
      const from = side === 'end' ? start : start + span - next;
      const canvasBox = canvas.getBoundingClientRect();
      const box = node.getBoundingClientRect();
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
    const pointerId = event.pointerId;
    try { handle.setPointerCapture(pointerId); } catch {}
    node.dataset.resizing = 'true';
    document.body.classList.add('resizing');
    const move = ev => {
      if (ev.pointerId !== pointerId) return;
      next = snapSpan(Math.abs(ev.clientX - anchor), width, pitch, max);
      paint();
    };
    const stop = ev => {
      if (ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', stop, true);
      document.removeEventListener('pointercancel', stop, true);
      window.removeEventListener('blur', stop);
      ghost.remove();
      delete node.dataset.resizing;
      document.body.classList.remove('resizing');
      if (ev.type !== 'pointerup' || next === span) return;
      onResize({ column: resizedStart(start, span, next, side), columnSpan: next });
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
