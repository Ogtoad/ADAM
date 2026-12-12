// What can be dragged, and where to (drag.mjs is the mechanism):
//
//   node      Drag a block of the page (a block of text, a picture, a table, a formula, a widget;
//             a widget by its head, the block being written in only with Ctrl, anything with
//             Ctrl): it goes where its top left is let go, drawn to a line near it (guides.mjs),
//             and what is selected with it keeps its place beside it. The blocks in its way make
//             way (nodes.mjs makeWay, main.mjs placeNodes). Over a widget pinned to the view it
//             cannot go: the page shows it marked there, and let go there it goes back. Dropped on a
//             page number in the strip, it goes to that page where there is room (or on the +, to
//             a new page).
//   pinned    Ctrl-drag a widget pinned to the view: anywhere over the page (it floats over it,
//             and nothing about the page's blocks is in its way).
//   page      Ctrl-drag a page number: between other page numbers (reorders the chapter's pages),
//             or onto the chapter selector, which opens the chapter list, and onto a chapter there
//             (moves the page to that chapter)
//   chapter   Ctrl-drag a chapter in the chapter list: between other chapters (reorders them)
//
// The voice card keeps its own dragging (main.mjs dragVoice). Moves within the chapter showing are
// edits of the document (main.mjs), saved with its revision check like any edit; moving a page to
// another chapter and reordering chapters are host operations (page.move, chapter.move). Nodes are
// never re-created for a move: the layout moves them, so a widget's frame and a terminal keep running.
import { insertionIndex, installDrag, moveIndex } from './drag.mjs';
import { layoutHeld } from '../../ui/keys.mjs';
import { call, get, notice } from '../../ui/ui.mjs';
import { boxOf, clashes, onPage } from '../blocks/nodes.mjs';
import { translate, unmoved } from '../layout/placements.mjs';
import { viewportOf } from '../layout/scale.mjs';
import { baseRevision, openChapterList } from '../../books/chapters.mjs';

const box = node => node.getBoundingClientRect();
const inside = (rect, point, slack = 0) => point.x >= rect.left - slack && point.x <= rect.right + slack && point.y >= rect.top - slack && point.y <= rect.bottom + slack;
const under = point => document.elementFromPoint(point.x, point.y);

// app: { canvas, model(), selectedNodeIds(), obstacles() → the boxes of the widgets pinned to the view, snapMove(rect, movingIds) → rect (pixels from the
//        page's top left; the guides it took are shown), clearGuides(), previewLayout(preview | null),
//        placeNodes(moves), toPage(ids, pageId | null), reorderPages(pageId, beforeId | null),
//        movePinned(id, { x, y }), closeMenu(), grabbable(event, nodeElement): a press without the
//        layout key moves that node }
export function installMoves(app) {
  const { canvas } = app;
  const nodeOf = id => canvas.querySelector('.node[data-node-id="' + CSS.escape(id) + '"]');

  // A page number in the footer strip other than the one showing, or the + (a new page).
  const pageNumber = move => ({
    accept: (source, point) => {
      const node = under(point)?.closest?.('#pages ol button[data-page-id], #pages ol button[aria-label="New page"]');
      if (!node || node.getAttribute('aria-current') === 'page') return null;
      return { onto: node, pageId: node.dataset.pageId ?? null };
    },
    drop: (source, drop) => move(source, drop),
  });

  // ---------- nodes ----------
  // What moves with the node grabbed: the nodes selected with it, else that node alone.
  const groupFor = id => {
    const chosen = app.selectedNodeIds?.() ?? [];
    return chosen.includes(id) ? [...new Set([id, ...chosen])] : [id];
  };
  // Where the nodes held would land for a point: the one grabbed with its top left where it is let
  // go (drawn to a line near it), the others beside it as they were; and whether they fit there.
  const nodeDrop = (source, point) => {
    if (!inside(box(canvas), point)) return null;
    const view = viewportOf(canvas);
    const lead = source.items.find(item => item.id === source.lead);
    if (!lead) return null;
    const asked = { left: point.x - view.left - source.grabX, top: point.y - view.top - source.grabY, width: lead.width * view.width, height: lead.height * view.height };
    const rect = app.snapMove(asked, source.all);
    const moved = translate(source.items, source.lead, { x: rect.left / view.width - 0.5, y: rect.top / view.height - 0.5 });
    if (unmoved(source.items, moved)) return { stay: true, mark: null };
    const others = app.obstacles();
    const ok = moved.every(item => onPage(boxOf(item)) && !clashes(others, boxOf(item)).length);
    return { moves: moved, ok, mark: null, key: 'move:' + moved.map(item => item.id + '@' + item.x + ',' + item.y).join(';') };
  };
  const node = {
    name: 'node',
    grab: event => {
      if (event.target.closest?.('.edge-grip, input, textarea, select')) return null;
      const element = event.target.closest?.('#canvas .node');
      if (!element || !(layoutHeld(event) || app.grabbable?.(event, element))) return null;
      const id = element?.dataset.nodeId;
      const model = app.model();
      if (!id || !model) return null;
      const all = groupFor(id).filter(each => model.nodes.some(item => item.id === each));
      const items = all.map(each => model.nodes.find(item => item.id === each));
      const lead = items.find(item => item.id === id);
      if (!lead) return null;
      // (Where in its box it was pressed, from the box as it is stored: a turned node's
      // rectangle on the screen is the one around it.)
      const view = viewportOf(canvas);
      return { node: element, lead: id, all, items, page: lead.page, count: all.length,
        grabX: event.clientX - view.left - (lead.x + 0.5) * view.width, grabY: event.clientY - view.top - (lead.y + 0.5) * view.height };
    },
    start: source => { for (const id of source.all) { const element = nodeOf(id); if (element) element.dataset.dragging = 'true'; } },
    end: source => { app.clearGuides?.(); for (const id of source.all) delete nodeOf(id)?.dataset.dragging; },
    targets: [
      pageNumber((source, drop) => app.toPage(source.all, drop.pageId)),
      {
        accept: (source, point) => nodeDrop(source, point),
        drop: (source, drop) => {
          if (drop.stay) return;
          if (!drop.ok) { notice('Not there: a widget pinned over the page stands there.'); return; }
          app.placeNodes(drop.moves);
        },
      },
    ],
    // The page as it would be: the nodes where they would land (marked where they cannot go), and
    // the blocks in their way where they would make way to (main.mjs previewLayout).
    preview: (source, drop) => app.previewLayout(!drop || drop.stay || drop.onto ? null : {
      key: drop.key, ids: source.all, invalid: !drop.ok, fixed: source.all,
      nodes: list => list.map(item => { const moved = drop.moves.find(each => each.id === item.id); return moved ? { ...item, x: moved.x, y: moved.y } : item; }),
    }),
    failed: notice,
  };

  // ---------- widgets pinned to the view ----------
  const pinned = {
    name: 'pinned',
    grab: event => {
      if (!layoutHeld(event) || event.target.closest?.('input, textarea, select')) return null;
      const element = event.target.closest?.('#canvas > .panel[data-pinned="true"]:not(.voice)');
      if (!element) return null;
      const r = box(element);
      return { node: element, id: element.dataset.panelId, grabX: event.clientX - r.left, grabY: event.clientY - r.top };
    },
    targets: [{
      accept: (source, point) => {
        const view = viewportOf(canvas);
        const x = Math.max(-0.5, Math.min(0.5 - source.node.offsetWidth / view.width, (point.x - source.grabX - view.left) / view.width - 0.5));
        const y = Math.max(-0.5, Math.min(0.5 - source.node.offsetHeight / view.height, (point.y - source.grabY - view.top) / view.height - 0.5));
        return { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000, mark: null };
      },
      drop: (source, drop) => app.movePinned(source.id, { x: drop.x, y: drop.y }),
    }],
    preview: (source, drop) => app.previewLayout(drop ? {
      key: 'pinned:' + source.id + '@' + drop.x + ',' + drop.y, ids: [source.id],
      panels: list => list.map(item => item.id === source.id ? { ...item, placement: { ...item.placement, x: drop.x, y: drop.y } } : item),
    } : null),
    failed: notice,
  };

  // ---------- pages in the strip ----------
  const strip = () => get('pages').querySelector('ol');
  const pageButtons = () => [...strip().querySelectorAll('button[data-page-id], button[data-new-page]')];
  const page = {
    name: 'page',
    grab: event => {
      if (!layoutHeld(event)) return null;
      const element = event.target.closest?.('#pages ol button[data-page-id]');
      return element ? { node: element, pageId: element.dataset.pageId } : null;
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
          const to = moveIndex(buttons.indexOf(source.node), before);
          if (to === -1) return { stay: true };
          const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
          const x = before < rects.length ? rects[before].left - gap / 2 : rects.at(-1).right + gap / 2;
          return { before: buttons[before]?.dataset.pageId ?? null, mark: { node: list, at: x - box(list).left, axis: 'x' } };
        },
        drop: (source, drop) => { if (!drop.stay) app.reorderPages(source.pageId, drop.before); },
      },
      {
        // Resting on the chapter selector opens the chapter list.
        accept: (source, point) => {
          const element = under(point)?.closest?.('#chapter');
          return element ? { onto: element, spring: { key: 'chapters', run: () => openChapterList() }, stay: true } : null;
        },
        drop: () => {},
      },
      {
        // Onto another chapter in the list.
        accept: (source, point) => {
          const element = under(point)?.closest?.('#context [data-entry^="chapter:"]');
          const chapterId = element?.dataset.entry.slice('chapter:'.length);
          if (!element || chapterId === 'new' || app.model().chapters.find(item => item.id === chapterId)?.current) return null;
          return { onto: element, chapterId };
        },
        drop: async (source, drop) => {
          const chapter = app.model().chapters.find(item => item.id === drop.chapterId);
          app.closeMenu();
          await call('page.move', { pageId: source.pageId, chapterId: drop.chapterId, ...baseRevision() });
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
      const element = event.target.closest?.('#context [data-entry^="chapter:"]');
      if (!element || element.dataset.entry === 'chapter:new') return null;
      return { node: element, chapterId: element.dataset.entry.slice('chapter:'.length) };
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
  return installDrag({ kinds: [pinned, chapter, page, node] });
}
