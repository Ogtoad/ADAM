// Where things stand on a page, as the tools read and check it. A page is a canvas of nodes
// (canvas/blocks/nodes.mjs has the rules): each node a box { x, y, width, height } with its top-left
// corner at x, y, in shares of the page with (0, 0) at its centre, so the page runs from -0.5 to 0.5
// on both axes. Nothing overlaps: a node given a place is put there and what is in its way makes
// way (nodes.mjs makeWay: each to the nearest room on its page, else the next page); a node given
// none goes in free room (freeSpot). Widgets pinned over every page are obstacles on every page.
// A place off the page, or over a pinned widget, is refused. This is the one place the tools work
// that out.
const N = require('../blocks/nodes.mjs');
const { cutRuns } = require('../../books/to-nodes.cjs');

const r = N.round;
// The units, as a tool's description and its errors say them.
const UNITS = 'x and y are the top-left corner, width and height the size, all as shares of the page with (0, 0) at its centre: x and width are shares of its width, y and height of its height, and the page runs from -0.5 to 0.5 on both axes (x -0.5 is the left edge, y -0.5 the top, y 0.5 the foot)';
const SHORT = '(shares of the page, from -0.5 to 0.5 with 0 at its centre)';
// How wide a node is when no width is given: two side by side fill the page with gaps.
const HALF = r((1 - 3 * N.GAP) / 2), WHOLE = r(1 - 2 * N.GAP);
const DEFAULT_WIDTH = { text: HALF, image: HALF, math: HALF, table: WHOLE, widget: HALF };
// Arguments of the old model, refused by name.
const OLD = ['column', 'span', 'at', 'col', 'colSpan', 'columnSpan', 'top', 'after', 'before', 'into', 'textColumns', 'inTextBlock', 'automatic', 'sections', 'toPage'];

const rectOf = (node) => ({ x: r(node.x), y: r(node.y), width: r(node.width), height: r(node.height) });
// A node as a tool gives it: its box, and how it is turned and mirrored.
const nodeView = (node) => ({ id: node.id, type: node.type, ...rectOf(node), ...(node.turn ? { rotate: node.turn } : {}), ...(node.flip ? { mirror: node.flip } : {}), ...(node.scale && node.scale !== 1 ? { scale: node.scale } : {}), ...(node.columns > 1 ? { columns: node.columns } : {}), ...(node.fontSize ? { fontSize: node.fontSize } : {}) });
// Widgets pinned over every page, as boxes no block may stand in ({ x, y, width, height }; one
// whose place the window has not given yet is none, and one whose height it has not measured yet
// is N.PINNED_HEIGHT tall, as the window takes it). The voice card floats and is no obstacle.
function obstaclesOf(doc) {
  return (doc.panels ?? []).filter((panel) => panel.placement?.kind === 'workspace' && panel.kind !== 'voice' && ['x', 'y', 'width'].every((key) => Number.isFinite(panel.placement[key])))
    .map((panel) => ({ id: panel.id, x: panel.placement.x, y: panel.placement.y, width: panel.placement.width, height: Number.isFinite(panel.placement.height) ? panel.placement.height : N.PINNED_HEIGHT }));
}
// The nodes of a page with the pinned widgets over it (as nodes of type pinned), for finding room.
const withObstacles = (doc, nodes) => [...nodes, ...obstaclesOf(doc).map((box) => ({ ...box, type: 'pinned widget' }))];
const nodesOn = (doc, pageId, skip = new Set()) => withObstacles(doc, N.nodesOn(doc, pageId)).filter((node) => !skip.has(node.id));
// A node put at its place (it is in doc.nodes): what is in its way makes way. Returns the blocks
// that moved, with where they are now.
function makeWay(doc, node) {
  keepPage(doc, node.page);
  const { moved } = N.makeWay(doc, node.page, { fixed: [node.id], obstacles: obstaclesOf(doc) });
  return movedOf(doc, moved);
}
// Every page of the chapter makes way for the pinned widgets (one was pinned, moved or sized).
function makeWayForPinned(doc) {
  const moved = new Set();
  for (const page of [...doc.pages]) for (const id of N.makeWay(doc, page.id, { obstacles: obstaclesOf(doc) }).moved) moved.add(id);
  return movedOf(doc, [...moved]);
}
const movedOf = (doc, ids) => ids.map((id) => doc.nodes.find((node) => node.id === id)).filter(Boolean)
  .map((node) => { const at = doc.pages.findIndex((page) => page.id === node.page); if (at !== -1) doc.pages[at].number = at + 1; return { id: node.id, page: at + 1, pageId: node.page, x: node.x, y: node.y }; });

// ---------- pages ----------
// The page a tool means: pageId, or page (its number in the chapter showing), or the page showing.
// A page the window turned to that has nothing on it yet (page.new) is the page showing too.
function pageOf(tool, doc, a = {}) {
  if (a.pageId !== undefined) {
    if (typeof a.pageId !== 'string' || !(doc.pages.some((page) => page.id === a.pageId) || a.pageId === doc.pageId))
      throw Error(tool + ': unknown page ' + a.pageId + ' in the chapter showing. page.list gives its pages (number and id).');
    return a.pageId;
  }
  if (a.page !== undefined) {
    const found = Number.isInteger(a.page) ? doc.pages[a.page - 1] : null;
    if (found) return found.id;
    // (The page after the last: the new page showing, or one to make.)
    if (a.page === doc.pages.length + 1) return doc.pageId && !doc.pages.some((page) => page.id === doc.pageId) ? doc.pageId : N.newPageId();
    throw Error(tool + ': unknown page ' + a.page + '. The chapter showing has ' + doc.pages.length + (doc.pages.length === 1 ? ' page' : ' pages') + '; use page.list.');
  }
  return doc.pageId ?? doc.pages[0]?.id ?? N.newPageId();
}
// A page put into the document's pages if it is not there yet (a new page): after `after`, or at
// the end. Returns its number.
function keepPage(doc, pageId, after = null) {
  let at = doc.pages.findIndex((page) => page.id === pageId);
  if (at === -1) {
    // (A new page the window turned to stands after the page it was turned from.)
    const from = after ?? doc.pendingAfter ?? null;
    const before = from ? doc.pages.findIndex((page) => page.id === from) : -1;
    at = before === -1 ? doc.pages.length : before + 1;
    doc.pages.splice(at, 0, { id: pageId });
    doc.pages.forEach((page, index) => { page.number = index + 1; });
  }
  return at + 1;
}
// The page after one: the next of the chapter, or a new one put right after it.
function pageAfter(doc, pageId) {
  const at = doc.pages.findIndex((page) => page.id === pageId);
  const next = at === -1 ? null : doc.pages[at + 1];
  if (next) return { pageId: next.id, made: false };
  const made = N.newPageId();
  keepPage(doc, made, at === -1 ? doc.pages.at(-1)?.id ?? null : pageId);
  return { pageId: made, made: true };
}
// A page's title: its first heading, or its first line, in reading order.
function titleOf(doc, pageId) {
  const blocks = N.readingOrder(N.nodesOn(doc, pageId)).flatMap((node) => N.blocksOf(doc, node.id));
  const text = (block) => (block.runs ?? []).map((run) => run.text).join('').trim();
  const found = blocks.find((block) => block.kind.startsWith('heading') && text(block)) ?? blocks.find((block) => text(block));
  return found ? text(found).replace(/\s+/g, ' ').slice(0, 120) : '';
}

// ---------- checking ----------
// The numbers a tool was given for a place: in range, and no argument of the old model.
function checkPlace(tool, a, { height = false, together = true } = {}) {
  for (const key of OLD) if (a[key] !== undefined) throw Error(tool + ': ' + key + ' is not taken. A page has no columns of its own and nothing flows: a block is a box, ' + UNITS + '.');
  if (!height && a.height !== undefined) throw Error(tool + ': height is not set: a block is as tall as its content, which follows its width.');
  for (const key of ['x', 'y']) if (a[key] !== undefined && !(Number.isFinite(a[key]) && a[key] >= -0.5 - N.EPS && a[key] <= 0.5 + N.EPS)) throw Error(tool + ': ' + key + ' is from -0.5 to 0.5 ' + SHORT + ', not ' + a[key]);
  if (a.width !== undefined && !(Number.isFinite(a.width) && a.width >= N.LEAST_WIDTH - N.EPS && a.width <= 1 + N.EPS)) throw Error(tool + ': width is a share of the page\'s width, from ' + N.LEAST_WIDTH + ' to 1, not ' + a.width);
  if (together && (a.x === undefined) !== (a.y === undefined)) throw Error(tool + ': give x and y together, or neither (then it goes where there is room)');
  if (a.x !== undefined && a.width !== undefined && a.x + a.width > 0.5 + N.EPS) throw Error(tool + ': x ' + a.x + ' and width ' + a.width + ' reach past the right edge of the page (x + width is at most 0.5)');
}
// columns asked of a tool: 1 (one: the setting goes) to MAX_COLUMNS, for a text block only.
function checkFontSize(tool, fontSize) {
  if (fontSize !== undefined && fontSize !== 0 && !(Number.isFinite(fontSize) && fontSize >= N.FONT_SIZES.least && fontSize <= N.FONT_SIZES.most)) throw Error(tool + ': fontSize is a text block\'s own text size in pixels, from ' + N.FONT_SIZES.least + ' to ' + N.FONT_SIZES.most + ' (0 in canvas.place: the book\'s again)');
}
function checkColumns(tool, columns) {
  if (columns !== undefined && !(Number.isInteger(columns) && columns >= 1 && columns <= N.MAX_COLUMNS)) throw Error(tool + ': columns is a whole number from 1 to ' + N.MAX_COLUMNS + ': the columns a text block sets its own text in (1: one)');
}
// Why a box cannot be put on a page, or '': off the page, or over a widget pinned over every page.
// (Blocks in its way make way: makeWay.) all: count the blocks of the page too (skip: ids not to count).
function refusal(doc, pageId, box, skip = new Set(), { all = false } = {}) {
  const shape = { x0: box.x, y0: box.y, x1: box.x + box.width, y1: box.y + box.height };
  if (!N.onPage(shape)) return 'it reaches past the edge of the page (x + width and y + height are at most 0.5)';
  const over = N.clashes(all ? nodesOn(doc, pageId, skip) : withObstacles(doc, []).filter((node) => !skip.has(node.id)), shape);
  return over.length ? 'it would lie over ' + over.map((node) => node.type + (node.type === 'pinned widget' ? ' ' : ' block ') + node.id + ' ' + JSON.stringify(rectOf(node))).join(', ') + (over.some((node) => node.type === 'pinned widget') ? ', which floats over every page and does not make way (unpin or move it first)' : '') : '';
}
// The error for a box that does not fit: what is in the way, and the page's free room.
function refuse(tool, doc, pageId, box, why, skip = new Set()) {
  return Object.assign(Error(tool + ': a block at x ' + r(box.x) + ', y ' + r(box.y) + ', width ' + r(box.width) + ', height ' + r(box.height) + ' does not fit: ' + why +
    '. Free room on this page ' + SHORT + ': ' + JSON.stringify(N.freeRoom(nodesOn(doc, pageId, skip))) +
    '. Give another place, a smaller width, or no x and y to have it go where there is room.'), { code: 'DOES_NOT_FIT' });
}
const freeRoomOf = (doc, pageId, skip) => N.freeRoom(nodesOn(doc, pageId, skip));

// ---------- type and heights ----------
// The book's type, as a tool plans with it: the line height and the letters a line holds at a
// width. config: the book's workspace settings (fontSize, lineHeight, paragraphSpacing).
function typeOf(config = {}, measured = null) {
  return measured?.lineHeight ? measured : N.typeAt(config ?? {});
}
// The width a block gets when none is given: running text, a reading measure for the type it is
// set in (nodes.mjs readingWidth); anything else, DEFAULT_WIDTH.
const defaultWidth = (kind, type) => (kind === 'text' ? N.readingWidth(type) : DEFAULT_WIDTH[kind]);
function typeGuide(type) {
  return { lineHeight: type.lineHeight, lettersPerWidth: type.lettersPerWidth, readingWidth: N.readingWidth(type),
    widths: [0.25, 0.32, HALF, 0.66, WHOLE].map((width) => ({ width, lettersPerLine: Math.floor(width * type.lettersPerWidth) })),
    note: 'lineHeight is a share of the page\'s height; a line of a text block of width w holds about w × lettersPerWidth letters. readingWidth is the width running text gets when none is given: lines of at most about ' + N.MEASURE + ' letters. A block is as tall as its lines; plan its width so it fits the free room.' };
}
const estimate = (type, blocks, width, nodeType, columns = 1) => N.estimateHeight(type, blocks, width, nodeType, columns);
// A node's height after what it holds changed: its measured height, moved by what the estimate
// says changed (the window measures it again when it next draws it). A node no taller than the
// least it was made to be is a box with room in it: what it holds fills that room first.
function heightAfter(type, node, before, after, width = node.width, columns = node.columns ?? 1, fontSize = node.fontSize) {
  if (node.type === 'widget') return node.height;
  const was = estimate(N.sizedType(type, node.fontSize), before, node.width, node.type, node.columns ?? 1), now = estimate(N.sizedType(type, fontSize), after, width, node.type, columns);
  // (Never lower than the least it was made to be: a block dragged out, or of a template.)
  const boxed = Number.isFinite(node.minHeight) && node.height <= node.minHeight + N.EPS;
  return r(Math.min(1, Math.max(N.LEAST_HEIGHT, node.minHeight ?? 0, boxed ? now : node.height + now - was)));
}
// How far down from y a box of a width may reach on a page: to the next node under it (less the
// gap) or the page's foot. push: what stands under it makes way, so only the page's foot and the
// pinned widgets stop it.
function roomAt(doc, pageId, { x, y, width }, skip = new Set(), { push = false } = {}) {
  const here = push ? withObstacles(doc, []).filter((node) => !skip.has(node.id)) : nodesOn(doc, pageId, skip);
  const below = N.roomBelow(here, { id: '', x, y, width, height: 0 });
  return r(Math.max(0, below - (y + below < 0.5 - N.EPS ? N.GAP : 0)));
}

// The blocks of a text that fit a height at a width: as many whole blocks as fit, then of the
// next one (a paragraph, a list item, a heading or code) as much as fits, cut at a word end.
// Returns { taken, rest } (rest: what did not fit, the cut block's end under a new id). beside:
// blocks that stand in the same text block already and take their share of the height.
const CUTTABLE = new Set(['paragraph', 'listItem', 'heading1', 'heading2', 'code']);
function fit(type, blocks, width, room, newId, columns = 1, beside = []) {
  const taken = [];
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    if (estimate(type, [...beside, ...taken, block], width, 'text', columns) <= room + N.EPS) { taken.push(block); continue; }
    const text = (block.runs ?? []).map((run) => run.text).join('');
    if (CUTTABLE.has(block.kind) && text.length > 1) {
      // The ends of words (after a space or a line), and the longest part that fits.
      const ends = [];
      for (let at = 1; at < text.length; at++) if (/\s/.test(text[at - 1]) && !/\s/.test(text[at])) ends.push(at);
      let lo = 0, hi = ends.length - 1, best = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const [first] = cutRuns(block.runs, ends[mid]);
        if (estimate(type, [...beside, ...taken, { ...block, runs: first }], width, 'text', columns) <= room + N.EPS) { best = mid; lo = mid + 1; } else hi = mid - 1;
      }
      if (best >= 0) {
        const [first, after] = cutRuns(block.runs, ends[best]);
        const last = first.at(-1);
        if (last) last.text = last.text.replace(/\s+$/, '');
        taken.push({ ...block, runs: first.filter((run, i) => run.text || i === 0) });
        return { taken, rest: [{ ...block, id: newId(), runs: after }, ...blocks.slice(index + 1)] };
      }
    }
    return { taken, rest: blocks.slice(index) };
  }
  return { taken, rest: [] };
}

// ---------- where a new node goes ----------
// A place for a box of a width on a page, as the rules have it (nodes.mjs freeSpot): under `near`
// when there is room right there, else the highest free place, then the leftmost. Returns
// { x, y, room } where room is how tall it may be there, or null when not even `least` fits.
function spotOn(doc, pageId, { width, height, least = height }, near = null) {
  const here = nodesOn(doc, pageId);
  const whole = N.freeSpot(here, { width, height }, { near: near?.page === pageId ? near : null });
  if (whole) return { ...whole, room: Infinity };
  if (least >= height - N.EPS) return null;
  const part = N.freeSpot(here, { width, height: least }, { near: near?.page === pageId ? near : null });
  return part ? { ...part, room: roomAt(doc, pageId, { ...part, width }) } : null;
}

// ---------- turning ----------
const wholeTurn = (degrees) => { const turn = ((Math.round(degrees) % 360) + 540) % 360 - 180; return turn === -180 ? 180 : turn; };
// rotate (degrees clockwise) and mirror (h, v, hv or none) onto a node.
function turnNode(tool, node, { rotate, mirror }) {
  if (rotate !== undefined) {
    if (!Number.isFinite(rotate)) throw Error(tool + ': rotate is degrees clockwise, such as 90, -90 or 180 (0: upright)');
    const turn = wholeTurn(rotate);
    if (turn) node.turn = turn; else delete node.turn;
  }
  if (mirror !== undefined) {
    if (!['none', 'h', 'v', 'hv'].includes(mirror)) throw Error(tool + ': mirror is h (left to right), v (top to bottom), hv (both) or none');
    if (mirror === 'none') delete node.flip; else node.flip = mirror;
  }
}

// ---------- widgets on a page ----------
// A panel put on a page: its placement is { kind: 'page' } and it is a widget node with its id,
// placed at place { x, y, width } (it must fit there) or where there is room on the page given (or
// showing), going on to the next page when that one has none. Returns the node.
function placeWidget(tool, doc, panel, place = {}, { pageId = null, near = null } = {}) {
  checkPlace(tool, place);
  const page = pageId ?? pageOf(tool, doc, place);
  // (Given an x and no width: as wide as it can be there, up to the usual.)
  const width = place.width ?? (place.x !== undefined ? r(Math.max(N.LEAST_WIDTH, Math.min(DEFAULT_WIDTH.widget, 0.5 - place.x))) : DEFAULT_WIDTH.widget);
  const height = N.estimateHeight(null, [], width, 'widget');
  removeNode(doc, panel.id);
  // (Its place is its node's: a place it had pinned over the page goes.)
  const { x: _x, y: _y, width: _w, height: _h, ...kept } = stripPlacement(panel.placement);
  panel.placement = { ...kept, kind: 'page' };
  let node;
  if (place.x !== undefined) {
    const box = { x: place.x, y: place.y, width, height };
    const why = refusal(doc, page, box);
    if (why) throw refuse(tool, doc, page, box, why);
    node = { id: panel.id, type: 'widget', page, x: r(place.x), y: r(place.y), width: r(width), height };
    keepPage(doc, node.page);
    doc.nodes.push(node);
    // (What made way, for the tool's answer: not part of the node.)
    Object.defineProperty(node, 'madeWay', { value: makeWay(doc, node), enumerable: false });
    return node;
  } else {
    let on = page, spot = spotOn(doc, on, { width, height }, near);
    if (!spot) { on = pageAfter(doc, page).pageId; spot = spotOn(doc, on, { width, height }); }
    if (!spot) { on = N.newPageId(); keepPage(doc, on, page); spot = { x: -0.5 + N.GAP, y: -0.5 + N.GAP }; }
    node = { id: panel.id, type: 'widget', page: on, x: spot.x, y: spot.y, width: r(width), height };
  }
  keepPage(doc, node.page, doc.pages.some((item) => item.id === page) ? page : null);
  doc.nodes.push(node);
  return node;
}
// A placement without what the old model kept in it.
function stripPlacement(placement = {}) {
  const { blockId: _b, flow: _f, rank: _r, column: _c, columnStart: _cs, columnSpan: _sp, top: _t, place: _p, at: _a, cell: _ce, region: _re, starts: _s, height: _h, turn: _tu, flip: _fl, ...kept } = placement ?? {};
  return kept;
}
// A pinned panel's placement: { kind: 'workspace', x?, y?, width?, height? }, in the page's units.
// It has a place and a size (with none given: the top right corner, and N.PINNED_HEIGHT tall
// until the window measures it), so that blocks make way for it (makeWayForPinned).
function pinnedPlacement(tool, placement = {}, asked = {}) {
  const next = { ...stripPlacement(placement), kind: 'workspace' };
  for (const key of ['x', 'y', 'width', 'height']) {
    if (asked[key] === undefined) continue;
    const value = asked[key];
    const ok = key === 'width' || key === 'height' ? Number.isFinite(value) && value > 0 && value <= 1 : Number.isFinite(value) && value >= -0.5 && value <= 0.5;
    if (!ok) throw Error(tool + ': a pinned panel\'s ' + key + (key === 'width' || key === 'height' ? ' is a share of the page\'s ' + key + ', above 0 and at most 1' : ' is from -0.5 to 0.5 ' + SHORT));
    next[key] = r(value);
  }
  // Pinned with no place: the top right corner of the page, so that it takes its room at once.
  if (!Number.isFinite(next.x) || !Number.isFinite(next.y)) {
    next.width ??= DEFAULT_WIDTH.widget;
    next.x = r(0.5 - N.GAP - next.width);
    next.y = r(-0.5 + N.GAP);
  }
  if (Number.isFinite(next.x) && Number.isFinite(next.y)) {
    next.width ??= r(Math.max(N.LEAST_WIDTH, Math.min(DEFAULT_WIDTH.widget, 0.5 - next.x)));
    next.height ??= N.PINNED_HEIGHT;
    if (!N.onPage({ x0: next.x, y0: next.y, x1: next.x + next.width, y1: next.y + next.height })) throw Error(tool + ': a pinned panel at x ' + next.x + ', y ' + next.y + ', width ' + next.width + ', height ' + next.height + ' reaches past the edge of the page');
  }
  return next;
}
function removeNode(doc, id) {
  doc.nodes = doc.nodes.filter((node) => node.id !== id);
  doc.blocks = doc.blocks.filter((block) => block.node !== id);
}
// A panel gone, with its node when it stood on a page.
function removePanel(doc, id) {
  doc.panels = doc.panels.filter((panel) => panel.id !== id);
  removeNode(doc, id);
}

module.exports = {
  UNITS, SHORT, DEFAULT_WIDTH, defaultWidth, OLD, checkColumns, checkFontSize, rectOf, nodeView, nodesOn, obstaclesOf, withObstacles, makeWay, makeWayForPinned, pageOf, keepPage, pageAfter, titleOf, checkPlace, refusal, refuse, freeRoomOf,
  typeOf, typeGuide, estimate, heightAfter, roomAt, fit, spotOn, turnNode, placeWidget, stripPlacement, pinnedPlacement, removeNode, removePanel,
};
