// A chapter is a run of canvases, and a canvas a run of blocks: the space they are laid out in.
// Blocks never flow from one canvas into the next: each canvas begins on a fresh screen, and what
// does not fit its screen goes on onto the next screen of the same canvas.
//
// Which canvas a block is in is a property of the block (`canvas`, an id). The chapter's first
// canvas has none: a block with no canvas is in the canvas of the block before it, so a book from
// before canvases is one canvas, and a block written into a canvas is in it. A canvas is the run
// of its blocks, in the chapter's order: an id met again after another canvas is taken as the
// canvas it stands in (a canvas is never in two places). Nothing about where a canvas or its
// blocks stand is kept: that is the layout's, from the window and the settings.
//
// Shared by the window (main.mjs) and the host (canvas.cjs), so both see the same canvases.

export const MAX_CANVAS_ID = 64;

// The canvas each block is in, in order: '' for the chapter's first canvas.
export function canvasIds(blocks) {
  const out = [];
  const closed = new Set();
  let current = '';
  for (const block of blocks) {
    const asked = typeof block?.canvas === 'string' ? block.canvas : null;
    if (asked !== null && asked !== current && !closed.has(asked)) {
      closed.add(current);
      current = asked;
    }
    out.push(current);
  }
  return out;
}

// The canvases of a chapter: [{ id ('' for the first), from, to (block indices, to exclusive) }].
export function canvasRuns(blocks) {
  const ids = canvasIds(blocks);
  const runs = [];
  ids.forEach((id, index) => {
    if (!runs.length || runs.at(-1).id !== id) runs.push({ id, from: index, to: index + 1 });
    else runs.at(-1).to = index + 1;
  });
  return runs;
}

// Write each block's canvas as it is (the first canvas's blocks have none), so that moving or
// taking away a canvas's first block leaves the others where they are. True when one changed.
export function settleCanvases(blocks) {
  const ids = canvasIds(blocks);
  let changed = false;
  blocks.forEach((block, index) => {
    const id = ids[index];
    if (id === '' && 'canvas' in block) { delete block.canvas; changed = true; }
    else if (id !== '' && block.canvas !== id) { block.canvas = id; changed = true; }
  });
  return changed;
}

// Put a block in a canvas ('' or null: the first).
export function putInCanvas(block, id) {
  if (id) block.canvas = id;
  else delete block.canvas;
  return block;
}

// A new canvas's id.
export function newCanvasId() {
  const random = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
  return 'canvas-' + random;
}

// ---------- a canvas's own layout ----------
// Kept with the chapter, by canvas id ('' for the first): what it does not name is the book's
// (the workspace settings). columns: how many columns its text is set in, to a page; columnGap
// and pageMargin as multiples of the normal spacing, columnPadding in pixels, as the settings
// have them. (separate, grid, free and tracks: what an older canvas said of its kind. Accepted
// where a book has them, and read only to find where its things were put: placements.mjs.)
const CANVAS_LAYOUT = {
  columns: { min: 1, max: 24, integer: true },
  columnGap: { min: 0, max: 4 },
  columnPadding: { min: 0, max: 80 },
  pageMargin: { min: 0, max: 4 },
};
// The page's text is a block on the page like any other: where it stands and how large it is
// (layout.frame: { x, w, at, h }, shares of the page's width and height; none: it fills the
// page), and how many columns it sets its text in (layout.columns). What does not fit in it
// goes on in the same block on the next page.
export const FULL_FRAME = Object.freeze({ x: 0, w: 1, at: 0, h: 1 });
const LEAST_FRAME = 0.15;   // the least share of the page a text block is wide or tall
export function frameRefusal(frame) {
  if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return 'frame is { x, w, at, h }: shares of the page, 0 to 1';
  for (const key of Object.keys(frame)) if (!['x', 'w', 'at', 'h'].includes(key)) return 'unknown frame field ' + key;
  for (const key of ['x', 'w', 'at', 'h']) if (typeof frame[key] !== 'number' || !Number.isFinite(frame[key]) || frame[key] < 0 || frame[key] > 1) return 'frame.' + key + ' is a share of the page, from 0 to 1';
  if (frame.w < LEAST_FRAME || frame.h < LEAST_FRAME) return 'a text block is at least ' + LEAST_FRAME + ' of the page wide and tall';
  if (frame.x + frame.w > 1.0005 || frame.at + frame.h > 1.0005) return 'the text block is on the page: x + w and at + h are at most 1';
  return '';
}
// A canvas's text block as it stands: its own frame, or the whole page.
export const frameOf = layout => (layout?.frame && !frameRefusal(layout.frame) ? layout.frame : FULL_FRAME);
// A frame brought onto the page, at least the least size, to four decimals; null for one that
// fills the page (it is not kept: the page is its place).
export function tidyFrame(frame) {
  const round = value => Math.round(value * 10000) / 10000;
  const w = Math.max(LEAST_FRAME, Math.min(1, frame.w)), h = Math.max(LEAST_FRAME, Math.min(1, frame.h));
  const next = { x: round(Math.max(0, Math.min(1 - w, frame.x))), w: round(w), at: round(Math.max(0, Math.min(1 - h, frame.at))), h: round(h) };
  return next.x === 0 && next.at === 0 && next.w === 1 && next.h === 1 ? null : next;
}
// Why a canvas's layout cannot be kept, or ''.
export function layoutRefusal(layout) {
  if (!layout || typeof layout !== 'object' || Array.isArray(layout)) return 'a canvas layout is an object';
  for (const [key, value] of Object.entries(layout)) {
    if (key === 'separate' || key === 'grid' || key === 'free') { if (typeof value !== 'boolean') return key + ' is true or false'; continue; }
    if (key === 'tracks') {
      if (!Array.isArray(value) || value.length < 1 || value.length > 24 || !value.every(share => typeof share === 'number' && Number.isFinite(share) && share >= .1 && share <= 10))
        return 'tracks is a list of 1 to 24 shares, each from 0.1 to 10';
      continue;
    }
    if (key === 'frame') { const why = frameRefusal(value); if (why) return why; continue; }
    const rule = CANVAS_LAYOUT[key];
    if (!rule) return 'unknown canvas layout setting ' + key + ' (columns, frame, columnGap, columnPadding, pageMargin)';
    if (typeof value !== 'number' || !Number.isFinite(value) || value < rule.min || value > rule.max || (rule.integer && !Number.isInteger(value)))
      return key + ' must be ' + (rule.integer ? 'a whole number' : 'a number') + ' from ' + rule.min + ' to ' + rule.max;
  }
  return '';
}
// The layouts of the canvases a chapter has, and of no other (a canvas gone takes its layout).
export function keptLayouts(blocks, layouts) {
  const out = {};
  if (!layouts || typeof layouts !== 'object') return out;
  for (const { id } of canvasRuns(blocks)) if (layouts[id] && Object.keys(layouts[id]).length) out[id] = { ...layouts[id] };
  return out;
}

// ---------- what an older canvas placed by column, or by cell ----------
// An older canvas could have separate columns (a block's `region`: the column it was in) or be a
// grid (a node's `cell`: { col, colSpan }). Neither is made any more; a book that has them shows
// each node where it was (placements.mjs authored reads them with the two helpers below).
export const MAX_REGION = 8;
// The widths of a page's columns as shares of all of them (summing to 1): the canvas's tracks when
// it has separate columns and as many tracks as columns, else equal.
export function trackShares(layout, columns) {
  const tracks = (layout?.separate === true || layout?.grid === true) && Array.isArray(layout.tracks) && layout.tracks.length === columns ? layout.tracks : null;
  const weights = tracks ?? Array.from({ length: columns }, () => 1);
  const total = weights.reduce((sum, share) => sum + share, 0) || 1;
  return weights.map(share => share / total);
}

// (row and rowSpan: of a still older grid, which had rows.)
export function cellRefusal(cell) {
  if (!cell || typeof cell !== 'object' || Array.isArray(cell)) return 'a cell is { col, colSpan? }';
  for (const [key, value] of Object.entries(cell)) {
    if (!['col', 'row', 'colSpan', 'rowSpan'].includes(key)) return 'unknown cell field ' + key;
    if (!Number.isInteger(value) || value < 1 || value > (key.startsWith('col') ? 24 : 48)) return key + ' must be a whole number from 1 to 24';
  }
  return Number.isInteger(cell.col) ? '' : 'a cell has a col';
}

// How many columns of cells an older grid had (its own columns, or 12).
export const gridColumns = layout => (Number.isInteger(layout?.columns) && layout.columns >= 2 ? layout.columns : 12);

// ---------- a page and what stands free on it ----------
// A canvas is its text, which flows through the columns of its pages (layout.columns: the one
// setting of that text; the book's where the canvas has none), and what was put somewhere on a
// page over it (a free node: canvas/layout/placements.mjs). A free node is measured across in
// thousandths of the page's width: where it starts (a track, from 1) and how many it is wide.
// Fine enough to be anywhere; whole numbers, so that places compare and add up exactly.
export const FREE_UNITS = 1000;
// How wide a free node with no width of its own is: half the page.
export const FREE_SPAN = FREE_UNITS / 2;

// A canvas's layout changed (by the user's menu and wheel, and by canvas.layout): `patch` over
// what it sets itself (null: no longer set; reset: only what the patch gives). What an older
// canvas said of its kind (separate columns, a grid, free) is not kept: there is one kind.
export function changedLayout(own = {}, patch = {}, reset = false) {
  const next = reset ? {} : { ...own };
  for (const [key, value] of Object.entries(patch)) { if (value === null || value === undefined) delete next[key]; else next[key] = value; }
  for (const key of ['free', 'grid', 'separate', 'tracks']) delete next[key];
  return next;
}
