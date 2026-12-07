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

// The page's own size, from the document's settings and nothing of the window: two columns, each
// `COLUMN_EM` of the body font wide and `LINES` of its lines tall.
export const PER_PAGE = 2;
const COLUMN_EM = 26;
const LINES = 44;
export function pageSize({ fontSize = 17, lineHeight = 1.5 } = {}) {
  return { columnWidth: Math.round(COLUMN_EM * fontSize), columnHeight: Math.round(LINES * fontSize * lineHeight) };
}
