// SQLite owns the chapter: one row per block, in order. Nothing else about a chapter's text is
// stored: a page is what the window shows at once, worked out there (window-pages.cjs), and a
// panel in the text is anchored to a block (placement.blockId).
const { decodeAddress } = require('../layout/chapter-flow.mjs');

const schema = `
  CREATE TABLE IF NOT EXISTS block (
    chapter_id TEXT NOT NULL REFERENCES chapter(id), position INTEGER NOT NULL,
    id TEXT NOT NULL, body TEXT NOT NULL, kind TEXT GENERATED ALWAYS AS (json_extract(body,'$.kind')) VIRTUAL,
    created_at INTEGER, edited_at INTEGER,
    PRIMARY KEY(chapter_id, id), UNIQUE(chapter_id, position)
  );
`;
// When a block was made and when its content last changed, in milliseconds: columns beside the
// body, so that a block's content is the same whenever it was written. A block from before the
// times were kept has none. Moving a block is not an edit of it.
function withTimes(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(block)').all().map((column) => column.name));
  if (!columns.size) return;
  for (const name of ['created_at', 'edited_at']) if (!columns.has(name)) db.exec('ALTER TABLE block ADD COLUMN ' + name + ' INTEGER');
}
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : undefined);
// By block id: { createdAt, lastEditedAt } as ISO times, for the blocks that have them.
function blockTimes(db, chapterId) {
  const times = {};
  for (const row of db.prepare('SELECT id, created_at AS made, edited_at AS edited FROM block WHERE chapter_id=?').all(chapterId)) {
    if (row.made == null && row.edited == null) continue;
    times[row.id] = { ...(row.made == null ? {} : { createdAt: iso(row.made) }), ...(row.edited == null ? {} : { lastEditedAt: iso(row.edited) }) };
  }
  return times;
}

// Nor where a block stands: the layout puts it at the first place it fits in the window it is
// drawn in. Older books said which column a block started (`column`) and at what height (`top`);
// those are read past and never written.
const placeless = ({ column: _column, top: _top, ...block }) => block;
const readBlocks = (db, chapterId) => db.prepare('SELECT body FROM block WHERE chapter_id=? ORDER BY position')
  .all(chapterId).map((row) => placeless(JSON.parse(row.body)));

// The chapter's blocks become these, in this order. Only rows that changed are written: a row
// whose place changes is first moved out of the way (a negative position), as positions are unique.
function writeBlocks(db, chapterId, blocks, now = Date.now()) {
  const next = new Map(blocks.map((block, position) => [block.id, { position, body: JSON.stringify(placeless(block)) }]));
  if (next.size !== blocks.length) throw Error('Duplicate block id in chapter');
  const before = new Map(db.prepare('SELECT id,position,body FROM block WHERE chapter_id=?').all(chapterId).map((row) => [row.id, row]));
  const remove = db.prepare('DELETE FROM block WHERE chapter_id=? AND id=?');
  const release = db.prepare('UPDATE block SET position=-position-1 WHERE chapter_id=? AND id=?');
  for (const [id, row] of before) {
    const target = next.get(id);
    if (!target) remove.run(chapterId, id);
    else if (target.position !== row.position) release.run(chapterId, id);
  }
  const put = db.prepare(`INSERT INTO block(chapter_id,position,id,body,created_at,edited_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(chapter_id,id) DO UPDATE SET position=excluded.position,
      edited_at=CASE WHEN block.body IS excluded.body THEN block.edited_at ELSE excluded.edited_at END, body=excluded.body`);
  for (const [id, row] of next) {
    const old = before.get(id);
    if (!old || old.body !== row.body || old.position !== row.position) put.run(chapterId, row.position, id, row.body, now, now);
  }
}

// Format 6: pages go. The book kept them as marks in the text (block.anchor: the page a block
// began, and a row with no body for a page with nothing on it), which every save wrote back from
// the pages the window had, so a page break was anything that had ever been a page. Now:
// - the marks and the empty rows go, and so do the rows that only repeated where a widget was;
// - a widget on a page keeps its chapter (widget.chapter_id) and is anchored to a block: the one
//   it was anchored to, or else the first block of the page it was on;
// - the reader's place is a block (chapter.block_id) and nothing else;
// - the old addresses of text in pages (content_alias, flow:… page ids) go with the pages.
function toBlocks(db) {
  const columns = (table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
  if (!columns('block').has('anchor')) return;
  const rows = db.prepare('SELECT chapter_id, id, anchor, body, kind FROM block ORDER BY chapter_id, position').all();
  // Each old page: its chapter and the first block of text on it (null: none).
  const pages = new Map();
  const homes = new Map();
  let waiting = [];
  let chapter = null;
  let last = null;
  for (const row of rows) {
    if (row.chapter_id !== chapter) { waiting = []; chapter = row.chapter_id; last = null; }
    // A page with no text after it (the empty last page, made with New page) is at the block before it.
    if (row.anchor) { const page = { chapter, first: null, before: last }; pages.set(row.anchor, page); waiting.push(page); }
    if (row.body === null || row.kind === 'panelRef') continue;
    homes.set(row.id, chapter);
    last = row.id;
    for (const page of waiting) page.first = row.id;
    waiting = [];
  }
  for (const page of pages.values()) page.first ??= page.before;
  // The old addresses of text that had moved between pages (content_alias): the block each meant.
  const aliases = new Map();
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='content_alias'").get())
    for (const row of db.prepare('SELECT id, chapter_id, block_id FROM content_alias').all()) if (homes.get(row.block_id) === row.chapter_id) aliases.set(row.id, row.block_id);
  const real = (id) => (id && homes.has(id) ? id : aliases.get(id) ?? (decodeAddress(id ?? '')?.id && homes.has(decodeAddress(id).id) ? decodeAddress(id).id : null));
  const pageOf = (handle) => {
    if (!handle) return null;
    if (pages.has(handle)) return pages.get(handle);
    const point = decodeAddress(handle);
    return point && homes.has(point.id) ? { chapter: homes.get(point.id), first: point.id } : null;
  };
  const widgetColumns = columns('widget');
  db.exec('DROP VIEW IF EXISTS placed_widget; DROP INDEX IF EXISTS widget_by_page;');
  if (!widgetColumns.has('chapter_id')) db.exec('ALTER TABLE widget ADD COLUMN chapter_id TEXT');
  const place = db.prepare('UPDATE widget SET chapter_id=?, placement=? WHERE id=?');
  const anchors = widgetColumns.has('anchor_block') ? 'anchor_chapter, anchor_block' : 'NULL AS anchor_chapter, NULL AS anchor_block';
  for (const widget of db.prepare(`SELECT id, page_id, placement, ${anchors} FROM widget`).all()) {
    const placement = JSON.parse(widget.placement);
    if (placement?.kind !== 'page') continue;
    const page = pageOf(widget.page_id ?? placement.pageId) ?? pageOf(placement.originPageId);
    const named = real(placement.blockId) ?? real(placement.passage?.id) ?? real(widget.anchor_block);
    const chapterId = page?.chapter ?? (named ? homes.get(named) : widget.anchor_chapter) ?? null;
    const own = (id) => { const at = real(id); return at && homes.get(at) === chapterId ? at : null; };
    const blockId = own(placement.blockId) ?? own(placement.passage?.id) ?? own(widget.anchor_block) ?? page?.first ?? null;
    delete placement.pageId; delete placement.originPageId; delete placement.passage;
    if (blockId) placement.blockId = blockId; else delete placement.blockId;
    place.run(chapterId, JSON.stringify(placement), widget.id);
  }
  for (const name of ['page_id', 'anchor_chapter', 'anchor_block', 'anchor_offset']) if (widgetColumns.has(name)) db.exec('ALTER TABLE widget DROP COLUMN ' + name);
  db.exec(require('../../widgets/resources.cjs').schema);
  // The reader's place: the block it was at, in its own chapter.
  const chapterColumns = columns('chapter');
  if (!chapterColumns.has('block_id')) db.exec('ALTER TABLE chapter ADD COLUMN block_id TEXT');
  const reading = chapterColumns.has('reading_block') ? 'coalesce(block_id, reading_block)' : 'block_id';
  for (const row of db.prepare(`SELECT id, ${reading} AS at FROM chapter`).all())
    db.prepare('UPDATE chapter SET block_id=? WHERE id=?').run(homes.get(real(row.at)) === row.id ? real(row.at) : null, row.id);
  for (const name of ['page_id', 'reading_block', 'reading_offset']) if (chapterColumns.has(name)) db.exec('ALTER TABLE chapter DROP COLUMN ' + name);
  // The text: the marks and what only stood for a page or a widget go; positions stay in order.
  db.exec(`DELETE FROM block WHERE body IS NULL OR kind='panelRef';
    DROP INDEX IF EXISTS block_anchor;
    CREATE TABLE block_rows AS SELECT chapter_id, row_number() OVER (PARTITION BY chapter_id ORDER BY position) - 1 AS position, id, body FROM block;
    DROP TABLE block;
    ${schema}
    INSERT INTO block(chapter_id, position, id, body) SELECT chapter_id, position, id, body FROM block_rows;
    DROP TABLE block_rows;
    DROP TABLE IF EXISTS content_alias;`);
  // A chapter keeps a line to write on.
  const blank = db.prepare('INSERT INTO block(chapter_id, position, id, body) VALUES (?, 0, ?, ?)');
  for (const { id } of db.prepare('SELECT id FROM chapter WHERE NOT EXISTS (SELECT 1 FROM block WHERE block.chapter_id = chapter.id)').all()) {
    const block = { id: require('node:crypto').randomUUID(), kind: 'paragraph', align: 'left', runs: [{ text: '', marks: [] }] };
    blank.run(id, block.id, JSON.stringify(block));
  }
}

// ---------- format 4, kept for the books it migrates ----------
// The ordered rows as format 4 made them, with the page marks (anchor) that format 6 removes.
const { address, sections } = require('../layout/chapter-flow.mjs');
const legacySchema = `
  CREATE TABLE IF NOT EXISTS block (
    chapter_id TEXT NOT NULL REFERENCES chapter(id), position INTEGER NOT NULL,
    id TEXT NOT NULL, anchor TEXT, body TEXT, kind TEXT GENERATED ALWAYS AS (json_extract(body,'$.kind')) VIRTUAL, PRIMARY KEY(chapter_id, id),
    UNIQUE(chapter_id, position)
  );
  CREATE TABLE IF NOT EXISTS content_alias (id TEXT NOT NULL, chapter_id TEXT NOT NULL, block_id TEXT NOT NULL,
    text_offset INTEGER NOT NULL, PRIMARY KEY(chapter_id,id));
  CREATE UNIQUE INDEX IF NOT EXISTS block_anchor ON block(anchor) WHERE anchor IS NOT NULL;
`;

function persist(db, chapterId, pages) {
  const rows = [];
  for (const group of sections(pages)) {
    if (!group.blocks.length) rows.push({ id: group.id, anchor: group.id, body: null });
    group.blocks.forEach((block, index) => {
      const body = { ...block };
      if (body.logicalId === body.id) delete body.logicalId;
      rows.push({ id: body.id, anchor: index === 0 ? group.id : null, body });
    });
  }
  const widgets = db.prepare('SELECT id,page_id,placement FROM widget WHERE page_id IS NOT NULL').all();
  // Place references alongside their neighbouring text block in reading order.
  for (const widget of widgets) {
    const page = pages.find(p => p.id === widget.page_id);
    if (!page) continue;
    const placement = JSON.parse(widget.placement);
    const column = placement.column ?? 1;
    const neighbor = page.blocks.find(b => (b.flowColumn ?? b.column ?? 1) >= column) ?? page.blocks.at(-1);
    const anchorBlock = placement.passage?.id ?? neighbor?.logicalId ?? neighbor?.id;
    const index = rows.findIndex(row => row.id === anchorBlock);
    const body = { kind: 'panelRef', widgetId: widget.id, anchorBlock };
    rows.splice(index < 0 ? rows.length : index + 1, 0, { id: widget.id, anchor: null, body });
  }
  const before = new Map(db.prepare('SELECT id,position,anchor,body FROM block WHERE chapter_id=?')
    .all(chapterId).map(row => [row.id, row]));
  const next = new Map(rows.map((row,position) => [row.id, { ...row, position, body: row.body && JSON.stringify(row.body) }]));
  if (next.size !== rows.length) throw Error('Duplicate logical block in chapter');
  const remove = db.prepare('DELETE FROM block WHERE chapter_id=? AND id=?');
  const release = db.prepare('UPDATE block SET position=-position-1, anchor=NULL WHERE chapter_id=? AND id=?');
  for (const [id,row] of before) {
    const target = next.get(id);
    if (!target) remove.run(chapterId,id);
    else if (target.position !== row.position || target.anchor !== row.anchor) release.run(chapterId,id);
  }
  const put = db.prepare(`INSERT INTO block(chapter_id,position,id,anchor,body) VALUES(?,?,?,?,?)
    ON CONFLICT(chapter_id,id) DO UPDATE SET position=excluded.position,anchor=excluded.anchor,body=excluded.body`);
  for (const [id,row] of next) {
    const old = before.get(id);
    if (!old || old.body !== row.body || old.position !== row.position || old.anchor !== row.anchor)
      put.run(chapterId,row.position,id,row.anchor,row.body);
  }
}

function rememberPositions(db, chapterId, pages) {
  const starts = new Map();
  const offsets = new Map();
  for (const page of pages) {
    for (const block of page.blocks) {
      const id = block.logicalId ?? block.id;
      const at = offsets.get(id) ?? 0;
      if (!starts.has(page.id)) starts.set(page.id, [id, at]);
      offsets.set(id, at + block.runs.reduce((n,r) => n+r.text.length,0));
    }
  }
  const chapter = db.prepare('SELECT page_id FROM chapter WHERE id=?').get(chapterId);
  if (!chapter) return;
  const here = starts.get(chapter.page_id) ?? [null, 0];
  db.prepare('UPDATE chapter SET reading_block=?, reading_offset=? WHERE id=?').run(...here,chapterId);
  const place = db.prepare('UPDATE widget SET anchor_chapter=?, anchor_block=?, anchor_offset=? WHERE id=?');
  for (const widget of db.prepare('SELECT id,page_id,placement FROM widget').all()) {
    const placement = JSON.parse(widget.placement);
    const start = starts.get(widget.page_id ?? placement.originPageId);
    if (start) {
      const at = placement.passage;
      place.run(chapterId, at?.id ?? start[0], at?.offset ?? start[1], widget.id);
    }
  }
}

function migrate(db) {
  db.exec(`ALTER TABLE chapter ADD COLUMN reading_block TEXT;
    ALTER TABLE chapter ADD COLUMN reading_offset INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE widget ADD COLUMN anchor_chapter TEXT;
    ALTER TABLE widget ADD COLUMN anchor_block TEXT;
    ALTER TABLE widget ADD COLUMN anchor_offset INTEGER NOT NULL DEFAULT 0;`);
  db.exec(legacySchema);
  const chapters = db.prepare('SELECT DISTINCT chapter_id FROM main.page').all();
  const read = db.prepare('SELECT id, blocks FROM main.page WHERE chapter_id=? ORDER BY position');
  for (const { chapter_id } of chapters) {
    const pages = read.all(chapter_id).map(p => ({ id: p.id, blocks: JSON.parse(p.blocks) }));
    const offsets = new Map();
    const alias = db.prepare('INSERT INTO content_alias(id,chapter_id,block_id,text_offset) VALUES (?,?,?,?)');
    let previous;
    for (const page of pages) {
      const first = page.blocks[0];
      if (first?.logicalId && previous && (previous.logicalId ?? previous.id) === first.logicalId) {
        const offset = offsets.get(first.logicalId);
        const id = address(first.logicalId, offset);
        alias.run(page.id,chapter_id,first.logicalId,offset);
        db.prepare('UPDATE chapter SET page_id=? WHERE id=? AND page_id=?').run(id,chapter_id,page.id);
        db.prepare("UPDATE widget SET page_id=?,placement=json_set(placement,'$.pageId',?) WHERE page_id=?").run(id,id,page.id);
        db.prepare("UPDATE widget SET placement=json_set(placement,'$.originPageId',?) WHERE json_extract(placement,'$.originPageId')=?").run(id,page.id);
        page.id = id;
      }
      for (const block of page.blocks) {
        const root = block.logicalId ?? block.id;
        const start = offsets.get(root) ?? 0;
        if (block.logicalId && block.logicalId !== block.id) alias.run(block.id,chapter_id,root,start);
        offsets.set(root,start + block.runs.reduce((n,r) => n+r.text.length,0));
        previous = block;
      }
    }
    persist(db, chapter_id, pages);
    rememberPositions(db, chapter_id, pages);
  }
  db.exec('DROP TABLE main.page');
}

module.exports = { schema, legacySchema, readBlocks, writeBlocks, blockTimes, withTimes, toBlocks, migrate };
