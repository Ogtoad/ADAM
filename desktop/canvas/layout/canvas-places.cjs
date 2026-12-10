// What an agent's tools say about, and do with, the places of things on a page (placements.mjs).
// A page is its text, which flows from column to column and on to the next page, and what stands
// free over it:
//
//   in the text   a block with no place of its own. Where it is, is its place in the order of the
//                 text (after and before, canvas.move); the window sets it in the page's columns.
//   free          a block or a panel with a place: { column, span, at }. Across, the page is
//                 measured in twelve columns (the soft grid things line up on in the window):
//                 column is where it starts (1 to 12; 4.5 is half way through the fourth), span
//                 how many it is wide. at is where its top is, a share of the page's height
//                 (0 to 1; left out: under the free thing before it). It may be turned (rotate)
//                 and mirrored. It is on the page its place in the order of the text is on.
const { FREE_UNITS, canvasIds, canvasRuns, frameOf, settleCanvases, tidyFrame } = require('../blocks/canvases.mjs');
const { authored, place, turnOf, turned, wholeTurn } = require('./placements.mjs');

const MEASURE = 12;   // the columns a page is measured in across, for tools
const tidy = (value) => Math.round(value * 100) / 100;
// A page's own units across (thousandths of its width) and the twelve columns tools speak in.
const toColumn = (track) => tidy((track - 1) / FREE_UNITS * MEASURE + 1);
const toSpan = (tracks) => tidy(tracks / FREE_UNITS * MEASURE);
const toTrack = (column) => Math.max(1, Math.min(FREE_UNITS, Math.round((column - 1) / MEASURE * FREE_UNITS) + 1));
const toTracks = (span) => Math.max(1, Math.round(span / MEASURE * FREE_UNITS));

// A canvas, as a tool gives it: its number in the chapter, and its text block: the node the
// page's text is, where it stands on the page (in the twelve columns across; at and height as
// shares of the page's height) and how many columns it sets its text in.
function layoutOf(doc, canvasId) {
  const own = doc.canvases?.[canvasId ?? ''] ?? {};
  const number = canvasRuns(doc.blocks).findIndex((run) => run.id === (canvasId ?? '')) + 1 || 1;
  const frame = frameOf(own);
  return { canvas: number, textBlock: { column: tidy(frame.x * MEASURE + 1), span: tidy(frame.w * MEASURE), at: frame.at, height: frame.h, textColumns: own.columns ?? 2 } };
}
// The text block put somewhere (what a tool asked: column, span, at, height; the rest stays): the
// frame to keep, or null when it fills the page.
function textFrame(tool, own, asked) {
  const was = frameOf(own);
  for (const [key, most] of [['column', MEASURE + 1], ['span', MEASURE], ['at', 1], ['height', 1]])
    if (asked[key] !== undefined && !(Number.isFinite(asked[key]) && asked[key] >= (key === 'column' ? 1 : 0) && asked[key] <= most)) throw Error(tool + ': textBlock.' + key + ' is ' + (key === 'column' ? 'where it starts, 1 to 12' : key === 'span' ? 'how many of the 12 columns it is wide' : 'a share of the page\'s height, 0 to 1'));
  const next = tidyFrame({ x: asked.column !== undefined ? (asked.column - 1) / MEASURE : was.x, w: asked.span !== undefined ? asked.span / MEASURE : was.w, at: asked.at ?? was.at, h: asked.height ?? was.h });
  return next;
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
  const at = authored('free', kind, record, doc.canvases?.[canvasId ?? ''] ?? {});
  if (at.track === null) return undefined;
  // (rotate: degrees clockwise about its middle; mirror: h left to right, v top to bottom, hv both.)
  const { turn, flip } = turnOf(kind, record);
  return { column: toColumn(at.track), span: toSpan(at.span), ...(at.at !== null ? { at: at.at } : {}), ...(turn ? { rotate: turn } : {}), ...(flip ? { mirror: flip } : {}) };
}

// What a tool was asked: { column, span, at } (with the older col and colSpan). Throws on a
// value that is no place.
function askedPlace(tool, a) {
  const column = a.column ?? a.col;
  const span = a.span ?? a.colSpan;
  if (column !== undefined && !(Number.isFinite(column) && column >= 1 && column < MEASURE + 1)) throw Error(tool + ': column is where it starts, from 1 to ' + MEASURE + ' (the page is twelve columns across)');
  if (span !== undefined && !(Number.isFinite(span) && span > 0 && span <= MEASURE)) throw Error(tool + ': span is how many of the page\'s ' + MEASURE + ' columns it is wide');
  if (a.at !== undefined && !(Number.isFinite(a.at) && a.at >= 0 && a.at <= 1)) throw Error(tool + ': at is a share of the page\'s height, from 0 to 1');
  return { column, span, at: a.at };
}
const anyPlace = (asked) => asked.column !== undefined || asked.span !== undefined || asked.at !== undefined;

// Put a block or a panel somewhere on its page (in place, in doc): it stands free there. What
// is not asked stays as it was put before; one that was in the text needs a column, and is half
// the page wide unless a span is given. Returns its place.
function putAt(tool, doc, kind, record, canvasId, asked) {
  const was = placeOf(doc, kind, record, canvasId) ?? {};
  const column = asked.column ?? was.column;
  if (!column) throw Error(tool + ': give the column (1 to ' + MEASURE + ') it starts in: it is in the text, where its place is its place in the order of the text');
  const most = tidy(MEASURE - column + 1);
  const span = asked.span ?? Math.min(was.span ?? MEASURE / 2, most);
  if (span > most + .001) throw Error(tool + ': from column ' + column + ' there is room for ' + most + ' of the ' + MEASURE);
  const at = asked.at ?? was.at;
  settleCanvases(doc.blocks);
  // (A panel that is not on this canvas yet is anchored to its first block.)
  const anchor = kind === 'panel' && (record.placement?.kind !== 'page' || canvasOfPanel(doc, record) !== (canvasId ?? '') || !record.placement.blockId)
    ? { blockId: doc.blocks.find((block, index) => canvasIds(doc.blocks)[index] === (canvasId ?? ''))?.id, flow: 'after' } : null;
  place('free', kind, record, { track: toTrack(column), span: Math.min(toTracks(span), FREE_UNITS - toTrack(column) + 1), at }, anchor);
  return placeOf(doc, kind, record, canvasId);
}

// Turn and mirror a free block or panel (in place, in doc). rotate: degrees clockwise (0:
// upright); mirror: 'h', 'v', 'hv' or 'none'.
function turnTo(tool, doc, kind, record, canvasId, { rotate, mirror }) {
  if (!placeOf(doc, kind, record, canvasId)) throw Error(tool + ': rotate and mirror are for a thing that stands free on the page: give it a column (and a span) too, or first');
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

module.exports = { askedPlace, anyPlace, canvasOfBlock, canvasOfPanel, layoutOf, placeOf, putAnywhere, putAt, textFrame, turnTo };
