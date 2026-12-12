// Format 9: a page is a canvas of blocks (canvas/blocks/nodes.mjs). Until now a chapter was its
// blocks in one order, in runs that were canvases; the text of a canvas flowed through its columns
// and on to the next screen, a block with a place of its own stood free over it, and a widget was
// anchored into the text. Now:
// - each canvas is a page row (book_page), and a page that runs past one screen is as many pages
//   as its text needs;
// - every block is in a node, a box with a place on its page (the node table): the text that
//   flowed is laid down the page in text blocks, one under another, and goes on to a new page
//   when the page is full; a paragraph taller than a page is split at a line end;
// - a block that stood free keeps its place where it is clear of the others;
// - a widget on a page is a node of its own, where it stood in the text;
// - columns, frames, text ids, spans, regions and cells go; the reader is at a page.
// Heights are estimated here, from the text and the book's type; the window measures and keeps
// them the first time it shows a page.
const { randomUUID } = require('node:crypto');

let nodes;   // canvas/blocks/nodes.mjs, loaded when a book is migrated
const load = () => (nodes ??= require('../canvas/blocks/nodes.mjs'));

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS book_page (id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapter(id),
    position INTEGER NOT NULL, settings TEXT);
  CREATE INDEX IF NOT EXISTS book_page_by_chapter ON book_page(chapter_id, position);
  CREATE TABLE IF NOT EXISTS node (id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapter(id),
    page TEXT NOT NULL, position INTEGER NOT NULL, body TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS node_by_chapter ON node(chapter_id, position);
`;
// What a block no longer keeps: where it stood, and what set it in columns.
const GONE = ['canvas', 'text', 'columns', 'span', 'region', 'cell', 'place', 'at', 'turn', 'flip', 'column', 'top', 'logicalId'];
const PLACEMENT_GONE = ['blockId', 'flow', 'rank', 'place', 'at', 'cell', 'region', 'column', 'columnStart', 'columnSpan', 'top', 'starts', 'turn', 'flip', 'height'];

// The canvas each block was in, as format 7 read it: a block with none is in the canvas of
// the block before it, and an id met again after another canvas is the canvas it stands in.
function canvasIds(blocks) {
  const out = [];
  const closed = new Set();
  let current = '';
  for (const block of blocks) {
    const asked = typeof block?.canvas === 'string' ? block.canvas : null;
    if (asked !== null && asked !== current && !closed.has(asked)) { closed.add(current); current = asked; }
    out.push(current);
  }
  return out;
}

// A paragraph's runs cut at a text offset: [before, after], each keeping its marks.
function cutRuns(runs, offset) {
  const before = [], after = [];
  let seen = 0;
  for (const run of runs) {
    const end = seen + run.text.length;
    if (end <= offset) before.push(run);
    else if (seen >= offset) after.push(run);
    else { before.push({ ...run, text: run.text.slice(0, offset - seen) }); after.push({ ...run, text: run.text.slice(offset - seen) }); }
    seen = end;
  }
  return [before.length ? before : [{ text: '', marks: [] }], after.length ? after : [{ text: '', marks: [] }]];
}

// One chapter laid out as pages of nodes. blocks: as stored (in order); panels: those on its pages.
// Returns { pages: [id], nodes: [{ id, type, page, x, y, width, height, ... }], blocks (each with
// its node), panels: ids placed, viewPage }.
function layChapter(blocks, panels, { type, readerBlock } = {}) {
  const N = load();
  const pages = [];
  const out = [];
  const kept = [];
  const cutFrom = new Map();   // the id of a cut paragraph's rest -> the block it was cut from
  let page = null;
  const nodesOnPage = () => out.filter((node) => node.page === page);
  const newPage = () => { page = 'p-' + randomUUID().replace(/-/g, '').slice(0, 16); pages.push(page); };
  const strip = (block) => { const copy = { ...block }; for (const key of GONE) delete copy[key]; return copy; };
  const textWidth = 0.86, textX = -0.43;

  // Put a node somewhere on the page being laid (asked: its own place, if it had one; near: the
  // node before it in the text), going on to a new page when there is no room. Returns the node.
  const put = (node, { asked = null, near = null } = {}) => {
    for (let tries = 0; tries < 2; tries++) {
      const here = nodesOnPage();
      if (asked) {
        const x = Math.max(-0.5, Math.min(0.5 - node.width, asked.x)), y = Math.max(-0.5, Math.min(0.5 - node.height, asked.y));
        const box = { x0: x, y0: y, x1: x + node.width, y1: y + node.height };
        if (N.onPage(box) && !N.clashes(here, box).length) return Object.assign(node, { page, x: N.round(x), y: N.round(y) });
      }
      const spot = N.freeSpot(here, node, { near: near?.page === page ? near : null });
      if (spot) return Object.assign(node, { page, ...spot });
      if (tries === 0) newPage();
    }
    // Taller than an empty page (only a widget or a picture can be, here): it is made to fit one.
    node.height = Math.min(node.height, 1 - 2 * N.GAP);
    return Object.assign(node, { page, ...(N.freeSpot([], node) ?? { x: -0.5, y: -0.5 }) });
  };

  // A run of text blocks that flowed: as many text nodes as the pages it needs.
  let last = null;
  const layText = (run) => {
    let queue = run.map(strip);
    while (queue.length) {
      const id = N.newNodeId();
      const node = { id, type: 'text', page: null, x: textX, y: 0, width: textWidth, height: 0 };
      // How much fits on what is left of this page, under the node before.
      const here = nodesOnPage();
      const top = last?.page === page ? last.y + last.height + N.GAP : -0.5 + N.GAP;
      const room = page ? N.roomBelow(here, { id: '', x: textX, y: top, width: textWidth, height: 0 }) - N.GAP : 0;
      const taken = [];
      let rest = null;
      for (const block of queue) {
        const height = N.estimateHeight(type, [...taken, block], textWidth);
        if (height <= room) { taken.push(block); continue; }
        // A paragraph too tall for a whole page is cut at the line where the page is full.
        const alone = N.estimateHeight(type, [block], textWidth);
        if (!taken.length && alone > 1 - 2 * N.GAP && Array.isArray(block.runs) && room > 0.1) {
          const length = block.runs.reduce((sum, item) => sum + item.text.length, 0);
          let cut = Math.floor(length * Math.max(0.05, Math.min(0.95, room / alone * 0.95)));
          const text = block.runs.map((item) => item.text).join('');
          const space = text.lastIndexOf(' ', cut);
          if (space > cut * 0.6) cut = space + 1;
          const [first, after] = cutRuns(block.runs, cut);
          taken.push({ ...block, runs: first });
          rest = { ...block, id: randomUUID(), runs: after };
          cutFrom.set(rest.id, cutFrom.get(block.id) ?? block.id);
        }
        break;
      }
      if (!taken.length) { newPage(); last = null; continue; }
      queue = rest ? [rest, ...queue.slice(1)] : queue.slice(taken.length);
      node.height = N.estimateHeight(type, taken, textWidth);
      if (!page) newPage();
      put(node, { asked: last?.page === page ? null : { x: textX, y: -0.5 + N.GAP }, near: last });
      for (const block of taken) kept.push({ ...block, node: node.id });
      out.push(node);
      last = node;
    }
  };
  // A block of its own (a picture, a table, a formula) or a widget, in the order of the text.
  const layOne = (block, panel = null) => {
    if (!page) newPage();
    const nodeType = panel ? 'widget' : N.typeFor(block.kind);
    const width = panel ? 0.5 : block.kind === 'image' ? 0.5 : textWidth;
    const node = { id: panel ? panel.id : N.newNodeId(), type: nodeType, page: null, x: textX, y: 0, width, height: Math.min(1 - 2 * N.GAP, N.estimateHeight(type, block ? [block] : [], width, nodeType)) };
    put(node, { near: last });
    if (block) kept.push({ ...strip(block), node: node.id });
    out.push(node);
    last = node;
  };
  // A block or a widget that stood free: its place, as the page's centre is (0, 0).
  const askedOf = (holder) => (holder?.place && Number.isFinite(holder.place.x) && Number.isFinite(holder.place.w)
    ? { x: holder.place.x - 0.5, y: Number.isFinite(holder.at) ? holder.at - 0.5 : -0.5 + N.GAP, width: Math.max(N.LEAST_WIDTH, Math.min(1, holder.place.w)), turn: holder.turn, flip: holder.flip } : null);

  const canvases = canvasIds(blocks);
  const runs = [];
  canvases.forEach((id, index) => { if (!runs.length || runs.at(-1).id !== id) runs.push({ id, from: index, to: index + 1 }); else runs.at(-1).to = index + 1; });
  const anchored = new Map();
  const unanchored = [];
  const known = new Set(blocks.map((block) => block.id));
  for (const panel of panels) {
    const at = panel.placement?.blockId;
    if (at && known.has(at)) { const key = at + (panel.placement.flow === 'before' ? ':before' : ':after'); anchored.set(key, [...(anchored.get(key) ?? []), panel]); }
    else unanchored.push(panel);
  }
  const placed = new Set();
  runs.forEach((run, index) => {
    newPage();
    last = null;
    const members = blocks.slice(run.from, run.to);
    // What stood free first: it keeps its place where that is clear.
    const groups = new Map();
    for (const block of members) {
      const key = block.text || (block.place ? 'block:' + block.id : null);
      if (key) groups.set(key, [...(groups.get(key) ?? []), block]);
    }
    for (const group of groups.values()) {
      const head = group.find((block) => block.place) ?? group[0];
      const asked = askedOf(head);
      const textual = group.every((block) => N.typeFor(block.kind) === 'text');
      if (!asked || (!textual && group.length > 1)) continue;
      const nodeType = textual ? 'text' : N.typeFor(group[0].kind);
      const stripped = group.map(strip);
      const columns = textual && Number.isInteger(head.columns) && head.columns > 1 ? Math.min(N.MAX_COLUMNS, head.columns) : undefined;
      const node = { id: N.newNodeId(), type: nodeType, page: null, x: 0, y: 0, width: asked.width, height: Math.min(1 - 2 * N.GAP, N.estimateHeight(type, stripped, asked.width, nodeType, columns)), ...(columns ? { columns } : {}), ...(asked.turn ? { turn: asked.turn } : {}), ...(asked.flip ? { flip: asked.flip } : {}) };
      put(node, { asked });
      for (const block of stripped) kept.push({ ...block, node: node.id });
      out.push(node);
      for (const block of group) placed.add(block.id);
    }
    for (const panel of [...(index === 0 ? unanchored : []), ...members.flatMap((block) => [...(anchored.get(block.id + ':before') ?? []), ...(anchored.get(block.id + ':after') ?? [])])]) {
      const asked = askedOf(panel.placement);
      if (!asked) continue;
      const node = { id: panel.id, type: 'widget', page: null, x: 0, y: 0, width: asked.width, height: 0.25, ...(asked.turn ? { turn: asked.turn } : {}), ...(asked.flip ? { flip: asked.flip } : {}) };
      put(node, { asked });
      out.push(node);
      placed.add(panel.id);
    }
    // Then the text that flowed, in its order, with the widgets anchored in it.
    if (index === 0) for (const panel of unanchored) if (!placed.has(panel.id)) { layOne(null, panel); placed.add(panel.id); }
    let textRun = [];
    const flush = () => { if (textRun.length) layText(textRun); textRun = []; };
    for (const block of members) {
      for (const panel of anchored.get(block.id + ':before') ?? []) if (!placed.has(panel.id)) { flush(); layOne(null, panel); placed.add(panel.id); }
      if (!placed.has(block.id)) {
        if (N.typeFor(block.kind) === 'text') textRun.push(block);
        else { flush(); layOne(block); }
        placed.add(block.id);
      }
      for (const panel of anchored.get(block.id + ':after') ?? []) if (!placed.has(panel.id)) { flush(); layOne(null, panel); placed.add(panel.id); }
    }
    flush();
  });
  // Text blocks keep their paragraphs in the chapter's order; a page with nothing on it is not kept.
  const used = new Set(out.map((node) => node.page));
  const reader = kept.find((block) => block.id === readerBlock);
  return {
    pages: pages.filter((id) => used.has(id)),
    nodes: out, blocks: kept, cutFrom,
    viewPage: reader ? out.find((node) => node.id === reader.node)?.page ?? null : null,
  };
}

// The book's type, from its workspace settings, for estimating heights.
function bookType(db) {
  try {
    const row = db.prepare("SELECT body FROM documents WHERE name = 'workspace-config'").get();
    return load().typeAt(row ? JSON.parse(row.body) : {});
  } catch { return load().typeAt({}); }
}

function toNodes(db) {
  const columns = (table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='chapter'").get()) return;
  const chapterColumns = columns('chapter');
  if (!chapterColumns.has('block_id') && !chapterColumns.has('canvases') && chapterColumns.has('view_page')) return;
  db.exec(SCHEMA);
  if (!chapterColumns.has('view_page')) db.exec('ALTER TABLE chapter ADD COLUMN view_page TEXT');
  const type = bookType(db);
  const timed = columns('block').has('created_at') && columns('block').has('edited_at');
  const widgets = db.prepare('SELECT id, chapter_id, placement FROM widget').all().map((row) => ({ ...row, placement: JSON.parse(row.placement) }));
  const putPage = db.prepare('INSERT INTO book_page (id, chapter_id, position) VALUES (?,?,?)');
  const putNode = db.prepare('INSERT INTO node (id, chapter_id, page, position, body) VALUES (?,?,?,?,?)');
  const putPlacement = db.prepare('UPDATE widget SET placement = ? WHERE id = ?');
  const reading = chapterColumns.has('block_id') ? 'block_id' : 'NULL';
  for (const chapter of db.prepare(`SELECT id, ${reading} AS reader FROM chapter`).all()) {
    const blocks = db.prepare('SELECT body FROM block WHERE chapter_id = ? ORDER BY position').all(chapter.id).map((row) => JSON.parse(row.body));
    // When each block was made and last edited stays with it (a paragraph that is cut: with both parts).
    const times = new Map(timed ? db.prepare('SELECT id, created_at AS made, edited_at AS edited FROM block WHERE chapter_id = ?').all(chapter.id).map((row) => [row.id, row]) : []);
    // (An empty line that only kept a chapter open is no block: the chapter has no page yet.)
    const real = blocks.length === 1 && blocks[0].kind === 'paragraph' && !(blocks[0].runs ?? []).some((run) => run.text) && !widgets.some((widget) => widget.chapter_id === chapter.id) ? [] : blocks;
    const panels = widgets.filter((widget) => widget.chapter_id === chapter.id && widget.placement?.kind === 'page');
    const laid = layChapter(real, panels, { type, readerBlock: chapter.reader });
    laid.pages.forEach((id, position) => putPage.run(id, chapter.id, position));
    laid.nodes.forEach((node, position) => {
      const { id, page, ...body } = node;
      putNode.run(id, chapter.id, page, position, JSON.stringify(body));
    });
    db.prepare('DELETE FROM block WHERE chapter_id = ?').run(chapter.id);
    const putBlock = db.prepare(timed ? 'INSERT INTO block (chapter_id, position, id, body, created_at, edited_at) VALUES (?,?,?,?,?,?)' : 'INSERT INTO block (chapter_id, position, id, body) VALUES (?,?,?,?)');
    laid.blocks.forEach((block, position) => {
      const time = times.get(laid.cutFrom.get(block.id) ?? block.id);
      putBlock.run(chapter.id, position, block.id, JSON.stringify(block), ...(timed ? [time?.made ?? null, time?.edited ?? null] : []));
    });
    db.prepare('UPDATE chapter SET view_page = ? WHERE id = ?').run(laid.viewPage ?? laid.pages[0] ?? null, chapter.id);
  }
  // A widget on a page keeps only what is not its place; one pinned to the view keeps none of its old columns.
  for (const widget of widgets) {
    const placement = { ...(widget.placement ?? {}) };
    for (const key of PLACEMENT_GONE) delete placement[key];
    if (placement.kind !== 'page' && placement.kind !== 'workspace') placement.kind = 'workspace';
    putPlacement.run(JSON.stringify(placement), widget.id);
  }
  if (chapterColumns.has('block_id')) db.exec('ALTER TABLE chapter DROP COLUMN block_id');
  if (chapterColumns.has('canvases')) db.exec('ALTER TABLE chapter DROP COLUMN canvases');
}

module.exports = { toNodes, layChapter, SCHEMA, cutRuns };
