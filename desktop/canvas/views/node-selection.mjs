// Nodes selected on the canvas: the blocks of the page (nodes.mjs: text, pictures, tables,
// formulas, widgets), to move, resize, turn and delete together.
// A click on a block selects it alone (main.mjs); a click on bare page lets go. Also, by where the
// press begins and whether the caret is in the text:
//   - a drag that begins on text selects text, as does Shift and a click while the caret is in
//     the text (writing);
//   - a drag that begins on bare page draws a rectangle that selects the nodes it touches (with
//     Shift, adding to what is selected), writing or not: it takes the caret out of the text;
//   - Shift and a click on a node, the caret not in the text (Esc takes it out), adds the node to
//     the selection or takes it out. A plain click elsewhere, or Esc, lets
// go of them. (The layout key is for moving and resizing, not for selecting.) What is selected
// is marked (data-selected); a drag of one of them moves them all (moves.mjs, through
// app.selectedNodeIds), a side dragged resizes them all (edges.mjs), the layout key with the
// wheel turns them all, the page menu acts on them all and Delete takes them away (main.mjs).
import { layoutHeld } from '../../ui/keys.mjs';

const THRESHOLD = 5;   // pixels a press moves before it is a rectangle

// app: { canvas, exists(id): the node is still in the chapter showing, editing(), stopEditing() }
export function installNodeSelection(app) {
  const { canvas } = app;
  const chosen = new Set();
  const listeners = new Set();
  const idOf = node => node?.dataset.nodeId ?? null;
  // The node a point is in: a block of the page (a widget's too; not a panel pinned to the view,
  // nor the voice card).
  const nodeAt = target => {
    if (!target?.closest || !canvas.contains(target)) return null;
    return target.closest('#canvas .node');
  };
  // Marks follow the nodes: a node laid out again, or drawn anew, is marked again.
  const paint = () => {
    for (const node of canvas.querySelectorAll('[data-selected]')) if (!chosen.has(idOf(node))) delete node.dataset.selected;
    for (const id of chosen) {
      for (const node of canvas.querySelectorAll('.node[data-node-id="' + CSS.escape(id) + '"]')) node.dataset.selected = 'true';
    }
    canvas.dataset.selecting = String(chosen.size > 0);
  };
  const changed = () => { paint(); for (const tell of listeners) tell([...chosen]); };
  const set = ids => { chosen.clear(); for (const id of ids) chosen.add(id); changed(); };
  const clear = () => { if (!chosen.size) return; chosen.clear(); changed(); };
  const toggle = id => { if (chosen.has(id)) chosen.delete(id); else chosen.add(id); changed(); };

  // Shift and a click on a node: in or out of the selection. Its click is not a click into the text.
  canvas.addEventListener('click', event => {
    if (!event.shiftKey || layoutHeld(event) || event.altKey || event.button || app.editing()) return;
    const node = nodeAt(event.target);
    const id = idOf(node);
    if (!id) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    toggle(id);
  }, true);
  // (Shift and a press on a node, not writing: no text selection is made of it.)
  canvas.addEventListener('pointerdown', event => {
    if (event.shiftKey && !layoutHeld(event) && !event.button && !app.editing() && nodeAt(event.target)) event.preventDefault();
  }, true);
  // A plain click anywhere on the page lets go of the selection.
  canvas.addEventListener('pointerdown', event => {
    if (event.button || layoutHeld(event) || event.shiftKey || !chosen.size) return;
    if (event.target.closest?.('.panel, .edge-grip')) return;
    clear();
  }, true);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && chosen.size && !app.editing()) { event.preventDefault(); clear(); }
  });

  // A rectangle, dragged from bare page (Shift: added to what is selected).
  let band = null;
  document.addEventListener('pointerdown', event => {
    // (Not the second press of a double click, which makes and selects nothing on bare page; nor
    // while a side or corner is dragged (body.resizing, which edges.mjs may set after this hears of
    // the press: see move).)
    if (event.button !== 0 || event.detail > 1 || layoutHeld(event) || event.altKey || document.body.classList.contains('dragging') || document.body.classList.contains('resizing')) return;
    if (!canvas.contains(event.target) || nodeAt(event.target) || event.target.dataset?.overlay === 'true') return;
    const start = { x: event.clientX, y: event.clientY };
    const adding = event.shiftKey;
    const before = new Set(chosen);
    let rect = null;
    const move = ev => {
      // (The press began a resize instead (edges.mjs), marked after this heard of it.)
      if (!band && document.body.classList.contains('resizing')) { up(); return; }
      if (!band && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < THRESHOLD) return;
      ev.preventDefault();
      if (!band) {
        // (Not a text selection: what the press began of one is let go of, and the caret leaves
        // the text, so that what follows is about nodes: Shift and a click, Delete, a drag.)
        app.stopEditing?.();
        getSelection()?.removeAllRanges();
        band = document.createElement('div');
        band.className = 'select-band';
        band.dataset.overlay = 'true';
        canvas.append(band);
        document.body.classList.add('selecting');
      }
      rect = { left: Math.min(start.x, ev.clientX), right: Math.max(start.x, ev.clientX), top: Math.min(start.y, ev.clientY), bottom: Math.max(start.y, ev.clientY) };
      const origin = canvas.getBoundingClientRect();
      Object.assign(band.style, { left: (rect.left - origin.left) + 'px', top: (rect.top - origin.top) + 'px', width: (rect.right - rect.left) + 'px', height: (rect.bottom - rect.top) + 'px' });
      // What it touches is selected as it is drawn.
      const touched = [...canvas.querySelectorAll('.node[data-node-id]')].filter(node => {
        const r = node.getBoundingClientRect();
        return r.width && r.right >= rect.left && r.left <= rect.right && r.bottom >= rect.top && r.top <= rect.bottom;
      }).map(idOf);
      set(adding ? new Set([...before, ...touched]) : touched);
    };
    const up = () => {
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', up, true);
      band?.remove();
      band = null;
      document.body.classList.remove('selecting');
      // (The click of a rectangle is not a click on the page.)
      if (rect) window.addEventListener('click', stop => { stop.preventDefault(); stop.stopImmediatePropagation(); }, { capture: true, once: true });
    };
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', up, true);
  }, true);

  return {
    ids: () => [...chosen].filter(id => app.exists(id)),
    has: id => chosen.has(id),
    clear,
    set,
    // After a layout: marks on the nodes as they are now, and nodes no longer there let go of.
    refresh: () => { for (const id of [...chosen]) if (!app.exists(id)) chosen.delete(id); paint(); },
    onChange: tell => { listeners.add(tell); return () => listeners.delete(tell); },
  };
}
