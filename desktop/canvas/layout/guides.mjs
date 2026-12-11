// Alignment on a page: a node that is moved or sized is drawn to the lines the page and
// the other nodes offer, when it comes near one, and the line it took is shown (a guide). The
// lines are, across: the page's left edge, its middle and its right edge, the columns of a soft
// grid (twelve by default: where things line up without anyone counting), and every other
// node's left edge, middle and right edge; down: the page's top, middle and foot, and every other
// node's top, middle and bottom. Symmetry comes of it: a node let go near the middle is in the
// middle, and two let go near each other's edges share them.
//
// Everything here is in the page's own pixels (rectangles { left, top, width, height }); nothing
// touches the page. moves.mjs and edges.mjs ask; main.mjs draws the guides.
export const SNAP = 7;         // pixels within which a line takes a node
export const GRID = 12;        // the soft grid's columns

const edgesX = rect => [rect.left, rect.left + rect.width / 2, rect.left + rect.width];
const edgesY = rect => [rect.top, rect.top + rect.height / 2, rect.top + rect.height];

// The lines a page and the nodes on it offer. page: { width, height, grid?: columns, gap?: the
// room between the grid's columns }. others: the rectangles of the nodes that stay.
export function lines(page, others = []) {
  const x = [{ at: 0, of: 'page' }, { at: page.width / 2, of: 'page' }, { at: page.width, of: 'page' }];
  const y = [{ at: 0, of: 'page' }, { at: page.height / 2, of: 'page' }, { at: page.height, of: 'page' }];
  const count = page.grid ?? GRID;
  const gap = page.gap ?? 0;
  const track = (page.width - (count - 1) * gap) / count;
  // (A grid's column begins and ends at a line; with room between columns those are two lines.)
  for (let i = 1; i < count; i++) {
    x.push({ at: i * (track + gap) - gap, of: 'grid' });
    if (gap) x.push({ at: i * (track + gap), of: 'grid' });
  }
  for (const rect of others) {
    for (const at of edgesX(rect)) x.push({ at, of: 'node', from: rect.top, to: rect.top + rect.height });
    for (const at of edgesY(rect)) y.push({ at, of: 'node', from: rect.left, to: rect.left + rect.width });
  }
  return { x, y };
}

// The nearest line to any of `points` within reach: { by: how far to move, line, point } or null.
// A node's line wins over the soft grid's at the same distance (a neighbour is what the eye lines up with).
function nearest(points, candidates, reach) {
  let best = null;
  const order = { node: 0, page: 1, grid: 2 };
  for (const point of points) {
    for (const line of candidates) {
      const by = line.at - point;
      if (Math.abs(by) > reach) continue;
      if (!best || Math.abs(by) < Math.abs(best.by) - .01 || (Math.abs(Math.abs(by) - Math.abs(best.by)) <= .01 && order[line.of] < order[best.line.of])) best = { by, line, point };
    }
  }
  return best;
}
// A guide to draw for a line taken: along the whole of what it lines up with and the node itself.
const guide = (axis, found, rect) => {
  const [a, b] = axis === 'x' ? [rect.top, rect.top + rect.height] : [rect.left, rect.left + rect.width];
  const line = found.line;
  return { axis, at: line.at, of: line.of, from: Math.min(a, line.from ?? a), to: Math.max(b, line.to ?? b), whole: line.of !== 'node' };
};

// A node moved to `rect`: where it comes to rest, and the guides of the lines it took (at most
// one across and one down). reach: how near a line takes it (SNAP, in the page's pixels).
export function snapMove(rect, offered, reach = SNAP) {
  const x = nearest(edgesX(rect), offered.x, reach);
  const y = nearest(edgesY(rect), offered.y, reach);
  const rest = { ...rect, left: rect.left + (x?.by ?? 0), top: rect.top + (y?.by ?? 0) };
  return { rect: rest, guides: [x && guide('x', x, rest), y && guide('y', y, rest)].filter(Boolean) };
}

// A node whose side is dragged (side: 'left' | 'right' | 'top' | 'bottom'): that side comes to
// rest on a line near it, the opposite side staying where it is. least: its smallest width or height.
export function snapSide(rect, side, offered, reach = SNAP, least = 24) {
  const across = side === 'left' || side === 'right';
  const at = side === 'left' ? rect.left : side === 'right' ? rect.left + rect.width : side === 'top' ? rect.top : rect.top + rect.height;
  const found = nearest([at], across ? offered.x : offered.y, reach);
  const to = at + (found?.by ?? 0);
  let rest;
  if (side === 'left') { const right = rect.left + rect.width; const left = Math.min(to, right - least); rest = { ...rect, left, width: right - left }; }
  else if (side === 'right') rest = { ...rect, width: Math.max(least, to - rect.left) };
  else if (side === 'top') { const bottom = rect.top + rect.height; const top = Math.min(to, bottom - least); rest = { ...rect, top, height: bottom - top }; }
  else rest = { ...rect, height: Math.max(least, to - rect.top) };
  return { rect: rest, guides: found ? [guide(across ? 'x' : 'y', found, rest)] : [] };
}

// A node kept on the page: no side past the page's (one wider than the page is as wide as it).
export function within(rect, page) {
  const width = Math.min(rect.width, page.width);
  return { ...rect, width, left: Math.max(0, Math.min(page.width - width, rect.left)), top: Math.max(0, rect.top) };
}
