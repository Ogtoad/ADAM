// Resizing by the sides. With the layout key held, the block or panel under the pointer is
// outlined, and each of its sides is a grip: dragging one makes it wider or narrower by whole
// columns of its page (a block one or two columns wide, a panel up to its page's width). Its
// height is not dragged: the box fits around its content. While the side is dragged the page is
// laid out as it would be (app.previewLayout): the text makes room, and the box stands where it
// will land, at its new width. Letting go keeps it; Esc, or letting go of the key, puts it back.
import { isLayoutKey, layoutHeld, layoutKeyName } from '../../ui/keys.mjs';
import { pageRect, unscaled } from '../layout/scale.mjs';
import { MAX_SPAN, resizedStart, snapSpan } from '../layout/layout.mjs';
import { edges } from './resize.mjs';

const REACH = 12;   // screen pixels beside a side that still take it

// app: { canvas, perPage(), setWide(ids, wide), selectedIds(), panelById(id),
//        resizePanel(id, { column, columnSpan }), previewLayout(preview | null), isNarrow() }
export function installEdges(app) {
  const { canvas } = app;
  const grips = ['start', 'end'].map(side => {
    const grip = document.createElement('div');
    grip.className = 'edge-grip';
    grip.dataset.overlay = 'true';
    grip.dataset.side = side;
    grip.contentEditable = 'false';
    grip.setAttribute('aria-hidden', 'true');
    return grip;
  });
  const readout = document.createElement('div');
  readout.className = 'layout-readout edge-readout';
  readout.hidden = true;
  document.body.append(readout);
  let over = null;      // { node, id, kind: block | panel }
  let sizing = null;    // the resize under way
  const columns = () => [...canvas.querySelectorAll(':scope > .column')];

  // The block or panel a node is part of (a paragraph's copy is its paragraph).
  const boxOf = target => {
    if (!target?.closest || !canvas.contains(target)) return null;
    const panel = target.closest('#canvas .panel');
    if (panel) {
      if (panel.classList.contains('voice') || !app.panelById(panel.dataset.panelId)) return null;
      return { node: panel, id: panel.dataset.panelId, kind: 'panel' };
    }
    // Any block: text, a heading, an image, maths, a table.
    const block = target.closest('#canvas .block');
    if (!block) return null;
    const id = block.dataset.blockId ?? block.dataset.echoOf;
    return id ? { node: block, id, kind: 'block' } : null;
  };
  // Where a box is: its first column in the view, how many it spans, and its page's first.
  const slotsOf = id => [...canvas.querySelectorAll(':scope > .column > .panel-space')].filter(slot => slot.dataset.spaceFor === id);
  const where = box => {
    const all = columns();
    const per = app.perPage();
    if (per < 2 || all.length < 2) return null;
    let index, span;
    if (box.kind === 'panel') {
      index = (Number(box.node.dataset.start) || 1) - 1;
      span = Number(box.node.dataset.span) || 1;
    } else if (box.node.parentElement === canvas) {
      const slots = slotsOf(box.id);
      index = all.indexOf(slots[0]?.closest('.column'));
      span = slots.length || per;
    } else {
      index = all.indexOf(box.node.closest('.column'));
      span = 1;
    }
    if (index < 0) return null;
    return { all, index, span, per, first: index - index % per };
  };
  const hideGrips = () => { for (const grip of grips) grip.remove(); delete over?.node.dataset.edgeBox; over = null; };
  const showGrips = box => {
    if (over?.node !== box?.node) { delete over?.node.dataset.edgeBox; }
    const at = box?.node.isConnected ? where(box) : null;
    if (!at) { hideGrips(); return; }
    over = box;
    box.node.dataset.edgeBox = 'true';
    const origin = pageRect(canvas);
    const rect = pageRect(box.node);
    for (const grip of grips) {
      grip.style.top = Math.round(rect.top - origin.top) + 'px';
      grip.style.height = Math.max(12, Math.round(rect.height)) + 'px';
      grip.style.left = Math.round((grip.dataset.side === 'end' ? rect.right : rect.left) - origin.left) + 'px';
      grip.title = 'Drag to make it wider or narrower, by whole columns (' + layoutKeyName() + ' held)';
      if (!grip.isConnected) canvas.append(grip);
    }
  };

  document.addEventListener('pointermove', event => {
    if (sizing) return;
    if (!layoutHeld(event) || app.isNarrow() || document.body.classList.contains('dragging')) { hideGrips(); return; }
    if (grips.includes(event.target)) return;
    const box = boxOf(event.target);
    if (box) { showGrips(box); return; }
    // From the box to a grip beside it the pointer may leave the box by a little.
    const rect = over?.node.isConnected ? over.node.getBoundingClientRect() : null;
    if (!(rect && event.clientY >= rect.top && event.clientY <= rect.bottom && event.clientX >= rect.left - REACH && event.clientX <= rect.right + REACH)) hideGrips();
  }, true);
  window.addEventListener('keyup', event => { if (!sizing && isLayoutKey(event)) hideGrips(); }, true);
  window.addEventListener('blur', () => { if (!sizing) hideGrips(); });

  for (const grip of grips) grip.addEventListener('pointerdown', event => {
    const box = over;
    const at = box?.node.isConnected ? where(box) : null;
    if (event.button !== 0 || !layoutHeld(event) || !at) return;
    event.preventDefault();
    event.stopPropagation();
    const side = grip.dataset.side;
    const one = edges(at.all[at.first]);
    const two = edges(at.all[at.first + 1]);
    const width = one.right - one.left;
    const pitch = two.left - one.left;
    // The side that stays put while the other is dragged, and the room on the page that way.
    const anchor = side === 'end' ? edges(at.all[at.index]).left : edges(at.all[at.index + at.span - 1]).right;
    const onPage = at.index - at.first + 1;
    const room = Math.min(box.kind === 'block' ? at.per : MAX_SPAN, side === 'end' ? at.per - onPage + 1 : onPage + at.span - 1);
    const ids = box.kind === 'block' ? (() => { const selected = app.selectedIds(); return selected.includes(box.id) ? selected : [box.id]; })() : [box.id];
    let next = at.span;
    const changeFor = span => box.kind === 'block'
      ? { wide: span > 1 }
      : { column: resizedStart(onPage, at.span, span, side), columnSpan: span };
    const preview = () => {
      if (next === at.span) { app.previewLayout(null); return; }
      const change = changeFor(next);
      app.previewLayout(box.kind === 'block'
        ? { key: 'span:' + ids.join(',') + '>' + next, ids, resized: ids,
          blocks: list => list.map(block => !ids.includes(block.id) ? block : change.wide ? { ...block, span: 2 } : block.kind === 'table' ? { ...block, span: 1 } : (({ span: _span, ...rest }) => rest)(block)) }
        : { key: 'panel-span:' + box.id + '>' + next, ids, resized: ids,
          panels: list => list.map(item => item.id === box.id ? { ...item, placement: { ...item.placement, ...change } } : item) });
    };
    const say = (x, y) => {
      readout.textContent = next === 1 ? 'One column' : next === at.per ? (at.per === 2 ? 'Both columns' : 'The whole page') : next + ' columns';
      readout.hidden = false;
      readout.style.left = Math.round(x + 14) + 'px';
      readout.style.top = Math.round(y + 16) + 'px';
    };
    say(event.clientX, event.clientY);
    const pointerId = event.pointerId;
    sizing = { box };
    for (const other of grips) if (other !== grip) other.remove();
    document.body.classList.add('resizing');
    box.node.dataset.resizing = 'true';
    const move = ev => {
      if (ev.pointerId !== pointerId) return;
      if (!layoutHeld(ev)) { stop({ type: 'cancel' }); return; }
      next = snapSpan(Math.abs(unscaled(ev.clientX) - anchor), width, pitch, room);
      preview();
      // The grip follows the side being dragged.
      const origin = pageRect(canvas);
      grip.style.left = Math.round(unscaled(ev.clientX) - origin.left) + 'px';
      say(ev.clientX, ev.clientY);
    };
    const key = ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); stop({ type: 'cancel' }); }
    };
    const up = ev => { if (ev.type === 'keyup' && !isLayoutKey(ev)) return; stop({ type: 'cancel' }); };
    function stop(ev) {
      if (ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', stop, true);
      document.removeEventListener('pointercancel', stop, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', stop);
      sizing = null;
      readout.hidden = true;
      delete box.node.dataset.resizing;
      document.body.classList.remove('resizing');
      hideGrips();
      // Kept first, then the page as it would be is let go of: it is the page as it is now.
      if (ev.type === 'pointerup' && next !== at.span) {
        const change = changeFor(next);
        if (box.kind === 'block') app.setWide(ids, change.wide);
        else app.resizePanel(box.id, change);
      }
      app.previewLayout(null);
    }
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', stop, true);
    document.addEventListener('pointercancel', stop, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', stop, { once: true });
  });
  return { hide: hideGrips };
}
