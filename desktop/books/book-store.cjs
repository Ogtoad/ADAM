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
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS book (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL,
    chapter_id TEXT NOT NULL, created TEXT NOT NULL, modified TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS chapter (id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL,
    page_id TEXT NOT NULL, block_id TEXT, reading_block TEXT, reading_offset INTEGER NOT NULL DEFAULT 0);
  ${flow.schema}
  CREATE TABLE IF NOT EXISTS widget (id TEXT PRIMARY KEY, kind TEXT NOT NULL, page_id TEXT, position INTEGER NOT NULL,
    placement TEXT NOT NULL, definition TEXT, settings TEXT NOT NULL, state TEXT, extra TEXT,
    anchor_chapter TEXT, anchor_block TEXT, anchor_offset INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS widget_by_page ON widget(page_id);
`;
const now = () => new Date().toISOString();
const emptyPage = () => ({ id: randomUUID(), blocks: [{ id: randomUUID(), kind: 'paragraph', align: 'left', runs: [{ text: '', marks: [] }] }] });

// A panel as rows and back. The spec is kept apart from the rest of the config (its definition);
// a marker holds its place so the config reads back with its keys in the same order.
function panelRow(panel, position) {
  const { id, kind, config, placement, ...extra } = panel;
  const hasSpec = Boolean(config) && Object.hasOwn(config, 'spec');
  return {
    id, kind, position,
    page_id: placement?.kind === 'page' ? String(placement.pageId) : null,
    placement: JSON.stringify(placement),
    definition: hasSpec ? JSON.stringify(config.spec) : null,
    settings: JSON.stringify(hasSpec ? { ...config, spec: true } : config ?? null),
    extra: Object.keys(extra).length ? JSON.stringify(extra) : null,
  };
}
function panelOf(row) {
  const config = JSON.parse(row.settings);
  if (config && row.definition !== null && config.spec === true) config.spec = JSON.parse(row.definition);
  return { id: row.id, kind: row.kind, ...(config === null ? {} : { config }), placement: JSON.parse(row.placement), ...(row.extra ? JSON.parse(row.extra) : {}) };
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
  // an import or a check; its schema is not touched.
  constructor(db, { readOnly = false } = {}) {
    this.db = db;
    this.widgetRows = 'widget';
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='placed_widget' AND type='view'").get())
      this.widgetRows = 'placed_widget';
    if (readOnly) {
      const columns = db.prepare('PRAGMA table_info(chapter)').all().map(row => row.name);
      this.legacyReading = !columns.includes('block_id');
      if (columns.includes('cuts')) {
        // Old JSON books expose the same page projection without touching the source file.
        db.exec(`CREATE TEMP VIEW IF NOT EXISTS page AS
          SELECT json_extract(cut.value,'$.id') AS id, c.id AS chapter_id, cut.key AS position,
            (SELECT json_group_array(json(part.value)) FROM json_each(c.blocks) AS part
              WHERE part.key >= json_extract(cut.value,'$.at')
              AND part.key < coalesce(json_extract(c.cuts,'$[' || (cut.key+1) || '].at'), json_array_length(c.blocks))) AS blocks
          FROM chapter AS c, json_each(c.cuts) AS cut`);
        return;
      }
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='page'").get()) {
      if (readOnly) return;
      db.exec('SAVEPOINT migrate_content');
      try {
        flow.migrate(db);
        if (db.prepare('PRAGMA user_version').get().user_version === 1) {
          db.exec('PRAGMA user_version=2');
          db.prepare("UPDATE meta SET value='2' WHERE key='format'").run();
        }
        db.exec('RELEASE migrate_content');
      }
      catch (error) { db.exec('ROLLBACK TO migrate_content; RELEASE migrate_content'); throw error; }
    }
    if (!readOnly) {
      db.exec(SCHEMA);
      if (this.widgetRows === 'widget') {
        resources.migrateResources(db);
        this.widgetRows = 'placed_widget';
      }
      if (!db.prepare("SELECT 1 FROM pragma_table_info('chapter') WHERE name='block_id'").get()) db.exec('ALTER TABLE chapter ADD COLUMN block_id TEXT');
    }
    flow.openProjection(db);
  }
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
  static legacySchema() { return V1; }
  exists() { return Boolean(this.db.prepare('SELECT 1 FROM book').get()); }
  // Fill an empty store: the given chapters (each a title and pages), or one blank chapter.
  init({ id, title, revision = 0, chapters, chapterIndex = 0, panels = [] }) {
    const list = chapters?.length ? chapters : [{ title: 'Chapter 1', pages: [emptyPage()] }];
    this.transaction(() => {
      const ids = list.map(() => randomUUID());
      const insertPage = this.db.prepare('INSERT INTO page (id, chapter_id, position, blocks) VALUES (?,?,?,?)');
      list.forEach((chapter, index) => {
        const pages = chapter.pages?.length ? chapter.pages : [emptyPage()];
        const current = pages.some((page) => page.id === chapter.pageId) ? chapter.pageId : pages[0].id;
        this.db.prepare('INSERT INTO chapter (id, position, title, page_id) VALUES (?,?,?,?)').run(ids[index], index, chapter.title, current);
        pages.forEach((page, position) => insertPage.run(page.id, ids[index], position, JSON.stringify(page.blocks)));
      });
      this.writePanels(panels, new Set());
      this.db.prepare('INSERT INTO book (id, title, revision, chapter_id, created, modified) VALUES (?,?,?,?,?,?)')
        .run(id, title, revision, ids[Math.min(chapterIndex, ids.length - 1)], now(), now());
    });
  }
  // Run fn in one transaction; a write commits all or nothing. The rows share the book's database
  // with the live store, whose transactions may already be open around this one (a canvas save):
  // then fn is part of that one, and a savepoint undoes only its own part if it fails.
  transaction(fn) {
    if (this.db.isTransaction) {
      this.db.exec('SAVEPOINT book_rows');
      try { const result = fn(); flow.flushProjection(this.db); this.db.exec('RELEASE book_rows'); return result; }
      catch (error) { try { this.db.exec('ROLLBACK TO book_rows'); this.db.exec('RELEASE book_rows'); } catch {} throw error; }
    }
    this.db.exec('BEGIN IMMEDIATE');
    let result;
    try {
      result = fn();
      flow.flushProjection(this.db);
      this.db.exec('COMMIT');
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw error;
    }
    return result;
  }
  book() { return this.db.prepare('SELECT id, title, revision, chapter_id AS chapterId FROM book').get(); }
  chapters() {
    return this.db.prepare(`SELECT c.id, c.title, c.page_id AS pageId, ${this.legacyReading ? 'NULL' : 'c.block_id'} AS blockId, (SELECT count(*) FROM page p WHERE p.chapter_id = c.id) AS pages
      FROM chapter c ORDER BY c.position`).all().map((row, index) => ({ ...row, number: index + 1 }));
  }
  chapter(ref) {
    const list = this.chapters();
    const found = typeof ref === 'number' ? list[ref - 1] : list.find((chapter) => chapter.id === ref);
    if (!found) throw Error('Unknown chapter ' + ref + '. The book has ' + list.length + (list.length === 1 ? ' chapter' : ' chapters') + '; use chapter.list.');
    return found;
  }
  text(chapterId) {
    const row = this.db.prepare('SELECT blocks,cuts FROM chapter WHERE id=?').get(chapterId);
    return { blocks: JSON.parse(row.blocks), cuts: JSON.parse(row.cuts) };
  }
  pages(chapterId) {
    return this.db.prepare('SELECT id, blocks FROM page WHERE chapter_id = ? ORDER BY position').all(chapterId)
      .map((row) => ({ id: row.id, blocks: JSON.parse(row.blocks) }));
  }
  pageIds() {
    return new Map(this.db.prepare('SELECT id, chapter_id FROM page').all().map(row => [row.id, row.chapter_id]));
  }
  pageChapter(pageId) { return this.db.prepare('SELECT chapter_id AS chapterId FROM page WHERE id = ?').get(pageId)?.chapterId; }
  // The panels shown with a chapter: those on its pages, those pinned to the workspace, and any whose
  // page is in no chapter at all (the single canvas showed those too, so they stay reachable).
  panels(pageIds) {
    const known = new Set(this.db.prepare('SELECT id FROM page').all().map((row) => row.id));
    return this.placementRows()
      .filter((row) => row.page_id === null || pageIds.has(row.page_id) || !known.has(row.page_id));
  }
  placementRows() { return this.db.prepare(`SELECT * FROM ${this.widgetRows} ORDER BY position, id`).all(); }
  allPanels() { return this.placementRows().map(panelOf); }
  // The view callers know as the canvas: the chapter showing, with its pages and panels.
  view() {
    const book = this.book();
    const chapter = this.chapter(book.chapterId);
    const pages = this.pages(chapter.id);
    const panels = this.panels(new Set(pages.map((page) => page.id))).map(panelOf);
    return { book, chapter, pages, panels };
  }
  bump(revision) {
    this.db.prepare('UPDATE book SET revision = ?, modified = ?').run(revision, now());
  }
  // Replace the chapter's pages and the panels shown with it by the given ones.
  writeChapter(chapterId, pages, pageId, panels, blockId = null) {
    const before = this.pages(chapterId).map((page) => page.id);
    const keep = new Set(pages.map((page) => page.id));
    for (const page of pages) {
      const owner = this.pageChapter(page.id);
      if (owner && owner !== chapterId) throw Error('Page ' + page.id + ' belongs to another chapter. Use page.move to move a page.');
    }
    const remove = this.db.prepare('DELETE FROM page WHERE id = ?');
    for (const id of before) if (!keep.has(id)) remove.run(id);
    const upsert = this.db.prepare(`INSERT INTO page (id, chapter_id, position, blocks) VALUES (?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET position = excluded.position, blocks = excluded.blocks WHERE position <> excluded.position OR blocks <> excluded.blocks`);
    pages.forEach((page, position) => upsert.run(page.id, chapterId, position, JSON.stringify(page.blocks)));
    this.db.prepare('UPDATE chapter SET page_id = ?, block_id = ? WHERE id = ?').run(pageId, blockId, chapterId);
    const shown = new Set(this.panels(new Set(before)).map((row) => row.id));
    this.writePanels(panels, shown);
  }
  // Panels: those shown before and not given are removed; the given ones are written. A panel that
  // was shown with another chapter and is given here moves here.
  writePanels(panels, shown) {
    const given = new Set(panels.map((panel) => panel.id));
    const remove = this.db.prepare('DELETE FROM widget WHERE id = ?');
    for (const id of shown) if (!given.has(id)) remove.run(id);
    const upsert = this.db.prepare(`INSERT INTO widget (id, kind, page_id, position, placement, definition, settings, extra)
      VALUES (:id, :kind, :page_id, :position, :placement, :definition, :settings, :extra)
      ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, page_id = excluded.page_id, position = excluded.position,
        placement = excluded.placement, definition = excluded.definition, settings = excluded.settings, extra = excluded.extra`);
    panels.forEach((panel, position) => upsert.run(resources.storeDefinition(this.db, panelRow(panel, position))));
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
    const page = emptyPage();
    const count = this.chapters().length;
    const at = Math.max(0, Math.min(position ?? count, count));
    this.db.prepare('UPDATE chapter SET position = position + 1 WHERE position >= ?').run(at);
    this.db.prepare('INSERT INTO chapter (id, position, title, page_id) VALUES (?,?,?,?)').run(id, at, title, page.id);
    this.db.prepare('INSERT INTO page (id, chapter_id, position, blocks) VALUES (?,?,?,?)').run(page.id, id, 0, JSON.stringify(page.blocks));
    return { id, pageId: page.id };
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
  // Delete a chapter with its pages and every widget placed on them; the book shows the chapter
  // that takes its place when it was the one showing. Returns the widgets that went.
  deleteChapter(id) {
    const list = this.chapters();
    const index = list.findIndex((chapter) => chapter.id === id);
    if (list.length < 2) throw Error('The book has only this chapter; a book keeps at least one. Add another chapter first.');
    const pageIds = new Set(this.pages(id).map((page) => page.id));
    const removed = this.placementRows()
      .filter((row) => pageIds.has(row.page_id)).map(panelOf);
    const drop = this.db.prepare('DELETE FROM widget WHERE id = ?');
    for (const panel of removed) drop.run(panel.id);
    this.db.prepare('DELETE FROM page WHERE chapter_id = ?').run(id);
    this.db.prepare('DELETE FROM content_alias WHERE chapter_id = ?').run(id);
    this.db.prepare('DELETE FROM block WHERE chapter_id = ?').run(id);
    this.db.prepare('DELETE FROM chapter WHERE id = ?').run(id);
    const rest = list.filter((chapter) => chapter.id !== id);
    const place = this.db.prepare('UPDATE chapter SET position = ? WHERE id = ?');
    rest.forEach((chapter, position) => place.run(position, chapter.id));
    if (this.book().chapterId === id) this.showChapter(rest[Math.min(index, rest.length - 1)].id);
    return { pages: pageIds.size, panels: removed };
  }
  showChapter(id) { this.db.prepare('UPDATE book SET chapter_id = ?').run(id); }
  setTitle(title) { this.db.prepare('UPDATE book SET title = ?').run(title); }
  // Move a page (with the panels on it) into a chapter, at a 1-based position or the end. The
  // chapter it leaves keeps a page to show: a blank one if it had no other.
  movePage(pageId, chapterId, position) {
    const from = this.pageChapter(pageId);
    if (!from) throw Error('Unknown page ' + pageId + '. Use page.list or canvas.search for page ids.');
    const target = this.chapter(chapterId);
    const left = this.pages(from).filter((page) => page.id !== pageId);
    const into = this.pages(target.id).filter((page) => page.id !== pageId);
    const at = Math.max(0, Math.min((position ?? into.length + 1) - 1, into.length));
    into.splice(at, 0, { id: pageId });
    const place = this.db.prepare('UPDATE page SET chapter_id = ?, position = ? WHERE id = ?');
    into.forEach((page, index) => place.run(target.id, index, page.id));
    if (from !== target.id) {
      if (!left.length) {
        const blank = emptyPage();
        this.db.prepare('INSERT INTO page (id, chapter_id, position, blocks) VALUES (?,?,?,?)').run(blank.id, from, 0, JSON.stringify(blank.blocks));
        left.push(blank);
      }
      left.forEach((page, index) => place.run(from, index, page.id));
      const source = this.chapter(from);
      if (source.pageId === pageId) this.db.prepare('UPDATE chapter SET page_id = ? WHERE id = ?').run(left[Math.min(at, left.length - 1)].id, from);
    }
    return { pageId, chapterId: target.id, number: at + 1 };
  }
  // Every chapter with its pages, for search and export.
  whole() {
    const panels = this.allPanels();
    return this.chapters().map((chapter) => {
      const pages = this.pages(chapter.id);
      const ids = new Set(pages.map((page) => page.id));
      return { ...chapter, pages, panels: panels.filter((panel) => panel.placement?.kind === 'page' && ids.has(panel.placement.pageId)) };
    });
  }
  // Where a page, block or panel is: its chapter and page.
  locate(id) {
    for (const chapter of this.chapters()) {
      for (const page of this.pages(chapter.id))
        if (page.id === id || page.blocks.some((block) => block.id === id)) return { chapterId: chapter.id, pageId: page.id };
    }
    const hasAliases = this.db.prepare("SELECT 1 FROM main.sqlite_master WHERE name='content_alias'").get();
    const alias = hasAliases && this.db.prepare('SELECT * FROM content_alias WHERE id=?').get(id);
    if (alias) {
      const hit = require('../canvas/layout/chapter-flow.mjs').locateOffset(this.pages(alias.chapter_id), alias.block_id, alias.text_offset);
      if (hit) return { chapterId: alias.chapter_id, pageId: hit.page.id, fragmentId: hit.block.id };
    }
    const panel = this.db.prepare('SELECT page_id FROM widget WHERE id = ?').get(id);
    if (panel?.page_id) {
      const chapterId = this.pageChapter(panel.page_id);
      if (chapterId) return { chapterId, pageId: panel.page_id };
    }
    return null;
  }
}

module.exports = { BookStore, panelOf };
