// Placements: what is put on a canvas, whatever it holds. A paragraph, a picture, a table (a
// block) and a widget (a panel) differ in what is in them; on a canvas each is one thing with a
// place, and a move is one operation for all of them. This module is that one place and that one
// move, for the nodes that stand by themselves on a page (free nodes); in the
// canvas whose text flows, a move is an insertion in the order of the text (move-set.mjs).
//
// A position is { track, span, at }: where it starts across the page and how wide it is, in
// thousandths of the page's width (canvases.mjs FREE_UNITS), and where its top is (a share of the
// page's height, 0 to 1). It is stored with the node as `place: { x, w }` (shares of the width)
// and `at`: on a block itself, on a panel in its placement.
//
// What is stored is what was asked for (authored). What the page shows may differ (pushed down
// under another node, or with no place of its own yet): the layout works that out, and a move
// starts from what is shown.
import { FREE_UNITS, gridColumns, trackShares } from '../blocks/canvases.mjs';

const round = value => Math.round(value * 1000) / 1000;

// The position stored with a free block or panel, in the page's units across (tracks:
// thousandths of its width, canvases.mjs FREE_UNITS). A part that is not stored is null.
// layout: the canvas's own, for what an older canvas placed by column or by cell: a cell of a
// grid of N is that share of the page, and a column of separate columns is that column's.
export function authored(kind, record, layout = {}) {
  const from = kind === 'panel' ? record.placement ?? {} : record;
  const at = Number.isFinite(from.at) ? from.at : null;
  // (tall: the height it was given, a share of the page's height; null: as tall as its content.)
  const tall = Number.isFinite(from.place?.h) && from.place.h > 0 ? from.place.h : null;
  const tracks = (x, w) => { const span = Math.max(1, Math.min(FREE_UNITS, Math.round(w * FREE_UNITS))); return { track: Math.max(1, Math.min(FREE_UNITS - span + 1, Math.round(x * FREE_UNITS) + 1)), span, at, ...(tall ? { tall } : {}) }; };
  if (from.place) return tracks(from.place.x, from.place.w);
  if (from.cell) { const count = gridColumns(layout); return tracks((from.cell.col - 1) / count, (from.cell.colSpan ?? 1) / count); }
  if (Number.isInteger(from.region) && layout.separate === true) {
    const shares = trackShares(layout, layout.columns ?? 2);
    const column = Math.min(shares.length, from.region) - 1;
    const wide = kind === 'block' && record.span === 2 ? shares[column + 1] ?? 0 : 0;
    return tracks(shares.slice(0, column).reduce((sum, share) => sum + share, 0), shares[column] + wide);
  }
  return { track: null, span: null, at };
}
// A node at other tracks (a copy; its height stays): what a width dragged, or a preview, makes of it.
export function withTracks(kind, record, track, span) {
  const kept = (kind === 'panel' ? record.placement?.place : record.place)?.h;
  const spot = { x: Math.round((track - 1) / FREE_UNITS * 10000) / 10000, w: Math.round(span / FREE_UNITS * 10000) / 10000, ...(Number.isFinite(kept) && kept > 0 ? { h: kept } : {}) };
  if (kind === 'panel') { const { cell: _cell, region: _region, ...rest } = record.placement ?? {}; return { ...record, placement: { ...rest, place: spot } }; }
  const { cell: _cell, region: _region, span: _span, ...rest } = record;
  return { ...rest, place: spot };
}

// Where the free nodes of a page stand. A node stands where it was put (`asked`: its top, in the page's pixels); one with no
// height of its own stands under what comes before it in the text, in its columns; one with no
// column either goes down the page in steps of its width, as text does, and on to
// the next when it would pass the foot of the page. One whose place another covers is pushed
// down under it: nothing overlaps.
// nodes, in the order of the text: [{ key, track (from 1) | null, span, asked | null,
//   height: track => its height standing in that column }].
// columns: how many there are; capacity: the page's height; blocked: what stands on the page
// already ({ from, to: tracks from 0, to exclusive; top, bottom }).
// Returns a Map: key → { track, span, top, tall }.
export function arrange(nodes, { columns, capacity = Infinity, blocked = [] }) {
  const taken = blocked.map(box => ({ ...box }));
  const firstFree = (from, to, top, tall) => {
    for (let y = top; ;) {
      const hit = taken.filter(box => box.from < to && from < box.to && box.top < y + tall && y < box.bottom);
      if (!hit.length) return y;
      y = Math.max(...hit.map(box => box.bottom));
    }
  };
  // Those put somewhere first, from the top; then the others, in the order of the text.
  const order = [...nodes.filter(node => node.asked !== null).sort((a, b) => a.asked - b.asked), ...nodes.filter(node => node.asked === null)];
  // (Per column: the top of the last node that chose no height. The next stands under it.)
  const after = Array.from({ length: columns }, () => 0);
  let step = 1;
  const placed = new Map();
  for (const node of order) {
    const span = Math.max(1, Math.min(columns, node.span));
    const last = columns - span + 1;
    let track = Math.max(1, Math.min(last, node.track ?? step));
    const from = () => Math.max(...after.slice(track - 1, track - 1 + span));
    let top = firstFree(track - 1, track - 1 + span, node.asked ?? from(), node.height(track));
    while (node.track === null && node.asked === null && top + node.height(track) > capacity && track + span <= last) {
      step = track += span;
      top = firstFree(track - 1, track - 1 + span, from(), node.height(track));
    }
    const tall = node.height(track);
    if (node.asked === null) for (let c = track - 1; c < track - 1 + span; c++) after[c] = top;
    taken.push({ from: track - 1, to: track - 1 + span, top, bottom: top + tall });
    placed.set(node.key, { track, span, top, tall });
  }
  return placed;
}

// The nodes of a selection moved together: the one that was grabbed (lead) goes to `to`
// ({ track, at }) and the others keep their places beside it. The move is clamped as a group:
// none leaves the canvas's tracks (count) or its height, and none changes its width.
// items: [{ id, track, span, at }], as the page shows them. Returns the same, where they go.
export function translate(items, lead, to, count) {
  const first = items.find(item => item.id === lead) ?? items[0];
  if (!first) return [];
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const lowTrack = 1 - Math.min(...items.map(item => item.track));
  const highTrack = count - Math.max(...items.map(item => item.track + item.span - 1));
  // (A group wider than the canvas: its left edge stays in it.)
  const across = highTrack < lowTrack ? lowTrack : clamp(to.track - first.track, lowTrack, highTrack);
  const lowAt = -Math.min(...items.map(item => item.at));
  const highAt = 1 - Math.max(...items.map(item => item.at));
  const down = highAt < lowAt ? lowAt : clamp(to.at - first.at, lowAt, highAt);
  return items.map(item => ({ ...item, track: item.track + across, at: round(item.at + down) }));
}

// Whether a move leaves everything where it is shown.
export const unmoved = (items, moved) => moved.every((item, index) => item.track === items[index].track && item.at === items[index].at);

// Store a position with a block or a panel (in place). anchor: for a panel that is not on this
// canvas's text yet, the block it is anchored to ({ blockId, flow, rank }).
export function place(kind, record, { track, span, at, tall }, anchor = null) {
  const moved = withTracks(kind, record, track, span);
  // tall: a height given (a share of the page's height), null to be as tall as its content again; left out, as it was.
  const spot = kind === 'panel' ? moved.placement.place : moved.place;
  if (tall === null) delete spot.h; else if (Number.isFinite(tall) && tall > 0) spot.h = Math.round(tall * 10000) / 10000;
  if (kind === 'block') {
    for (const key of ['cell', 'region', 'span']) delete record[key];
    record.place = moved.place;
    if (Number.isFinite(at)) record.at = at; else delete record.at;
    return record;
  }
  const { column: _column, top: _top, starts: _starts, at: _at, ...rest } = moved.placement;
  if (anchor) delete rest.blockId;
  // (A panel on a canvas is one of the things it holds, after the block it is anchored to.)
  record.placement = { ...rest, kind: 'page', flow: rest.flow ?? 'after', ...(anchor ?? {}), ...(Number.isFinite(at) ? { at } : {}) };
  return record;
}

// A move applied to a document (state.blocks, state.panels), all of it at once.
// moves: [{ id, kind, track, span, at, anchor? }]. Returns whether anything changed.
export function applyMoves(state, moves) {
  let changed = false;
  for (const move of moves) {
    const record = move.kind === 'panel' ? state.panels.find(panel => panel.id === move.id) : state.blocks.find(block => block.id === move.id);
    if (!record) continue;
    const before = JSON.stringify(move.kind === 'panel' ? record.placement : [record.place, record.region, record.cell, record.at]);
    place(move.kind, record, move, move.anchor ?? null);
    if (before !== JSON.stringify(move.kind === 'panel' ? record.placement : [record.place, record.region, record.cell, record.at])) changed = true;
  }
  return changed;
}

// ---------- a node turned and mirrored ----------
// A free node can be turned about its middle (`turn`: degrees clockwise, -179 to 180)
// and mirrored (`flip`: 'h' left to right, 'v' top to bottom, 'hv' both). Stored with the node as
// its place is: on a block itself, on a panel in its placement. Its place stays that of the box
// it is drawn in before it is turned: the box is what moves, snaps and is sized.
export const TURN_STEP = 15;   // degrees a notch of the wheel turns it
const holderOf = (kind, record) => (kind === 'panel' ? record.placement ?? {} : record);
export function turnOf(kind, record) {
  const from = holderOf(kind, record);
  return { turn: Number.isFinite(from.turn) ? from.turn : 0, flip: ['h', 'v', 'hv'].includes(from.flip) ? from.flip : '' };
}
// As CSS, for the node's transform ('' when it is neither turned nor mirrored).
export const turnCss = ({ turn, flip }) => [turn ? 'rotate(' + turn + 'deg)' : '', flip.includes('h') ? 'scaleX(-1)' : '', flip.includes('v') ? 'scaleY(-1)' : ''].filter(Boolean).join(' ');
// Degrees brought into -179 to 180, whole.
export const wholeTurn = degrees => { const turn = ((Math.round(degrees) % 360) + 540) % 360 - 180; return turn === -180 ? 180 : turn; };
// A node turned or mirrored (a copy). change: { to: degrees } or { by: degrees } to turn it,
// { flip: 'h' | 'v' } to mirror it that way (again: back), { reset: true } for as it was made.
export function turned(kind, record, change) {
  const now = turnOf(kind, record);
  let { turn, flip } = now;
  if (change.reset) { turn = 0; flip = ''; }
  if (Number.isFinite(change.to)) turn = wholeTurn(change.to);
  if (Number.isFinite(change.by)) turn = wholeTurn(turn + change.by);
  if (change.flip === 'h' || change.flip === 'v') { const has = new Set(flip); if (has.has(change.flip)) has.delete(change.flip); else has.add(change.flip); flip = ['h', 'v'].filter(way => has.has(way)).join(''); }
  const { turn: _turn, flip: _flip, ...rest } = holderOf(kind, record);
  const next = { ...rest, ...(turn ? { turn } : {}), ...(flip ? { flip } : {}) };
  return kind === 'panel' ? { ...record, placement: next } : next;
}
