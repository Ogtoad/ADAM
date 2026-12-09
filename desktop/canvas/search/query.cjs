const { pageOfBlock, pageOfStored } = require('../layout/window-pages.cjs');

function registerCanvasSearch({ add, canvas, readOpen, pagesOf, titleOf, plain, onPage, asPage }) {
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
      // The whole book, chapter by chapter; page numbers count within each chapter.
      const chapters = canvas.whole ? canvas.whole().chapters
        : [{ id: doc.chapterId, number: 1, title: '', pages: doc.pages, panels: doc.panels.filter((panel) => panel.placement.kind === 'page') }];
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
      const titles = new Map();
      const title = (item) => titles.get(item.id) ?? titles.set(item.id, titleOf(item)).get(item.id);
      if (chapter !== undefined && !chapters[chapter - 1]) throw Error('canvas.search: unknown chapter ' + chapter + '. The book has ' + chapters.length + ' chapters.');
      const showing = chapters.find((item) => item.id === doc.chapterId) ?? chapters[0];
      // page alone means a page of the chapter showing.
      const scope = chapter !== undefined ? chapters[chapter - 1] : page !== undefined ? showing : null;
      const mine = pagesOf(doc);
      const within = page !== undefined && scope.id === doc.chapterId ? mine[page - 1] : null;
      if (page !== undefined && !(scope.id === doc.chapterId ? within : scope.pages[page - 1])) throw Error('canvas.search: unknown page ' + page + '. That chapter has ' + (scope.id === doc.chapterId ? mine.length : scope.pages.length) + ' pages.');
      // In the chapter showing a page number is the window's; in another chapter, which no window
      // has laid out, it counts stored pages.
      const where = (item, index, blockId) => ({ pageId: item.pages[index].id,
        page: item.id === doc.chapterId ? ((blockId && pageOfBlock(mine, blockId)) || pageOfStored(mine, item.pages[index].id))?.number ?? index + 1 : index + 1,
        ...(chapters.length > 1 ? { chapterId: item.id, chapter: item.number, chapterTitle: item.title } : {}) });
      for (const item of chapters) {
        if (scope && item !== scope) continue;
        const passages = new Map();
        item.pages.forEach((entry, index) => {
          for (const block of entry.blocks) {
            if (wanted && !wanted.has(block.kind)) continue;
            const id = block.logicalId ?? block.id;
            const passage = passages.get(id) ?? { text: '', parts: [] };
            const text = block.kind === 'image' ? block.alt ?? '' : plain(block);
            passage.parts.push({ block, index, entry, start: passage.text.length, text });
            passage.text += text;
            passages.set(id, passage);
          }
        });
        for (const [logicalId, passage] of passages) {
          const parts = page === undefined ? passage.parts : passage.parts.filter(p => within ? p.entry.id === within.pageId && within.blocks.some(block => block.id === p.block.id) : p.index === page - 1);
          if (!parts.length) continue;
          const content = parts.map(p => p.text).join('');
          const lower = content.toLowerCase();
          if (!content || !words.every(word => lower.includes(word))) continue;
          const start = words.length ? lower.indexOf(words[0]) : 0;
          const offset = parts[0].start + start;
          const { block, entry, index } = parts.find(p => p.start+p.text.length > offset) ?? parts[0];
          const { text: excerpt, at } = snippet(content, start);
          results.push({ ...where(item,index,block.id), ...(words.length ? { title: title(entry) } : {}), blockId: block.id,
            ...((words.length || passage.parts.length > 1) && { logicalId, offset }), kind: block.kind, text: excerpt, ...(words.length ? { at } : {}) });
        }
      }
      const pinned = page === undefined ? doc.panels.filter((panel) => panel.placement.kind !== 'page') : [];
      const placed = chapters.flatMap((item) => (scope && item !== scope ? [] : item.panels.map((panel) => ({ panel, item }))));
      for (const { panel, item } of wanted || !words.length ? [] : [...placed, ...pinned.map((panel) => ({ panel }))]) {
        const name = String(panel.config?.title ?? panel.config?.url ?? panel.config?.sourceId ?? '');
        if (!name || !words.every((word) => name.toLowerCase().includes(word))) continue;
        const index = item ? item.pages.findIndex((entry) => entry.id === panel.placement.pageId) : -1;
        if (page !== undefined && (within ? !onPage(panel, asPage(within)) : index !== page - 1)) continue;
        results.push({ ...(index !== -1 ? { ...where(item, index, panel.placement.blockId), title: titleOf(item.pages[index]) } : { pinned: true }), panelId: panel.id, kind: panel.kind + ' panel', text: name.slice(0, 200), at: Math.max(0, name.toLowerCase().indexOf(words[0])) });
      }
      // Listing a kind of block returns all of them unless told otherwise: an outline cut short
      // without saying so is worse than a long one.
      const listing = Boolean(wanted) && !words.length;
      const max = Math.max(1, Math.min(limit ?? (listing ? 500 : 20), listing ? 500 : 100));
      return { matches: results.length, pages: mine.length, currentPage: (mine.find((item) => item.current) ?? mine[0]).number,
        ...(chapters.length > 1 ? { chapters: chapters.length, currentChapter: showing.number } : {}), results: results.slice(0, max),
        ...(results.length > max ? { truncated: true, note: 'Showing ' + max + ' of ' + results.length + '. Raise limit, or narrow by chapter, page or text.' } : {}) };
    },
    'Search the whole book, every chapter. text: all the words, in any order, case ignored. kinds: only blocks of those kinds; with kinds and no text it lists every such block, so kinds ["heading1", "heading2"] is the outline. chapter (number) limits it to one chapter; page to one page of that chapter, or of the chapter showing. Returns the matching blocks and panels with their page number (within their chapter) and title, their chapter when the book has more than one, ids, and a snippet (text, with at: where the first word starts in it), so you can go there (canvas.goto opens the chapter too), point at the block (ui.effect) or move it (canvas.move).',
  );
}

module.exports = { registerCanvasSearch };
