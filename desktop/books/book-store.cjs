const { toNodes, SCHEMA: NODE_SCHEMA } = require('./to-nodes.cjs');
const { newPageId } = require('../canvas/blocks/nodes.mjs');
const resources = require('../widgets/resources.cjs');
const { randomUUID } = require('node:crypto');
const { widgetIdOf } = require('../widgets/widget-identity.cjs');

const flow = require('../canvas/blocks/chapter-blocks.cjs');
const V1 = `
  CREATE TABLE IF NOT EXISTS book (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL,
    chapter_id TEXT NOT NULL, created TEXT NOT NULL, modified TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS chapter (id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, page_id TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS page (id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapter(id),
    position INTEGER NOT NULL, blocks TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS page_by_chapter ON page(chapter_id, position);
  CREATE TABLE IF NOT EXISTS widget (id TEXT PRIMARY KEY, kind TEXT NOT NULL, page_id TEXT, position INTEGER NOT NULL,
    placement TEXT NOT NULL, definition TEXT, settings TEXT NOT NULL, state TEXT, extra TEXT);
  CREATE INDEX IF NOT EXISTS widget_by_page ON widget(page_id);
`;
// Format 9: a chapter is its pages in order (book_page), a page a canvas of nodes, each node a
// box with a place on its page (node), holding blocks (block, by `node` in its body); a widget on
// a page is a node whose id is the widget row's. The reader is at a page (chapter.view_page).
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS book (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL,
    chapter_id TEXT NOT NULL, created TEXT NOT NULL, modified TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS chapter (id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, view_page TEXT);
  ${flow.schema}
  ${NODE_SCHEMA}
  CREATE TABLE IF NOT EXISTS widget (id TEXT PRIMARY KEY, kind TEXT NOT NULL, chapter_id TEXT, position INTEGER NOT NULL,
    placement TEXT NOT NULL, definition TEXT, settings TEXT NOT NULL, state TEXT, extra TEXT);
  CREATE INDEX IF NOT EXISTS widget_by_chapter ON widget(chapter_id);
`;
const now = () => new Date().toISOString();

// A panel as rows and back. The spec is kept apart from the rest of the config (its definition);
// a marker holds its place so the config reads back with its keys in the same order.
// chapterId: the chapter a panel on the text is in (a pinned one is in none).
function panelRow(panel, position, chapterId) {
  const { id, kind, config, placement, ...extra } = panel;
  const hasSpec = Boolean(config) && Object.hasOwn(config, 'spec');
  return {
    id, kind, position,
    chapter_id: placement?.kind === 'page' ? chapterId ?? null : null,
    placement: JSON.stringify(placement),
    definition: hasSpec ? JSON.stringify(config.spec) : null,
    settings: JSON.stringify(hasSpec ? { ...config, spec: true } : config ?? null),
    extra: Object.keys(extra).length ? JSON.stringify(extra) : null,
  };
}
// Where a panel is: on a page (its node holds its place) or pinned to the view.
function placementOf(text) {
  const parsed = JSON.parse(text);
  return parsed && typeof parsed === 'object' ? parsed : { kind: 'workspace' };
}
function panelOf(row) {
  const config = JSON.parse(row.settings);
  if (config && row.definition !== null && config.spec === true) config.spec = JSON.parse(row.definition);
  return { id: row.id, kind: row.kind, ...(config === null ? {} : { config }), placement: placementOf(row.placement), ...(row.extra ? JSON.parse(row.extra) : {}) };
}

const textOf = (pages) => {
  const blocks = [], cuts = [];
  for (const page of pages) { cuts.push({ id: page.id, at: blocks.length }); blocks.push(...page.blocks); }
  return { blocks, cuts };
};
const pagesOf = ({ blocks, cuts }) => cuts.map((cut, index) => ({ id: cut.id, blocks: blocks.slice(cut.at, cuts[index + 1]?.at ?? blocks.length) }));

// Format 2 (librorum-file.cjs MIGRATIONS): each chapter's page rows become its one text and its
// cuts. Nothing is lost or joined: the pages read back from the new columns are compared with
// the rows before the rows are dropped, and a difference fails the step, which leaves the file
// as it was. A book made in format 2 has no page rows and is left alone.
function toText(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(chapter)').all().map((column) => column.name));
  if (!columns.has('blocks')) db.exec("ALTER TABLE chapter ADD COLUMN blocks TEXT NOT NULL DEFAULT '[]'");
  if (!columns.has('cuts')) db.exec("ALTER TABLE chapter ADD COLUMN cuts TEXT NOT NULL DEFAULT '[]'");
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'page'").get()) return;
  const write = db.prepare('UPDATE chapter SET blocks = ?, cuts = ? WHERE id = ?');
  const read = db.prepare('SELECT blocks, cuts FROM chapter WHERE id = ?');
  for (const { id } of db.prepare('SELECT id FROM chapter').all()) {
    const pages = db.prepare('SELECT id, blocks FROM page WHERE chapter_id = ? ORDER BY position').all(id).map((row) => ({ id: row.id, blocks: JSON.parse(row.blocks) }));
    const text = textOf(pages);
    write.run(JSON.stringify(text.blocks), JSON.stringify(text.cuts), id);
    const back = read.get(id);
    if (JSON.stringify(pagesOf({ blocks: JSON.parse(back.blocks), cuts: JSON.parse(back.cuts) })) !== JSON.stringify(pages))
      throw Error('chapter ' + id + ' did not read back as it was');
  }
  db.exec('DROP INDEX IF EXISTS page_by_chapter; DROP TABLE page;');
}

// Format 3: the cuts that the page-by-page layout made go, and the text flows (chapter-flow.cjs
// has the rules). A panel that was on a page is anchored to the block that page began with, and
// the chapter remembers the block the reader was at.
function toFlow(db) {
  const { flow } = require('../canvas/layout/chapter-flow.cjs');
  const columns = new Set(db.prepare('PRAGMA table_info(chapter)').all().map((column) => column.name));
  if (!columns.has('block_id')) db.exec('ALTER TABLE chapter ADD COLUMN block_id TEXT');
  const widgets = db.prepare('SELECT id, page_id, placement FROM widget WHERE page_id IS NOT NULL').all();
  const place = db.prepare('UPDATE widget SET page_id = ?, placement = ? WHERE id = ?');
  const write = db.prepare('UPDATE chapter SET blocks = ?, cuts = ?, page_id = ?, block_id = ? WHERE id = ?');
  for (const row of db.prepare('SELECT id, page_id, blocks, cuts FROM chapter').all()) {
    const pages = pagesOf({ blocks: JSON.parse(row.blocks), cuts: JSON.parse(row.cuts) });
    if (!pages.length) continue;
    const ids = new Set(pages.map((page) => page.id));
    const mine = widgets.filter((widget) => ids.has(widget.page_id)).map((widget) => ({ ...widget, placement: JSON.parse(widget.placement) }));
    const result = flow(pages, { panels: mine.map((widget) => ({ id: widget.id, pageId: widget.page_id, blockId: widget.placement.blockId })), pageId: ids.has(row.page_id) ? row.page_id : pages[0].id });
    const text = textOf(result.pages);
    write.run(JSON.stringify(text.blocks), JSON.stringify(text.cuts), result.pageId, result.blockId, row.id);
    for (const moved of result.panels) {
      const widget = mine.find((item) => item.id === moved.id);
      place.run(moved.pageId, JSON.stringify({ ...widget.placement, pageId: moved.pageId, ...(moved.blockId ? { blockId: moved.blockId } : {}) }), moved.id);
    }
  }
}

class BookStore {
  // db: an open DatabaseSync holding (or about to hold) one book. readOnly: another book read for
  // an import or a check, already in the current format (the importer opens a copy, which the
  // book file migrates); its schema is not touched.
  constructor(db, { readOnly = false } = {}) {
    this.db = db;
    if (!readOnly) BookStore.upgrade(db);
    this.widgetRows = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='placed_widget' AND type='view'").get() ? 'placed_widget' : 'widget';
  }
  // A database brought to the current shape, from any earlier one: the book file's migrations
  // (librorum-file.cjs) do this a step at a time; a database made elsewhere (an in-memory copy,
  // a test) has it done here.
  static upgrade(db) {
    const table = (name) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
    if (table('page')) flow.migrate(db);
    if (table('chapter') && db.prepare("SELECT 1 FROM pragma_table_info('chapter') WHERE name='cuts'").get()) BookStore.toOrderedBlocks(db);
    if (table('widget') && !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='placed_widget' AND type='view'").get()) resources.migrateResources(db);
    if (table('block')) flow.toBlocks(db);
    if (table('chapter')) { flow.withTimes(db); toNodes(db); }
    db.exec(SCHEMA);
    flow.withTimes(db);
    resources.migrateResources(db);
  }
  // Format 7: a chapter kept the layouts of its canvases, as JSON by canvas id (format 9 drops it).
  static toCanvases(db) {
    if (!db.prepare("SELECT 1 FROM pragma_table_info('chapter') WHERE name='canvases'").get()) db.exec('ALTER TABLE chapter ADD COLUMN canvases TEXT');
  }
  // Format 8: a block keeps when it was made and last edited (chapter-blocks.cjs withTimes).
  static toBlockTimes(db) { flow.withTimes(db); }
  static toText(db) { toText(db); }
  static toFlow(db) { toFlow(db); }
  static toOrderedBlocks(db) {
    if (!db.prepare("SELECT 1 FROM pragma_table_info('chapter') WHERE name='cuts'").get()) return;
    db.exec(V1);
    const put = db.prepare('INSERT INTO main.page VALUES(?,?,?,?)');
    for (const row of db.prepare('SELECT id,blocks,cuts FROM chapter').all()) {
      pagesOf({ blocks: JSON.parse(row.blocks), cuts: JSON.parse(row.cuts) })
        .forEach((page, index) => put.run(page.id, row.id, index, JSON.stringify(page.blocks)));
    }
    flow.migrate(db);
    db.exec('ALTER TABLE chapter DROP COLUMN cuts; ALTER TABLE chapter DROP COLUMN blocks');
  }
  static toBlocks(db) { flow.toBlocks(db); }
  static toNodes(db) { toNodes(db); }
  static legacySchema() { return V1; }
  exists() { return Boolean(this.db.prepare('SELECT 1 FROM book').get()); }
  // Fill an empty store: the given chapters (each { title, pages, nodes, blocks, viewPage }, as a
  // canvas document has them), or one chapter with no page yet. Widget panels go with the chapter
  // whose nodes hold them; pinned ones with none.
  init({ id, title, revision = 0, chapters, chapterIndex = 0, panels = [] }) {
    const list = chapters?.length ? chapters : [{ title: 'Chapter 1' }];
    this.transaction(() => {
      const ids = list.map(() => randomUUID());
      list.forEach((chapter, index) => {
        this.db.prepare('INSERT INTO chapter (id, position, title) VALUES (?,?,?)').run(ids[index], index, chapter.title);
        this.writeRows(ids[index], { pages: chapter.pages ?? [], nodes: chapter.nodes ?? [], blocks: chapter.blocks ?? [], viewPage: chapter.viewPage ?? null });
      });
      const showing = ids[Math.min(chapterIndex, ids.length - 1)];
      for (const [index, chapterId] of ids.entries()) {
        const held = new Set((list[index].nodes ?? []).map((node) => node.id));
        this.writePanels(panels.filter((panel) => panel.placement?.kind === 'page' && held.has(panel.id)), new Set(), chapterId);
      }
      this.writePanels(panels.filter((panel) => panel.placement?.kind !== 'page'), new Set());
      this.db.prepare('INSERT INTO book (id, title, revision, chapter_id, created, modified) VALUES (?,?,?,?,?,?)')
        .run(id, title, revision, showing, now(), now());
    });
  }
  // Run fn in one transaction; a write commits all or nothing. The rows share the book's database
  // with the live store, whose transactions may already be open around this one (a canvas save):
  // then fn is part of that one, and a savepoint undoes only its own part if it fails.
  transaction(fn) {
    if (this.db.isTransaction) {
      this.db.exec('SAVEPOINT book_rows');
      try { const result = fn(); this.db.exec('RELEASE book_rows'); return result; }
      catch (error) { try { this.db.exec('ROLLBACK TO book_rows'); this.db.exec('RELEASE book_rows'); } catch {} throw error; }
    }
    this.db.exec('BEGIN IMMEDIATE');
    let result;
    try {
      result = fn();
      this.db.exec('COMMIT');
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw error;
    }
    return result;
  }
  book() { return this.db.prepare('SELECT id, title, revision, chapter_id AS chapterId FROM book').get(); }
  // The chapters in order: id, title, the page the reader is at, and how many pages each has.
  chapters() {
    return this.db.prepare(`SELECT c.id, c.title, c.view_page AS pageId, (SELECT count(*) FROM book_page p WHERE p.chapter_id = c.id) AS pages
      FROM chapter c ORDER BY c.position`).all().map((row, index) => ({ ...row, number: index + 1 }));
  }
  chapter(ref) {
    const list = this.chapters();
    const found = typeof ref === 'number' ? list[ref - 1] : list.find((chapter) => chapter.id === ref);
    if (!found) throw Error('Unknown chapter ' + ref + '. The book has ' + list.length + (list.length === 1 ? ' chapter' : ' chapters') + '; use chapter.list.');
    return found;
  }
  // A chapter's pages in order: [{ id, settings? }].
  pages(chapterId) {
    return this.db.prepare('SELECT id, settings FROM book_page WHERE chapter_id = ? ORDER BY position').all(chapterId)
      .map((row) => ({ id: row.id, ...(row.settings ? { settings: JSON.parse(row.settings) } : {}) }));
  }
  // A chapter's nodes: [{ id, type, page, x, y, width, height, ... }].
  nodes(chapterId) {
    return this.db.prepare('SELECT id, page, body FROM node WHERE chapter_id = ? ORDER BY position').all(chapterId)
      .map((row) => ({ id: row.id, ...JSON.parse(row.body), page: row.page }));
  }
  blocks(chapterId) { return flow.readBlocks(this.db, chapterId); }
  // When each block of the chapter was made and last edited (chapter-blocks.cjs blockTimes).
  blockTimes(chapterId) { return flow.blockTimes(this.db, chapterId); }
  // The chapter a block, node or page is in.
  blockChapter(blockId) { return this.db.prepare('SELECT chapter_id AS chapterId FROM block WHERE id = ?').get(blockId)?.chapterId; }
  nodeChapter(nodeId) { return this.db.prepare('SELECT chapter_id AS chapterId FROM node WHERE id = ?').get(nodeId)?.chapterId; }
  pageChapter(pageId) { return this.db.prepare('SELECT chapter_id AS chapterId FROM book_page WHERE id = ?').get(pageId)?.chapterId; }
  // The panels shown with a chapter: those on its pages, those pinned to the view, and any on a
  // page whose chapter is unknown (they stay reachable).
  panels(chapterId) {
    const known = new Set(this.db.prepare('SELECT id FROM chapter').all().map((row) => row.id));
    return this.placementRows().filter((row) => row.chapter_id === null || row.chapter_id === chapterId || !known.has(row.chapter_id));
  }
  placementRows() { return this.db.prepare(`SELECT * FROM ${this.widgetRows} ORDER BY position, id`).all(); }
  allPanels() { return this.placementRows().map(panelOf); }
  // Every widget of the book, placed or not: { widgetId, config } (its definition kept when its
  // last view was closed).
  widgetResources() {
    if (!this.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='widget_resource'").get()) return [];
    return this.db.prepare('SELECT id, definition, settings FROM widget_resource ORDER BY rowid').all()
      .map((row) => ({ widgetId: row.id, config: panelOf({ id: row.id, kind: 'widget', settings: row.settings, definition: row.definition, placement: 'null', extra: null }).config }));
  }
  // The view callers know as the canvas: the chapter showing, its pages, nodes, blocks and panels.
  view() {
    const book = this.book();
    const chapter = this.chapter(book.chapterId);
    return { book, chapter, pages: this.pages(chapter.id), nodes: this.nodes(chapter.id), blocks: this.blocks(chapter.id), panels: this.panels(chapter.id).map(panelOf) };
  }
  bump(revision) {
    this.db.prepare('UPDATE book SET revision = ?, modified = ?').run(revision, now());
  }
  // A chapter's pages, nodes and blocks become these. A page with no node is not kept.
  writeRows(chapterId, { pages, nodes, blocks, viewPage }) {
    const used = new Set(nodes.map((node) => node.page));
    const kept = pages.filter((page) => used.has(page.id));
    const keptIds = new Set(kept.map((page) => page.id));
    this.db.prepare('DELETE FROM book_page WHERE chapter_id = ?').run(chapterId);
    const putPage = this.db.prepare('INSERT INTO book_page (id, chapter_id, position, settings) VALUES (?,?,?,?)');
    kept.forEach((page, position) => putPage.run(page.id, chapterId, position, page.settings ? JSON.stringify(page.settings) : null));
    this.db.prepare('DELETE FROM node WHERE chapter_id = ?').run(chapterId);
    const putNode = this.db.prepare('INSERT INTO node (id, chapter_id, page, position, body) VALUES (?,?,?,?,?)');
    nodes.forEach((node, position) => { const { id, page, ...body } = node; putNode.run(id, chapterId, page, position, JSON.stringify(body)); });
    flow.writeBlocks(this.db, chapterId, blocks);
    // The reader's page: the one given when it is kept, and none when none is given. On a new page
    // with nothing on it yet (not kept), the reader stays, for the book, at the page they turned from.
    const stood = this.db.prepare('SELECT view_page AS id FROM chapter WHERE id = ?').get(chapterId)?.id;
    this.db.prepare('UPDATE chapter SET view_page = ? WHERE id = ?').run(viewPage == null ? null : keptIds.has(viewPage) ? viewPage : keptIds.has(stood) ? stood : null, chapterId);
  }
  // Replace the chapter's pages, nodes, blocks and the panels shown with it by the given ones.
  writeChapter(chapterId, { pages, nodes, blocks, viewPage, panels }) {
    for (const block of blocks) {
      const owner = this.blockChapter(block.id);
      if (owner && owner !== chapterId) throw Error('Block ' + block.id + ' belongs to another chapter. Use canvas.move with chapter to move it.');
    }
    for (const node of nodes) {
      const owner = this.nodeChapter(node.id);
      if (owner && owner !== chapterId) throw Error('Block ' + node.id + ' belongs to another chapter. Use canvas.move with chapter to move it.');
    }
    for (const page of pages) {
      const owner = this.pageChapter(page.id);
      if (owner && owner !== chapterId) throw Error('Page ' + page.id + ' belongs to another chapter. Use page.move to move it.');
    }
    this.writeRows(chapterId, { pages, nodes, blocks, viewPage });
    const shown = new Set(this.panels(chapterId).map((row) => row.id));
    this.writePanels(panels, shown, chapterId);
  }
  // Panels: those shown before and not given are removed; the given ones are written, a panel on
  // a page in the chapter given. A panel that was shown with another chapter and is given here
  // moves here.
  writePanels(panels, shown, chapterId = null) {
    const given = new Set(panels.map((panel) => panel.id));
    const remove = this.db.prepare('DELETE FROM widget WHERE id = ?');
    for (const id of shown) if (!given.has(id)) remove.run(id);
    const upsert = this.db.prepare(`INSERT INTO widget (id, kind, chapter_id, position, placement, definition, settings, extra)
      VALUES (:id, :kind, :chapter_id, :position, :placement, :definition, :settings, :extra)
      ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, chapter_id = excluded.chapter_id, position = excluded.position,
        placement = excluded.placement, definition = excluded.definition, settings = excluded.settings, extra = excluded.extra`);
    panels.forEach((panel, position) => upsert.run(resources.storeDefinition(this.db, panelRow(panel, position, chapterId))));
  }
  // Transfer values left by old books and imports, consumed when widget sources open.
  states() {
    const states = new Map();
    for (const row of this.db.prepare("SELECT * FROM widget WHERE kind = 'widget' AND state IS NOT NULL").all()) {
      const id = widgetIdOf(panelOf(row));
      const state = JSON.parse(row.state);
      if (!states.has(id) || (state.updatedAt ?? '') > (states.get(id).updatedAt ?? '')) states.set(id, state);
    }
    return states;
  }
  clearWidgetStates() {
    this.db.prepare("UPDATE widget SET state=NULL WHERE kind='widget' AND state IS NOT NULL").run();
  }
  // A chapter with no page yet: its first page is made when something is put on it.
  addChapter(title, position) {
    const id = randomUUID();
    const count = this.chapters().length;
    const at = Math.max(0, Math.min(position ?? count, count));
    this.db.prepare('UPDATE chapter SET position = position + 1 WHERE position >= ?').run(at);
    this.db.prepare('INSERT INTO chapter (id, position, title) VALUES (?,?,?)').run(id, at, title);
    return { id };
  }
  renameChapter(id, title) { this.db.prepare('UPDATE chapter SET title = ? WHERE id = ?').run(title, id); }
  // Put a chapter at a 1-based position (clamped to the book); the others keep their order.
  moveChapter(id, position) {
    const list = this.chapters().map((chapter) => chapter.id).filter((item) => item !== id);
    const at = Math.max(0, Math.min((position ?? list.length + 1) - 1, list.length));
    list.splice(at, 0, id);
    const place = this.db.prepare('UPDATE chapter SET position = ? WHERE id = ?');
    list.forEach((item, index) => place.run(index, item));
    return at + 1;
  }
  // Delete a chapter with its pages and every widget on them; the book shows the chapter that
  // takes its place when it was the one showing. Returns how many pages and blocks went, and the widgets.
  deleteChapter(id) {
    const list = this.chapters();
    const index = list.findIndex((chapter) => chapter.id === id);
    if (list.length < 2) throw Error('The book has only this chapter; a book keeps at least one. Add another chapter first.');
    const removed = this.placementRows().filter((row) => row.chapter_id === id).map(panelOf);
    const drop = this.db.prepare('DELETE FROM widget WHERE id = ?');
    for (const panel of removed) drop.run(panel.id);
    const blocks = this.db.prepare('SELECT count(*) AS n FROM block WHERE chapter_id = ?').get(id).n;
    const pages = list[index].pages;
    for (const table of ['block', 'node', 'book_page']) this.db.prepare(`DELETE FROM ${table} WHERE chapter_id = ?`).run(id);
    this.db.prepare('DELETE FROM chapter WHERE id = ?').run(id);
    const rest = list.filter((chapter) => chapter.id !== id);
    const place = this.db.prepare('UPDATE chapter SET position = ? WHERE id = ?');
    rest.forEach((chapter, position) => place.run(position, chapter.id));
    if (this.book().chapterId === id) this.showChapter(rest[Math.min(index, rest.length - 1)].id);
    return { pages, blocks, panels: removed };
  }
  showChapter(id) { this.db.prepare('UPDATE book SET chapter_id = ?').run(id); }
  showPage(chapterId, pageId) { this.db.prepare('UPDATE chapter SET view_page = ? WHERE id = ?').run(pageId ?? null, chapterId); }
  setTitle(title) { this.db.prepare('UPDATE book SET title = ?').run(title); }
  // Everything a chapter holds, as a document: { pages, nodes, blocks, panels (on its pages) }.
  contents(chapterId) {
    return { pages: this.pages(chapterId), nodes: this.nodes(chapterId), blocks: this.blocks(chapterId), viewPage: this.chapter(chapterId).pageId,
      panels: this.placementRows().filter((row) => row.chapter_id === chapterId && JSON.parse(row.placement)?.kind === 'page').map(panelOf) };
  }
  // Move a page, with everything on it, to a chapter (it may be its own) at a 1-based position.
  movePage(pageId, chapterId, position) {
    const from = this.pageChapter(pageId);
    if (!from) throw Error('Unknown page ' + pageId + '. Use page.list for page ids.');
    const target = this.chapter(chapterId);
    const source = this.contents(from);
    const page = source.pages.find((item) => item.id === pageId);
    const moving = source.nodes.filter((node) => node.page === pageId);
    const ids = new Set(moving.map((node) => node.id));
    const blocks = source.blocks.filter((block) => ids.has(block.node));
    const panels = source.panels.filter((panel) => ids.has(panel.id));
    if (from !== target.id) {
      this.writeRows(from, { pages: source.pages.filter((item) => item.id !== pageId), nodes: source.nodes.filter((node) => !ids.has(node.id)),
        blocks: source.blocks.filter((block) => !ids.has(block.node)), viewPage: source.viewPage === pageId ? source.pages.find((item) => item.id !== pageId)?.id ?? null : source.viewPage });
    }
    const into = this.contents(target.id);
    const pages = into.pages.filter((item) => item.id !== pageId);
    const at = Math.max(0, Math.min((position ?? pages.length + 1) - 1, pages.length));
    pages.splice(at, 0, page);
    const nodes = [...into.nodes.filter((node) => !ids.has(node.id)), ...moving];
    this.writeRows(target.id, { pages, nodes, blocks: [...into.blocks.filter((block) => !ids.has(block.node)), ...blocks], viewPage: into.viewPage ?? pageId });
    const place = this.db.prepare('UPDATE widget SET chapter_id = ? WHERE id = ?');
    for (const panel of panels) place.run(target.id, panel.id);
    return { pageId, chapterId: target.id, number: at + 1 };
  }
  // Move blocks (nodes, with what they hold), to a chapter: onto a page of it (pageId), or onto a
  // new page at its end. Each keeps its size and goes where there is room, the first under the
  // others' place; one that finds none goes on to a new page after. place: (nodes on the page, node)
  // => { x, y } or null, the rule (nodes.mjs freeSpot).
  moveNodes(ids, chapterId, { pageId = null, place }) {
    const target = this.chapter(chapterId);
    const wanted = new Set(ids);
    const sources = [...new Set(ids.map((id) => this.nodeChapter(id)))];
    if (sources.some((id) => !id)) throw Error('Unknown block ' + ids.find((id) => !this.nodeChapter(id)) + '. Use page.read or canvas.search for block ids.');
    const lifted = [], blocks = [], panels = [];
    for (const from of sources) {
      const source = this.contents(from);
      lifted.push(...source.nodes.filter((node) => wanted.has(node.id)));
      blocks.push(...source.blocks.filter((block) => wanted.has(block.node)));
      panels.push(...source.panels.filter((panel) => wanted.has(panel.id)));
      if (from !== target.id) this.writeRows(from, { pages: source.pages, nodes: source.nodes.filter((node) => !wanted.has(node.id)), blocks: source.blocks.filter((block) => !wanted.has(block.node)), viewPage: source.viewPage });
    }
    lifted.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    const into = this.contents(target.id);
    if (pageId && !into.pages.some((page) => page.id === pageId)) throw Error('Page ' + pageId + ' is not in chapter ' + target.number + '. Use page.list for its pages.');
    const pages = [...into.pages];
    const nodes = into.nodes.filter((node) => !wanted.has(node.id));
    let page = pageId ?? null;
    if (!page) { page = newPageId(); pages.push({ id: page }); }
    for (const node of lifted) {
      let spot = place(nodes.filter((item) => item.page === page), node);
      if (!spot) {
        const next = newPageId();
        pages.splice(pages.findIndex((item) => item.id === page) + 1, 0, { id: next });
        page = next;
        spot = place([], node);
        if (!spot) throw Error('Block ' + node.id + ' is taller than a page.');
      }
      nodes.push({ ...node, page, ...spot });
    }
    this.writeRows(target.id, { pages, nodes, blocks: [...into.blocks.filter((block) => !wanted.has(block.node)), ...blocks], viewPage: into.viewPage });
    const move = this.db.prepare('UPDATE widget SET chapter_id = ? WHERE id = ?');
    for (const panel of panels) move.run(target.id, panel.id);
    return { chapterId: target.id, nodeIds: lifted.map((node) => node.id), pageIds: [...new Set(nodes.filter((node) => wanted.has(node.id)).map((node) => node.page))] };
  }
  // Every chapter with its pages, nodes, blocks and the panels on its pages, for search and export.
  whole() {
    return this.chapters().map((chapter) => ({ ...chapter, ...this.contents(chapter.id) }));
  }
  // Where a block, node, page or panel is: its chapter.
  locate(id) {
    const chapterId = this.blockChapter(id) ?? this.nodeChapter(id) ?? this.pageChapter(id) ?? this.db.prepare('SELECT chapter_id FROM widget WHERE id = ?').get(id)?.chapter_id;
    return chapterId ? { chapterId } : null;
  }
}

module.exports = { BookStore, panelOf };
