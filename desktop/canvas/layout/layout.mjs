import { pageRect } from './scale.mjs';
// Layout containers: how wide a panel is in columns, how its size and padding are painted, and
// how the workspace's container settings (page width and margin, column gap and padding) are
// applied to the canvas. Pure helpers here; the interactions are in resize.mjs and outlines.mjs.

// The most columns a panel may cover: as many as a layout can have (host/panel-layout.cjs LIMITS.span).
export const MAX_SPAN = 8;

// How many columns a panel covers in a layout of `columns`: never more than there are.
export function spanOf(placement, columns) {
  const asked = Number.isInteger(placement?.columnSpan) ? placement.columnSpan : 1;
  return Math.max(1, Math.min(asked, MAX_SPAN, columns));
}

// The 1-based column a panel starts in: a wide panel that would run off the right edge starts
// further left, so a two-column panel stored in the last column covers the last two.
export function startOf(column, span, columns) {
  return Math.max(1, Math.min(column, columns - span + 1));
}

// How many adjacent columns something of a natural width needs (a table: its width comes from its
// content): the fewest whose width, gutters included, holds it; never more than max.
export function spanFor(natural, columnWidth, gutter, max) {
  if (!(natural > columnWidth + 1) || max < 2) return 1;
  const needed = Math.ceil((natural - columnWidth - 1) / Math.max(1, columnWidth + gutter)) + 1;
  return Math.max(1, Math.min(max, needed));
}


// After a resize, where the panel starts: dragging the right edge keeps the left column, the
// left edge keeps the right one.
export function resizedStart(start, span, next, side) {
  return side === 'start' ? start + span - next : start;
}

// How tall a scripted frame is: its content's height, at least the height its spec asks for,
// within what a frame may be.
const FRAME_HEIGHT = { min: 24, max: 4000 };
export function frameHeight(content, asked) {
  const least = Number.isFinite(asked) ? asked : 0;
  return Math.max(FRAME_HEIGHT.min, Math.min(FRAME_HEIGHT.max, Math.max(least, Math.ceil(content))));
}

// A panel's padding, from its placement.
// (Its height is its content's: the box fits around what it holds, capped at its column.)
export function paintPanelSize(node, placement) {
  // The scale of its content (Ctrl and the wheel; canvas.css --panel-scale).
  const scale = Number(placement?.scale);
  if (Number.isFinite(scale) && scale !== 1) node.style.setProperty('--panel-scale', String(scale));
  else node.style.removeProperty('--panel-scale');
  const padding = Number(placement?.padding);
  if (Number.isFinite(padding) && padding > 0) node.style.setProperty('--panel-padding', padding + 'px');
  else node.style.removeProperty('--panel-padding');
}

// Whether a panel of this natural height must be capped to fit a column of this capacity (its
// margin below included): the panel then takes the column's height and its body scrolls.
export function needsCap(natural, capacity, margin = 0) {
  return natural + margin > capacity + 1;
}

// Cap a panel at its column's height, or let it go again when its content fits. The natural
// height is what it would be uncapped: its chrome plus its body's whole content (or the body's
// own set height). Returns whether that changed.
export function capPanel(node, capacity, room = 0) {
  const body = node.querySelector(':scope > .panel-body');
  if (!body || node.classList.contains('voice')) return false;
  // Under a stretch (scale.mjs) a panel has room around it, `room` times its height (--box, set
  // when it is measured): what it needs is counted so whether that room is there yet
  // or not, or it would be capped and let go in turns.
  const style = getComputedStyle(node);
  const margin = (Number.parseFloat(style.marginBottom) || 0) - (node.dataset.capped === 'true' ? 0 : room * (Number.parseFloat(style.getPropertyValue('--box')) || 0));
  const natural = node.offsetHeight - body.offsetHeight + body.scrollHeight;
  // A panel that something floating in its column pushed down (the voice widget's wrap, when too
  // little width is left beside it) has only the rest of the column below that.
  const left = roomBelowFloat(node, capacity);
  const capped = needsCap(natural * (1 + room), left, margin);
  const before = node.style.getPropertyValue('--panel-room');
  const now = left < capacity ? Math.round(left) + 'px' : '';
  if (now) node.style.setProperty('--panel-room', now); else node.style.removeProperty('--panel-room');
  if (capped === (node.dataset.capped === 'true')) return now !== before;
  if (capped) node.dataset.capped = 'true';
  else delete node.dataset.capped;
  return true;
}

// A panel is fitted into the room below where it starts, since its column never scrolls. This is
// the least it is given however little room is left: enough for its header and a few lines.
const LEAST_ROOM = 120;

// The height left for a panel in its column: all of it, or, when the panel starts lower than the
// end of what comes before it (it was moved below a float), what is left from where it starts.
function roomBelowFloat(panel, capacity) {
  // A panel over several columns is laid over them; its place in the text is the slot kept for it
  // in its first column (.panel-space), and that slot is what has room or not.
  const node = panel.parentElement?.classList?.contains('column') ? panel
    : [...(panel.parentElement?.querySelectorAll?.(':scope > .column > .panel-space') ?? [])].find(slot => slot.dataset.spaceFor === panel.dataset?.panelId);
  const column = node?.parentElement;
  if (!column?.classList?.contains('column')) return capacity;
  const flow = (item) => item && !item.hidden && !/\bvoice-wrap(-spacer)?\b/.test(item.className);
  let before = node.previousElementSibling;
  while (before && !flow(before)) before = before.previousElementSibling;
  const columnBox = pageRect(column);
  const start = columnBox.top + column.clientTop + (Number.parseFloat(getComputedStyle(column).paddingTop) || 0) - column.scrollTop;
  const expected = before ? pageRect(before).bottom + (Number.parseFloat(getComputedStyle(before).marginBottom) || 0) : start;
  const top = pageRect(node).top;
  if (top - expected > 2) return Math.max(LEAST_ROOM, capacity - (top - start));
  // Text above it in the column: it has what is left below the text.
  return top - start > 2 ? Math.max(LEAST_ROOM, capacity - (top - start)) : capacity;
}

// The workspace's container settings, applied to the canvas.
export function paintLayout(canvas, config) {
  const style = canvas.style;
  style.setProperty('--gutter', 'calc(var(--gutter-base) * ' + (config.columnGap ?? 1) + ')');
  style.setProperty('--page-margin', 'calc(var(--gutter-base) * ' + (config.pageMargin ?? 1) + ')');
  style.setProperty('--column-padding', (config.columnPadding ?? 0) + 'px');
  style.maxWidth = (config.pageWidth ?? 100) + '%';
  canvas.dataset.ctrlScroll = config.ctrlScrollAdjusts ?? 'size';
}

// What the wheel changes while the layout key is held, by the region under the pointer
// (outlines.mjs regionAt). Over content it scales it (`size`): the page as it is drawn, from the
// room beside it; the document's text, over a column; a panel's content region. Over the room
// around content it changes that room (`padding`): the page's margin, a column's padding, a
// panel's padding; and over the gap between two columns, the gap (`gap`). Text is the document's
// as a whole: one paragraph is not scaled by itself. Each entry names the setting, where it is
// kept (the workspace config or the panel's placement), its step per wheel notch, its range, and
// how it reads.
export const ADJUSTERS = {
  page: {
    size: { key: 'pageWidth', store: 'config', step: 2, min: 40, max: 100, label: 'Page scale', show: v => Math.round(v) + '% of the window' },
    padding: { key: 'pageMargin', store: 'canvas', step: .1, min: 0, max: 4, label: 'Page margin', show: v => v.toFixed(1) + '×' },
  },
  // Over a column, how many columns the canvas has; the gap and the padding are the canvas's too
  // (canvases.mjs). (The text size is the book's, in Settings.)
  column: {
    count: { key: 'columns', store: 'canvas', step: 1, min: 1, max: 4, label: 'Columns', show: v => Math.round(v) + (Math.round(v) === 1 ? ' column' : ' columns') },
    gap: { key: 'columnGap', store: 'canvas', step: .1, min: 0, max: 4, label: 'Column gap', show: v => v.toFixed(1) + '×' },
    padding: { key: 'columnPadding', store: 'canvas', step: 2, min: 0, max: 80, label: 'Column padding', show: v => Math.round(v) + 'px' },
  },
  // The content of a node, with the layout key (not the size key): a block's (a paragraph, a
  // picture, a table, …) or a panel's, scaled. A picture's 1 is a column wide at most; its block's
  // width is not its size (canvas.css).
  node: {
    block: { key: 'scale', store: 'block', step: .1, min: .2, max: 4, label: 'Size', show: v => Math.round(v * 100) + '%' },
    panel: { key: 'scale', store: 'placement', step: .1, min: .5, max: 3, label: 'Size', show: v => Math.round(v * 100) + '%' },
  },
  panel: {
    padding: { key: 'padding', store: 'placement', step: 2, min: 0, max: 120, label: 'Panel padding', show: v => Math.round(v) + 'px' },
  },
};

// One adjustment: steps notches from value, kept in range and rounded to the step.
export function adjust(adjuster, value, steps) {
  const next = Math.min(adjuster.max, Math.max(adjuster.min, value + steps * adjuster.step));
  const digits = adjuster.step < 1 ? 2 : 0;
  return Number(next.toFixed(digits));
}
