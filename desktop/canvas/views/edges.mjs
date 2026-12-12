// Resizing by the sides and scaling by the corner. On a selected block, or any block with the
// layout key held, the block under the pointer is outlined with grips. Each of its sides is a
// grip: dragging one makes it wider or narrower (its text set anew at the width), the other side staying,
// the side dragged drawn to a line near it (the page's edges and middle, another block's edges).
// Its height is not dragged: it follows what it holds (nodes.mjs). While the side is dragged the
// page shows it at its new width (app.previewWidths), marked when it would not fit there: a block
// made narrower grows taller, and it may not run into the block under it or past the page's foot.
// Letting go keeps it, if it fits; Esc, or letting go of the key, puts it back. What is selected
// with it is made wider or narrower by as much.
// The grip at its bottom-right corner scales it, its top left staying: the box and what it holds
// grow or shrink together (a text block's font size, a picture, a widget's content), so its text
// keeps its lines (app.previewScale, app.keepScale); what is selected with it scales by as much.
// A widget pinned to the view has the same grips with the layout key held (it is no block and is
// not selected): its sides set its placement's width, its corner scales it, and the blocks of the
// page make way as it is dragged (app.pinned gives its box).
import { isLayoutKey, layoutHeld } from '../../ui/keys.mjs';
import { LEAST_WIDTH } from '../blocks/nodes.mjs';

const REACH = 12;   // screen pixels beside a side that still take it
const round = value => Math.round(value * 10000) / 10000;

// app: { canvas, model(), selectedIds(), edgeAt(clientX, movingIds, nodeId) → a share of the
//        page's width (drawn to a line near it, which is shown), clearGuides(),
//        previewWidths(next | null) → whether next fits, keepWidths(next),
//        previewScale(ids, factor | null) → whether it fits, keepScale(ids, factor),
//        scaleBounds(ids) → { least, most } (the factors the blocks may be scaled by),
//        pinned(id) → { id, x, width } of a widget pinned to the view, or null }
//        next: [{ id, x, width }]; the ids are a pinned widget's alone when one is sized
export function installEdges(app) {
  const { canvas } = app;
  const grips = ['start', 'end', 'corner'].map(side => {
    const grip = document.createElement('div');
    grip.className = side === 'corner' ? 'edge-grip corner-grip' : 'edge-grip';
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
  let over = null;      // { node, id, pinned? }
  let sizing = null;    // the resize under way

  // The block of the page a node is part of, or the widget pinned to the view it is in.
  const boxOf = target => {
    if (!target?.closest || !canvas.contains(target)) return null;
    const node = target.closest('#canvas .node');
    if (node?.dataset.nodeId) return { node, id: node.dataset.nodeId };
    const panel = target.closest('#canvas > .panel[data-pinned="true"]:not(.voice)');
    return panel?.dataset.panelId && app.pinned(panel.dataset.panelId) ? { node: panel, id: panel.dataset.panelId, pinned: true } : null;
  };
  // What is sized with the box under the pointer: what is selected with it; a pinned widget alone.
  const sizedWith = found => {
    if (found.pinned) return { ids: [found.id], boxes: [app.pinned(found.id)].filter(Boolean) };
    const boxes = app.model().nodes;
    const selected = app.selectedIds();
    return { ids: (selected.includes(found.id) ? selected : [found.id]).filter(id => boxes.some(node => node.id === id)), boxes };
  };
  const hideGrips = () => { for (const grip of grips) grip.remove(); delete over?.node.dataset.edgeBox; over = null; };
  const showGrips = found => {
    if (over?.node !== found?.node) { delete over?.node.dataset.edgeBox; }
    if (!found?.node.isConnected) { hideGrips(); return; }
    over = found;
    found.node.dataset.edgeBox = 'true';
    // (Its box as it stands, before it is turned.)
    const left = found.node.offsetLeft, top = found.node.offsetTop, width = found.node.offsetWidth, height = found.node.offsetHeight;
    for (const grip of grips) {
      if (grip.dataset.side === 'corner') {
        Object.assign(grip.style, { top: Math.round(top + height) + 'px', left: Math.round(left + width) + 'px', height: '' });
        grip.title = 'Drag to scale it: the box and what it holds together';
      } else {
        grip.style.top = Math.round(top) + 'px';
        grip.style.height = Math.max(12, Math.round(height)) + 'px';
        grip.style.left = Math.round(grip.dataset.side === 'end' ? left + width : left) + 'px';
        grip.title = 'Drag to make it wider or narrower';
      }
      if (!grip.isConnected) canvas.append(grip);
    }
  };

  // (Grips show on a block that is selected, or on any with the layout key held.)
  const offered = (event, found) => layoutHeld(event) || (found && app.selectedIds().includes(found.id));
  document.addEventListener('pointermove', event => {
    if (sizing) return;
    if (document.body.classList.contains('dragging') || document.body.classList.contains('selecting')) { hideGrips(); return; }
    if (grips.includes(event.target)) return;
    const found = boxOf(event.target);
    if (found && offered(event, found)) { showGrips(found); return; }
    if (found || !(over && offered(event, over))) { hideGrips(); return; }
    // From the box to a grip beside it the pointer may leave the box by a little.
    const rect = over?.node.isConnected ? over.node.getBoundingClientRect() : null;
    if (!(rect && event.clientY >= rect.top - REACH && event.clientY <= rect.bottom + REACH && event.clientX >= rect.left - REACH && event.clientX <= rect.right + REACH)) hideGrips();
  }, true);
  window.addEventListener('keyup', event => { if (!sizing && isLayoutKey(event) && !(over && app.selectedIds().includes(over.id))) hideGrips(); }, true);
  window.addEventListener('blur', () => { if (!sizing) hideGrips(); });

  // ---------- the drag of the corner: scaled ----------
  grips[2].addEventListener('pointerdown', event => {
    const found = over;
    if (event.button !== 0 || !found?.node.isConnected || !offered(event, found)) return;
    const { ids } = sizedWith(found);
    if (!ids.length) return;
    event.preventDefault();
    event.stopPropagation();
    const held = layoutHeld(event);
    const box = found.node.getBoundingClientRect();
    const bounds = app.scaleBounds(ids);
    let factor = 1, fits = true;
    const say = (x, y) => {
      readout.textContent = Math.round(factor * 100) + '%' + (fits ? '' : ' · no room');
      readout.hidden = false;
      readout.style.left = Math.round(x + 14) + 'px';
      readout.style.top = Math.round(y + 16) + 'px';
    };
    say(event.clientX, event.clientY);
    const pointerId = event.pointerId;
    sizing = { found };
    for (const other of grips) if (other !== grips[2]) other.remove();
    document.body.classList.add('resizing');
    found.node.dataset.resizing = 'true';
    const move = ev => {
      if (ev.pointerId !== pointerId) return;
      if (held && !layoutHeld(ev)) { stop({ type: 'cancel' }); return; }
      // The corner follows the pointer along the box's diagonal: as much larger as the farther of
      // its two ways the pointer has gone.
      const wide = (ev.clientX - box.left) / box.width, high = (ev.clientY - box.top) / Math.max(1, box.height);
      factor = Math.round(Math.max(bounds.least, Math.min(bounds.most, Math.max(wide, high))) * 100) / 100;
      fits = factor === 1 ? true : app.previewScale(ids, factor);
      if (factor === 1) app.previewScale(ids, null);
      say(ev.clientX, ev.clientY);
    };
    const key = ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); stop({ type: 'cancel' }); }
    };
    function stop(ev) {
      if (ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', stop, true);
      document.removeEventListener('pointercancel', stop, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', stop);
      sizing = null;
      readout.hidden = true;
      delete found.node.dataset.resizing;
      document.body.classList.remove('resizing');
      hideGrips();
      app.previewScale(ids, null);
      if (ev.type === 'pointerup' && factor !== 1) app.keepScale(ids, factor, fits);
    }
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', stop, true);
    document.addEventListener('pointercancel', stop, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', stop, { once: true });
  });

  // ---------- the drag of a side ----------
  for (const grip of grips.slice(0, 2)) grip.addEventListener('pointerdown', event => {
    const found = over;
    if (event.button !== 0 || !found?.node.isConnected || !offered(event, found)) return;
    const held = layoutHeld(event);
    const { ids, boxes } = sizedWith(found);
    const start = ids.map(id => { const node = boxes.find(item => item.id === id); return { id, x: node.x, width: node.width }; });
    const lead = start.find(item => item.id === found.id);
    if (!lead) return;
    const side = grip.dataset.side;
    event.preventDefault();
    event.stopPropagation();
    let next = start;
    let fits = true;
    const same = () => next.every((item, index) => item.x === start[index].x && item.width === start[index].width);
    const say = (x, y) => {
      const width = next.find(item => item.id === found.id).width;
      readout.textContent = Math.round(width * 100) + '% of the page' + (fits ? '' : ' · no room');
      readout.hidden = false;
      readout.style.left = Math.round(x + 14) + 'px';
      readout.style.top = Math.round(y + 16) + 'px';
    };
    say(event.clientX, event.clientY);
    const pointerId = event.pointerId;
    sizing = { found };
    for (const other of grips) if (other !== grip) other.remove();
    document.body.classList.add('resizing');
    found.node.dataset.resizing = 'true';
    const move = ev => {
      if (ev.pointerId !== pointerId) return;
      if (held && !layoutHeld(ev)) { stop({ type: 'cancel' }); return; }
      // The side dragged comes to rest at the edge the pointer is at; the other one stays.
      const edge = app.edgeAt(ev.clientX, ids, found.id);
      let dx = 0, dw;
      if (side === 'end') dw = Math.max(LEAST_WIDTH, edge - lead.x) - lead.width;
      else { const x = Math.min(edge, lead.x + lead.width - LEAST_WIDTH); dx = x - lead.x; dw = -dx; }
      next = start.map(item => {
        const width = Math.max(LEAST_WIDTH, Math.min(1, item.width + dw));
        return { id: item.id, x: round(Math.max(-0.5, item.x + dx)), width: round(Math.min(width, 0.5 - Math.max(-0.5, item.x + dx))) };
      });
      fits = same() ? true : app.previewWidths(next);
      if (same()) app.previewWidths(null);
      say(ev.clientX, ev.clientY);
    };
    const key = ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); stop({ type: 'cancel' }); }
    };
    const up = ev => { if (!held || (ev.type === 'keyup' && !isLayoutKey(ev))) return; stop({ type: 'cancel' }); };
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
      delete found.node.dataset.resizing;
      document.body.classList.remove('resizing');
      hideGrips();
      app.clearGuides?.();
      app.previewWidths(null);
      // Kept, when it fits; a width it would not fit at is not kept.
      if (ev.type === 'pointerup' && !same()) app.keepWidths(next, fits);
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
