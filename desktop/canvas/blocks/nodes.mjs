// A page is a canvas of nodes, called blocks: a text block (paragraphs, headings, list items and
// code, with tables and displayed formulas among them), an image, a widget, and in books written
// before format 10 a table or a formula of its own. Each stands where it was put and none overlaps
// another. Nothing flows: the page has no columns (a text block may set its own text in 2 to 4),
// and a block never runs on to the next page.
//
// Coordinates are JSON Canvas's (jsoncanvas.org): a node is { id, type, x, y, width, height },
// x and y its top-left corner, y growing downwards. The origin (0, 0) is the centre of the page,
// and the page is the window, whatever its shape: x and width are shares of its width, y and
// height of its height, so the page runs from -0.5 to 0.5 on both axes. Nothing is in pixels, so a
// window of any size draws the same page stretched to it; type scales with it (typeScaleOf).
//
// A node's width is set when it is placed or sized. Its height is its content's: measured by the
// window and written back, estimated before that (estimateHeight). It grows downwards only. A
// node put, moved or grown keeps its place and the nodes in its way make way (makeWay): each to
// the nearest room on its page, else on to the next page. Only the page's foot stops growth: what
// would run past it does not go in.
//
// Shared by the window (main.mjs) and the host (canvas.cjs, the tools), so both apply one rule.

export const NODE_TYPES = Object.freeze(['text', 'image', 'table', 'math', 'widget']);
// The block kinds each type holds: a text block holds a run of text blocks (tables and displayed
// formulas among them: they are text), the others one of theirs. (A table or a formula block of
// its own is what books written before held, and stays valid.)
export const HOLDS = Object.freeze({
  text: ['paragraph', 'heading1', 'heading2', 'listItem', 'code', 'table', 'math'],
  image: ['image'], table: ['table'], math: ['math'], widget: [],
});
export const typeFor = (kind) => Object.keys(HOLDS).find((type) => HOLDS[type].includes(kind)) ?? 'text';

const HALF = 0.5;
// How far a box may pass an edge, or another box, and still count as clear (rounding).
export const EPS = 0.0005;
// The room left between a block placed by the app (not by hand) and its neighbours.
export const GAP = 0.012;
// The least a block is wide, and tall before it is measured.
export const LEAST_WIDTH = 0.04;
export const LEAST_HEIGHT = 0.02;
// How tall a widget pinned over the pages is taken to be until the window has measured it.
export const PINNED_HEIGHT = 0.2;
export const MAX_ID = 128;
// The most columns a text block sets its text in.
export const MAX_COLUMNS = 4;
// The room between a text block's columns, as a share of its width.
export const COLUMN_GAP = 0.04;

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
export const round = (value) => Math.round(value * 10000) / 10000;

// The box of a node: { x0, y0, x1, y1 }.
export const boxOf = (node) => ({ x0: node.x, y0: node.y, x1: node.x + node.width, y1: node.y + node.height });
export const overlaps = (a, b) => a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS;
export const onPage = (box) => box.x0 >= -HALF - EPS && box.y0 >= -HALF - EPS && box.x1 <= HALF + EPS && box.y1 <= HALF + EPS;

// Why a node's geometry cannot be kept, or ''.
export function nodeRefusal(node) {
  if (!node || typeof node !== 'object') return 'a block is { id, type, page, x, y, width, height }';
  if (typeof node.id !== 'string' || !node.id || node.id.length > MAX_ID) return 'a block has an id';
  if (!NODE_TYPES.includes(node.type)) return 'type is ' + NODE_TYPES.join(', ');
  if (typeof node.page !== 'string' || !node.page || node.page.length > MAX_ID) return 'a block is on a page (its id)';
  for (const key of ['x', 'y', 'width', 'height']) if (!finite(node[key])) return key + ' is a number';
  if (node.width < LEAST_WIDTH - EPS || node.width > 1 + EPS) return 'width is a share of the page\'s width, from ' + LEAST_WIDTH + ' to 1';
  if (node.height <= 0 || node.height > 1 + EPS) return 'height is a share of the page\'s height, above 0 and at most 1';
  if (!onPage(boxOf(node))) return 'the block is on the page: x from -0.5 and x + width to 0.5, y from -0.5 and y + height to 0.5';
  if (node.turn !== undefined && !(Number.isInteger(node.turn) && node.turn >= -179 && node.turn <= 180)) return 'turn is whole degrees from -179 to 180';
  if (node.flip !== undefined && !['h', 'v', 'hv'].includes(node.flip)) return 'flip is h, v or hv';
  if (node.scale !== undefined && !(finite(node.scale) && node.scale >= 0.2 && node.scale <= 4)) return 'scale is a number from 0.2 to 4';
  // The least height it was given when it was made (dragged out on the page): it is as tall as its
  // content or that, whichever is taller.
  if (node.minHeight !== undefined && !(finite(node.minHeight) && node.minHeight > 0 && node.minHeight <= node.height + EPS)) return 'minHeight is a share of the page\'s height, above 0 and at most the block\'s height';
  // A text block's own text size (pixels at REFERENCE size, scaled as the book's is); left out: the book's.
  if (node.fontSize !== undefined && (node.type !== 'text' || !(finite(node.fontSize) && node.fontSize >= FONT_SIZES.least && node.fontSize <= FONT_SIZES.most))) return 'fontSize is for a text block: pixels from ' + FONT_SIZES.least + ' to ' + FONT_SIZES.most + ' (left out: the book\'s)';
  // A text block sets its text in columns of its own: 1 (left out) to MAX_COLUMNS.
  if (node.columns !== undefined && (node.type !== 'text' || !Number.isInteger(node.columns) || node.columns < 2 || node.columns > MAX_COLUMNS)) return 'columns is for a text block: a whole number from 2 to ' + MAX_COLUMNS + ' (left out: one)';
  // The room between its columns, as a share of its width (left out: COLUMN_GAP): a block laid on a
  // page's column grid has the grid's gutter, so its columns stand on the grid.
  if (node.columnGap !== undefined && (node.type !== 'text' || !(finite(node.columnGap) && node.columnGap >= 0.002 && node.columnGap <= 0.2))) return 'columnGap is for a text block: a share of its width from 0.002 to 0.2 (left out: ' + COLUMN_GAP + ')';
  return '';
}

// The nodes of a page that a box would lie over (skip: ids not to count, such as its own).
export function clashes(nodes, box, skip = new Set()) {
  return nodes.filter((node) => !skip.has(node.id) && overlaps(box, boxOf(node)));
}
// The first problem with the nodes of one page standing together: one off the page, or two over
// each other. '' when all is well.
export function pageRefusal(nodes) {
  for (const node of nodes) if (!onPage(boxOf(node))) return 'block ' + node.id + ' reaches past the edge of the page';
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++)
      if (overlaps(boxOf(nodes[i]), boxOf(nodes[j]))) return 'block ' + nodes[i].id + ' and block ' + nodes[j].id + ' lie over each other';
  return '';
}

// How far down a node may grow from where it stands: to the top of the first node under it that
// it shares any width with, or to the page's foot. A height, in shares of the page's height.
export function roomBelow(nodes, node) {
  let foot = HALF;
  for (const other of nodes) {
    if (other.id === node.id) continue;
    if (other.x < node.x + node.width - EPS && node.x < other.x + other.width - EPS && other.y >= node.y + EPS) foot = Math.min(foot, other.y);
  }
  return Math.max(0, foot - node.y);
}

// Where a box { width, height } fits on a page, as { x, y } (its top-left), or null when it fits
// nowhere. near: a node to stand under when there is room right under it (as a line typed after
// it would be). Otherwise the highest place there is room, then the leftmost; the places tried are
// the page's corner and the edges of what stands there.
export function freeSpot(nodes, { width, height }, { near = null, gap = GAP } = {}) {
  const w = Math.min(1, Math.max(LEAST_WIDTH, width)), h = Math.max(LEAST_HEIGHT, height);
  const fits = (x, y) => {
    const box = { x0: x, y0: y, x1: x + w, y1: y + h };
    return onPage(box) && !clashes(nodes, box).length;
  };
  if (near) {
    const x = Math.min(near.x, HALF - w), y = near.y + near.height + gap;
    if (fits(x, y)) return { x: round(x), y: round(y) };
  }
  const edge = -HALF + gap;
  const xs = [...new Set([edge, ...nodes.map((node) => node.x + node.width + gap), ...nodes.map((node) => node.x)])].filter((x) => x + w <= HALF + EPS).sort((a, b) => a - b);
  const ys = [...new Set([edge, ...nodes.map((node) => node.y + node.height + gap)])].filter((y) => y + h <= HALF + EPS).sort((a, b) => a - b);
  for (const y of ys) for (const x of xs) if (fits(x, y)) return { x: round(x), y: round(y) };
  // (With no gap at the edges: a box as large as the page fits an empty one.)
  if (!nodes.length && w <= 1 + EPS && h <= 1 + EPS) return { x: -HALF, y: -HALF };
  return null;
}

// The free room of a page as boxes, for a tool to plan with: the widest strips that nothing
// stands in, between the edges of what stands there. Each { x, y, width, height }.
export function freeRoom(nodes) {
  const ys = [...new Set([-HALF, ...nodes.flatMap((node) => [node.y, node.y + node.height])])].filter((y) => y < HALF - EPS).sort((a, b) => a - b);
  const xs = [...new Set([-HALF, ...nodes.flatMap((node) => [node.x, node.x + node.width])])].filter((x) => x < HALF - EPS).sort((a, b) => a - b);
  const out = [];
  for (const y of ys) for (const x of xs) {
    const start = { x0: x, y0: y, x1: x + EPS * 4, y1: y + EPS * 4 };
    if (clashes(nodes, start).length) continue;
    // As wide as there is room on this line, then as tall as that width allows.
    let x1 = HALF;
    for (const node of nodes) if (node.y < y + EPS * 4 && node.y + node.height > y + EPS && node.x >= x - EPS) x1 = Math.min(x1, node.x);
    let y1 = HALF;
    for (const node of nodes) if (node.x < x1 - EPS && node.x + node.width > x + EPS && node.y >= y - EPS) y1 = Math.min(y1, node.y);
    if (x1 - x < LEAST_WIDTH || y1 - y < LEAST_HEIGHT) continue;
    const box = { x: round(x), y: round(y), width: round(x1 - x), height: round(y1 - y) };
    if (!out.some((other) => other.x <= box.x + EPS && other.y <= box.y + EPS && other.x + other.width >= box.x + box.width - EPS && other.y + other.height >= box.y + box.height - EPS)) out.push(box);
  }
  return out.sort((a, b) => b.width * b.height - a.width * a.height).slice(0, 12);
}

// ---------- making way ----------
// When something takes room on a page (a block put or grown there, a widget pinned over the page),
// the blocks it is in conflict with make way: each moves to the nearest place on its page where
// there is room for it, whichever side that is; one with no room left on its page goes on to the
// next page (made when there is none), as near the same place as there is room, where the blocks
// in its way make way in turn. Nothing comes back by itself when the room is free again.
//
// doc: { pages, nodes } (changed in place). pageId: the page to settle. fixed: ids of the blocks
// that keep their place (what was just put or grown). obstacles: boxes no block may stand in, on
// every page ({ x, y, width, height }: widgets pinned to the view). Returns the ids moved and the
// pages made.

// The place nearest to where a node stands where it fits among `placed`, or null. The places
// tried are where it is and the edges of what stands there, on both axes.
export function nearestSpot(placed, node, gap = GAP) {
  const w = node.width, h = node.height;
  const fits = (x, y) => { const box = { x0: x, y0: y, x1: x + w, y1: y + h }; return onPage(box) && !clashes(placed, box).length; };
  const edge = -HALF + gap;
  const xs = [node.x, edge, HALF - gap - w, ...placed.flatMap((other) => [other.x + other.width + gap, other.x - gap - w])];
  const ys = [node.y, edge, HALF - gap - h, ...placed.flatMap((other) => [other.y + other.height + gap, other.y - gap - h])];
  let best = null;
  for (const x of xs) for (const y of ys) {
    if (!fits(x, y)) continue;
    const distance = Math.hypot(x - node.x, y - node.y);
    if (!best || distance < best.distance - EPS) best = { x: round(x), y: round(y), distance };
  }
  return best && { x: best.x, y: best.y };
}

// Make an empty boxed node lower from its top until it clears what is over it: true when it did.
// Never to less than a third of what it was made to be.
function gaveRoom(doc, placed, node) {
  if (!(Number.isFinite(node.minHeight) && node.height <= node.minHeight + EPS) || !onPage(boxOf(node))) return false;
  if (blocksOf(doc, node.id).some((block) => (block.runs ?? []).some((run) => run.text) || block.kind === 'image' || block.kind === 'table')) return false;
  const foot = node.y + node.height;
  const over = clashes(placed, boxOf(node));
  const top = Math.max(...over.map((other) => other.y + other.height)) + GAP;
  const height = round(foot - top);
  if (!(height >= Math.max(2 * LEAST_HEIGHT, node.minHeight / 3))) return false;
  const lower = { ...node, y: round(top), height };
  if (clashes(placed, boxOf(lower)).length) return false;
  Object.assign(node, { y: lower.y, height, minHeight: height });
  return true;
}
export function makeWay(doc, pageId, { fixed = [], obstacles = [] } = {}) {
  const moved = new Set(), made = [];
  const keep = new Set(fixed);
  const blocked = obstacles.map((box) => ({ id: '', x: box.x, y: box.y, width: box.width, height: box.height }));
  let carry = [];
  for (let page = pageId, rounds = 0; page && rounds < 500; rounds++) {
    const carried = new Set(carry.map((node) => node.id));
    const here = doc.nodes.filter((node) => node.page === page && !carried.has(node.id));
    // What keeps its place first: the fixed blocks; then what comes from the page before, as near
    // where it stood there as there is room; then the blocks of this page, those in the way moving.
    const placed = [...blocked, ...here.filter((node) => keep.has(node.id))];
    const over = [];
    const settle = (node) => {
      const box = boxOf(node);
      if (onPage(box) && !clashes(placed, box).length) { placed.push(node); return true; }
      // An empty box with room in it (a block of a template not written in yet) gives up room
      // to what grew over its top, and keeps its foot, sooner than it moves.
      if (gaveRoom(doc, placed, node)) { placed.push(node); moved.add(node.id); return true; }
      const spot = nearestSpot(placed, node);
      if (!spot) return false;
      Object.assign(node, spot);
      placed.push(node);
      moved.add(node.id);
      return true;
    };
    for (const node of carry) {
      node.page = page;
      moved.add(node.id);
      // One too tall for a page even with nothing else on it (a widget pinned over the page leaves
      // too little): it stands where the room is tallest, as tall as that room, and is drawn cut off.
      if (!settle(node)) {
        if (placed.length > blocked.length) { over.push(node); continue; }
        const spot = freeSpot(blocked, { width: node.width, height: LEAST_HEIGHT }) ?? { x: Math.max(-HALF, Math.min(HALF - node.width, node.x)), y: round(-HALF + GAP) };
        Object.assign(node, spot);
        node.height = round(Math.max(LEAST_HEIGHT, roomBelow(blocked, node) - GAP));
        placed.push(node);
      }
    }
    for (const node of readingOrder(here.filter((node) => !keep.has(node.id)))) if (!settle(node)) over.push(node);
    if (!over.length) break;
    // On to the next page, made when there is none.
    const at = doc.pages.findIndex((item) => item.id === page);
    let next = doc.pages[at + 1]?.id;
    if (!next) { next = newPageId(); doc.pages.splice(at + 1, 0, { id: next }); made.push(next); }
    carry = over;
    keep.clear();
    page = next;
  }
  return { moved: [...moved], made };
}

// ---------- aligning ----------
// Several blocks of a page lined up by a side: 'left', 'right', 'top', 'bottom' (their edges on the
// outermost one's), 'center' (their middles across, on the first one's) or 'middle' (their middles
// down). Each goes as close to that line as it can: where it would lie over another block, it goes
// to the nearest place with room instead. Nothing else on the page moves. nodes: the page's
// (changed in place); ids: those to line up, in the order chosen. Returns the ids that moved.
export const ALIGN_SIDES = Object.freeze(['left', 'right', 'top', 'bottom', 'center', 'middle']);
export function alignNodes(nodes, ids, side, { obstacles = [] } = {}) {
  const chosen = ids.map((id) => nodes.find((node) => node.id === id)).filter(Boolean);
  if (chosen.length < 2 || !ALIGN_SIDES.includes(side)) return [];
  const line = {
    left: Math.min(...chosen.map((node) => node.x)),
    right: Math.max(...chosen.map((node) => node.x + node.width)),
    top: Math.min(...chosen.map((node) => node.y)),
    bottom: Math.max(...chosen.map((node) => node.y + node.height)),
    center: chosen[0].x + chosen[0].width / 2,
    middle: chosen[0].y + chosen[0].height / 2,
  }[side];
  const target = (node) => ({
    left: { x: line }, right: { x: line - node.width }, top: { y: line }, bottom: { y: line - node.height },
    center: { x: line - node.width / 2 }, middle: { y: line - node.height / 2 },
  }[side]);
  const blocked = obstacles.map((box) => ({ id: '', ...box }));
  const moved = [];
  // The one nearest the line first, so each after it finds the line taken only where it must.
  const order = [...chosen].sort((a, b) => Math.abs(Object.values(target(a))[0] - (a.x * ('x' in target(a)) + a.y * ('y' in target(a)))) -
    Math.abs(Object.values(target(b))[0] - (b.x * ('x' in target(b)) + b.y * ('y' in target(b)))));
  for (const node of order) {
    const want = { ...node, ...target(node) };
    want.x = Math.max(-HALF, Math.min(HALF - want.width, want.x));
    want.y = Math.max(-HALF, Math.min(HALF - want.height, want.y));
    const others = [...blocked, ...nodes.filter((other) => other.page === node.page && other.id !== node.id)];
    const spot = clashes(others, boxOf(want)).length ? nearestSpot(others, want) : { x: round(want.x), y: round(want.y) };
    if (!spot || (spot.x === node.x && spot.y === node.y)) continue;
    Object.assign(node, spot);
    moved.push(node.id);
  }
  return moved;
}

// The order a page is read in: top to bottom, then left to right. Nothing about it is stored.
export function readingOrder(nodes) {
  return [...nodes].sort((a, b) => (Math.abs(a.y - b.y) > EPS ? a.y - b.y : a.x - b.x));
}

// ---------- type ----------
// Type scales with the page: the book's text size is its size on a page of REFERENCE pixels, and
// as much larger or smaller as the page is, by the side it is smaller on (typeScaleOf): a page
// wider than REFERENCE's shape does not make type larger, it holds more letters to a line.
// fontSize and lineHeight are the book's (workspace-config).
export const REFERENCE = Object.freeze({ width: 1600, height: 1000 });
// How much larger or smaller than at REFERENCE size type is drawn on a page of a size: by the
// side it is smaller on.
export function typeScaleOf(page) {
  return page?.width > 0 && page?.height > 0 ? Math.min(page.width / REFERENCE.width, page.height / REFERENCE.height) : 1;
}
// The sizes a text block's own type may be (node.fontSize, pixels at REFERENCE size).
export const FONT_SIZES = Object.freeze({ least: 8, most: 96 });
// The type a text block of its own size (fontSize; none: the book's) is set in.
export function sizedType(type, fontSize) {
  const t = type?.lettersPerWidth ? type : typeAt(type ?? {});
  if (!(finite(fontSize) && fontSize > 0) || fontSize === t.size) return t;
  const f = fontSize / t.size;
  return { ...t, size: fontSize, lineHeight: round(t.lineHeight * f), lettersPerWidth: Math.max(1, Math.floor(t.lettersPerWidth / f)) };
}
// The type a window sets text in, for a tool that plans what fits: how many letters a line of a
// block of a width holds, and how tall a line is, as shares of the page (viewport: the page's
// size in pixels; none, REFERENCE). unit: a pixel of type at REFERENCE size, as a share of the
// page's height; aspect: the page's width over its height.
export function typeAt(config = {}, viewport = null) {
  const size = finite(config.fontSize) ? config.fontSize : 16;
  const line = finite(config.lineHeight) ? config.lineHeight : 1.58;
  const spacing = finite(config.paragraphSpacing) ? config.paragraphSpacing : 0.8;
  const page = viewport?.width > 0 && viewport?.height > 0 ? viewport : REFERENCE;
  const scale = typeScaleOf(page);
  const drawn = size * scale;
  return { size, line, spacing, scale: round(scale), aspect: round(page.width / page.height), unit: scale / page.height,
    lineHeight: round(drawn * line / page.height), lettersPerWidth: Math.floor(page.width / (drawn * 0.5)) };
}
// MEASURE letters to a line at most: running text is comfortable at about 45 to 75.
export const MEASURE = 75;
// The width a block of running text gets when none is given: the widest of the page's whole width,
// a half, a third, a quarter, a fifth or a sixth of it (less the gap between neighbours) whose
// lines hold at most MEASURE letters in the type given, so that blocks side by side line up.
export function readingWidth(type) {
  const t = type?.lettersPerWidth ? type : typeAt(type ?? {});
  const widths = [1, 2, 3, 4, 5, 6].map((n) => round(1 / n - (n === 1 ? 0.03 : 0.012)));
  return widths.find((width) => width * t.lettersPerWidth <= MEASURE) ?? widths.at(-1);
}
// How tall a block's content is at a width, before the window has measured it: a share of the
// page's height. blocks: those it holds (a widget: none).
// columns: the text block's own (1 or left out: one); its text is balanced over them, so it is
// about as tall as its text set in one of them, divided among them.
// How a title (heading1) and a heading (heading2) are drawn from their block's type size: how much
// larger, and their line height as a multiple of their own size (canvas.css .block[data-kind]).
export const HEADINGS = Object.freeze({ heading1: { scale: 1.6125, leading: 1.14 }, heading2: { scale: 1.1437, leading: 1.28 } });
// What an estimate adds to a block's lines, in times its type's size, for what it cannot know.
export const SLACK = 0.6;
export function estimateHeight(type, blocks, width, nodeType = 'text', columns = 1) {
  const t = type?.lineHeight ? type : typeAt(type ?? {});
  const px = (value) => value * (t.unit ?? 1 / REFERENCE.height);
  if (nodeType === 'widget') return 0.25;
  if (nodeType === 'image') {
    // A drawing an extension made (block.drawn) says its shape, its height over its width.
    const ratio = blocks?.[0]?.drawn?.ratio;
    return Math.min(1, round(width * (t.aspect ?? REFERENCE.width / REFERENCE.height) * (ratio > 0 ? ratio : 0.62)));
  }
  if (nodeType === 'math') return Math.max(t.lineHeight * 2, px(72));
  const count = Number.isInteger(columns) && columns > 1 ? columns : 1;
  const columnWidth = count > 1 ? width * (1 - COLUMN_GAP * (count - 1)) / count : width;
  const letters = Math.max(8, Math.floor(columnWidth * t.lettersPerWidth));
  let high = 0;
  for (const block of blocks) {
    const text = block.kind === 'table' ? (block.rows ?? []).map((row) => row.map((cell) => cell.text ?? '').join(' ')).join('\n') : (block.runs ?? []).map((run) => run.text).join('');
    // (A title and a heading are drawn larger and set tighter than running text: canvas.css.)
    const head = HEADINGS[block.kind];
    const scale = head?.scale ?? 1;
    const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length * scale / letters)), 0);
    high += lines * (head ? px(t.size * head.scale * head.leading) : t.lineHeight) + px(t.size * t.spacing);
  }
  // (Nothing is left under a block's last line: the gap is between blocks.)
  if (blocks.length) high -= px(t.size * t.spacing);
  return round(Math.max(LEAST_HEIGHT, (count > 1 ? high / count + t.lineHeight / 2 : high) + px(t.size * SLACK)));
}

// ---------- ids ----------
const randomHex = (bytes) => { const out = new Uint8Array(bytes); globalThis.crypto.getRandomValues(out); return [...out].map((byte) => byte.toString(16).padStart(2, '0')).join(''); };
export const newNodeId = () => 'n-' + randomHex(8);
export const newPageId = () => 'p-' + randomHex(8);

// ---------- a document ----------
// What the host and the window pass back and forth, for the chapter showing:
//   pages:  [{ id }] in order (a page's number is its place here); a page with no block is not kept
//   nodes:  [{ id, type, page, x, y, width, height, turn?, flip?, scale? }]
//   blocks: [{ id, node, kind, ... }]: what the nodes hold, each in its node's order
//   pageId: the page showing (one not in pages: a new page, not kept until something is put on it)
// A widget on a page is a node of type widget whose id is the panel's (doc.panels holds its
// configuration); a panel pinned to the view (placement.kind 'workspace') is no node.

// The nodes of a page.
export const nodesOn = (doc, pageId) => (doc.nodes ?? []).filter((node) => node.page === pageId);
// The blocks of a node, in order.
export const blocksOf = (doc, nodeId) => (doc.blocks ?? []).filter((block) => block.node === nodeId);
// The node a block is in.
export const nodeOfBlock = (doc, blockId) => { const block = (doc.blocks ?? []).find((item) => item.id === blockId); return block ? (doc.nodes ?? []).find((node) => node.id === block.node) ?? null : null; };
// A page's number in the chapter (1-based), or 0.
export const pageNumber = (doc, pageId) => (doc.pages ?? []).findIndex((page) => page.id === pageId) + 1;

// Why a document cannot be kept, or ''. Each block in an existing node that holds its kind; each
// node on a page of the document; no node of a page over another or off it.
export function documentRefusal(doc) {
  if (!Array.isArray(doc.pages) || !Array.isArray(doc.nodes) || !Array.isArray(doc.blocks)) return 'a document has pages, nodes and blocks';
  const pages = new Set();
  for (const page of doc.pages) {
    if (!page || typeof page.id !== 'string' || !page.id || page.id.length > MAX_ID || pages.has(page.id)) return 'invalid or duplicate page id';
    pages.add(page.id);
  }
  const nodes = new Map();
  for (const node of doc.nodes) {
    const why = nodeRefusal(node);
    if (why) return 'block ' + (node?.id ?? '?') + ': ' + why;
    if (nodes.has(node.id)) return 'duplicate block id ' + node.id;
    if (!pages.has(node.page)) return 'block ' + node.id + ' is on page ' + node.page + ', which the chapter does not have';
    nodes.set(node.id, node);
  }
  const held = new Map();
  for (const block of doc.blocks) {
    const node = nodes.get(block?.node);
    if (!node) return 'block ' + block?.id + ' is in no block of the page (node ' + block?.node + ')';
    if (!HOLDS[node.type].includes(block.kind)) return 'a ' + node.type + ' block cannot hold a ' + block.kind;
    held.set(node.id, (held.get(node.id) ?? 0) + 1);
  }
  for (const node of nodes.values()) {
    const count = held.get(node.id) ?? 0;
    if (node.type === 'widget' ? count : node.type === 'text' ? !count : count !== 1) return 'block ' + node.id + ' (' + node.type + ') holds ' + count + ' blocks';
  }
  for (const page of doc.pages) { const why = pageRefusal(doc.nodes.filter((node) => node.page === page.id)); if (why) return why; }
  return '';
}
