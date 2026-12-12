const { settleCanvases, putInCanvas, keptLayouts } = require('../canvas/blocks/canvases.mjs');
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
// Format 6: a chapter is its blocks in order (chapter-blocks.cjs); a widget on the text is in a
// chapter, anchored to one of its blocks (placement.blockId); the reader is at a block.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS book (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL,
    chapter_id TEXT NOT NULL, created TEXT NOT NULL, modified TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS chapter (id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, block_id TEXT, canvases TEXT);
  ${flow.schema}
  CREATE TABLE IF NOT EXISTS widget (id TEXT PRIMARY KEY, kind TEXT NOT NULL, chapter_id TEXT, position INTEGER NOT NULL,
    placement TEXT NOT NULL, definition TEXT, settings TEXT NOT NULL, state TEXT, extra TEXT);
  CREATE INDEX IF NOT EXISTS widget_by_chapter ON widget(chapter_id);
`;
const now = () => new Date().toISOString();
const emptyBlock = () => ({ id: randomUUID(), kind: 'paragraph', align: 'left', runs: [{ text: '', marks: [] }] });

// A panel as rows and back. The spec is kept apart from the rest of the config (its definition);
// a marker holds its place so the config reads back with its keys in the same order.
// chapterId: the chapter a panel on the text is in (a pinned one is in none).
function panelRow(panel, position, chapterId) {
  const { id, kind, config, placement, ...extra } = panel;
  const hasSpec = Boolean(config) && Object.hasOwn(config, 'spec');
  return {
    id, kind, position,
    chapter_id: placement?.kind === 'page' ? chapterId ?? null : null,
    placement: JSON.stringify(placement && typeof placement === 'object' ? (({ height: _height, ...kept }) => kept)(placement) : placement),
    definition: hasSpec ? JSON.stringify(config.spec) : null,
    settings: JSON.stringify(hasSpec ? { ...config, spec: true } : config ?? null),
    extra: Object.keys(extra).length ? JSON.stringify(extra) : null,
  };
}
// A box in the text (placement.flow) is where its paragraph is: older books also kept the column
// and height it was dropped at, and the column it started; those are read past.
// No panel keeps a height: it is as tall as its content (older books kept one).
function placementOf(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object') return parsed;
  const { height: _height, ...placement } = parsed;
  if (placement.kind !== 'page' || (placement.flow !== 'after' && placement.flow !== 'before')) return placement;
  const { column: _column, top: _top, starts: _starts, ...kept } = placement;
  return kept;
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
    db.exec(SCHEMA);
    BookStore.toCanvases(db);
    flow.withTimes(db);
    resources.migrateResources(db);
  }
  // Format 7: a chapter keeps the layouts of its canvases (canvases.mjs), as JSON by canvas id.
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
  static legacySchema() { return V1; }
  exists() { return Boolean(this.db.prepare('SELECT 1 FROM book').get()); }
  // Fill an empty store: the given chapters (each a title and blocks, and the block the reader is
  // at), or one blank chapter. A panel on the text goes in the chapter that holds its block, or
  // else in the one showing.
  init({ id, title, revision = 0, chapters, chapterIndex = 0, panels = [] }) {
    const list = chapters?.length ? chapters : [{ title: 'Chapter 1' }];
    this.transaction(() => {
      const ids = list.map(() => randomUUID());
      list.forEach((chapter, index) => {
        const blocks = chapter.blocks?.length ? chapter.blocks : [emptyBlock()];
        const at = blocks.some((block) => block.id === chapter.blockId) ? chapter.blockId : null;
        this.db.prepare('INSERT INTO chapter (id, position, title, block_id) VALUES (?,?,?,?)').run(ids[index], index, chapter.title, at);
        flow.writeBlocks(this.db, ids[index], blocks);
      });
      const showing = ids[Math.min(chapterIndex, ids.length - 1)];
      const homes = new Map(list.flatMap((chapter, index) => (chapter.blocks ?? []).map((block) => [block.id, ids[index]])));
      for (const chapterId of ids) {
        const mine = panels.filter((panel) => panel.placement?.kind === 'page' && (homes.get(panel.placement.blockId) ?? showing) === chapterId);
        this.writePanels(mine, new Set(), chapterId);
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
  // The chapters in order: id, title, the block the reader is at, and how many blocks each holds.
  chapters() {
    return this.db.prepare(`SELECT c.id, c.title, c.block_id AS blockId, (SELECT count(*) FROM block b WHERE b.chapter_id = c.id) AS blocks
      FROM chapter c ORDER BY c.position`).all().map((row, index) => ({ ...row, number: index + 1 }));
  }
  chapter(ref) {
    const list = this.chapters();
    const found = typeof ref === 'number' ? list[ref - 1] : list.find((chapter) => chapter.id === ref);
    if (!found) throw Error('Unknown chapter ' + ref + '. The book has ' + list.length + (list.length === 1 ? ' chapter' : ' chapters') + '; use chapter.list.');
    return found;
  }
  blocks(chapterId) { return flow.readBlocks(this.db, chapterId); }
  // When each block of the chapter was made and last edited (chapter-blocks.cjs blockTimes).
  blockTimes(chapterId) { return flow.blockTimes(this.db, chapterId); }
  // The chapter a block is in.
  blockChapter(blockId) { return this.db.prepare('SELECT chapter_id AS chapterId FROM block WHERE id = ?').get(blockId)?.chapterId; }
  // The panels shown with a chapter: those in it, those pinned to the workspace, and any on the
  // text whose chapter is unknown (they stay reachable).
  panels(chapterId) {
    const known = new Set(this.db.prepare('SELECT id FROM chapter').all().map((row) => row.id));
    return this.placementRows().filter((row) => row.chapter_id === null || row.chapter_id === chapterId || !known.has(row.chapter_id));
  }
  placementRows() { return this.db.prepare(`SELECT * FROM ${this.widgetRows} ORDER BY position, id`).all(); }
  allPanels() { return this.placementRows().map(panelOf); }
  // The view callers know as the canvas: the chapter showing, with its blocks and panels.
  view() {
    const book = this.book();
    const chapter = this.chapter(book.chapterId);
    return { book, chapter, blocks: this.blocks(chapter.id), panels: this.panels(chapter.id).map(panelOf), canvases: this.canvasLayouts(chapter.id) };
  }
  // The layouts of a chapter's canvases, by canvas id ('' for its first).
  canvasLayouts(chapterId) {
    const row = this.db.prepare('SELECT canvases FROM chapter WHERE id = ?').get(chapterId);
    try { const parsed = row?.canvases ? JSON.parse(row.canvases) : {}; return parsed && typeof parsed === 'object' ? parsed : {}; } catch { return {}; }
  }
  bump(revision) {
    this.db.prepare('UPDATE book SET revision = ?, modified = ?').run(revision, now());
  }
  // Replace the chapter's blocks and the panels shown with it by the given ones.
  writeChapter(chapterId, blocks, blockId, panels, canvases) {
    for (const block of blocks) {
      const owner = this.blockChapter(block.id);
      if (owner && owner !== chapterId) throw Error('Block ' + block.id + ' belongs to another chapter. Use page.move to move text to another chapter.');
    }
    flow.writeBlocks(this.db, chapterId, blocks);
    this.db.prepare('UPDATE chapter SET block_id = ? WHERE id = ?').run(blockId ?? null, chapterId);
    if (canvases !== undefined) {
      const kept = keptLayouts(blocks, canvases);
      this.db.prepare('UPDATE chapter SET canvases = ? WHERE id = ?').run(Object.keys(kept).length ? JSON.stringify(kept) : null, chapterId);
    }
    const shown = new Set(this.panels(chapterId).map((row) => row.id));
    this.writePanels(panels, shown, chapterId);
  }
  // Panels: those shown before and not given are removed; the given ones are written, a panel on
  // the text in the chapter given. A panel that was shown with another chapter and is given here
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
  addChapter(title, position) {
    const id = randomUUID();
    const count = this.chapters().length;
    const at = Math.max(0, Math.min(position ?? count, count));
    this.db.prepare('UPDATE chapter SET position = position + 1 WHERE position >= ?').run(at);
    this.db.prepare('INSERT INTO chapter (id, position, title) VALUES (?,?,?)').run(id, at, title);
    flow.writeBlocks(this.db, id, [emptyBlock()]);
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
  // Delete a chapter with its text and every widget in it; the book shows the chapter that takes
  // its place when it was the one showing. Returns how many blocks went, and the widgets.
  deleteChapter(id) {
    const list = this.chapters();
    const index = list.findIndex((chapter) => chapter.id === id);
    if (list.length < 2) throw Error('The book has only this chapter; a book keeps at least one. Add another chapter first.');
    const removed = this.placementRows().filter((row) => row.chapter_id === id).map(panelOf);
    const drop = this.db.prepare('DELETE FROM widget WHERE id = ?');
    for (const panel of removed) drop.run(panel.id);
    const blocks = list[index].blocks;
    this.db.prepare('DELETE FROM block WHERE chapter_id = ?').run(id);
    this.db.prepare('DELETE FROM chapter WHERE id = ?').run(id);
    const rest = list.filter((chapter) => chapter.id !== id);
    const place = this.db.prepare('UPDATE chapter SET position = ? WHERE id = ?');
    rest.forEach((chapter, position) => place.run(position, chapter.id));
    if (this.book().chapterId === id) this.showChapter(rest[Math.min(index, rest.length - 1)].id);
    return { blocks, panels: removed };
  }
  showChapter(id) { this.db.prepare('UPDATE book SET chapter_id = ?').run(id); }
  setTitle(title) { this.db.prepare('UPDATE book SET title = ?').run(title); }
  // Move blocks (in their order), with the widgets anchored to them, into a chapter: before a
  // block of it, or at its end. A chapter left with no block gets an empty line.
  moveBlocks(ids, chapterId, before = null) {
    const wanted = new Set(ids);
    const target = this.chapter(chapterId);
    const sources = [...new Set(ids.map((id) => this.blockChapter(id)))];
    if (sources.some((id) => !id)) throw Error('Unknown block ' + ids.find((id) => !this.blockChapter(id)) + '. Use page.read or canvas.search for block ids.');
    const lifted = [];
    for (const from of sources) {
      const kept = [];
      // (Each block's canvas written out first: a canvas whose first block goes keeps the rest.)
      const all = this.blocks(from);
      settleCanvases(all);
      for (const block of all) (wanted.has(block.id) ? lifted : kept).push(block);
      if (from !== target.id) {
        flow.writeBlocks(this.db, from, kept.length ? kept : [emptyBlock()]);
        const at = this.chapter(from).blockId;
        if (wanted.has(at)) this.db.prepare('UPDATE chapter SET block_id = NULL WHERE id = ?').run(from);
      }
    }
    lifted.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    const into = this.blocks(target.id).filter((block) => !wanted.has(block.id));
    settleCanvases(into);
    const at = before ? into.findIndex((block) => block.id === before) : -1;
    // They go into the canvas of the block they come after (at the start, of the one they come before).
    const near = at === -1 ? into.at(-1) : into[Math.max(0, at - 1)];
    for (const block of lifted) putInCanvas(block, near?.canvas);
    into.splice(at === -1 ? into.length : at, 0, ...lifted);
    // Moved out first, so no block is in two chapters while they are written.
    flow.writeBlocks(this.db, target.id, into);
    const place = this.db.prepare('UPDATE widget SET chapter_id = ? WHERE id = ?');
    for (const row of this.placementRows()) {
      const placement = JSON.parse(row.placement);
      if (placement?.kind === 'page' && wanted.has(placement.blockId)) place.run(target.id, row.id);
    }
    return { chapterId: target.id, blockIds: lifted.map((block) => block.id) };
  }
  // Every chapter with its blocks and the panels in it, for search and export.
  whole() {
    const rows = this.placementRows();
    return this.chapters().map((chapter) => ({ ...chapter, blocks: this.blocks(chapter.id),
      panels: rows.filter((row) => row.chapter_id === chapter.id && JSON.parse(row.placement)?.kind === 'page').map(panelOf) }));
  }
  // Where a block or panel is: its chapter.
  locate(id) {
    const chapterId = this.blockChapter(id) ?? this.db.prepare('SELECT chapter_id FROM widget WHERE id = ?').get(id)?.chapter_id;
    return chapterId ? { chapterId } : null;
  }
}

module.exports = { BookStore, panelOf };
