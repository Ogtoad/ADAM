// What can be dragged, and where to (drag.mjs is the mechanism):
//
//   block     Ctrl-drag a block of text, or one that spans the page: to another place in the text,
//             in any column (it goes between the blocks it is dropped between, a block spanning
//             the page among them; below the end of the text, at the end), or
//             onto a page number in the strip (to the end of that page's writing). What comes with
//             it (move-set.mjs): the other blocks selected with it; under a heading, its part of
//             the text; under a list item, the items nested in it. Alt held: that block alone.
//             With Ctrl held, pointing at a block shows what would come with it.
//   panel     Ctrl-drag it: to a column, at a height (snapped as before; a panel two columns wide
//             keeps its span), or onto a page number (to that page)
//
// A free node (placements.mjs: a block or a panel with a place of its own) and
// a panel move by the same operation (placements.mjs): the one grabbed goes where its top left is
// let go, drawn to a line near it (guides.mjs), and what is selected with it, blocks and panels
// alike, keeps its place beside it. In flowing text a move is a place in the order of the text.
//
//   page      Ctrl-drag a page number: between other page numbers (reorders the chapter's pages),
//             or onto the chapter selector, which opens the chapter list, and onto a chapter there
//             (moves the page to that chapter)
//   chapter   Ctrl-drag a chapter in the chapter list: between other chapters (reorders them)
//
// The voice widget is not placed in the flow and keeps its own free dragging (main.mjs dragVoice).
// Moves within the chapter showing are edits of the document (app.queueOperation), saved with its
// revision check like any edit; moving a page to another chapter and reordering chapters are
// host operations (page.move, chapter.move). Nodes are never re-created for a move: the layout
// moves them (render(), moveBefore), so a widget's frame and a terminal keep running.
import { insertionIndex, installDrag, moveIndex } from './drag.mjs';
import { layoutHeld } from '../../ui/keys.mjs';
import { call, get, notice } from '../../ui/ui.mjs';
import { newBlock } from '../blocks/document.mjs';
import { moveSet, relocate, staysPut } from './move-set.mjs';
import { FREE_UNITS, canvasIds, joinText, leaveText, putInCanvas, settleCanvases, settleTexts } from '../blocks/canvases.mjs';
import { unscaled } from '../layout/scale.mjs';
import { applyMoves, translate, unmoved } from '../layout/placements.mjs';
import { baseRevision, openChapterList } from '../../books/chapters.mjs';

const box = node => node.getBoundingClientRect();
const inside = (rect, point, slack = 0) => point.x >= rect.left - slack && point.x <= rect.right + slack && point.y >= rect.top - slack && point.y <= rect.bottom + slack;
const under = point => document.elementFromPoint(point.x, point.y);

// app: { canvas, model(), renderedPage(), selectedBlockIds(), selectedNodeIds(), queueOperation(operation, redraw),
//        changePanel(id, update, options), droppedPlacement(panel, drop), panelById(id), isNarrow(), capacity(),
//        displayedPlace(id), freeSpot(x, y, moving, lead), clearGuides(), pageColumn, sheetAt, boxPlace, previewLayout }
export function installMoves(app) {
  const { canvas } = app;
  const columns = () => [...canvas.querySelectorAll(':scope > .column')];
  const columnAt = point => {
    const rect = box(canvas);
    if (point.y < rect.top || point.y > rect.bottom) return null;
    return columns().find(column => { const r = box(column); return point.x >= r.left - 12 && point.x <= r.right + 12; }) ?? null;
  };

  // A page number in the footer strip, other than the one showing (where the thing is). A number
  // is a page: what the canvas shows at once (main.mjs). start: the block it begins with; next:
  // the block after its last (none: it is the last).
  const pageNumber = move => ({
    accept: (source, point) => {
      const node = under(point)?.closest?.('#pages ol button[data-page]');
      if (!node || node === source.node || node.getAttribute('aria-current') === 'page' || node.dataset.blank) return null;
      return { onto: node, start: node.dataset.start ?? null, next: node.dataset.next ?? null, canvas: node.dataset.canvas ?? '' };
    },
    drop: (source, drop) => move(source, drop),
  });

  // ---------- blocks ----------
  // ids: the blocks that move together, in the order of the text (move-set.mjs).
  // before: the block they go before (null: the very end of the chapter; 'end': the end of its
  // writing, before the empty lines that close it, as canvas.move puts them on the last page).
  // canvas: the canvas they go into (canvases.mjs; '' the first); undefined: each keeps its own.
  // (In a canvas whose text flows. On one of positioned nodes a move changes places, not the
  // order of the text: positionedDrop.)
  const placeBlocks = (list, ids, before, canvas) => {
    // (Each block's canvas written out first: a canvas whose first block goes keeps the rest.)
    settleCanvases(list);
    let changed = relocate(list, list, ids, before);
    const wanted = new Set(ids);
    if (canvas !== undefined) {
      for (const block of list) if (wanted.has(block.id) && (block.canvas ?? '') !== canvas) { putInCanvas(block, canvas); changed = true; }
    }
    return changed;
  };
  // withPanels: the panels selected with them. In the flow they come along: each after the last
  // of the blocks moved, in the order they were in.
  const moveBlocks = (ids, before, canvas, withPanels = []) => app.queueOperation(state => {
    let changed = placeBlocks(state.blocks, ids, before, canvas);
    const last = ids.at(-1);
    withPanels.forEach((id, rank) => {
      const panel = state.panels.find(item => item.id === id);
      if (!panel || panel.placement.kind !== 'page' || (ids.includes(panel.placement.blockId) && panel.placement.flow === 'after')) return;
      const { column: _column, top: _top, starts: _starts, ...rest } = panel.placement;
      panel.placement = { ...rest, blockId: last, flow: 'after', rank };
      changed = true;
    });
    if (!changed) return false;
    if (!state.blocks.length) state.blocks.push(newBlock());
    return true;
  }, true);
  // Whether a drop leaves the blocks as they are: in the same place, in the same canvas.
  const sameCanvas = (ids, canvas) => {
    if (canvas === undefined) return true;
    const list = pageBlocks();
    const of = canvasIds(list);
    return ids.every(id => of[list.findIndex(block => block.id === id)] === canvas);
  };
  // The chapter's blocks.
  const pageBlocks = () => app.model().blocks;
  const nodeOf = id => canvas.querySelector('.block[data-block-id="' + CSS.escape(id) + '"]');
  // (A block in a text block of several stands where the box does: the box is its node.)
  const anyNode = id => { const node = nodeOf(id); return node?.closest('.text-block') ?? node ?? canvas.querySelector('.panel[data-panel-id="' + CSS.escape(id) + '"]'); };
  // What would move with the block under a press or the pointer: Alt takes that block alone.
  const setFor = (node, event) => moveSet(pageBlocks(node.dataset.blockId), node.dataset.blockId, { selected: app.selectedBlockIds?.() ?? [], alone: event.altKey === true });
  const grabbable = event => {
    const node = event.target.closest?.('#canvas .block');
    return node && !node.closest('.panel') && node.dataset.blockId ? node : null;
  };
  // With the layout key held, pointing at a block shows what would come with it.
  let shownWith = [];
  const showWith = ids => {
    if (ids.length === shownWith.length && ids.every((id, index) => id === shownWith[index])) return;
    for (const id of shownWith) delete nodeOf(id)?.dataset.moveWith;
    shownWith = ids;
    for (const id of ids) { const node = nodeOf(id); if (node) node.dataset.moveWith = 'true'; }
  };
  const pointAt = event => {
    const node = layoutHeld(event) && !document.body.classList.contains('dragging') ? grabbable(event) : null;
    const ids = node ? setFor(node, event) : [];
    showWith(ids.length > 1 ? ids : []);
  };
  canvas.addEventListener('pointermove', pointAt);
  canvas.addEventListener('pointerleave', () => showWith([]));
  window.addEventListener('keyup', () => showWith([]), true);
  window.addEventListener('blur', () => showWith([]));
  // Between which blocks of the page a point is: the block to go before (null: the end) and
  // where to draw the line. A block that spans the page is laid over the columns, and has its
  // place in each of them as a slot: a drop above or below the slot is a drop before or after it.
  // skip: the blocks being moved (laid out where they would land, they are no place to drop).
  const textPlace = (point, skip = new Set()) => {
    const column = columnAt(point);
    if (!column) return null;
    const viewColumn = columns().indexOf(column) + 1;
    const sheet = app.sheetAt(viewColumn);
    const number = app.pageColumn(viewColumn);
    // A column of the canvas the text has not reached: it is part of the page showing, and what
    // is dropped there goes after the page's text.
    if (!sheet) {
      let last = null;
      for (let at = viewColumn - 1; at >= 1 && !last; at--) last = app.sheetAt(at);
      return last ? { before: last.next ?? null, canvas: last.canvas ?? '', mark: { node: column, at: 2, axis: 'y' } } : null;
    }
    const order = app.model().blocks.map(block => block.id);
    const known = new Set(order);
    // The blocks of a column, and the slots of the blocks laid over it, top to bottom.
    const itemsOf = node => [...node.querySelectorAll(':scope > .block, :scope > .panel-space')]
      .map(item => ({ node: item, id: item.dataset.blockId ?? item.dataset.spaceFor }))
      .filter(item => known.has(item.id) && !skip.has(item.id));
    const filled = columns().map(itemsOf).find(list => list.some(item => item.node.classList.contains('block')));
    if (!filled) return null;
    // (A line is drawn in the column, in the page's own pixels; the pointer and the boxes are the screen's.)
    const lineAt = (node, y) => ({ node, at: unscaled(y - box(node).top) + node.scrollTop, axis: 'y' });
    const first = filled.find(item => item.node.classList.contains('block')).node;
    const gap = parseFloat(getComputedStyle(first).marginBottom) || 0;
    const here = itemsOf(column);
    if (!here.length) {
      // A column the text has not reached: what is dropped there goes after the text before it.
      const later = columns().slice(viewColumn, viewColumn + (2 - number)).flatMap(itemsOf)[0];
      return { before: later?.id ?? sheet.next ?? null, canvas: sheet.canvas ?? '', mark: { node: column, at: 2, axis: 'y' } };
    }
    const rects = here.map(item => box(item.node));
    const index = insertionIndex(rects, point, 'y');
    if (index < here.length) return { before: here[index].id, canvas: sheet.canvas ?? '', mark: lineAt(column, rects[index].top - gap / 2) };
    let after = order.indexOf(here.at(-1).id) + 1;
    while (after < order.length && skip.has(order[after])) after++;
    return { before: order[after] ?? null, canvas: sheet.canvas ?? '', mark: lineAt(column, rects.at(-1).bottom + gap / 2) };
  };
  // ---------- positioned canvases: one move for every kind of node (placements.mjs) ----------
  // What moves with the node grabbed: the nodes selected with it (blocks and panels alike), else
  // what was grabbed (`own`: a block's set, a panel alone).
  const groupFor = (id, own) => {
    const chosen = app.selectedNodeIds?.() ?? [];
    return chosen.includes(id) ? [...new Set([...own, ...chosen])] : own;
  };
  // A free node dropped: it goes where its top left is let go, and what moves with it keeps its place beside
  // it (clamped as a group). The proposal is worked out once: the preview draws it and the drop
  // stores it, as it is. source: { lead, all, grabX, grabY }.
  const positionedDrop = (source, point) => {
    // (What is held is free: what is in the text moves in the order of the text.)
    if (!anyNode(source.lead)?.dataset.free) return null;
    // Anywhere on the page, over its text or beside it: the page is the one in view. (The
    // column under the point, or the first, is only where a panel new to the page is anchored.)
    const column = columnAt(point) ?? columns()[0];
    if (!column) return null;
    const viewColumn = app.sheetAt(columns().indexOf(column) + 1) ? columns().indexOf(column) + 1 : 1;
    const sheet = app.sheetAt(viewColumn);
    if (!sheet) return null;
    const canvasId = sheet.canvas ?? '';
    // As the page showed them when the drag began (a preview is the page as it would be: not that).
    const items = source.places ??= source.all.map(id => app.displayedPlace(id)).filter(Boolean);
    if (!items.some(item => item.id === source.lead)) return null;
    // Where the node held comes to rest: where its top left is let go, drawn to a line of the
    // page, of the soft grid or of a node that stays when it is near one (the line is shown).
    const spot = app.freeSpot(point.x - (source.grabX ?? 0), point.y - (source.grabY ?? 0), source.all, source.lead);
    if (!spot) return null;
    // What moves is where each was put (the page may show one lower, pushed down under another:
    // that is not where it is), by as much as the one held is seen to move.
    const put = items.map(item => ({ ...item, track: item.own?.track ?? item.track, at: item.own?.at ?? item.at }));
    const seen = items.find(item => item.id === source.lead);
    const held = put.find(item => item.id === source.lead);
    const moved = translate(put, source.lead, { track: held.track + (spot.track - seen.track), at: held.at + (spot.at - seen.at) }, FREE_UNITS);
    if (unmoved(put, moved)) return { positioned: true, stay: true, mark: null };
    const kept = moved.map(({ own: _own, ...rest }) => rest);
    // (A panel that is not on this canvas's text yet is anchored to a block of it.)
    const moves = kept.map(item => item.kind === 'panel' && !item.anchored
      ? { ...item, anchor: app.boxPlace(viewColumn, point.y, item.id)?.placement ?? null } : item);
    return { positioned: true, canvas: canvasId, moves, mark: null, key: 'free:' + moves.map(item => item.id + '@' + item.track + '^' + item.at).join(',') };
  };
  // A block of the text let go on open space, outside the text block's box (or anywhere, with
  // Shift held): it is lifted out and stands where it is let go, as wide as it was, and what
  // moves with it keeps its place beside it. From then on it is a free node.
  const liftedDrop = (source, point) => {
    // (One taken out of a text block of several stands wherever it is let go.)
    if (app.isNarrow() || !(source.member || point.shift || app.besideText?.(point))) return null;
    // As the page showed them when the drag began (a preview is the page as it would be).
    const items = source.lifted ??= app.textPlaces(source.ids);
    if (!items.some(item => item.id === source.lead)) return null;
    const spot = app.freeSpot(point.x - (source.grabX ?? 0), point.y - (source.grabY ?? 0), source.ids, source.lead);
    if (!spot) return null;
    const moves = translate(items, source.lead, spot, FREE_UNITS).map(item => ({ ...item, kind: 'block' }));
    return { positioned: true, lift: true, moves, mark: null, key: 'lift:' + moves.map(item => item.id + '@' + item.track + '^' + item.at).join(',') };
  };
  // A block of the text let go on another text block (a box of several, or a block that stands
  // alone): it goes into it, among its blocks where it is let go, or after its last.
  const joinDrop = (source, point) => {
    const moving = new Set(source.ids);
    const under = document.elementsFromPoint(point.x, point.y)
      .map(node => node.closest?.('#canvas > .text-block:not([data-echo]), #canvas > .block[data-free="true"]'))
      .find(node => node && !moving.has(node.dataset.blockId));
    if (!under || app.isNarrow()) return null;
    const target = under.dataset.textHead ?? under.dataset.blockId;
    if (!target || moving.has(target) && !under.dataset.textHead) return null;
    const inner = under.dataset.textHead && !under.dataset.paged ? [...under.querySelectorAll(':scope > .text-flow > .block')].filter(node => !moving.has(node.dataset.blockId)) : [];
    // (Its first block may be the one moved: then it goes in by another of its blocks.)
    const anchor = moving.has(target) ? inner[0]?.dataset.blockId : target;
    if (!anchor) return null;
    const index = inner.length ? insertionIndex(inner.map(box), point, 'y') : -1;
    const before = index >= 0 && index < inner.length ? inner[index].dataset.blockId : null;
    return { join: anchor, before, mark: null, key: 'join:' + source.ids.join(',') + '>' + anchor + '<' + before };
  };
  const joinBlocks = (ids, target, before) => app.queueOperation(state => joinText(state.blocks, ids, target, before), true);
  const previewPositioned = (source, drop) => app.previewLayout({
    key: drop.key, ids: source.all,
    blocks: list => { if (drop.lift) leaveText(list, source.ids); applyMoves({ blocks: list, panels: [] }, drop.moves.filter(move => move.kind === 'block')); if (drop.lift) settleTexts(list); return list; },
    panels: list => { applyMoves({ blocks: [], panels: list }, drop.moves.filter(move => move.kind === 'panel')); return list; },
  });
  // One change of the document, and one step to undo.
  const dropPositioned = (drop, source) => app.queueOperation(state => {
    settleCanvases(state.blocks);
    // (Lifted out of a text block of several, it is no longer one of its blocks.)
    const left = drop.lift ? leaveText(state.blocks, source.ids) : false;
    const moved = applyMoves(state, drop.moves);
    if (left) settleTexts(state.blocks);
    return left || moved;
  }, true);
  // Over what is being moved, as the page shows it where it would land: the drop stays as it is.
  const overMoved = (nodes, point) => nodes.some(node => node?.isConnected && inside(box(node), point));
  const block = {
    name: 'block',
    grab: event => {
      if (!layoutHeld(event)) return null;
      const node = grabbable(event);
      if (!node) return null;
      // A block in a text block of several: the box is what moves, as any free node does; with
      // Alt, that block alone, out of it.
      const boxed = node.closest('.text-block');
      if (boxed && !event.altKey) {
        const head = boxed.dataset.textHead;
        const all = groupFor(head, [head]);
        return { node: boxed, id: head, ids: [head], lead: head, all, count: all.length, inText: false, grabX: event.clientX - box(boxed).left, grabY: event.clientY - box(boxed).top };
      }
      const ids = boxed ? [node.dataset.blockId] : setFor(node, event);
      // (Where in it it was pressed: a free node's top left goes where it is let go.)
      const all = groupFor(node.dataset.blockId, ids);
      return ids.length ? { node, id: node.dataset.blockId, ids, lead: node.dataset.blockId, all, count: all.length, inText: !node.dataset.free, member: Boolean(boxed), grabX: event.clientX - box(node).left, grabY: event.clientY - box(node).top } : null;
    },
    // Everything that moves dims where it is, not only the block under the pointer.
    start: source => { showWith([]); for (const id of source.all) { const node = anyNode(id); if (node) node.dataset.dragging = 'true'; } },
    end: source => { app.clearGuides?.(); for (const id of source.all) delete anyNode(id)?.dataset.dragging; },
    targets: [
      // To the end of what that page shows.
      pageNumber((source, drop) => moveBlocks(source.ids, drop.next ?? 'end', drop.canvas)),
      {
        accept: (source, point) => {
          // A free block: the one move of every free node (positionedDrop).
          // (One of the text, while it is shown where it would stand free, is still of the text.)
          const positioned = source.inText ? joinDrop(source, point) ?? liftedDrop(source, point) : positionedDrop(source, point);
          if (positioned) { source.last = positioned; return positioned; }
          if (source.last && !source.last.positioned && overMoved(movedNodes(source), point)) return source.last;
          const place = textPlace(point, new Set(source.ids));
          if (!place) return null;
          // Dropped where it already is: nothing to show or do.
          source.last = staysPut(pageBlocks(), source.ids, place.before) && sameCanvas(source.ids, place.canvas) ? { mark: null, stay: true } : place;
          return source.last;
        },
        drop: (source, drop) => {
          if (drop.stay) return;
          if (drop.join) joinBlocks(source.ids, drop.join, drop.before);
          else if (drop.positioned) dropPositioned(drop, source);
          else moveBlocks(source.ids, drop.before, drop.canvas, source.all.filter(id => !source.ids.includes(id)));
        },
      },
    ],
    // The page as it would be: the blocks where they would land.
    preview: (source, drop) => drop?.join ? app.previewLayout({ key: drop.key, ids: source.ids, blocks: list => { joinText(list, source.ids, drop.join, drop.before); return list; } })
      : drop?.positioned && !drop.stay ? previewPositioned(source, drop) : app.previewLayout(!drop || drop.stay || drop.onto ? null : {
      key: 'block:' + source.ids.join(',') + '>' + drop.before + '@' + drop.canvas,
      ids: source.ids,
      blocks: list => { placeBlocks(list, source.ids, drop.before, drop.canvas); return list; },
    }),
  };
  // The nodes of what moves: a block, and the slots of one laid over the columns.
  const movedNodes = source => source.ids.flatMap(id => [nodeOf(id), ...canvas.querySelectorAll('.panel-space[data-space-for="' + CSS.escape(id) + '"]')]);

  // ---------- panels ----------
  const panelTarget = {
    accept: (source, point) => {
      const column = columnAt(point);
      // (Not in a column past the chapter's last page: a panel is on a page, and there is none.)
      if (!column || !app.sheetAt(columns().indexOf(column) + 1)) return null;
      const rect = box(column);
      const height = app.capacity() ?? rect.height;
      const offset = Math.max(0, Math.min(height, unscaled(point.y - rect.top) + column.scrollTop));
      // On a page the panel becomes a box in the text: the line is where it will come, under
      // the paragraph it is anchored to. A pinned panel stays at the height it is dropped at.
      const panel = app.panelById(source.panelId);
      if (!panel) return null;
      // A free panel: the one move of every free node (positionedDrop).
      const positioned = positionedDrop(source, point);
      if (positioned) { source.last = positioned; return positioned; }
      if (source.last && overMoved([source.node, ...canvas.querySelectorAll('.panel-space[data-space-for="' + CSS.escape(source.panelId) + '"]')], point)) return source.last;
      const pinned = panel.placement.kind === 'workspace';
      const place = pinned ? null : app.boxPlace(columns().indexOf(column) + 1, point.y, source.panelId);
      const drop = { column, top: Math.min(.95, offset / height), y: point.y, mark: place?.mark ?? { node: column, at: offset, axis: 'y' } };
      // Where it lands is worked out here, on the page as it is shown, and kept for the drop.
      drop.placement = app.droppedPlacement(panel, drop);
      if (!drop.placement) return null;
      source.last = drop;
      return drop;
    },
    drop: (source, drop) => {
      if (drop.stay) return;
      if (drop.positioned) dropPositioned(drop);
      else app.changePanel(source.panelId, item => ({ ...item, placement: drop.placement }));
    },
  };
  const panel = {
    name: 'panel',
    grab: event => {
      if (app.isNarrow()) return null;
      // Anywhere on it but its sides (those resize it, edges.mjs); its content takes no press
      // while the layout key is held (layout.css).
      const node = layoutHeld(event) && !event.target.closest?.('.edge-grip') ? event.target.closest?.('#canvas .panel') : null;
      if (!node || event.target.closest('input, textarea, select')) return null;
      if (!node || node.classList.contains('voice') || !app.panelById(node.dataset.panelId)) return null;
      const r = box(node);
      const id = node.dataset.panelId;
      const all = groupFor(id, [id]);
      return { node, panelId: id, lead: id, all, count: all.length, grabX: event.clientX - r.left, grabY: event.clientY - r.top };
    },
    start: source => { for (const id of source.all) { const node = anyNode(id); if (node && node !== source.node) node.dataset.dragging = 'true'; } },
    end: source => { app.clearGuides?.(); for (const id of source.all) delete anyNode(id)?.dataset.dragging; },
    preview: (source, drop) => {
      if (drop?.positioned && !drop.stay) { previewPositioned(source, drop); return; }
      if (!drop?.placement) { app.previewLayout(null); return; }
      const { placement } = drop;
      app.previewLayout({
        key: 'panel:' + source.panelId + '>' + JSON.stringify(placement),
        ids: [source.panelId],
        panels: list => list.map(item => item.id === source.panelId ? { ...item, placement } : item),
      });
    },
    targets: [
      pageNumber((source, drop) =>
        // To another page, at the same place on it; the view stays where it is.
        app.changePanel(source.panelId, item => ({ ...item, placement: { ...item.placement, kind: 'page', blockId: drop.start ?? undefined } }), { show: false })),
      panelTarget,
    ],
  };

  // ---------- pages in the strip ----------
  // A page is what the canvas shows at once; dragged between two others, its text goes there.
  const strip = () => get('pages').querySelector('ol');
  const pageButtons = () => [...strip().querySelectorAll('button[data-page]:not([data-blank])')];
  const blocksOfPage = node => {
    const all = app.model().blocks.map(block => block.id);
    const from = all.indexOf(node.dataset.start);
    const to = node.dataset.next ? all.indexOf(node.dataset.next) : all.length;
    return from === -1 ? [] : all.slice(from, to === -1 ? all.length : to);
  };
  const page = {
    name: 'page',
    grab: event => {
      if (!layoutHeld(event)) return null;
      const node = event.target.closest?.('#pages ol button[data-page]:not([data-blank])');
      const ids = node ? blocksOfPage(node) : [];
      return ids.length ? { node, page: Number(node.dataset.page), ids } : null;
    },
    targets: [
      {
        // Between the page numbers: before the page that follows the gap (none: the end).
        accept: (source, point) => {
          const list = strip();
          if (!inside(box(list), point, 8)) return null;
          const buttons = pageButtons();
          const rects = buttons.map(box);
          const before = insertionIndex(rects, point, 'x');
          const at = source.page - 1;
          if (before === at || before === at + 1) return { stay: true };
          const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
          const x = before < rects.length ? rects[before].left - gap / 2 : rects.at(-1).right + gap / 2;
          // A whole canvas dropped where a canvas begins (or at the end) stays a canvas of its
          // own; a page of one goes into the canvas it is dropped in.
          // (buttons[source.page]: the page after it.)
          const whole = source.node.dataset.canvasStart === 'true' && (!buttons[source.page] || buttons[source.page].dataset.canvasStart === 'true');
          const atStart = before >= buttons.length || buttons[before].dataset.canvasStart === 'true';
          const canvas = whole && atStart ? undefined : (buttons[before] ?? buttons.at(-1)).dataset.canvas ?? '';
          return { before: buttons[before]?.dataset.start ?? 'end', canvas, mark: { node: list, at: x - box(list).left, axis: 'x' } };
        },
        drop: (source, drop) => { if (!drop.stay) moveBlocks(source.ids, drop.before, drop.canvas); },
      },
      {
        // Resting on the chapter selector opens the chapter list.
        accept: (source, point) => {
          const node = under(point)?.closest?.('#chapter');
          return node ? { onto: node, spring: { key: 'chapters', run: () => openChapterList() }, stay: true } : null;
        },
        drop: () => {},
      },
      {
        // Onto another chapter in the list.
        accept: (source, point) => {
          const node = under(point)?.closest?.('#context [data-entry^="chapter:"]');
          const chapterId = node?.dataset.entry.slice('chapter:'.length);
          if (!node || chapterId === 'new' || app.model().chapters.find(item => item.id === chapterId)?.current) return null;
          return { onto: node, chapterId };
        },
        drop: async (source, drop) => {
          const chapter = app.model().chapters.find(item => item.id === drop.chapterId);
          app.closeMenu();
          await call('page.move', { blockIds: source.ids, chapterId: drop.chapterId, ...baseRevision() });
          notice('Moved the page to the end of “' + (chapter?.title ?? 'the chapter') + '”');
        },
      },
    ],
    failed: notice,
  };

  // ---------- chapters in the chapter list ----------
  const chapterEntries = () => [...get('context').querySelectorAll('[data-entry^="chapter:"]:not([data-entry="chapter:new"])')];
  const chapter = {
    name: 'chapter',
    grab: event => {
      if (!layoutHeld(event)) return null;
      const node = event.target.closest?.('#context [data-entry^="chapter:"]');
      if (!node || node.dataset.entry === 'chapter:new') return null;
      return { node, chapterId: node.dataset.entry.slice('chapter:'.length) };
    },
    targets: [{
      accept: (source, point) => {
        const menu = get('context');
        if (menu.hidden || !inside(box(menu), point, 12)) return null;
        const entries = chapterEntries();
        const rects = entries.map(box);
        const before = insertionIndex(rects, point, 'y');
        const to = moveIndex(entries.indexOf(source.node), before);
        if (to === -1) return { stay: true };
        const y = before < rects.length ? rects[before].top : rects.at(-1).bottom;
        return { to, before, mark: { node: menu, at: y - box(menu).top + menu.scrollTop, axis: 'y' } };
      },
      drop: async (source, drop) => {
        if (drop.stay) return;
        // The list shows the new order at once; the host has the last word.
        const entries = chapterEntries();
        const row = source.node.closest('li');
        const anchor = entries[drop.before]?.closest('li') ?? entries.at(-1).closest('li').nextSibling;
        row.parentElement.insertBefore(row, anchor);
        try { await call('chapter.move', { chapterId: source.chapterId, position: drop.to + 1, ...baseRevision() }); }
        catch (error) { app.closeMenu(); throw error; }
      },
    }],
    failed: notice,
  };
  block.failed = notice;
  panel.failed = notice;
  return installDrag({ kinds: [panel, chapter, page, block] });
}
