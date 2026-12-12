// Placements: what moves a node on its page, whatever it holds, and how a node is turned and
// mirrored. A node (nodes.mjs) is { id, x, y, width, height, turn?, flip? }: its top left corner
// and its size, in shares of the page (x and width of its width, y and height of its height),
// the page running from -0.5 to 0.5 on both axes. Where a node may stand (inside the page, over no
// other) is nodes.mjs's to say; this is the arithmetic of a move.

const round = value => Math.round(value * 10000) / 10000;
const HALF = 0.5;

// The nodes of a selection moved together: the one that was grabbed (lead) goes to `to` ({ x, y })
// and the others keep their places beside it. The move is clamped as a group: none leaves the
// page, and none changes its size. items: [{ id, x, y, width, height }]. Returns the same, where
// they go.
export function translate(items, lead, to) {
  const first = items.find(item => item.id === lead) ?? items[0];
  if (!first) return [];
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const lowX = -HALF - Math.min(...items.map(item => item.x));
  const highX = HALF - Math.max(...items.map(item => item.x + item.width));
  // (A group wider than the page: its left edge stays on it.)
  const across = highX < lowX ? lowX : clamp(to.x - first.x, lowX, highX);
  const lowY = -HALF - Math.min(...items.map(item => item.y));
  const highY = HALF - Math.max(...items.map(item => item.y + (item.height ?? 0)));
  const down = highY < lowY ? lowY : clamp(to.y - first.y, lowY, highY);
  return items.map(item => ({ ...item, x: round(item.x + across), y: round(item.y + down) }));
}

// Whether a move leaves everything where it is.
export const unmoved = (items, moved) => moved.every((item, index) => item.x === items[index].x && item.y === items[index].y);

// ---------- a node turned and mirrored ----------
// A node can be turned about its middle (`turn`: degrees clockwise, -179 to 180) and mirrored
// (`flip`: 'h' left to right, 'v' top to bottom, 'hv' both). Stored with the node (kind 'block':
// on the record itself), or on a panel pinned to the view in its placement (kind 'panel'). Its
// place stays that of the box it is drawn in before it is turned: the box is what moves, snaps
// and is sized.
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
