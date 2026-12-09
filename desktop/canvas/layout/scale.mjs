// The page has a fixed size and the window scales it (docs/plan-flowing-text.md, "a fixed page"):
// the canvas is laid out at its own size and drawn with a transform, so what is on a page does
// not depend on the window. Layout lengths (offsetTop, clientWidth, the heights the layout keeps)
// are in the page's own pixels; what the browser reports of the screen (getBoundingClientRect, a
// pointer's clientX) is in the window's. Code that puts the two together uses these.
let factor = 1;
export const scale = () => factor;
export function setScale(value) { factor = Number.isFinite(value) && value > 0 ? value : 1; }
// A length or coordinate of the screen, in the page's pixels.
export const unscaled = value => value / factor;
// A node's rectangle in the page's pixels: every edge divided by the scale, so differences
// between two of them, and between one and unscaled(pointer), are page lengths.
export function pageRect(node) {
  const r = node.getBoundingClientRect();
  if (factor === 1) return r;
  return { top: r.top / factor, bottom: r.bottom / factor, left: r.left / factor, right: r.right / factor,
    x: r.x / factor, y: r.y / factor, width: r.width / factor, height: r.height / factor };
}

// The page's own size, in its own pixels, and nothing of the window or of the settings: two
// columns, each 442 wide and 1122 tall (26 em by 44 lines of 17 px text at 1.5). The text size is
// a setting of the document: larger text is larger on the same page, and less of it fits.
export const PER_PAGE = 2;
const COLUMN = { columnWidth: 442, columnHeight: 1122 };
export function pageSize() { return COLUMN; }

// Fitting the page to the window without changing what is on it. The width of a column is the
// page's own, so the window's width only chooses the scale. Its height can be met as well: the
// line spacing is stretched or tightened by `r`, within STRETCH, and with it every height on the
// page (text by its line height and the room around it, everything else by room added under it:
// canvas.css, --stretch), so a column holds the same text at any r and is r times as tall.
export const STRETCH = { min: .9, max: 1.14 };
// How `across` pages side by side fit a room: page { per (columns to a page), columnWidth,
// columnHeight, gutter (between columns, and once more between pages), margin (the page's side
// padding), padY (its padding above and below, which does not stretch) }. k: the scale; r: the
// stretch; gap: more room between pages, from what the width has left over; width and height:
// the page area's own size with that.
// The stretch that fills a room's height at scale k.
export function stretchFor(room, page, k, stretchable = true) {
  if (!stretchable) return 1;
  return Math.min(STRETCH.max, Math.max(STRETCH.min, (room.height / k - page.padY) / page.columnHeight));
}
export function fitFor(room, page, across, stretchable = true) {
  const columns = across * page.per;
  const bare = columns * page.columnWidth + (columns - 1) * page.gutter + (across - 1) * page.gutter + 2 * page.margin;
  const low = stretchable ? STRETCH.min : 1;
  // As large as the width allows, or as the height does with the lines at their tightest.
  const k = Math.min(room.width / bare, room.height / (page.padY + low * page.columnHeight));
  const r = stretchFor(room, page, k, stretchable);
  const gap = across > 1 ? Math.max(0, Math.min(2 * page.gutter, (room.width / k - bare) / (2 * (across - 1)))) : 0;
  return { across, k, r, gap, width: bare + (across - 1) * gap, height: page.padY + r * page.columnHeight };
}
// The number of pages across that shows the page largest; of those within a tenth of the
// largest, the most pages.
export function bestFit(room, page, { most = 3, stretchable = true } = {}) {
  const fits = Array.from({ length: most }, (_, index) => fitFor(room, page, index + 1, stretchable));
  const largest = Math.max(...fits.map(fit => fit.k));
  return fits.findLast(fit => fit.k >= largest * .9);
}
