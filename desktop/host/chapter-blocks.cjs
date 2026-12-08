// SQLite owns the ordered chapter content. The page-shaped editing surface is a
// connection-local projection shared by the canvas, search, imports and agent tools.
const { address, decodeAddress, sections } = require('../renderer/chapter-flow.mjs');

const schema = `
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
  db.exec(schema);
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

// A selected passage or a widget can address text that will land on another page
// after reopening. Seed only those named offsets until the renderer measures again.
function restoreAnchors(group, references) {
  const pages = [{ id: group.id, blocks: [] }];
  for (const block of group.blocks) {
    const id = block.logicalId ?? block.id;
    const total = block.runs.reduce((n,r) => n+r.text.length, 0);
    const cuts = references.filter(r => r.chapter === group.chapter && r.handle !== group.id && r.point.id === id && r.point.offset <= total)
      .sort((a,b) => a.point.offset - b.point.offset);
    if (!cuts.length) { pages.at(-1).blocks.push(block); continue; }
    let start = 0;
    function slice(end) {
      let at = 0;
      const runs = [];
      for (const run of block.runs) {
        const text = run.text.slice(Math.max(0,start-at), Math.max(0,end-at));
        if (text) runs.push({ ...run, text });
        at += run.text.length;
      }
      return { ...block, logicalId: id, id: start ? 'fragment:' + encodeURIComponent(id) + ':' + start : block.id, runs };
    }
    for (const ref of cuts) {
      if (ref.point.offset > start) pages.at(-1).blocks.push(slice(ref.point.offset));
      pages.push({ id: ref.handle, blocks: [] });
      start = ref.point.offset;
    }
    pages.at(-1).blocks.push(slice(total));
  }
  return pages;
}

function openProjection(db) {
  if (db.prepare("SELECT 1 FROM sqlite_temp_master WHERE name='page'").get()) return;
  db.exec(`CREATE TEMP TABLE page(id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL, position INTEGER NOT NULL, blocks TEXT NOT NULL);
    CREATE INDEX temp.page_by_chapter ON page(chapter_id,position);
    CREATE TEMP TABLE changed_flow(chapter_id TEXT PRIMARY KEY);`);
  const put = db.prepare('INSERT INTO temp.page VALUES(?,?,?,?)');
  const references = db.prepare(`SELECT page_id AS handle, reading_block AS id, reading_offset AS offset, id AS chapter FROM chapter
    UNION ALL SELECT coalesce(page_id,json_extract(placement,'$.originPageId')),anchor_block,anchor_offset,anchor_chapter FROM widget`).all();
  const named = new Map();
  for (const {handle,id,offset,chapter} of references) {
    const fallback = decodeAddress(handle);
    if (fallback && !named.has(handle)) named.set(handle, { handle, chapter, point: id ? { id, offset } : fallback });
  }
  let group;
  let position = 0;
  function flush() {
    if (!group) return;
    for (const page of restoreAnchors(group, [...named.values()]))
      put.run(page.id, group.chapter, position++, JSON.stringify(page.blocks));
  }
  for (const row of db.prepare('SELECT * FROM block ORDER BY chapter_id, position').iterate()) {
    if (row.anchor) {
      flush();
      if (group?.chapter !== row.chapter_id) position = 0;
      group = { id: row.anchor, chapter: row.chapter_id, blocks: [] };
    }
    if (row.body) {
      const block = JSON.parse(row.body);
      if (block.kind !== 'panelRef') group.blocks.push(block);
    }
  }
  flush();
  db.exec(`CREATE TEMP TRIGGER page_insert AFTER INSERT ON page BEGIN
      INSERT INTO changed_flow SELECT new.chapter_id WHERE NOT EXISTS (SELECT 1 FROM changed_flow WHERE chapter_id=new.chapter_id); END;
    CREATE TEMP TRIGGER page_update AFTER UPDATE ON page BEGIN
      INSERT INTO changed_flow SELECT old.chapter_id WHERE NOT EXISTS (SELECT 1 FROM changed_flow WHERE chapter_id=old.chapter_id);
      INSERT INTO changed_flow SELECT new.chapter_id WHERE NOT EXISTS (SELECT 1 FROM changed_flow WHERE chapter_id=new.chapter_id); END;
    CREATE TEMP TRIGGER chapter_reading AFTER UPDATE OF page_id ON main.chapter
      WHEN old.page_id<>new.page_id BEGIN
      INSERT INTO changed_flow SELECT new.id WHERE NOT EXISTS (SELECT 1 FROM changed_flow WHERE chapter_id=new.id); END;
    CREATE TEMP TRIGGER panel_insert AFTER INSERT ON main.widget BEGIN
      INSERT INTO changed_flow SELECT chapter_id FROM page WHERE id=new.page_id ON CONFLICT DO NOTHING; END;
    CREATE TEMP TRIGGER panel_update AFTER UPDATE OF page_id,placement ON main.widget
      WHEN new.placement<>old.placement BEGIN
      INSERT INTO changed_flow SELECT chapter_id FROM page WHERE id IN (old.page_id,new.page_id) ON CONFLICT DO NOTHING; END;
    CREATE TEMP TRIGGER panel_delete AFTER DELETE ON main.widget BEGIN
      INSERT INTO changed_flow SELECT chapter_id FROM page WHERE id=old.page_id ON CONFLICT DO NOTHING; END;
    CREATE TEMP TRIGGER page_delete AFTER DELETE ON page BEGIN
      INSERT INTO changed_flow SELECT old.chapter_id WHERE NOT EXISTS (SELECT 1 FROM changed_flow WHERE chapter_id=old.chapter_id); END;`);
}

function flushProjection(db) {
  const read = db.prepare('SELECT id,blocks FROM page WHERE chapter_id=? ORDER BY position');
  // An authored anchor may move between chapters in the same transaction.
  const dirty = db.prepare('SELECT chapter_id FROM changed_flow').all();
  db.exec(`UPDATE block SET anchor=NULL WHERE chapter_id IN (SELECT chapter_id FROM changed_flow)
    AND EXISTS (SELECT 1 FROM page WHERE page.id=block.anchor AND page.chapter_id<>block.chapter_id)`);
  for (const { chapter_id } of dirty) {
    const pages = read.all(chapter_id).map(p => ({ id: p.id, blocks: JSON.parse(p.blocks) }));
    persist(db, chapter_id, pages);
    rememberPositions(db, chapter_id, pages);
  }
  db.exec('DELETE FROM changed_flow');
}

module.exports = { schema, migrate, openProjection, flushProjection };
