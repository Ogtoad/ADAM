// Everything here is measured in the page's own pixels (scale.mjs): the floats are laid out in them.
import { pageRect, unscaled } from '../../canvas/layout/scale.mjs';
// Text wrapping around the voice widget. The widget floats over the page, so nothing in the
// columns knows it is there. Each column it reaches into gets one invisible float at its own
// edge, shaped like the part of the widget that is really inside the column right now: the
// circle, and the log's stem below it whenever the log has lines. Every line of every block that
// meets that shape is shortened by exactly what the shape takes; lines that do not meet it are
// untouched, and nothing runs underneath. The shape is measured from the page, not estimated,
// and measured again when the widget, its log or a column moves.
//
// The shape is the keyhole exactly, grown by the same clear space all round: the head, the
// stem, and the concave corners where they meet, which are left as they are (no fillet), so a
// line beside the neck is held off by the gap and no more. Where the strip left beside the
// widget is too narrow to set text in, the whole line is taken instead (`min`), so text never
// creeps into a pocket under the head's shoulder.

// The widget's outline as horizontal extents: for a height y (viewport px) the [left, right] it
// covers there, or null. A circle, joined by the stem when the log has lines.
// `stretch`: the head is that many times as tall, about its centre. The page's lines are
// stretched to the window's height (scale.mjs) and every height in a column with them: the room
// kept for the head is too, so about the same text sits beside it at every stretch. The caller
// gives the stretch over its least, so the room is never less than the widget. The stem is not
// stretched: it can be most of a column tall, and stretched about the head's centre its foot
// would run a line or more below the log's, shortening lines that do not meet the widget. (What
// a column holds is the layout's estimate, placeVoice in main.mjs, which stretches on its own.)
export function outlineOf({ circle, log }, gap, stretch = 1) {
  const R = circle.r + gap;
  const tail = log && { left: log.left - gap, right: log.right + gap, top: log.top - gap, bottom: log.bottom + gap, corner: Math.min(log.corner + gap, (log.right - log.left) / 2 + gap) };
  const H = R * stretch;   // the head's half height
  const top = circle.cy - H;
  const bottom = Math.max(circle.cy + H, tail?.bottom ?? -Infinity);
  const at = (y) => {
    let left = Infinity;
    let right = -Infinity;
    const dy = (y - circle.cy) / stretch;
    if (Math.abs(dy) <= R) { const half = Math.sqrt(R * R - dy * dy); left = circle.cx - half; right = circle.cx + half; }
    if (tail && y >= tail.top && y <= tail.bottom) {
      // The foot of the log has rounded corners; its sides are straight.
      const into = y - (tail.bottom - tail.corner);
      const inset = into > 0 ? tail.corner - Math.sqrt(Math.max(0, tail.corner * tail.corner - into * into)) : 0;
      left = Math.min(left, tail.left + inset);
      right = Math.max(right, tail.right - inset);
    }
    return right > left ? [left, right] : null;
  };
  return { top, bottom, at };
}

// The float one column needs: which side, where it starts and how tall it is (px from the top of
// the column's content), how wide, and the edge its text follows as polygon points in the
// float's own box. Null when the widget does not reach into the column. `min` is the narrowest
// strip worth setting text in: where less would be left, the whole line is taken, so the text
// passes below instead of stacking a word per line.
// `line` is the height of a line of the page's text: next to a stretch where the whole line is
// taken, an opening shorter than that cannot hold a line, and the browser would squeeze a
// fragment of a word into it, so such a pocket is closed as well.
export function columnFloat(outline, column, { min = 0, step = 1, line = 0 } = {}) {
  const width = column.right - column.left;
  const rows = [];
  // The edge is sampled exactly, every pixel: the browser takes, for each line box, the widest
  // the polygon gets over the line's height, so the samples need no widening of their own.
  // (Widening each sample to the widest within the next few px held lines on the circle's steep
  // top and bottom up to 10px further off than the clear space.) Between two samples the polygon
  // runs straight, cutting inside the curve by a fraction of a pixel along its sides and by up to
  // 3px at the very top and bottom of the circle, which the clear space takes up.
  for (let y = outline.top; ; y += step) {
    const last = y >= outline.bottom;
    const height = last ? outline.bottom : y;
    const span = outline.at(height) ?? outline.at(Math.min(outline.bottom, height + step / 2));
    if (span) rows.push({ y: height, left: span[0], right: span[1] });
    if (last) break;
  }
  const inside = rows.filter((row) => row.right > column.left && row.left < column.right);
  if (!inside.length) return null;
  // The widget sits to one side of the column: the side most of it is on.
  const middle = (column.left + column.right) / 2;
  const centre = inside.reduce((sum, row) => sum + (Math.max(row.left, column.left) + Math.min(row.right, column.right)) / 2, 0) / inside.length;
  const side = centre >= middle ? 'right' : 'left';
  const taken = (row) => {
    if (!(row.right > column.left && row.left < column.right)) return 0;
    const depth = side === 'right' ? column.right - Math.max(row.left, column.left) : Math.min(row.right, column.right) - column.left;
    return width - depth < min ? width : Math.min(width, Math.max(0, depth));
  };
  const first = rows.findIndex((row) => taken(row) > 0);
  const lastIndex = rows.findLastIndex((row) => taken(row) > 0);
  const used = rows.slice(first, lastIndex + 1);
  const depths = used.map(taken);
  // Close pockets: a run of rows that leaves room beside the widget, shorter than a line and
  // touching a stretch that takes the whole line (the cap of the circle above or below it).
  if (line > 0) {
    const full = (i) => depths[i] >= width;
    for (let i = 0; i < depths.length;) {
      if (full(i)) { i++; continue; }
      let end = i;
      while (end + 1 < depths.length && !full(end + 1)) end++;
      const touches = (i > 0 && full(i - 1)) || (end + 1 < depths.length && full(end + 1));
      if (touches && used[end].y - used[i].y + step < line) for (let k = i; k <= end; k++) depths[k] = width;
      i = end + 1;
    }
  }
  const reach = Math.ceil(Math.max(...depths));
  const top = used[0].y;
  const height = Math.ceil(used.at(-1).y - top) + step;
  const outer = side === 'right' ? reach : 0;
  const x = (depth) => Math.round((side === 'right' ? reach - depth : depth) * 10) / 10;
  const edge = used.map((row, index) => [x(depths[index]), Math.round((row.y - top) * 10) / 10]);
  // Straight runs need only their ends.
  const trimmed = edge.filter((point, index) => !edge[index - 1] || !edge[index + 1] || edge[index - 1][0] !== point[0] || edge[index + 1][0] !== point[0]);
  return { side, top: Math.round(top - column.top), height, reach, polygon: [[outer, 0], ...trimmed, [edge.at(-1)[0], height], [outer, height]] };
}

// What the widget covers on the page right now, in viewport px: the head, and the stem whenever
// the log has a line to show. The stem is reserved whole, from the head down to its foot, as
// soon as there is anything in it, not line by line: the log fills from the foot upwards, so a
// stem measured by its lines would leave the neck open for text to run through, and the page
// would re-flow on every new line. Reserved whole, it changes only when the log first gets a
// line, when the Show level or expansion changes it, or when it empties.
export function measure(voice) {
  const box = pageRect(voice);
  if (!box.width) return null;
  const circle = { cx: box.left + box.width / 2, cy: box.top + box.height / 2, r: box.width / 2 };
  const list = voice.querySelector('.voice-log');
  const shown = list && getComputedStyle(list).display !== 'none' && [...list.children].some((item) => item.getClientRects().length);
  if (!shown) return { circle, log: null };
  const frame = pageRect(list);
  const footNode = voice.querySelector('.voice-log-foot');
  const foot = footNode ? pageRect(footNode) : null;
  const bottom = Math.max(frame.bottom, foot?.height ? foot.bottom : -Infinity);
  if (bottom <= circle.cy + circle.r) return { circle, log: null };
  const corner = Number.parseFloat(getComputedStyle(voice).getPropertyValue('--voice-corner')) || 0;
  return { circle, log: { left: frame.left, right: frame.right, top: frame.top, bottom, corner } };
}

// The two nodes a column keeps at its start for the wrap: a spacer that pushes the shaped float
// down to where the widget is, and the float itself. They are always in the column (so the
// layout need not add and remove them) and take no room until they are given a shape.
const kept = new WeakMap();
export function wrapNodes(column) {
  if (!kept.has(column)) {
    const spacer = document.createElement('div');
    spacer.className = 'voice-wrap-spacer';
    const shape = document.createElement('div');
    shape.className = 'voice-wrap';
    for (const node of [spacer, shape]) { node.setAttribute('aria-hidden', 'true'); node.contentEditable = 'false'; node.hidden = true; }
    kept.set(column, [spacer, shape]);
  }
  return kept.get(column);
}

// Shape every column's float to the widget as it is now. Returns how far below the circle the
// widget reaches (its log), which the layout uses to estimate what the wrap costs a column.
export function wrapAround(voice, columns, { gap = 6, min = 72, stretch = 1 } = {}) {
  const parts = voice?.dataset.floating === 'true' ? measure(voice) : null;
  const outline = parts && outlineOf(parts, gap, stretch);
  for (const column of columns) {
    const [spacer, shape] = wrapNodes(column);
    const box = pageRect(column);
    const style = getComputedStyle(column);
    const left = box.left + column.clientLeft + (Number.parseFloat(style.paddingLeft) || 0);
    const right = box.left + column.clientLeft + column.clientWidth - (Number.parseFloat(style.paddingRight) || 0);
    // Floats live in the column's content, which may be scrolled under the widget.
    const top = box.top + column.clientTop + (Number.parseFloat(style.paddingTop) || 0) - column.scrollTop;
    // The height of a line of this column's text.
    const size = Number.parseFloat(style.fontSize) || 16;
    const line = Number.parseFloat(style.lineHeight) || size * 1.6;
    const float = outline && columnFloat(outline, { left, right, top }, { min, line });
    if (!float || float.top + float.height <= 0) { spacer.hidden = shape.hidden = true; continue; }
    const cut = Math.max(0, -float.top);   // the part of the shape above the column's first line
    const polygon = float.polygon.map(([x, y]) => [x, Math.max(0, y - cut)]);
    spacer.hidden = shape.hidden = false;
    spacer.style.float = shape.style.float = shape.style.clear = float.side;
    spacer.style.height = Math.max(0, float.top) + 'px';
    shape.style.width = float.reach + 'px';
    shape.style.height = float.height - cut + 'px';
    shape.style.shapeOutside = `polygon(${polygon.map(([x, y]) => `${x}px ${y}px`).join(', ')})`;
  }
  return parts ? Math.max(0, Math.round((parts.log?.bottom ?? 0) - (parts.circle.cy + parts.circle.r))) : 0;
}
