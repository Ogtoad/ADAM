// Resizing by the sides. With the layout key held, the block or panel under the pointer is
// outlined, and each of its sides is a grip: dragging one makes it wider or narrower by whole
// columns of its page (a block one or two columns wide, a panel up to its page's width). Its
// height is not dragged: the box fits around its content. While the side is dragged the page is
// laid out as it would be (app.previewLayout): the text makes room, and the box stands where it
// will land, at its new width. Letting go keeps it; Esc, or letting go of the key, puts it back.
import { isLayoutKey, layoutHeld, layoutKeyName } from '../../ui/keys.mjs';
import { pageRect, unscaled } from '../layout/scale.mjs';
import { MAX_SPAN, resizedStart } from '../layout/layout.mjs';
import { edges } from './resize.mjs';

const REACH = 12;   // screen pixels beside a side that still take it

// The gesture is one, whatever is sized and however its canvas lays things out; what a width
// means there is the sizer's (columnSizer: in the text, whole columns of its page; freeSizer: a
// free node, as wide as it is dragged).
// app: { canvas, perPage(), setWide(ids, wide), selectedIds(), panelById(id),
//        groupCells(id), resizedCells(group, id, was, next), setCells(cells), freeEdge(x, moving, node), clearGuides(),
//        withTracks(kind, record, track, span), units, resizePanel(id, { column, columnSpan }),
//        previewLayout(preview | null), isNarrow() }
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
    // (In a text block of several blocks: the box, by the block it is kept with.)
    const boxed = block.closest('#canvas > .text-block');
    if (boxed) return boxed.dataset.echo ? null : { node: boxed, id: boxed.dataset.textHead, kind: 'block' };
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
    if (!box?.node.isConnected || !(box.node.dataset.free || where(box))) { hideGrips(); return; }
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

  // ---------- what a width is ----------
  // A sizer: { was, at(event) → the width the pointer asks for, same(width), label(width),
  // preview(width) → what app.previewLayout shows, keep(width) }. ids: what is sized with it.

  // A free node: as wide as it is dragged, from the side that stays, the side dragged drawn
  // to a line near it (the page's, the soft grid's, another node's: app.freeEdge shows it). What
  // is selected with it, blocks and panels alike, is made wider or narrower by as much.
  const freeSizer = (box, side) => {
    const drawn = app.groupCells(box.id).find(item => item.id === box.id);
    if (!drawn) return null;
    const cell = { col: drawn.col, colSpan: drawn.span };
    const right = cell.col + cell.colSpan - 1;
    const group = app.groupCells(box.id);
    const moving = group.map(item => item.id);
    const least = Math.round(app.units / 40);
    const same = next => next.col === cell.col && next.colSpan === cell.colSpan;
    const cellsFor = next => new Map(app.resizedCells(group, box.id, cell, next).map(item => [item.id, item.cell]));
    return {
      was: cell, same,
      at: ev => {
        // (The edge between tracks the pointer is at: the node ends there, or begins after it.)
        const edge = app.freeEdge(ev.clientX, moving, box.node);
        if (side === 'end') return { col: cell.col, colSpan: Math.max(least, edge - cell.col + 1) };
        const col = Math.min(edge + 1, right - least + 1);
        return { col, colSpan: right - col + 1 };
      },
      label: next => Math.round(next.colSpan / app.units * 100) + '% of the page',
      preview: next => {
        const cells = cellsFor(next);
        const all = [...cells.keys()];
        const sized = kind => item => (cells.has(item.id) ? app.withTracks(kind, item, cells.get(item.id).col, cells.get(item.id).colSpan ?? 1) : item);
        return { key: 'cells:' + all.join(',') + '>' + next.col + '+' + next.colSpan, ids: all, resized: all, blocks: list => list.map(sized('block')), panels: list => list.map(sized('panel')) };
      },
      keep: next => app.setCells(app.resizedCells(group, box.id, cell, next)),
    };
  };
  // In the text: how many of its page's columns it is wide. A block is one column wide or across
  // the whole page; a panel is up to its page's width.
  const columnSizer = (box, side, ids) => {
    const at = where(box);
    if (!at) return null;
    const onPage = at.index - at.first + 1;
    const room = Math.min(box.kind === 'block' ? at.per : MAX_SPAN, side === 'end' ? at.per - onPage + 1 : onPage + at.span - 1);
    const changeFor = span => box.kind === 'block'
      ? { wide: span > 1 }
      : { column: resizedStart(onPage, at.span, span, side), columnSpan: span };
    // How many columns, from the side that stays, the pointer has passed the middle of (columns
    // may be of widths of their own).
    const spanTo = x => {
      let count = 1;
      for (let k = 1; k < room; k++) {
        const column = at.all[side === 'end' ? at.index + k : at.index + at.span - 1 - k];
        if (!column) break;
        const { left, right } = edges(column);
        if (side === 'end' ? x >= (left + right) / 2 : x <= (left + right) / 2) count = k + 1; else break;
      }
      return count;
    };
    return {
      was: at.span, same: next => next === at.span,
      at: ev => { const span = spanTo(unscaled(ev.clientX)); return box.kind === 'block' && span > 1 ? room : span; },
      label: next => (next === 1 ? 'One column' : next === 2 && at.per === 2 ? 'Both columns' : next === at.per ? 'The whole page' : next + ' columns'),
      preview: next => {
        const change = changeFor(next);
        return box.kind === 'block'
          ? { key: 'span:' + ids.join(',') + '>' + next, ids, resized: ids,
            blocks: list => list.map(block => {
              if (!ids.includes(block.id)) return block;
              const sized = change.wide ? { ...block, span: 2, ...(block.kind === 'image' && (block.align ?? 'left') === 'left' ? { align: 'center' } : {}) }
                : block.kind === 'table' ? { ...block, span: 1 } : (({ span: _span, ...rest }) => rest)(block);
              return sized;
            }) }
          : { key: 'panel-span:' + box.id + '>' + next, ids, resized: ids,
            panels: list => list.map(item => item.id === box.id ? { ...item, placement: { ...item.placement, ...change } } : item) };
      },
      keep: next => { const change = changeFor(next); if (box.kind === 'block') app.setWide(ids, change.wide); else app.resizePanel(box.id, change); },
    };
  };

  // ---------- the drag of a side ----------
  for (const grip of grips) grip.addEventListener('pointerdown', event => {
    const box = over;
    if (event.button !== 0 || !layoutHeld(event) || !box?.node.isConnected) return;
    const ids = box.kind === 'block' ? (() => { const selected = app.selectedIds(); return selected.includes(box.id) ? selected : [box.id]; })() : [box.id];
    const sizer = (box.node.dataset.free ? freeSizer : columnSizer)(box, grip.dataset.side, ids);
    if (!sizer) return;
    event.preventDefault();
    event.stopPropagation();
    let next = sizer.was;
    const say = (x, y) => {
      readout.textContent = sizer.label(next);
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
      next = sizer.at(ev);
      app.previewLayout(sizer.same(next) ? null : sizer.preview(next));
      // The grip follows the side being dragged.
      grip.style.left = Math.round(unscaled(ev.clientX) - pageRect(canvas).left) + 'px';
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
      app.clearGuides?.();
      // Kept first, then the page as it would be is let go of: it is the page as it is now.
      if (ev.type === 'pointerup' && !sizer.same(next)) sizer.keep(next);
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
