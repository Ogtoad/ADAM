// What can be dragged, and where to (drag.mjs is the mechanism):
//
//   block     Ctrl-drag a block of text: to another place in the text, in any column (it goes
//             between the blocks it is dropped between; below the end of the text, at the end), or
//             onto a page number in the strip (to the end of that page's writing)
//   panel     drag its grip, or Ctrl-drag its header: to a column, at a height (snapped as before;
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
import { call, get, notice } from './ui.mjs';
import { isBlank as blank, newBlock } from './document.mjs';
import { baseRevision, openChapterList } from './chapters.mjs';

const box = node => node.getBoundingClientRect();
const inside = (rect, point, slack = 0) => point.x >= rect.left - slack && point.x <= rect.right + slack && point.y >= rect.top - slack && point.y <= rect.bottom + slack;
const under = point => document.elementFromPoint(point.x, point.y);

// app: { canvas, model(), renderedPage(), queueOperation(operation, redraw), changePanel(id, update, options),
//        dropPanel(panel, { column, top }), panelById(id), isNarrow(), capacity() }
export function installMoves(app) {
  const { canvas } = app;
  const columns = () => [...canvas.querySelectorAll(':scope > .column')];
  const columnAt = point => {
    const rect = box(canvas);
    if (point.y < rect.top || point.y > rect.bottom) return null;
    return columns().find(column => { const r = box(column); return point.x >= r.left - 12 && point.x <= r.right + 12; }) ?? null;
  };

  // A page number in the footer strip, other than the page the thing is on.
  const pageNumber = (pageOf, move) => ({
    accept: (source, point) => {
      const node = under(point)?.closest?.('#pages ol button[data-page-id]');
      if (!node || node === source.node || node.dataset.pageId === pageOf(source)) return null;
      return { onto: node, pageId: node.dataset.pageId };
    },
    drop: (source, drop) => move(source, drop.pageId),
  });

  // ---------- blocks ----------
  const moveBlock = (id, pageId, before) => app.queueOperation(state => {
    const from = state.pages.find(page => page.blocks.some(block => block.id === id));
    const into = state.pages.find(page => page.id === pageId);
    if (!from || !into || before === id) return false;
    const index = from.blocks.findIndex(block => block.id === id);
    const [block] = from.blocks.splice(index, 1);
    let at;
    if (before === 'end') {
      // Onto a page: after its writing, before the empty lines that end it.
      at = into.blocks.length;
      while (at > 0 && blank(into.blocks[at - 1])) at--;
    } else at = before === null ? into.blocks.length : into.blocks.findIndex(item => item.id === before);
    if (at === -1) { from.blocks.splice(index, 0, block); return false; }
    into.blocks.splice(at, 0, block);
    if (!from.blocks.length) from.blocks.push(newBlock());
    return true;
  }, true);
  // Between which blocks of the page a point is: the block to go before (null: the end), and
  // where to draw the line.
  const textPlace = point => {
    const column = columnAt(point);
    if (!column) return null;
    const page = app.model().pages.find(item => item.id === app.renderedPage());
    const order = page.blocks.map(block => block.id);
    const filled = columns().filter(item => item.querySelector(':scope > .block'));
    if (!filled.length) return null;
    const blocksOf = node => [...node.querySelectorAll(':scope > .block')];
    const lineAt = (node, y) => ({ node, at: y - box(node).top + node.scrollTop, axis: 'y' });
    const gap = parseFloat(getComputedStyle(blocksOf(filled[0])[0]).marginBottom) || 0;
    let here = blocksOf(column);
    if (!here.length) {
      // An empty column: before the text when it comes first, otherwise after the end of it.
      const first = columns().indexOf(filled[0]);
      if (columns().indexOf(column) < first) return { before: order[0], mark: lineAt(filled[0], box(blocksOf(filled[0])[0]).top) };
      const last = blocksOf(filled.at(-1)).at(-1);
      return { before: null, mark: lineAt(filled.at(-1), box(last).bottom + gap / 2) };
    }
    const rects = here.map(box);
    const index = insertionIndex(rects, point, 'y');
    if (index < here.length) return { before: here[index].dataset.blockId, mark: lineAt(column, rects[index].top - gap / 2) };
    const after = order.indexOf(here.at(-1).dataset.blockId);
    return { before: order[after + 1] ?? null, mark: lineAt(column, rects.at(-1).bottom + gap / 2) };
  };
  const block = {
    name: 'block',
    grab: event => {
      if (!event.ctrlKey) return null;
      const node = event.target.closest?.('#canvas .block');
      if (!node || node.closest('.panel') || !node.dataset.blockId) return null;
      return { node, id: node.dataset.blockId };
    },
    targets: [
      pageNumber(() => app.renderedPage(), (source, pageId) => moveBlock(source.id, pageId, 'end')),
      {
        accept: (source, point) => {
          const place = textPlace(point);
          if (!place) return null;
          // Dropped where it already is: nothing to show or do.
          const order = app.model().pages.find(item => item.id === app.renderedPage()).blocks.map(item => item.id);
          const at = order.indexOf(source.id);
          if (place.before === source.id || place.before === (order[at + 1] ?? null)) return { mark: null, stay: true };
          return place;
        },
        drop: (source, drop) => { if (!drop.stay) moveBlock(source.id, app.renderedPage(), drop.before); },
      },
    ],
  };

  // ---------- panels ----------
  const placed = panel => panel.placement.kind === 'page' ? panel.placement.pageId : null;
  const panelTarget = {
    accept: (source, point) => {
      const column = columnAt(point);
      if (!column) return null;
      const rect = box(column);
      const height = app.capacity() ?? rect.height;
      const offset = Math.max(0, Math.min(height, point.y - rect.top + column.scrollTop));
      return { column, top: Math.min(.95, offset / height), mark: { node: column, at: offset, axis: 'y' } };
    },
    drop: (source, drop) => { const panel = app.panelById(source.panelId); if (panel) app.dropPanel(panel, drop); },
  };
  const panel = {
    name: 'panel',
    grab: event => {
      if (app.isNarrow()) return null;
      const grip = event.target.closest?.('.panel-tools .grip');
      const head = event.ctrlKey && event.target.closest?.('.panel-head');
      if (!grip && (!head || event.target.closest('input, textarea, select'))) return null;
      const node = (grip ?? head).closest('.panel');
      if (!node || node.classList.contains('voice') || !app.panelById(node.dataset.panelId)) return null;
      return { node, panelId: node.dataset.panelId };
    },
    targets: [
      pageNumber(source => placed(app.panelById(source.panelId) ?? { placement: {} }) ?? app.renderedPage(), (source, pageId) =>
        // To another page, at the same place on it; the view stays where it is.
        app.changePanel(source.panelId, item => ({ ...item, placement: { ...item.placement, kind: 'page', pageId, originPageId: undefined } }), { show: false })),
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
      if (!event.ctrlKey) return null;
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
          // By its page, not its node: the strip is drawn again while a drag is under way.
          const to = moveIndex(buttons.findIndex(node => node.dataset.pageId === source.pageId), before);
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
      if (!event.ctrlKey) return null;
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
