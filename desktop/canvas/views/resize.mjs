// Where a panel stands among the columns (placeHandle), and a column's content edges: what
// resizing by the sides measures against (edges.mjs).
import { pageRect } from '../layout/scale.mjs';

// The content edges of a column, in viewport pixels.
export function edges(column) {
  const rect = pageRect(column);
  const style = getComputedStyle(column);
  const left = rect.left + (Number.parseFloat(style.paddingLeft) || 0);
  const right = rect.left + column.clientLeft + column.clientWidth - (Number.parseFloat(style.paddingRight) || 0);
  return { left, right };
}

// Which side the handle is on: the right edge, unless the panel already reaches the last column
// of its page. start: the panel's first column in the view; per: the columns of a page (a panel
// is never wider than its page, so its page's columns are the room it has).
export function placeHandle(node, start, span, columns, per = columns) {
  node.dataset.start = String(start);
  node.dataset.span = String(span);
  node.dataset.per = String(per);
  const onPage = ((start - 1) % per) + 1;
  node.dataset.handle = onPage + span - 1 >= per && per > 1 ? 'start' : 'end';
}
