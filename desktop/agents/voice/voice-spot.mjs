// Where the floating voice widget stands so that it is over nothing written or drawn on the
// page. It has a home (where the user put it, or the right edge halfway down); when what is on
// the page comes under it there, it flies to the nearest place that is clear, and back home once
// home is clear again. Pure: the window gives the boxes (main.mjs placeVoice).
//
// home: { cx, cy }, its centre in pixels of the page. shape: { radius, below }: how far it
// reaches from its centre to the sides and up (radius) and down (below: its log hangs under
// it). bounds: { span, high }, the page. rects: what is on the page, each { left, top, right,
// bottom }. Returns { cx, cy }: home when it is clear, or when nowhere is.
const GAP = 8;      // the room kept between the widget and what is on the page
const STEP = 12;    // how finely places are tried

const boxAt = (cx, cy, shape) => ({ left: cx - shape.radius, top: cy - shape.radius, right: cx + shape.radius, bottom: cy + shape.below });
const over = (a, b) => a.left < b.right + GAP && b.left < a.right + GAP && a.top < b.bottom + GAP && b.top < a.bottom + GAP;
export const clearAt = (cx, cy, shape, rects) => { const box = boxAt(cx, cy, shape); return !rects.some((rect) => over(box, rect)); };

export function clearSpot(home, shape, bounds, rects) {
  const clamp = (value, least, most) => Math.min(Math.max(least, most), Math.max(least, value));
  const x0 = shape.radius, x1 = bounds.span - shape.radius, y0 = shape.radius, y1 = bounds.high - shape.below;
  const start = { cx: clamp(home.cx, x0, x1), cy: clamp(home.cy, y0, y1) };
  if (!rects.length || clearAt(start.cx, start.cy, shape, rects)) return start;
  // The places tried: a grid over the page, and the lines just clear of each box's edges (so a
  // gap exactly as large as the widget is found).
  const xs = new Set([start.cx, x0, x1]), ys = new Set([start.cy, y0, y1]);
  for (let x = x0; x <= x1; x += STEP) xs.add(x);
  for (let y = y0; y <= y1; y += STEP) ys.add(y);
  for (const rect of rects) {
    xs.add(rect.left - GAP - shape.radius); xs.add(rect.right + GAP + shape.radius);
    ys.add(rect.top - GAP - shape.below); ys.add(rect.bottom + GAP + shape.radius);
  }
  let best = null;
  for (const cy of ys) {
    if (cy < y0 || cy > y1) continue;
    for (const cx of xs) {
      if (cx < x0 || cx > x1) continue;
      const far = (cx - start.cx) ** 2 + (cy - start.cy) ** 2;
      if (best && far >= best.far) continue;
      if (clearAt(cx, cy, shape, rects)) best = { cx, cy, far };
    }
  }
  return best ? { cx: best.cx, cy: best.cy } : start;
}
