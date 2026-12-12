// Layout containers: how a panel's size and padding are painted, how a panel is held to the room
// it has on its page, and what the wheel changes with the layout key and the size key held
// (outlines.mjs). Pure helpers here; the interactions are in edges.mjs and outlines.mjs.

// How tall a scripted frame is: its content's height, at least the height its spec asks for,
// within what a frame may be.
const FRAME_HEIGHT = { min: 24, max: 4000 };
export function frameHeight(content, asked) {
  const least = Number.isFinite(asked) ? asked : 0;
  return Math.max(FRAME_HEIGHT.min, Math.min(FRAME_HEIGHT.max, Math.max(least, Math.ceil(content))));
}

// A panel's padding and the scale of its content, from its placement.
// (Its height is its content's: the box fits around what it holds, held to the room it has.)
export function paintPanelSize(node, placement) {
  // The scale of its content (the layout key and the wheel; canvas.css --panel-scale).
  const scale = Number(placement?.scale);
  if (Number.isFinite(scale) && scale !== 1) node.style.setProperty('--panel-scale', String(scale));
  else node.style.removeProperty('--panel-scale');
  const padding = Number(placement?.padding);
  if (Number.isFinite(padding) && padding > 0) node.style.setProperty('--panel-padding', padding + 'px');
  else node.style.removeProperty('--panel-padding');
}

// Whether a panel of this natural height must be held to a room of this height: the panel then
// takes the room's height and its body scrolls.
export function needsCap(natural, room) {
  return natural > room + 1;
}

// The least a panel is given however little room is left: its header and a few lines.
const LEAST_ROOM = 120;

// Hold a panel to the room it has (in pixels: down to the next block under it or the page's foot,
// nodes.mjs roomBelow), or let it go again when its content fits. A widget may scroll inside its
// box; nothing else does. Returns whether that changed.
export function capPanel(node, room) {
  const body = node.querySelector(':scope > .panel-body');
  if (!body || node.classList.contains('voice')) return false;
  const natural = node.offsetHeight - body.offsetHeight + body.scrollHeight;
  const capped = needsCap(natural, room);
  const before = node.style.getPropertyValue('--panel-room');
  const now = Math.round(Math.max(LEAST_ROOM, room)) + 'px';
  if (capped) node.style.setProperty('--panel-room', now); else node.style.removeProperty('--panel-room');
  if (capped === (node.dataset.capped === 'true')) return capped && now !== before;
  if (capped) node.dataset.capped = 'true';
  else delete node.dataset.capped;
  return true;
}

// What the wheel changes. With the layout key held, over a node: the scale of its content (a
// block's, or a widget's), outlines.mjs nodeAt. With the size key held, over a panel's inner
// edge: its padding, outlines.mjs regionAt. Each entry names the setting, where it is kept (a
// block, or the panel's placement), its step per wheel notch, its range, and how it reads.
export const ADJUSTERS = {
  // The content of a node, with the layout key: a block's (a paragraph, a picture, a table, …) or
  // a widget's, scaled.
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
