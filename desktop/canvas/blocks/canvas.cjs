const { checkpoint } = require('../../runtime/cancel.cjs');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { validImage, validDrawn } = require('./images.cjs');
const { BookStore } = require('../../books/book-store.cjs');
const { widgetIdOf } = require('../../widgets/widget-identity.cjs');
const { checkColour } = require('./text-colours.cjs');
const { checkFont, checkSize } = require('./text-styles.mjs');
const { validTable } = require('./tables.cjs');
const N = require('./nodes.mjs');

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

// What a block no longer has: its place is its node's (nodes.mjs), and nothing sets it in columns.
const GONE = ['columns', 'span', 'at', 'cell', 'region', 'place', 'canvas', 'text', 'turn', 'flip', 'column', 'top'];

function validate(canvas) {
  const ids = new Set();
  const identify = (value) => {
    if (!value || typeof value.id !== 'string' || !value.id || ids.has(value.id))
      throw Error('Invalid or duplicate canvas identity');
    ids.add(value.id);
  };
  if (!Array.isArray(canvas.blocks) || !Array.isArray(canvas.nodes) || !Array.isArray(canvas.pages) || !Array.isArray(canvas.panels))
    throw Error('Invalid canvas: a canvas has pages, nodes, blocks and panels');
  for (const block of canvas.blocks) {
    identify(block);
    if (
      !['paragraph', 'heading1', 'heading2', 'listItem', 'image', 'math', 'code', 'table'].includes(block.kind) ||
      !['left', 'center', 'right'].includes(block.align)
    )
      throw Error('Invalid block format');
    const old = GONE.find((key) => block[key] !== undefined);
    if (old) throw Error('Invalid block: ' + old + ' is not kept. A block stands where its node is (x, y, width), and nothing is set in columns');
    if (block.kind === 'image' && !validImage(block)) throw Error('Invalid image block');
    // A picture a mount drew from a source (extensions/drawing.cjs): which one, the source, its shape.
    if (block.drawn !== undefined && (block.kind !== 'image' || !validDrawn(block.drawn))) throw Error('Invalid drawn block: drawn is { by, source, ratio } on an image');
    // The scale of its content (Ctrl and the wheel).
    if (block.scale !== undefined && (typeof block.scale !== 'number' || !Number.isFinite(block.scale) || block.scale < 0.2 || block.scale > 4))
      throw Error('Invalid block scale: a number from 0.2 to 4');
    if (block.lang !== undefined && (block.kind !== 'code' || typeof block.lang !== 'string' || !/^[A-Za-z0-9+#._-]{0,40}$/.test(block.lang)))
      throw Error('Invalid code block language');
    // A list item's level: 0 (top) to 4.
    if (block.level !== undefined && (!Number.isInteger(block.level) || block.level < 0 || block.level > 4))
      throw Error('Invalid list level');
    if (block.kind === 'table' && !validTable(block, validRuns)) throw Error('Invalid table block');
    if (!validRuns(block.runs)) throw Error('Invalid rich text');
    // What goes in a block made from a design template (templates.mjs), shown until it is written in.
    if (block.hint !== undefined && (typeof block.hint !== 'string' || block.hint.length > 120)) throw Error('Invalid block hint: at most 120 characters');
    // A template's place for a figure: a picture, a diagram, a table or a formula written on the page takes it.
    if (block.slot !== undefined && block.slot !== 'figure') throw Error('Invalid block slot: figure');
  }
  for (const node of canvas.nodes) identify(node);
  // The page showing: one of the chapter's, or a new one (not kept until something is put on it).
  if (canvas.pageId != null && (typeof canvas.pageId !== 'string' || !canvas.pageId || canvas.pageId.length > N.MAX_ID)) throw Error('Invalid current page');
  const why = N.documentRefusal(canvas);
  if (why) throw Error('Invalid canvas: ' + why);
  const widgets = new Set(canvas.nodes.filter((node) => node.type === 'widget').map((node) => node.id));
  const seen = new Set();
  for (const panel of canvas.panels) {
    // (A widget on a page shares its id with its node; any other panel id is the panel's alone.)
    if (!panel || typeof panel.id !== 'string' || !panel.id || seen.has(panel.id)) throw Error('Invalid or duplicate canvas identity');
    seen.add(panel.id);
    if (!widgets.has(panel.id)) identify(panel);
    if (!panel.placement || typeof panel.kind !== 'string' || !['page', 'workspace'].includes(panel.placement.kind)) throw Error('Invalid panel');
    // A widget on a page is a node of the page, with the panel's id; one pinned to the view is none.
    if (panel.placement.kind === 'page' && !widgets.has(panel.id)) throw Error('Invalid panel ' + panel.id + ': a panel on a page is a block of type widget with its id');
    if (panel.placement.kind === 'workspace' && widgets.has(panel.id)) throw Error('Invalid panel ' + panel.id + ': a pinned panel is on no page');
    for (const key of ['x', 'y', 'width']) {
      const value = panel.placement[key];
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < -0.5 || value > 1)) throw Error('Invalid panel ' + key);
    }
  }
  for (const id of widgets) if (!seen.has(id)) throw Error('Invalid canvas: block ' + id + ' is a widget with no panel');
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
// has used: read() gives the chapter showing as one document (its pages in order, the nodes on
// them with the blocks they hold, the widgets on its pages and those pinned to the view), and
// save() writes such a document back as rows, with the same revision check. A page is a canvas of
// nodes (nodes.mjs): it is stored, numbered by its place in the chapter, and kept only while
// something is on it. The rows (book-store.cjs) are in the book's own file, beside everything else
// the book owns (librorum-file.cjs); which book is open, and its password, are the app's (library.cjs).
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
    const { book, chapter, pages, nodes, blocks, panels } = store.view();
    const entry = this.describe();
    // The page showing: the chapter's, or a new one the window turned to (page.new, the + in the
    // footer), which is a place in the view until something is put on it.
    const pending = this.pending?.chapterId === chapter.id ? this.pending.pageId : null;
    const pageId = pending ?? (pages.some((page) => page.id === chapter.pageId) ? chapter.pageId : pages[0]?.id ?? null);
    return {
      id: 'workspace', revision: book.revision, pageId,
      // The revision at which the page showing was last chosen (turned to by the user or asked for).
      ...(this.turnedAt ? { turnedAt: this.turnedAt } : {}),
      pages: pages.map((page, index) => ({ ...page, number: index + 1 })), nodes, blocks, panels,
      bookId: entry.id, chapterId: chapter.id,
      book: { id: entry.id, title: entry.title, protected: Boolean(entry.protected) },
      chapters: store.chapters().map(({ id, title, number, pages: count }) => ({ id, title, number, pages: count, current: id === chapter.id })),
    };
  }
  read() { return this.viewOf(this.store); }
  // When each block of the chapter showing was made and last edited, by block id.
  blockTimes() { return this.store.blockTimes(this.store.book().chapterId); }
  save({ baseRevision, canvas }) {
    checkpoint();   // a cancelled command writes nothing more
    const store = this.open();
    validate(canvas);
    if (!Number.isSafeInteger(baseRevision) || canvas.id !== 'workspace')
      throw Error('Invalid document revision');
    if (Buffer.byteLength(JSON.stringify({ nodes: canvas.nodes, blocks: canvas.blocks, panels: canvas.panels })) > LIMIT) throw Error('Canvas exceeds document limit');
    const result = { ...canvas, revision: baseRevision + 1 };
    return store.transaction(() => {
      const book = store.book();
      // A document read from another chapter (or another book) is stale, whatever its number says.
      if (book.revision !== baseRevision || (canvas.bookId !== undefined && canvas.bookId !== this.describe().id) ||
        (canvas.chapterId !== undefined && canvas.chapterId !== book.chapterId))
        throw Error('Revision conflict. Reload current canvas.');
      // A panel id belongs to one panel in the whole book: one that another chapter holds is not
      // taken over by a panel saved here under the same id.
      const shown = new Set(store.view().panels.map((panel) => panel.id));
      const allPanels = store.allPanels();
      const elsewhere = new Set(allPanels.map((panel) => panel.id).filter((id) => !shown.has(id)));
      const clash = canvas.panels.find((panel) => elsewhere.has(panel.id));
      if (clash) throw Object.assign(Error('A panel with id ' + clash.id + ' already exists in another chapter of the book. Nothing was saved; use another id.'), { code: 'PANEL_ID_TAKEN' });
      const widgets = allPanels.filter((panel) => panel.kind === 'widget');
      const placements = new Map(widgets.map((panel) => [panel.id, panel]));
      const resources = new Map(store.widgetResources().map((item) => [item.widgetId, item.config]));
      for (const panel of widgets) resources.set(widgetIdOf(panel), panel.config);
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
      const was = this.viewOf(store).pageId;
      // A page of another chapter is not one this chapter can show: the page showing stays.
      const foreign = canvas.pageId && !canvas.pages.some((page) => page.id === canvas.pageId) && (store.pageChapter(canvas.pageId) ?? book.chapterId) !== book.chapterId;
      const pageId = foreign ? was : canvas.pageId ?? null;
      result.pageId = pageId;
      store.writeChapter(book.chapterId, { pages: canvas.pages.map(({ id, settings }) => ({ id, ...(settings ? { settings } : {}) })), nodes: canvas.nodes, blocks: canvas.blocks, viewPage: pageId, panels: canvas.panels });
      // The page showing, when it is a new one with nothing on it yet: the view's, not the book's.
      const kept = new Set(canvas.nodes.map((node) => node.page));
      if (!foreign) this.pending = pageId && !kept.has(pageId) ? { chapterId: book.chapterId, pageId } : null;
      if (pageId && pageId !== was) this.turnedAt = result.revision;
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
    return store.chapters().map((chapter) => ({ chapterId: chapter.id, number: chapter.number, title: chapter.title, pages: chapter.pages, current: chapter.id === chapterId }));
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
      const { pages, blocks, panels } = store.deleteChapter(chapter.id);
      return { chapterId: chapter.id, title: chapter.title, pages, blocks, panels, showing: store.book().chapterId };
    }, 'chapter.delete');
  }
  // Turn to a page of the chapter showing (pageId), or to a new page after the one showing
  // (pageId: a new id, with nothing on it: not kept until something is put on it).
  showPage({ pageId }) {
    const store = this.open();
    const chapterId = store.book().chapterId;
    const known = store.pages(chapterId).some((page) => page.id === pageId);
    if (!known && store.pageChapter(pageId)) throw Error('That page is in another chapter: open the chapter first.');
    const result = this.change((rows) => {
      if (known) { rows.showPage(chapterId, pageId); this.pending = null; }
      else this.pending = { chapterId, pageId };
      return { pageId, chapterId, new: !known };
    }, 'page.show');
    this.turnedAt = result.revision;
    return result;
  }
  // Blocks (nodes, with what they hold, widgets too) to a page of a chapter (pageId), or to a new
  // page at its end; each goes where there is room (nodes.mjs freeSpot), and on to a new page
  // after when there is none. show: the book turns to them.
  moveNodes({ nodeIds, chapterId, pageId = null, show = false, baseRevision }) {
    return this.change((store) => {
      current(store, baseRevision);
      // (Widgets pinned over the page take their room on every page.)
      const pinned = store.allPanels().filter((panel) => panel.placement?.kind === 'workspace' && panel.kind !== 'voice' && [panel.placement.x, panel.placement.y, panel.placement.width].every(Number.isFinite))
        .map((panel) => ({ id: panel.id, x: panel.placement.x, y: panel.placement.y, width: panel.placement.width, height: Number.isFinite(panel.placement.height) ? panel.placement.height : N.PINNED_HEIGHT }));
      const moved = store.moveNodes(nodeIds, chapterId, { pageId, place: (here, node) => N.freeSpot([...pinned, ...here], node) });
      if (show) { store.showChapter(moved.chapterId); store.showPage(moved.chapterId, moved.pageIds[0] ?? null); this.pending = null; }
      return { ...moved, chapter: store.chapter(moved.chapterId).number };
    }, 'page.move');
  }
  // A page, with all that is on it, to a chapter (it may be its own) at a 1-based position.
  movePage({ pageId, chapterId, position, show = false, baseRevision }) {
    return this.change((store) => {
      current(store, baseRevision);
      const moved = store.movePage(pageId, chapterId ?? store.pageChapter(pageId), position);
      if (show) { store.showChapter(moved.chapterId); store.showPage(moved.chapterId, pageId); this.pending = null; }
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
  // Every widget of the book, placed or not (book-store.cjs widgetResources).
  widgetResources() { return this.open().widgetResources(); }
  widgetStates() { return this.store.states(); }
  clearWidgetStates() { this.store.clearWidgetStates(); }
  close() {
    if (this.owned) this.db.close();
  }
}

module.exports = { Canvas, validate };
