const { pageOfBlock, panelOnPage } = require('../layout/window-pages.cjs');

function registerCanvasSearch({ add, canvas, readOpen, pagesOf, titleOf, plain }) {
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
      // The whole book, chapter by chapter, each one its blocks in order.
      const chapters = canvas.whole ? canvas.whole().chapters
        : [{ id: doc.chapterId, number: 1, title: '', blocks: doc.blocks, panels: doc.panels.filter((panel) => panel.placement.kind === 'page') }];
      const results = [];
      // A snippet around the first word, and where in the snippet that word starts, so a
      // reader can mark it.
      const snippet = (content, at) => {
        const start = Math.max(0, at - 60);
        const body = content.slice(start, at + 140);
        const lead = body.length - body.trimStart().length;
        const text = (start ? '…' : '') + body.trim() + (content.length > at + 140 ? '…' : '');
        return { text, at: Math.max(0, at - start - lead) + (start ? 1 : 0) };
      };
      if (chapter !== undefined && !chapters[chapter - 1]) throw Error('canvas.search: unknown chapter ' + chapter + '. The book has ' + chapters.length + ' chapters.');
      const showing = chapters.find((item) => item.id === doc.chapterId) ?? chapters[0];
      // Pages are the window's, and only the chapter showing is laid out in a window: page
      // limits a search to a page of the chapter showing, and only its hits carry a page number.
      if (page !== undefined && chapter !== undefined && chapters[chapter - 1] !== showing) throw Error('canvas.search: page numbers are those of the chapter showing; open the chapter first (chapter.open), or search the chapter without page.');
      const scope = chapter !== undefined ? chapters[chapter - 1] : page !== undefined ? showing : null;
      const mine = pagesOf(doc);
      const within = page !== undefined ? mine[page - 1] : null;
      if (page !== undefined && !within) throw Error('canvas.search: unknown page ' + page + '. The chapter showing has ' + mine.length + ' pages.');
      const where = (item, blockId) => {
        const on = item.id === doc.chapterId && blockId ? pageOfBlock(mine, blockId) : null;
        return { ...(on ? { page: on.number, title: titleOf(on) } : {}),
          ...(chapters.length > 1 ? { chapterId: item.id, chapter: item.number, chapterTitle: item.title } : {}) };
      };
      for (const item of chapters) {
        if (scope && item !== scope) continue;
        for (const block of within ? within.blocks : item.blocks) {
          if (wanted && !wanted.has(block.kind)) continue;
          const content = block.kind === 'image' ? block.alt ?? '' : plain(block);
          const lower = content.toLowerCase();
          if (!content || !words.every((word) => lower.includes(word))) continue;
          const start = words.length ? lower.indexOf(words[0]) : 0;
          const { text: excerpt, at } = snippet(content, start);
          results.push({ ...where(item, block.id), blockId: block.id, kind: block.kind, text: excerpt, ...(words.length ? { at, offset: start } : {}) });
        }
      }
      const pinned = page === undefined ? doc.panels.filter((panel) => panel.placement.kind !== 'page') : [];
      const placed = chapters.flatMap((item) => (scope && item !== scope ? [] : item.panels.map((panel) => ({ panel, item }))));
      for (const { panel, item } of wanted || !words.length ? [] : [...placed, ...pinned.map((panel) => ({ panel }))]) {
        const name = String(panel.config?.title ?? panel.config?.url ?? panel.config?.sourceId ?? '');
        if (!name || !words.every((word) => name.toLowerCase().includes(word))) continue;
        if (within && !panelOnPage(doc, panel, within)) continue;
        const anchor = item && (item.blocks.some((block) => block.id === panel.placement.blockId) ? panel.placement.blockId : item.blocks[0]?.id);
        results.push({ ...(item ? where(item, anchor) : { pinned: true }), panelId: panel.id, kind: panel.kind + ' panel', text: name.slice(0, 200), at: Math.max(0, name.toLowerCase().indexOf(words[0])) });
      }
      // Listing a kind of block returns all of them unless told otherwise: an outline cut short
      // without saying so is worse than a long one.
      const listing = Boolean(wanted) && !words.length;
      const max = Math.max(1, Math.min(limit ?? (listing ? 500 : 20), listing ? 500 : 100));
      return { matches: results.length, pages: mine.length, currentPage: (mine.find((item) => item.current) ?? mine[0]).number,
        ...(chapters.length > 1 ? { chapters: chapters.length, currentChapter: showing.number } : {}), results: results.slice(0, max),
        ...(results.length > max ? { truncated: true, note: 'Showing ' + max + ' of ' + results.length + '. Raise limit, or narrow by chapter, page or text.' } : {}) };
    },
    'Search the whole book, every chapter. text: all the words, in any order, case ignored. kinds: only blocks of those kinds; with kinds and no text it lists every such block, so kinds ["heading1", "heading2"] is the outline. chapter (number) limits it to one chapter; page to one page of the chapter showing. Returns the matching blocks and panels, those in the chapter showing with their page number and title (another chapter is not laid out in the window, so it has none), their chapter when the book has more than one, ids, and a snippet (text, with at: where the first word starts in it), so you can go there (canvas.goto opens the chapter too), point at the block (ui.effect) or move it (canvas.move).',
  );
}

module.exports = { registerCanvasSearch };
