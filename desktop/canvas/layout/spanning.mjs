// A block of text or an image can span both columns of its page (columns.mjs spansPage). With
// the layout key held, the block the pointer rests on gets a handle on its outer edge: dragging
// it over the other column makes the block as wide as the page, and dragging it back keeps it to
// one column. An outline shows where it will land, as for a panel (resize.mjs). The blocks
// selected with it change with it. Where the block then is on the page is the layout's to say
// (main.mjs placeSpan): the mark is how wide it is, not a place.
import { layoutHeld, layoutKeyName } from '../../ui/keys.mjs';
import { pageRect, unscaled } from './scale.mjs';
import { snapSpan } from './layout.mjs';
import { edges } from '../views/resize.mjs';

// app: { canvas, perPage(), isWide(id), setWide(ids, wide), selectedIds() }
export function installSpanning(app) {
  const { canvas } = app;
  const handle = document.createElement('div');
  handle.className = 'block-span-handle';
  handle.contentEditable = 'false';
  handle.setAttribute('aria-hidden', 'true');
  handle.title = 'Hold ' + layoutKeyName() + ' and drag to make this as wide as the page, or one column wide again';
  let over = null;       // the block the handle is for
  let sizing = false;
  const columns = () => [...canvas.querySelectorAll(':scope > .column')];
  const blockAt = event => {
    const node = event.target.closest?.('#canvas .block');
    return node && !node.closest('.panel') && node.dataset.blockId && node.dataset.kind !== 'table' ? node : null;
  };
  // The column a block is in; one that spans the page is laid over it, and its slot is there.
  const columnOf = node => (node.parentElement === canvas
    ? [...canvas.querySelectorAll(':scope > .column > .panel-space')].find(slot => slot.dataset.spaceFor === node.dataset.blockId)
    : node)?.closest('.column') ?? null;
  // Where a block is: its column in the view, the first column of its page, whether it spans,
  // and the side its handle is on (the outer edge: the right, or the left in the last column).
  const where = node => {
    const all = columns();
    const index = all.indexOf(columnOf(node));
    const per = app.perPage();
    if (index === -1 || per < 2) return null;
    const wide = app.isWide(node.dataset.blockId);
    const first = index - index % per;
    return { all, index: wide ? first : index, first, per, wide, side: !wide && index % per === per - 1 ? 'start' : 'end' };
  };
  const show = node => {
    const at = node?.isConnected ? where(node) : null;
    over = at ? node : null;
    if (!at) { handle.remove(); return; }
    const origin = pageRect(canvas);
    const box = pageRect(node);
    handle.dataset.side = at.side;
    handle.style.top = Math.round(box.top - origin.top) + 'px';
    handle.style.height = Math.max(12, Math.round(box.height)) + 'px';
    handle.style.left = Math.round((at.side === 'end' ? box.right : box.left) - origin.left) + 'px';
    if (!handle.isConnected) canvas.append(handle);
  };
  document.addEventListener('pointermove', event => {
    if (sizing) return;
    if (!layoutHeld(event) || !document.body.classList.contains('layout-outlines') || document.body.classList.contains('dragging')) { show(null); return; }
    if (event.target === handle) return;
    const node = blockAt(event);
    if (node) { show(node); return; }
    // From the block to its handle the pointer may leave the block by a little.
    const box = over?.isConnected ? over.getBoundingClientRect() : null;
    if (box && event.clientY >= box.top && event.clientY <= box.bottom && event.clientX >= box.left - 12 && event.clientX <= box.right + 12) show(over);
    else show(null);
  }, true);
  window.addEventListener('keyup', event => { if (!sizing && !layoutHeld(event)) show(null); }, true);
  window.addEventListener('blur', () => { if (!sizing) show(null); });

  handle.addEventListener('pointerdown', event => {
    const node = over;
    const at = node?.isConnected ? where(node) : null;
    if (event.button !== 0 || !layoutHeld(event) || !at) return;
    event.preventDefault();
    event.stopPropagation();
    const one = edges(at.all[at.first]);
    const two = edges(at.all[at.first + 1]);
    const width = one.right - one.left;
    const pitch = two.left - one.left;
    // The edge that stays put while the other one is dragged.
    const anchor = at.side === 'end' ? edges(at.all[at.index]).left : edges(at.all[at.index]).right;
    const span = at.wide ? at.per : 1;
    const room = at.side === 'end' ? at.per - (at.index - at.first) : at.index - at.first + 1;
    const ghost = document.createElement('div');
    ghost.className = 'span-ghost';
    const label = document.createElement('span');
    ghost.append(label);
    let next = span;
    const paint = () => {
      if (!ghost.isConnected) canvas.append(ghost);
      const origin = pageRect(canvas);
      const box = pageRect(node);
      const left = at.side === 'end' ? anchor : edges(at.all[at.index - (next - 1)]).left;
      const right = at.side === 'end' ? edges(at.all[at.index + next - 1]).right : anchor;
      ghost.style.left = Math.round(left - origin.left) + 'px';
      ghost.style.width = Math.round(right - left) + 'px';
      ghost.style.top = Math.round(box.top - origin.top) + 'px';
      ghost.style.height = Math.round(box.height) + 'px';
      label.textContent = next === 1 ? 'One column' : 'Both columns';
      ghost.dataset.changed = String(next !== span);
    };
    paint();
    const pointerId = event.pointerId;
    try { handle.setPointerCapture(pointerId); } catch {}
    sizing = true;
    document.body.classList.add('resizing');
    const move = ev => {
      if (ev.pointerId !== pointerId) return;
      next = snapSpan(Math.abs(unscaled(ev.clientX) - anchor), width, pitch, room);
      paint();
    };
    const stop = ev => {
      if (ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', stop, true);
      document.removeEventListener('pointercancel', stop, true);
      window.removeEventListener('blur', stop);
      ghost.remove();
      sizing = false;
      document.body.classList.remove('resizing');
      show(null);
      if (ev.type !== 'pointerup' || next === span) return;
      const id = node.dataset.blockId;
      const selected = app.selectedIds();
      app.setWide(selected.includes(id) ? selected : [id], next > 1);
    };
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', stop, true);
    document.addEventListener('pointercancel', stop, true);
    window.addEventListener('blur', stop, { once: true });
  });
}
