// Everything here is measured in the page's own pixels (scale.mjs): the floats are laid out in them.
import { pageRect } from '../../canvas/layout/scale.mjs';
// Text wrapping around the voice widget. The widget floats over the page, so nothing in the
// columns knows it is there. Each column it reaches into gets one invisible float at its own
// edge, shaped like the part of the widget that is really inside the column right now: the
// circle, and the log's stem below it whenever the log has lines. Every line of every block that
// meets that shape is shortened by exactly what the shape takes; lines that do not meet it are
// untouched, and nothing runs underneath. The shape is measured from the page, not estimated,
// and measured again when the widget, its log or a column moves.
//
// What stands free on the page (a free node: canvas/layout/placements.mjs) is wrapped the same
// way: its box, with the same clear space round it, is one more outline (boxOutline), and a
// column has one float for each thing that reaches into it (columnFloats).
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
export function columnFloat(outline, column, { min = 0, step = 1, line = 0, side: given = null } = {}) {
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
    // (A height the outline does not cover, between two things joined in one: nothing is taken.)
    rows.push(span ? { y: height, left: span[0], right: span[1] } : { y: height, left: Infinity, right: -Infinity });
    if (last) break;
  }
  const inside = rows.filter((row) => row.right > column.left && row.left < column.right);
  if (!inside.length) return null;
  // The widget sits to one side of the column: the side most of it is on.
  const middle = (column.left + column.right) / 2;
  const centre = inside.reduce((sum, row) => sum + (Math.max(row.left, column.left) + Math.min(row.right, column.right)) / 2, 0) / inside.length;
  const side = given ?? (centre >= middle ? 'right' : 'left');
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

// A box on the page (a free node) as an outline: the box, with the clear space round it.
export function boxOutline(box, gap = 0) {
  const top = box.top - gap, bottom = box.bottom + gap;
  return { top, bottom, at: y => (y >= top && y <= bottom ? [box.left - gap, box.right + gap] : null) };
}
// Several outlines as one: at each height, from the leftmost to the rightmost of them.
export function joinOutlines(outlines) {
  if (outlines.length === 1) return outlines[0];
  return {
    top: Math.min(...outlines.map(outline => outline.top)),
    bottom: Math.max(...outlines.map(outline => outline.bottom)),
    at: y => {
      const spans = outlines.map(outline => outline.at(y)).filter(Boolean);
      return spans.length ? [Math.min(...spans.map(span => span[0])), Math.max(...spans.map(span => span[1]))] : null;
    },
  };
}
// The floats one column needs for everything that reaches into it, from the top down: one for
// each thing, and one for several that cannot be told apart by the text: two on the same side
// at the same height, or two on either side that leave no strip worth setting text in between
// them (those are joined, and the text passes below). Each is a columnFloat, with `of`: the
// indices of the outlines it is for.
export function columnFloats(outlines, column, options = {}) {
  const width = column.right - column.left;
  const make = of => ({ of, float: columnFloat(joinOutlines(of.map(index => outlines[index])), column, options) });
  let groups = outlines.map((_, index) => make([index])).filter(group => group.float);
  const clash = (a, b) => a.float.top < b.float.top + b.float.height && b.float.top < a.float.top + a.float.height
    && (a.float.side === b.float.side || a.float.reach + b.float.reach + (options.min ?? 0) > width);
  for (let joined = true; joined;) {
    joined = false;
    search: for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      if (!clash(groups[i], groups[j])) continue;
      const one = make([...groups[i].of, ...groups[j].of].sort((a, b) => a - b));
      groups = groups.filter((_, index) => index !== i && index !== j);
      if (one.float) groups.push(one);
      joined = true;
      break search;
    }
  }
  return groups.sort((a, b) => a.float.top - b.float.top).map(group => ({ ...group.float, of: group.of }));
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

// The nodes a column keeps at its start for the wrap, two for each float: a spacer that pushes
// the shaped float down to where the thing it is for stands, and the float itself. A column
// always has the first two (so the layout need not add and remove them) and gets two more for
// each further thing that reaches into it; they take no room until they are given a shape.
const kept = new WeakMap();
export function wrapNodes(column, floats = 1) {
  if (!kept.has(column)) kept.set(column, []);
  const nodes = kept.get(column);
  while (nodes.length < 2 * floats) {
    const spacer = document.createElement('div');
    spacer.className = 'voice-wrap-spacer';
    const shape = document.createElement('div');
    shape.className = 'voice-wrap';
    for (const node of [spacer, shape]) { node.setAttribute('aria-hidden', 'true'); node.contentEditable = 'false'; node.hidden = true; }
    nodes.push(spacer, shape);
  }
  return nodes;
}

// Shape every column's floats to the widget, and to the free nodes (`boxes`: [{ id, left, right,
// top, bottom }], in the page's pixels), as they are now. Returns how far below the circle the
// widget reaches (its log), which the layout uses to estimate what the wrap costs a column.
export function wrapAround(voice, columns, { gap = 6, min = 72, stretch = 1, boxes = [] } = {}) {
  const parts = voice?.dataset.floating === 'true' ? measure(voice) : null;
  const things = [...(parts ? [{ id: 'voice', outline: outlineOf(parts, gap, stretch) }] : []), ...boxes.map(box => ({ id: box.id, outline: boxOutline(box, gap) }))];
  for (const column of columns) {
    const box = pageRect(column);
    const style = getComputedStyle(column);
    const left = box.left + column.clientLeft + (Number.parseFloat(style.paddingLeft) || 0);
    const right = box.left + column.clientLeft + column.clientWidth - (Number.parseFloat(style.paddingRight) || 0);
    // Floats live in the column's content, which may be scrolled under the widget.
    const top = box.top + column.clientTop + (Number.parseFloat(style.paddingTop) || 0) - column.scrollTop;
    // The height of a line of this column's text.
    const size = Number.parseFloat(style.fontSize) || 16;
    const line = Number.parseFloat(style.lineHeight) || size * 1.6;
    const floats = columnFloats(things.map(thing => thing.outline), { left, right, top }, { min, line }).filter(float => float.top + float.height > 0);
    const nodes = wrapNodes(column, Math.max(1, floats.length));
    // (One the column did not have yet goes in after the ones it has, before its text.)
    nodes.forEach((node, index) => { if (index >= 2 && node.parentElement !== column && nodes[0].parentElement === column) nodes[index - 1].after(node); });
    // A float is never higher than one before it in the column, on either side: each spacer
    // begins under the last float of its side, or level with the float before it.
    const under = { left: 0, right: 0 };
    let level = 0;
    for (let index = 0; index < nodes.length / 2; index++) {
      const [spacer, shape] = nodes.slice(2 * index, 2 * index + 2);
      const float = floats[index];
      if (!float) { spacer.hidden = shape.hidden = true; delete shape.dataset.wrapOf; continue; }
      const cut = Math.max(0, -float.top);   // the part of the shape above the column's first line
      const polygon = float.polygon.map(([x, y]) => [x, Math.max(0, y - cut)]);
      const at = Math.max(0, float.top);
      spacer.hidden = shape.hidden = false;
      spacer.style.float = shape.style.float = shape.style.clear = spacer.style.clear = float.side;
      spacer.style.height = Math.max(0, at - Math.max(under[float.side], level)) + 'px';
      shape.style.width = float.reach + 'px';
      shape.style.height = float.height - cut + 'px';
      shape.style.shapeOutside = `polygon(${polygon.map(([x, y]) => `${x}px ${y}px`).join(', ')})`;
      shape.dataset.wrapOf = float.of.map(of => things[of].id).join(' ');
      under[float.side] = at + float.height - cut;
      level = at;
    }
  }
  return parts ? Math.max(0, Math.round((parts.log?.bottom ?? 0) - (parts.circle.cy + parts.circle.r))) : 0;
}
