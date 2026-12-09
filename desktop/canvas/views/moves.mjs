// What can be dragged, and where to (drag.mjs is the mechanism):
//
//   block     Ctrl-drag a block of text: to another place in the text, in any column (it goes
//             between the blocks it is dropped between; below the end of the text, at the end), or
//             onto a page number in the strip (to the end of that page's writing). What comes with
//             it (move-set.mjs): the other blocks selected with it; under a heading, its part of
//             the text; under a list item, the items nested in it. Alt held: that block alone.
//             With Ctrl held, pointing at a block shows what would come with it.
//   panel     Ctrl-drag its header: to a column, at a height (snapped as before;
//             a panel two columns wide keeps its span), or onto a page number (to that page)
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
import { startColumn } from '../layout/columns.mjs';
import { unscaled } from '../layout/scale.mjs';
import { baseRevision, openChapterList } from '../../books/chapters.mjs';

const box = node => node.getBoundingClientRect();
const inside = (rect, point, slack = 0) => point.x >= rect.left - slack && point.x <= rect.right + slack && point.y >= rect.top - slack && point.y <= rect.bottom + slack;
const under = point => document.elementFromPoint(point.x, point.y);

// app: { canvas, model(), renderedPage(), selectedBlockIds(), queueOperation(operation, redraw), changePanel(id, update, options),
//        dropPanel(panel, { column, top }), panelById(id), isNarrow(), capacity() }
export function installMoves(app) {
  const { canvas } = app;
  const columns = () => [...canvas.querySelectorAll(':scope > .column')];
  const columnAt = point => {
    const rect = box(canvas);
    if (point.y < rect.top || point.y > rect.bottom) return null;
    return columns().find(column => { const r = box(column); return point.x >= r.left - 12 && point.x <= r.right + 12; }) ?? null;
  };

  // A page number in the footer strip, other than the one showing (where the thing is). A number
  // is a sheet: a screenful of a stored page (main.mjs). start: the block it begins with; next:
  // the block after its last (none: it ends its stored page).
  const pageNumber = move => ({
    accept: (source, point) => {
      const node = under(point)?.closest?.('#pages ol button[data-page-id]');
      if (!node || node === source.node || node.getAttribute('aria-current') === 'page') return null;
      return { onto: node, pageId: node.dataset.pageId, start: node.dataset.start ?? null, next: node.dataset.next ?? null };
    },
    drop: (source, drop) => move(source, drop),
  });

  // ---------- blocks ----------
  // ids: the blocks that move together, in page order (move-set.mjs), all of one page.
  // column: the column the blocks start where they land (move-set.mjs relocate), 0 for none.
  // The blocks go into the stored page of the block they are put before; with no such block
  // (the end), into the page named.
  const moveBlocks = (ids, pageId, before, column = 0) => app.queueOperation(state => {
    const from = state.pages.find(page => page.blocks.some(block => block.id === ids[0]));
    const into = (before && before !== 'end' && !ids.includes(before) && state.pages.find(page => page.blocks.some(block => block.id === before))) || state.pages.find(page => page.id === pageId);
    if (!from || !into || !relocate(from.blocks, into.blocks, ids, before, { column })) return false;
    if (!from.blocks.length) from.blocks.push(newBlock());
    return true;
  }, true);
  // The blocks become a page of their own after the chapter's last (a drop in a column of the
  // view that no page has reached), starting the column they were dropped in.
  const moveToNewPage = (ids, column = 0) => {
    const id = crypto.randomUUID();
    return app.queueOperation(state => {
      const from = state.pages.find(page => page.blocks.some(block => block.id === ids[0]));
      const page = { id, blocks: [] };
      if (!from || !relocate(from.blocks, page.blocks, ids, null, { column })) return false;
      if (!from.blocks.length) from.blocks.push(newBlock());
      state.pages.push(page);
      return true;
    }, true);
  };
  // The blocks of the stored page a block is on (the view may show pages of several).
  const pageBlocks = id => app.model().pages.find(item => item.blocks.some(block => block.id === id))?.blocks ?? [];
  const nodeOf = id => canvas.querySelector('.block[data-block-id="' + CSS.escape(id) + '"]');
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
  // Between which blocks of the page a point is, for the blocks `ids` being dragged: the block to
  // go before (null: the end), the column they would start there (0: none; see relocate), and
  // where to draw the line.
  const textPlace = (point, ids) => {
    const column = columnAt(point);
    if (!column) return null;
    // The page in view that owns the column, the stored page that page is of, and the column's
    // number on its page (which is what a block's column mark counts in).
    const viewColumn = columns().indexOf(column) + 1;
    const sheet = app.sheetAt(viewColumn);
    const number = app.pageColumn(viewColumn);
    // A column of the view past the chapter's last page: what is dropped there begins a new page
    // after the last, in that column of it.
    if (!sheet) return { newPage: true, column: number > 1 ? number : 0, mark: { node: column, at: 2, axis: 'y' } };
    const page = app.model().pages.find(item => item.id === sheet.pageId);
    const order = page.blocks.map(block => block.id);
    const filled = columns().filter(item => item.querySelector(':scope > .block'));
    if (!filled.length) return null;
    const blocksOf = node => [...node.querySelectorAll(':scope > .block')];
    // (A line is drawn in the column, in the page's own pixels; the pointer and the boxes are the screen's.)
    const lineAt = (node, y) => ({ node, at: unscaled(y - box(node).top) + node.scrollTop, axis: 'y' });
    const gap = parseFloat(getComputedStyle(blocksOf(filled[0])[0]).marginBottom) || 0;
    let here = blocksOf(column);
    if (!here.length) {
      // A column the text has not reached: what is dropped starts it, before the text of the
      // columns after it. The line is drawn at the top of that column.
      const later = columns().slice(viewColumn, viewColumn + (2 - number)).flatMap(blocksOf)[0];
      return { before: later?.dataset.blockId ?? sheet.next ?? null, pageId: sheet.pageId, column: number, mark: { node: column, at: 2, axis: 'y' } };
    }
    const rects = here.map(box);
    const index = insertionIndex(rects, point, 'y');
    // At the top of a column that a block starts (nothing above the place but what is being
    // dragged): what is dropped starts the column, and that block follows it.
    const starts = startColumn(page.blocks.find(block => block.id === here[0].dataset.blockId)) === number &&
      here.slice(0, index).every(node => ids.includes(node.dataset.blockId)) ? number : 0;
    if (index < here.length) return { before: here[index].dataset.blockId, pageId: sheet.pageId, column: starts, mark: lineAt(column, rects[index].top - gap / 2) };
    const after = order.indexOf(here.at(-1).dataset.blockId);
    return { before: order[after + 1] ?? null, pageId: sheet.pageId, column: starts, mark: lineAt(column, rects.at(-1).bottom + gap / 2) };
  };
  const block = {
    name: 'block',
    grab: event => {
      if (!layoutHeld(event)) return null;
      const node = grabbable(event);
      if (!node) return null;
      const ids = setFor(node, event);
      return ids.length ? { node, id: node.dataset.blockId, ids, count: ids.length } : null;
    },
    // Everything that moves dims where it is, not only the block under the pointer.
    start: source => { showWith([]); for (const id of source.ids) { const node = nodeOf(id); if (node) node.dataset.dragging = 'true'; } },
    end: source => { for (const id of source.ids) delete nodeOf(id)?.dataset.dragging; },
    targets: [
      // To the end of what that page shows.
      pageNumber((source, drop) => moveBlocks(source.ids, drop.pageId, drop.next ?? 'end')),
      {
        accept: (source, point) => {
          const place = textPlace(point, source.ids);
          if (!place) return null;
          // Dropped where it already is: nothing to show or do.
          if (!place.newPage && staysPut(pageBlocks(source.id), source.ids, place.before, place.column)) return { mark: null, stay: true };
          return place;
        },
        drop: (source, drop) => { if (drop.newPage) moveToNewPage(source.ids, drop.column); else if (!drop.stay) moveBlocks(source.ids, drop.pageId ?? app.renderedPage(), drop.before, drop.column); },
      },
    ],
  };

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
      const pinned = app.panelById(source.panelId)?.placement.kind === 'workspace';
      const place = pinned ? null : app.boxPlace(columns().indexOf(column) + 1, point.y, source.panelId);
      return { column, top: Math.min(.95, offset / height), y: point.y, mark: place?.mark ?? { node: column, at: offset, axis: 'y' } };
    },
    drop: (source, drop) => { const panel = app.panelById(source.panelId); if (panel) app.dropPanel(panel, drop); },
  };
  const panel = {
    name: 'panel',
    grab: event => {
      if (app.isNarrow()) return null;
      const head = layoutHeld(event) && event.target.closest?.('.panel-head');
      if (!head || event.target.closest('input, textarea, select')) return null;
      const node = head.closest('.panel');
      if (!node || node.classList.contains('voice') || !app.panelById(node.dataset.panelId)) return null;
      return { node, panelId: node.dataset.panelId };
    },
    targets: [
      pageNumber((source, drop) =>
        // To another page, at the same place on it; the view stays where it is.
        app.changePanel(source.panelId, item => ({ ...item, placement: { ...item.placement, kind: 'page', pageId: drop.pageId, blockId: drop.start ?? undefined, originPageId: undefined } }), { show: false })),
      panelTarget,
    ],
  };

  // ---------- pages in the strip ----------
  const strip = () => get('pages').querySelector('ol');
  const pageButtons = () => [...strip().querySelectorAll('button[data-page-id]')];
  const reorderPage = (pageId, to) => app.queueOperation(state => {
    const from = state.pages.findIndex(page => page.id === pageId);
    if (from === -1 || to < 0 || to >= state.pages.length) return false;
    const [page] = state.pages.splice(from, 1);
    state.pages.splice(to, 0, page);
    return true;
  }, true);
  const page = {
    name: 'page',
    grab: event => {
      if (!layoutHeld(event)) return null;
      const node = event.target.closest?.('#pages ol button[data-page-id]');
      return node ? { node, pageId: node.dataset.pageId } : null;
    },
    targets: [
      {
        // Between the page numbers.
        accept: (source, point) => {
          const list = strip();
          if (!inside(box(list), point, 8)) return null;
          const buttons = pageButtons();
          const rects = buttons.map(box);
          const before = insertionIndex(rects, point, 'x');
          // By its page, not its node: the strip is drawn again while a drag is under way. A
          // stored page with several sheets moves as one: a drop among its sheets is after it.
          const stored = [...new Set(buttons.map(node => node.dataset.pageId))];
          const lead = before < buttons.length && buttons[before - 1]?.dataset.pageId !== buttons[before].dataset.pageId;
          const beforePage = before >= buttons.length ? stored.length : stored.indexOf(buttons[before].dataset.pageId) + (lead ? 0 : 1);
          const to = moveIndex(stored.indexOf(source.pageId), beforePage);
          if (to === -1) return { stay: true };
          const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
          const x = before < rects.length ? rects[before].left - gap / 2 : rects.at(-1).right + gap / 2;
          return { to, mark: { node: list, at: x - box(list).left, axis: 'x' } };
        },
        drop: (source, drop) => { if (!drop.stay) reorderPage(source.pageId, drop.to); },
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
          const moved = await call('page.move', { pageId: source.pageId, chapterId: drop.chapterId, ...baseRevision() });
          notice('Moved the page to “' + (chapter?.title ?? 'the chapter') + '”, page ' + moved.number);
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
