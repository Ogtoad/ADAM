const { checkpoint } = require('../../runtime/cancel.cjs');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { validImage } = require('./images.cjs');
const { BookStore } = require('../../books/book-store.cjs');
const { widgetIdOf } = require('../../widgets/widget-identity.cjs');
const { checkColour } = require('./text-colours.cjs');
const { checkFont, checkSize } = require('./text-styles.mjs');
const { validTable } = require('./tables.cjs');
const { MAX_CANVAS_ID, MAX_REGION, MAX_TEXT_ID, cellRefusal, layoutRefusal, settleCanvases, settleTexts } = require('./canvases.mjs');

// A free node turned and mirrored (placements.mjs).
const validTurn = (holder) => (holder.turn === undefined || (Number.isInteger(holder.turn) && holder.turn >= -179 && holder.turn <= 180)) && (holder.flip === undefined || ['h', 'v', 'hv'].includes(holder.flip));
// Where a free node stands across the page (placements.mjs): { x, w }, shares of its width,
// and h, its height as a share of the page's, when it was given one.
const validPlace = (place) => place && typeof place === 'object' && Object.keys(place).every((key) => key === 'x' || key === 'w' || key === 'h') &&
  [place.x, place.w, ...(place.h === undefined ? [] : [place.h])].every((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1) && place.w > 0 && (place.h === undefined || place.h > 0);
// Rich text: runs of text with marks, a colour that is a palette name (tokens.css; an unknown
// one is named, with the palette), and a size and a font by name (text-styles.mjs).
const validRuns = (runs) => {
  if (!Array.isArray(runs) || runs.some((run) => !run || typeof run.text !== 'string' ||
    (run.marks && (!Array.isArray(run.marks) || !run.marks.every((m) => ['bold', 'italic', 'underline', 'code', 'math'].includes(m))))))
    return false;
  for (const run of runs) { if (run.color !== undefined) checkColour(run.color); if (run.size !== undefined) checkSize(run.size); if (run.font !== undefined) checkFont(run.font); }
  return true;
};

// A value as JSON with every object's keys in order, so two copies of it compare equal.
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));

function validate(canvas) {
  const ids = new Set();
  const identify = (value) => {
    if (!value || typeof value.id !== 'string' || !value.id || ids.has(value.id))
      throw Error('Invalid or duplicate canvas identity');
    ids.add(value.id);
  };
  if (!Array.isArray(canvas.blocks) || !canvas.blocks.length || !Array.isArray(canvas.panels))
    throw Error('Invalid canvas');
  // The layout of each canvas, by its id ('' for the first): canvases.mjs.
  if (canvas.canvases !== undefined) {
    if (!canvas.canvases || typeof canvas.canvases !== 'object' || Array.isArray(canvas.canvases)) throw Error('Invalid canvas layouts');
    for (const [id, layout] of Object.entries(canvas.canvases)) {
      if (id.length > MAX_CANVAS_ID) throw Error('Invalid canvas id');
      const why = layoutRefusal(layout);
      if (why) throw Error('Invalid canvas layout: ' + why);
    }
  }
  {
    for (const block of canvas.blocks) {
      identify(block);
      if (
        !['paragraph', 'heading1', 'heading2', 'listItem', 'image', 'math', 'code', 'table'].includes(block.kind) ||
        !['left', 'center', 'right'].includes(block.align)
      )
        throw Error('Invalid block format');
      if (block.kind === 'image' && !validImage(block)) throw Error('Invalid image block');
      // The scale of its content (any block: a picture's 1 is at most a column wide). Ctrl and the wheel.
      if (block.columns !== undefined && (!Number.isInteger(block.columns) || block.columns < 2 || block.columns > 4)) throw Error('Invalid block columns: 2 to 4 (left out: its text in one column)');
      if (block.scale !== undefined && (typeof block.scale !== 'number' || !Number.isFinite(block.scale) || block.scale < 0.2 || block.scale > 4))
        throw Error('Invalid block scale: a number from 0.2 to 4');
      if (block.lang !== undefined && (block.kind !== 'code' || typeof block.lang !== 'string' || !/^[A-Za-z0-9+#._-]{0,40}$/.test(block.lang)))
        throw Error('Invalid code block language');
      // A list item's level: 0 (top) to 4.
      if (block.level !== undefined && (!Number.isInteger(block.level) || block.level < 0 || block.level > 4))
        throw Error('Invalid list level');
      // Where a block stands is not kept (chapter-blocks.cjs): a column or height sent by an older
      // window is dropped when the block is written.
      if (block.span !== undefined && (!Number.isInteger(block.span) || block.span < 1 || block.span > 8))
        throw Error('Invalid block column span');
      // Where a free node's top is: a share of the page's height, 0 to 1 (placements.mjs).
      if (block.at !== undefined && (typeof block.at !== 'number' || !Number.isFinite(block.at) || block.at < 0 || block.at > 1))
        throw Error('Invalid block place: at is a share of the page\'s height, from 0 to 1');
      // The cell an older canvas that was a grid had it in (canvases.mjs).
      if (block.cell !== undefined) { const why = cellRefusal(block.cell); if (why) throw Error('Invalid block cell: ' + why); }
      if (!validTurn(block)) throw Error('Invalid block turn or flip: turn is whole degrees from -179 to 180, flip is h, v or hv');
      if (block.place !== undefined && !validPlace(block.place)) throw Error('Invalid block place: { x, w } are shares of the page\'s width, 0 to 1');
      // The column an older canvas with separate columns had it in (canvases.mjs).
      if (block.region !== undefined && (!Number.isInteger(block.region) || block.region < 1 || block.region > MAX_REGION))
        throw Error('Invalid block region');
      // The canvas it is in (canvases.mjs): an id, or none for the chapter's first.
      if (block.canvas !== undefined && (typeof block.canvas !== 'string' || !block.canvas || block.canvas.length > MAX_CANVAS_ID))
        throw Error('Invalid block canvas');
      // The text block it is in (canvases.mjs): an id shared with the blocks it is with; none: one of its own or the canvas's.
      if (block.text !== undefined && (typeof block.text !== 'string' || !block.text || block.text.length > MAX_TEXT_ID))
        throw Error('Invalid block text: the id of the text block it is in');
      if (block.kind === 'table' && !validTable(block, validRuns)) throw Error('Invalid table block');
      if (!validRuns(block.runs)) throw Error('Invalid rich text');
    }
  }
  // The block the reader is at, when the window has said: any block's id, or none.
  if (canvas.blockId != null && typeof canvas.blockId !== 'string') throw Error('Invalid current block');
  for (const panel of canvas.panels) {
    identify(panel);
    if (!panel.placement || typeof panel.kind !== 'string') throw Error('Invalid panel');
    // Where it stands as a free node (placements.mjs), as a block's.
    const { at, cell, region, place } = panel.placement;
    if (!validTurn(panel.placement)) throw Error('Invalid panel turn or flip: turn is whole degrees from -179 to 180, flip is h, v or hv');
    if (place !== undefined && !validPlace(place)) throw Error('Invalid panel place: { x, w } are shares of the page\'s width, 0 to 1');
    if (at !== undefined && (typeof at !== 'number' || !Number.isFinite(at) || at < 0 || at > 1)) throw Error('Invalid panel place: at');
    if (cell !== undefined) { const why = cellRefusal(cell); if (why) throw Error('Invalid panel cell: ' + why); }
    if (region !== undefined && (!Number.isInteger(region) || region < 1 || region > MAX_REGION)) throw Error('Invalid panel region');
  }
}

const LIMIT = 8 * 1024 * 1024;
// A change asked for from a view read at baseRevision (optional): refused if the book changed since.
const current = (store, baseRevision) => {
  if (baseRevision === undefined) return;
  if (!Number.isSafeInteger(baseRevision) || store.book().revision !== baseRevision) throw Error('Revision conflict. Reload current canvas.');
};
const title = (value, what) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) throw Error('Give the ' + what + ' a title');
  if (text.length > 200) throw Error('The ' + what + ' title is longer than 200 characters');
  return text;
};

// The canvas: the document of the workspace's book. read() and save() are the surface every caller
// has used: read() gives the chapter showing as one document (its blocks in order, the panels on
// its text and the workspace-pinned panels), and save() writes such a document back as rows,
// with the same revision check. There are no pages in it: a page is what the window shows at
// once (window-pages.cjs). The rows (book-store.cjs) are in the book's own file, beside everything else the
// book owns (librorum-file.cjs); which book is open, and its password, are the app's (library.cjs).
class Canvas {
  // file: the book's database (or a file name for one). describe(): the book as the library
  // knows it, { id, title, protected }; without one, the book row's own id and title.
  constructor(file, { describe = null, title: name = 'Book 1' } = {}) {
    this.owned = typeof file === 'string';
    this.db = this.owned ? new DatabaseSync(file) : file;
    this.store = new BookStore(this.db);
    if (!this.store.exists()) this.store.init({ id: randomUUID(), title: name });
    this.describe = describe ?? (() => { const row = this.store.book(); return { id: row.id, title: row.title, protected: false }; });
    this.onChange = () => {};
  }
  open() { return this.store; }
  viewOf(store) {
    const { book, chapter, blocks, panels, canvases } = store.view();
    const entry = this.describe();
    return {
      id: 'workspace', revision: book.revision, blockId: blocks.some((block) => block.id === chapter.blockId) ? chapter.blockId : null,
      // The window is on the empty page after the chapter's last (page.new, New page): a place in
      // the view, not in the text, so it is kept while the book is open and nowhere else.
      ...(this.blank === chapter.id ? { blank: true } : {}),
      blocks, panels, canvases, bookId: entry.id, chapterId: chapter.id,
      book: { id: entry.id, title: entry.title, protected: Boolean(entry.protected) },
      chapters: store.chapters().map(({ id, title, number, blocks: count }) => ({ id, title, number, blocks: count, current: id === chapter.id })),
    };
  }
  read() { return this.viewOf(this.store); }
  // When each block of the chapter showing was made and last edited, by block id.
  blockTimes() { return this.store.blockTimes(this.store.book().chapterId); }
  save({ baseRevision, canvas }) {
    checkpoint();   // a cancelled command writes nothing more
    const store = this.open();
    validate(canvas);
    // Each block's canvas as it is, written out (canvases.mjs).
    settleCanvases(canvas.blocks);
    // Each text block as it is: its box with its first block, kept when that block went.
    if (canvas.blocks.some((block) => block.text !== undefined)) settleTexts(canvas.blocks, this.read().blocks);
    if (!Number.isSafeInteger(baseRevision) || canvas.id !== 'workspace')
      throw Error('Invalid document revision');
    if (Buffer.byteLength(JSON.stringify({ blocks: canvas.blocks, panels: canvas.panels })) > LIMIT) throw Error('Canvas exceeds document limit');
    const result = { ...canvas, revision: baseRevision + 1 };
    return store.transaction(() => {
      const book = store.book();
      // A document read from another chapter (or another book) is stale, whatever its number says.
      if (book.revision !== baseRevision || (canvas.bookId !== undefined && canvas.bookId !== this.describe().id) ||
        (canvas.chapterId !== undefined && canvas.chapterId !== book.chapterId))
        throw Error('Revision conflict. Reload current canvas.');
      // Checked once the document is known to be of the open chapter (a stale one is a conflict, above).
      // A panel id belongs to one panel in the whole book: one that another chapter holds is not
      // taken over by a panel saved here under the same id.
      const shown = new Set(store.view().panels.map((panel) => panel.id));
      const allPanels = store.allPanels();
      const elsewhere = new Set(allPanels.map((panel) => panel.id).filter((id) => !shown.has(id)));
      const clash = canvas.panels.find((panel) => elsewhere.has(panel.id));
      if (clash) throw Object.assign(Error('A panel with id ' + clash.id + ' already exists in another chapter of the book. Nothing was saved; use another id.'), { code: 'PANEL_ID_TAKEN' });
      const widgets = allPanels.filter((panel) => panel.kind === 'widget');
      const placements = new Map(widgets.map((panel) => [panel.id, panel]));
      const resources = new Map(widgets.map((panel) => [widgetIdOf(panel), panel.config]));
      const changes = new Map();
      for (const panel of canvas.panels) {
        if (panel.kind !== 'widget') continue;
        const id = widgetIdOf(panel);
        const previous = placements.get(panel.id);
        if (previous && widgetIdOf(previous) !== id) throw Error('A widget placement cannot change its widget ID');
        // (Compared whatever order their keys are in: a placement put back by undo is a copy.)
        const config = canonical(panel.config);
        if (!previous && (id !== panel.id || resources.has(id)) && config !== canonical(resources.get(id)))
          throw Error('A widget placement must use the existing widget definition');
        if (previous && config !== canonical(previous.config)) {
          if (changes.has(id) && config !== canonical(changes.get(id))) throw Error('Conflicting definitions for the same widget');
          changes.set(id, panel.config);
        }
      }
      for (const panel of canvas.panels) {
        if (panel.kind === 'widget' && changes.has(widgetIdOf(panel))) panel.config = changes.get(widgetIdOf(panel));
      }
      // A panel on the text is anchored to a block (placement.blockId) and is on the page that
      // shows that block, wherever the block has gone. When its block is gone, it is anchored to
      // the block that stood before it; with none, it is at the chapter's start.
      const before = store.blocks(book.chapterId).map((block) => block.id);
      const here = new Set(canvas.blocks.map((block) => block.id));
      // Where each panel is stored now: a window that saves again before it has read back its last
      // save still names the block that save took away, which is gone from the stored text as well.
      const stored = new Map(store.view().panels.map((panel) => [panel.id, panel.placement]));
      for (const panel of canvas.panels) {
        const placement = panel.placement;
        if (placement.kind !== 'page' || !placement.blockId || here.has(placement.blockId)) continue;
        const kept = stored.get(panel.id);
        if (!before.includes(placement.blockId) && kept?.kind === 'page' && kept.blockId && here.has(kept.blockId)) {
          panel.placement = { ...placement, blockId: kept.blockId, ...(kept.flow ? { flow: kept.flow } : {}) };
          continue;
        }
        let at = before.indexOf(placement.blockId);
        let anchor;
        while (at > 0 && !anchor) if (here.has(before[--at])) anchor = before[at];
        panel.placement = { ...placement, blockId: anchor };
        if (!anchor) delete panel.placement.blockId;
        // A box in the text (renderer/anchors.mjs) that stood before the block that is gone
        // comes after the one it is anchored to now, which is the same place in the text.
        else if (placement.flow === 'before') panel.placement.flow = 'after';
      }
      store.writeChapter(book.chapterId, canvas.blocks, here.has(canvas.blockId) ? canvas.blockId : null, canvas.panels, canvas.canvases);
      this.blank = canvas.blank ? book.chapterId : null;
      store.bump(result.revision);
      return result;
    });
  }
  // A change made here rather than through save(): it bumps the revision and tells the workspace.
  change(edit, why) {
    const store = this.open();
    const result = store.transaction(() => {
      const value = edit(store);
      store.bump(store.book().revision + 1);
      return value;
    });
    const revision = store.book().revision;
    this.onChange(revision, why);
    return { ...result, revision };
  }

  // Chapters of the book.
  chapters() {
    const store = this.open();
    const { chapterId } = store.book();
    return store.chapters().map((chapter) => ({ chapterId: chapter.id, number: chapter.number, title: chapter.title, blocks: chapter.blocks, current: chapter.id === chapterId }));
  }
  createChapter({ title: name, open = true, position } = {}) {
    const text = title(name ?? 'Chapter ' + (this.open().chapters().length + 1), 'chapter');
    return this.change((store) => {
      const created = store.addChapter(text, position === undefined ? undefined : position - 1);
      if (open) store.showChapter(created.id);
      return { chapterId: created.id, title: text, number: store.chapter(created.id).number, open };
    }, 'chapter.create');
  }
  renameChapter({ chapterId, title: name }) {
    const text = title(name, 'chapter');
    return this.change((store) => { const chapter = store.chapter(chapterId); store.renameChapter(chapter.id, text); return { chapterId: chapter.id, title: text }; }, 'chapter.rename');
  }
  openChapter({ chapterId, number }) {
    const store = this.open();
    const chapter = store.chapter(chapterId ?? number);
    if (store.book().chapterId === chapter.id) return { chapterId: chapter.id, number: chapter.number, title: chapter.title, revision: store.book().revision };
    return this.change((rows) => { rows.showChapter(chapter.id); return { chapterId: chapter.id, number: chapter.number, title: chapter.title }; }, 'chapter.open');
  }
  // A chapter to another place in the book (1-based). baseRevision, when given, is the revision the
  // caller's view was read at: a book changed since then is refused, as a save is.
  moveChapter({ chapterId, position, baseRevision }) {
    return this.change((store) => {
      current(store, baseRevision);
      const chapter = store.chapter(chapterId);
      if (!Number.isSafeInteger(position) || position < 1) throw Error('chapter.move: give position, the chapter\'s new number (1 to ' + store.chapters().length + ')');
      const number = store.moveChapter(chapter.id, position);
      return { chapterId: chapter.id, title: chapter.title, number };
    }, 'chapter.move');
  }
  // Delete a chapter, its text and the widgets in it. The book keeps at least one chapter.
  deleteChapter({ chapterId, baseRevision }) {
    return this.change((store) => {
      current(store, baseRevision);
      const chapter = store.chapter(chapterId);
      const { blocks, panels } = store.deleteChapter(chapter.id);
      return { chapterId: chapter.id, title: chapter.title, blocks, panels, showing: store.book().chapterId };
    }, 'chapter.delete');
  }
  // Blocks (with the widgets anchored to them) into another chapter, or to another place in
  // their own: before a block, or at the end. show: the book turns to them.
  moveBlocks({ blockIds, chapterId, before = null, show = false, baseRevision }) {
    return this.change((store) => {
      current(store, baseRevision);
      const moved = store.moveBlocks(blockIds, chapterId, before);
      if (show) {
        store.showChapter(moved.chapterId);
        store.db.prepare('UPDATE chapter SET block_id = ? WHERE id = ?').run(moved.blockIds[0] ?? null, moved.chapterId);
      }
      return { ...moved, chapter: store.chapter(moved.chapterId).number };
    }, 'page.move');
  }
  // The book's title changed (the library renamed it): kept in its row too, and shown.
  retitle(text) { return this.change((store) => { store.setTitle(title(text, 'book')); return { title: text }; }, 'book.rename'); }
  // The whole book, chapter by chapter, for search and export.
  whole() {
    const store = this.open();
    const entry = this.describe();
    return { book: { id: entry.id, title: entry.title }, chapterId: store.book().chapterId, chapters: store.whole() };
  }
  locate(id) { return this.store.locate(id); }
  // Every panel of the book, whatever chapter it is in.
  panels() { return this.store.allPanels(); }
  widgetStates() { return this.store.states(); }
  clearWidgetStates() { this.store.clearWidgetStates(); }
  close() {
    if (this.owned) this.db.close();
  }
}

module.exports = { Canvas, validate };
