// What an agent's tools say about, and do with, the places of things on a page (placements.mjs).
// A page is its text, which flows from column to column and on to the next page, and what stands
// free over it:
//
//   in the text   a block with no place of its own. Where it is, is its place in the order of the
//                 text (after and before, canvas.move); the window sets it in the page's columns.
//   free          a block or a panel with a place: a box on the page, { x, y, width, height }, in
//                 hundredths of the page's width and height (x 0 the left edge, 50 the middle;
//                 y 0 the top, 100 the foot). y left out: under the free thing before it;
//                 height left out: as tall as its content. It may be turned (rotate) and
//                 mirrored. It is on the page its place in the order of the text is on.
const { FREE_UNITS, canvasIds, canvasRuns, frameOf, settleCanvases, tidyFrame } = require('../blocks/canvases.mjs');
const { arrange, authored, place, turnOf, turned, wholeTurn } = require('./placements.mjs');

const tidy = (value) => Math.round(value * 100) / 100;
// A page's own units across (thousandths of its width) and the hundredths tools speak in.
const toX = (track) => tidy((track - 1) / FREE_UNITS * 100);
const toWidth = (tracks) => tidy(tracks / FREE_UNITS * 100);
const toTrack = (x) => Math.max(1, Math.min(FREE_UNITS, Math.round(x / 100 * FREE_UNITS) + 1));
const toTracks = (width) => Math.max(1, Math.round(width / 100 * FREE_UNITS));

// A canvas, as a tool gives it: its number in the chapter, and its text block: the node the
// page's own text is, its box on the page (x, y, width, height, in hundredths of the page) and
// how many columns it sets its text in.
function layoutOf(doc, canvasId) {
  const own = doc.canvases?.[canvasId ?? ''] ?? {};
  const number = canvasRuns(doc.blocks).findIndex((run) => run.id === (canvasId ?? '')) + 1 || 1;
  const frame = frameOf(own);
  return { canvas: number, textBlock: { x: tidy(frame.x * 100), y: tidy(frame.at * 100), width: tidy(frame.w * 100), height: tidy(frame.h * 100), textColumns: own.columns ?? 2 } };
}
// The text block put somewhere (what a tool asked: x, y, width, height; the rest stays): the
// frame to keep, or null when it fills the page.
function textFrame(tool, own, asked) {
  const was = frameOf(own);
  for (const key of ['column', 'span', 'at']) if (asked[key] !== undefined) throw Error(tool + ': textBlock is a box: x, y, width and height, in hundredths of the page (not ' + key + ')');
  for (const key of ['x', 'y', 'width', 'height'])
    if (asked[key] !== undefined && !(Number.isFinite(asked[key]) && asked[key] >= 0 && asked[key] <= 100)) throw Error(tool + ': textBlock.' + key + ' is in hundredths of the page\'s ' + (key === 'y' || key === 'height' ? 'height' : 'width') + ', from 0 to 100');
  return tidyFrame({ x: asked.x !== undefined ? asked.x / 100 : was.x, w: asked.width !== undefined ? asked.width / 100 : was.w, at: asked.y !== undefined ? asked.y / 100 : was.at, h: asked.height !== undefined ? asked.height / 100 : was.h });
}

// The canvas a block is in, and the one a panel is on (its block's; a panel on no block: the first).
function canvasOfBlock(doc, blockId) {
  const index = doc.blocks.findIndex((block) => block.id === blockId);
  return index === -1 ? '' : canvasIds(doc.blocks)[index] ?? '';
}
const canvasOfPanel = (doc, panel) => canvasOfBlock(doc, panel.placement?.blockId);

// Where a free block or panel was put; undefined for one in the text, and for a pinned panel (it
// is the view's, not the page's).
function placeOf(doc, kind, record, canvasId) {
  if (kind === 'panel' && record.placement?.kind !== 'page') return undefined;
  const at = authored(kind, record, doc.canvases?.[canvasId ?? ''] ?? {});
  if (at.track === null) return undefined;
  // (rotate: degrees clockwise about its middle; mirror: h left to right, v top to bottom, hv both.)
  const { turn, flip } = turnOf(kind, record);
  return { x: toX(at.track), ...(at.at !== null ? { y: tidy(at.at * 100) } : {}), width: toWidth(at.span), ...(at.tall ? { height: tidy(at.tall * 100) } : {}), ...(turn ? { rotate: turn } : {}), ...(flip ? { mirror: flip } : {}) };
}

// What a tool was asked: a box, { x, y, width, height } (any of them). Throws on a value that is
// no place.
function askedPlace(tool, a) {
  // A place is a box on the page: x and y are its top left corner, width how wide and height
  // how tall it is, in hundredths of the page's width and height.
  for (const key of ['column', 'span', 'at', 'col', 'colSpan']) if (a[key] !== undefined) throw Error(tool + ': a place is a box: x, y, width and height, in hundredths of the page\'s width and height (not ' + key + ')');
  for (const [key, most] of [['x', 100], ['y', 100], ['width', 100], ['height', 100]])
    if (a[key] !== undefined && a[key] !== null && !(Number.isFinite(a[key]) && a[key] >= 0 && a[key] <= most && (key !== 'width' || a[key] > 0))) throw Error(tool + ': ' + key + ' is in hundredths of the page\'s ' + (key === 'y' || key === 'height' ? 'height' : 'width') + ', from 0 to 100');
  if (a.y !== undefined && Number.isFinite(a.height) && a.y + a.height > 100.5) throw Error(tool + ': y ' + a.y + ' and height ' + a.height + ' reach past the foot of the page (100)');
  if (a.x !== undefined && a.width !== undefined && a.x + a.width > 100.5) throw Error(tool + ': x ' + a.x + ' and width ' + a.width + ' reach past the right edge of the page (100)');
  // (height: how tall the box is; null or 0: as tall as its content again.)
  return { x: a.x ?? undefined, y: a.y ?? undefined, width: a.width ?? undefined, ...(a.height !== undefined ? { tall: a.height === null || a.height === 0 ? null : a.height / 100 } : {}) };
}
const anyPlace = (asked) => asked.x !== undefined || asked.y !== undefined || asked.width !== undefined || asked.tall !== undefined;

// Put a block or a panel somewhere on its page (in place, in doc): it stands free there. What
// is not asked stays as it was put before; one that was in the text needs an x, and is half
// the page wide unless a width is given. Returns its place.
function putAt(tool, doc, kind, record, canvasId, asked, page = null) {
  const was = placeOf(doc, kind, record, canvasId) ?? {};
  const x = asked.x ?? was.x;
  if (x === undefined) throw Error(tool + ': give x (0 to 100), where its left edge is: it is in the text, where its place is its place in the order of the text');
  const most = tidy(100 - x);
  const width = asked.width ?? Math.min(was.width ?? 50, most);
  if (width > most + .5) throw Error(tool + ': from x ' + x + ' there is room for a width of ' + most);
  const y = asked.y ?? was.y;
  const tall = asked.tall !== undefined ? asked.tall : was.height ? was.height / 100 : undefined;
  if (page) clear(tool, doc, kind, record, canvasId, { x, y, width, ...(tall ? { height: tall * 100 } : {}) }, page);
  settleCanvases(doc.blocks);
  // (A panel that is not on this canvas yet is anchored to its first block.)
  const anchor = kind === 'panel' && (record.placement?.kind !== 'page' || canvasOfPanel(doc, record) !== (canvasId ?? '') || !record.placement.blockId)
    ? { blockId: doc.blocks.find((block, index) => canvasIds(doc.blocks)[index] === (canvasId ?? ''))?.id, flow: 'after' } : null;
  place(kind, record, { track: toTrack(x), span: Math.min(toTracks(Math.min(width, most)), FREE_UNITS - toTrack(x) + 1), at: y === undefined ? undefined : tidy(y) / 100, ...(asked.tall !== undefined ? { tall: asked.tall } : {}) }, anchor);
  return placeOf(doc, kind, record, canvasId);
}

// A node whose height nothing tells (no page measured yet) is counted as this tall (hundredths
// of the page's height).
const LEAST = 4;
// How tall a block is at a width, in hundredths of the page's height, worked out from what it
// holds and the type the window sets it in ({ size, line, wide, mono } and the page's height in
// pixels): what the window itself counts with before it has drawn a block.
function estimated(block, width, page) {
  const type = page?.type;
  if (!type?.wide || !page.height) return LEAST;
  const wide = width / 100 * type.wide;
  let high;
  if (block.kind === 'image') high = wide * .6;
  else if (block.kind === 'math') high = 72;
  else {
    const letters = Math.max(12, Math.floor(wide / (type.size * (type.mono ? .6 : .5)) / (block.columns > 1 ? block.columns : 1)));
    const text = block.kind === 'table' ? (block.rows ?? []).map((row) => row.map((cell) => cell.text ?? '').join(' ')).join('\n') : (block.runs ?? []).reduce((all, run) => all + run.text, '');
    const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / letters)), 0);
    high = (Math.ceil(lines / (block.columns > 1 ? block.columns : 1)) + 1) * type.size * type.line;
  }
  return Math.max(1, tidy(high / page.height * 100));
}
// The boxes of the free nodes of one page, computed now from the document: where each was put,
// how tall it is (the height it was given; else the one the window last drew it with, page.nodes;
// else worked out from its content), and one that another covers pushed down under it, as the
// window lays them (placements.mjs arrange). x, y, width, height in hundredths of the page.
// page: { ids: the blocks on that page (a Set; none: the whole canvas), nodes: measured boxes by
// id, type, height: the window's type and page height, skip: ids to leave out }.
// Returns a Map: id → { id, kind, x, y, width, height, content: how tall its content is }.
function boxesOf(doc, canvasId, page = {}) {
  const items = [];
  const add = (kind, record, anchor) => {
    if (page.skip?.has(record.id) || (page.ids && !page.ids.has(anchor))) return;
    const own = authored(kind, record, doc.canvases?.[canvasId ?? ''] ?? {});
    if (own.track === null) return;
    const width = own.span / FREE_UNITS * 100;
    const measured = page.nodes?.get(record.id);
    const content = measured?.content ?? measured?.height ?? (kind === 'block' ? estimated(record, width, page) : LEAST);
    items.push({ key: record.id, kind, track: own.track, span: own.span, asked: own.at === null ? null : own.at * 100, content,
      height: () => (own.tall ? own.tall * 100 : measured?.height ?? content) });
  };
  const ids = canvasIds(doc.blocks);
  doc.blocks.forEach((block, index) => { if ((ids[index] ?? '') === (canvasId ?? '')) add('block', block, block.id); });
  for (const panel of doc.panels ?? []) if (panel.placement?.kind === 'page' && canvasOfPanel(doc, panel) === (canvasId ?? '')) add('panel', panel, panel.placement.blockId ?? panel.id);
  const placed = arrange(items, { columns: FREE_UNITS, capacity: 100 });
  const boxes = new Map(items.map((item) => {
    const at = placed.get(item.key);
    return [item.key, { id: item.key, kind: item.kind, x: tidy((at.track - 1) / FREE_UNITS * 100), y: tidy(at.top), width: tidy(at.span / FREE_UNITS * 100), height: tidy(at.tall), content: tidy(item.content) }];
  }));
  // A widget pinned to the view is on no page: it stands over whichever page shows, where the
  // window has it now. So it is in the way on every page, and is never stored with one.
  for (const panel of doc.panels ?? []) {
    const seen = page.nodes?.get(panel.id);
    if (panel.placement?.kind === 'workspace' && seen?.pinned && !page.skip?.has(panel.id)) boxes.set(panel.id, { id: panel.id, kind: 'panel', pinned: true, x: seen.x, y: seen.y, width: seen.width, height: seen.height, content: seen.height });
  }
  return boxes;
}
// What a tool needs of the page a block is on, for its boxes: the blocks that stand there with
// it, what the window has measured, and the type it sets text in (seen: the window's measure).
function pageFor(doc, blockId, seen, ignore) {
  const { windowPages, pageOfBlock } = require('./window-pages.cjs');
  const sheet = blockId ? pageOfBlock(windowPages(doc, seen?.pages), blockId) : null;
  return { ids: sheet ? new Set(sheet.blocks.map((block) => block.id)) : null, nodes: new Map((seen?.nodes ?? []).map((node) => [node.id, node])), type: seen?.type, height: seen?.height, ignore };
}
// The box of one node, computed now (after a tool placed it): its rect, whether its content
// fits, and where it differs from what the call asked for (asked: its x, y, width, height).
function boxNow(doc, canvasId, kind, record, seen, asked = {}) {
  const box = boxesOf(doc, canvasId, pageFor(doc, kind === 'panel' ? record.placement?.blockId : record.id, seen)).get(record.id);
  if (!box) return {};
  const why = { x: 'it was moved to stay on the page', y: 'another node stands there, so it stands under it', width: 'it was made to fit the page\'s width', height: 'a box is no taller than the room under its y' };
  const changes = ['x', 'y', 'width', 'height'].filter((key) => Number.isFinite(asked[key]) && !(key === 'height' && asked[key] === 0) && Math.abs(asked[key] - box[key]) > .6)
    .map((key) => key + ' was asked as ' + asked[key] + ' and is ' + box[key] + ': ' + why[key] + '.');
  return { rect: rectOf(box), ...fitOf(box), ...(changes.length ? { changes } : {}) };
}
// A box as a tool gives it.
const rectOf = (box) => (box ? { x: box.x, y: box.y, width: box.width, height: box.height } : undefined);
// A box whose content does not fit it, as a tool is told of it. Only for content that has an end
// (a block: text, a list, a table, a picture, a formula): a widget may hold what goes on (a log,
// a list that grows) and scrolls inside its box by design.
function fitOf(box) {
  if (box?.kind !== 'block' || !(box.content > box.height + .5)) return {};
  const room = tidy(100 - box.y);
  return { doesNotFit: { height: box.height, contentHeight: box.content,
    do: 'The content of this node is taller than its box and is cut off (scrolled inside it). ' + (box.content <= room
      ? 'Make it fit: give it height ' + box.content + ' or more (there are ' + room + ' to the foot of the page from its y), or height 0 to be as tall as its content, moving what stands under it.'
      : 'It is taller than the room on its page from where it stands: split it into two nodes (canvas.revise the first part, canvas.write the rest beside or under it, or on the next page), make it wider, set it in textColumns, or move it up.') } };
}
// Nothing a tool places may lie over another free node of the page. page: as boxesOf takes it,
// with ignore: ids placed by the same call. Throws, saying what is in the way and where there is room.
function clear(tool, doc, kind, record, canvasId, asked, page) {
  if (asked.y === undefined) return;   // under the free node before it: the layout finds the room
  const mine = { x: tidy(asked.x), y: tidy(asked.y), width: tidy(asked.width) };
  const measured = page.nodes?.get(record.id);
  const tall = asked.height ?? measured?.height ?? (kind === 'block' ? estimated(record, mine.width, page) : LEAST);
  if (asked.height !== undefined && mine.y + tall > 100.5) throw Error(tool + ': y ' + mine.y + ' and height ' + tidy(tall) + ' reach past the foot of the page (100)');
  const box = { x0: mine.x, x1: mine.x + mine.width, y0: mine.y, y1: mine.y + tall };
  const others = [...boxesOf(doc, canvasId, { ...page, skip: new Set([record.id, ...(page.ignore ?? [])]) }).values()];
  const over = others.filter((other) => box.x0 < other.x + other.width - .5 && other.x < box.x1 - .5 && box.y0 < other.y + other.height - .5 && other.y < box.y1 - .5);
  if (!over.length) return;
  const below = tidy(Math.max(...over.map((other) => other.y + other.height)));
  throw Error(tool + ': a box at x ' + mine.x + ', y ' + mine.y + ', width ' + mine.width + ', height ' + tidy(tall) + ' would lie over ' + over.map((other) => (other.pinned ? 'the pinned widget ' : other.kind + ' ') + other.id).join(', ') +
    '. Nothing overlaps on a page. What stands on this page: ' + JSON.stringify(others.map(({ id, x, y, width, height, pinned }) => ({ id, x, y, width, height, ...(pinned ? { pinned: true } : {}) }))) +
    '. There is room ' + (below + tall <= 100.5 ? 'below it from y ' + below : 'only if something is moved or made smaller (x, y, width and height of any node can be changed), or on another page') + ', or beside it where no x range is taken.');
}

// Turn and mirror a free block or panel (in place, in doc). rotate: degrees clockwise (0:
// upright); mirror: 'h', 'v', 'hv' or 'none'.
function turnTo(tool, doc, kind, record, canvasId, { rotate, mirror }) {
  if (!placeOf(doc, kind, record, canvasId)) throw Error(tool + ': rotate and mirror are for a thing that stands free on the page: give it a place (x, y, width) too, or first');
  if (rotate !== undefined && !Number.isFinite(rotate)) throw Error(tool + ': rotate is degrees clockwise, such as 90, -90 or 180 (0: upright)');
  if (mirror !== undefined && !['none', 'h', 'v', 'hv'].includes(mirror)) throw Error(tool + ': mirror is h (left to right), v (top to bottom), hv (both) or none');
  let next = rotate !== undefined ? turned(kind, record, { to: wholeTurn(rotate) }) : record;
  if (mirror !== undefined) {
    const holder = kind === 'panel' ? { ...next.placement } : { ...next };
    delete holder.flip;
    if (mirror !== 'none') holder.flip = mirror;
    next = kind === 'panel' ? { ...next, placement: holder } : holder;
  }
  if (kind === 'panel') record.placement = next.placement;
  else { delete record.turn; delete record.flip; if (next.turn) record.turn = next.turn; if (next.flip) record.flip = next.flip; }
}

// Back into the text: it has no place of its own any more, and is where its place in the order
// of the text is. (Upright again, and its text in the page's columns.)
function putAnywhere(kind, record) {
  const holder = kind === 'panel' ? record.placement : record;
  for (const key of ['place', 'cell', 'region', 'at', 'turn', 'flip']) delete holder[key];
  if (kind === 'block') delete record.columns;
}

module.exports = { askedPlace, anyPlace, canvasOfBlock, canvasOfPanel, layoutOf, placeOf, putAnywhere, putAt, boxesOf, boxNow, pageFor, rectOf, fitOf, textFrame, turnTo };
