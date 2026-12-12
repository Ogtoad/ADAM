// canvas.search: words or kinds of block, in every chapter of the book. Pages are stored, so every
// hit has its chapter and its page (its number in the chapter), and a chapter is read page by
// page, each page in reading order (nodes.mjs readingOrder).
const N = require('../blocks/nodes.mjs');
const { titleOf } = require('../layout/canvas-places.cjs');

// chapters(doc): every chapter as a document ({ chapterId, number, title, pages, nodes, blocks,
// panels, showing }), canvas-write.cjs.
function registerCanvasSearch({ add, readOpen, chapters, plain }) {
  const int = { type: 'integer' };
  add(
    'canvas.search',
    { text: { type: 'string', maxLength: 200 }, kinds: { type: 'array' }, page: int, chapter: int, limit: int },
    [],
    ({ text = '', kinds, page, chapter, limit }) => {
      const words = text.toLowerCase().split(/\s+/).filter(Boolean);
      const wanted = Array.isArray(kinds) && kinds.length ? new Set(kinds) : null;
      // Either some text, or a kind of block to list (every heading, every image…).
      if (!words.length && !wanted) throw Error('canvas.search: give text to look for, or kinds to list (for example ["heading1", "heading2"])');
      const doc = readOpen();
      const all = chapters(doc);
      if (chapter !== undefined && !all[chapter - 1]) throw Error('canvas.search: unknown chapter ' + chapter + '. The book has ' + all.length + ' chapters.');
      const showing = all.find((item) => item.showing) ?? all[0];
      // page: one page of the chapter given (or showing).
      const scope = chapter !== undefined ? all[chapter - 1] : page !== undefined ? showing : null;
      if (page !== undefined && !scope.pages[page - 1]) throw Error('canvas.search: unknown page ' + page + '. Chapter ' + scope.number + ' has ' + scope.pages.length + ' pages.');
      const several = all.length > 1;
      // A snippet around the first word, and where in the snippet that word starts, so a
      // reader can mark it.
      const snippet = (content, at) => {
        const start = Math.max(0, at - 60);
        const body = content.slice(start, at + 140);
        const lead = body.length - body.trimStart().length;
        const out = (start ? '…' : '') + body.trim() + (content.length > at + 140 ? '…' : '');
        return { text: out, at: Math.max(0, at - start - lead) + (start ? 1 : 0) };
      };
      const where = (item, pageId) => ({ page: N.pageNumber(item, pageId), title: titleOf(item, pageId),
        ...(several ? { chapterId: item.chapterId, chapter: item.number, chapterTitle: item.title } : {}) });
      const results = [];
      for (const item of all) {
        if (scope && item !== scope) continue;
        const pages = page !== undefined ? [item.pages[page - 1]] : item.pages;
        for (const { id: pageId } of pages) {
          for (const node of N.readingOrder(N.nodesOn(item, pageId))) {
            if (node.type === 'widget') {
              if (wanted || !words.length) continue;
              const panel = item.panels.find((one) => one.id === node.id);
              const name = String(panel?.config?.title ?? panel?.config?.url ?? panel?.config?.sourceId ?? '');
              if (!name || !words.every((word) => name.toLowerCase().includes(word))) continue;
              results.push({ ...where(item, pageId), panelId: panel.id, kind: panel.kind + ' panel', text: name.slice(0, 200), at: Math.max(0, name.toLowerCase().indexOf(words[0])) });
              continue;
            }
            for (const block of N.blocksOf(item, node.id)) {
              if (wanted && !wanted.has(block.kind)) continue;
              const content = block.kind === 'image' ? block.alt ?? '' : plain(block);
              const lower = content.toLowerCase();
              if (!content || !words.every((word) => lower.includes(word))) continue;
              const start = words.length ? lower.indexOf(words[0]) : 0;
              const { text: excerpt, at } = snippet(content, start);
              results.push({ ...where(item, pageId), blockId: block.id, kind: block.kind, text: excerpt, ...(words.length ? { at, offset: start } : {}) });
            }
          }
        }
      }
      // Panels pinned over every page are on none.
      if (page === undefined && !wanted && words.length) {
        for (const panel of doc.panels.filter((one) => one.placement?.kind === 'workspace')) {
          const name = String(panel.config?.title ?? panel.config?.url ?? panel.config?.sourceId ?? '');
          if (!name || !words.every((word) => name.toLowerCase().includes(word))) continue;
          results.push({ pinned: true, panelId: panel.id, kind: panel.kind + ' panel', text: name.slice(0, 200), at: Math.max(0, name.toLowerCase().indexOf(words[0])) });
        }
      }
      // Listing a kind of block returns all of them unless told otherwise: an outline cut short
      // without saying so is worse than a long one.
      const listing = Boolean(wanted) && !words.length;
      const max = Math.max(1, Math.min(limit ?? (listing ? 500 : 20), listing ? 500 : 100));
      return { matches: results.length, pages: showing.pages.length, currentPage: N.pageNumber(showing, doc.pageId) || 1,
        ...(several ? { chapters: all.length, currentChapter: showing.number } : {}), results: results.slice(0, max),
        ...(results.length > max ? { truncated: true, note: 'Showing ' + max + ' of ' + results.length + '. Raise limit, or narrow by chapter, page or text.' } : {}) };
    },
    'Search the whole book, every chapter. text: all the words, in any order, case ignored. kinds: only blocks of those kinds; with kinds and no text it lists every such block, so kinds ["heading1", "heading2"] lists the headings. chapter (number) limits it to one chapter; page to one page of it (of the chapter showing without chapter). Returns the matching blocks and panels, each with its page (its number in its chapter) and that page\'s title, its chapter when the book has more than one, ids, and a snippet (text, with at: where the first word starts in it), so you can go there (canvas.goto opens the chapter too), point at the block (ui.effect) or move it (canvas.move).',
  );
}

module.exports = { registerCanvasSearch };
