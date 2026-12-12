// What a save changed in the canvas, for the `canvas.updated` signal: the blocks (what the page's
// blocks hold: paragraphs, headings, images…), the nodes (the blocks of the page, each a box on
// its page; a widget on a page is a node with its panel's id) and the panels that are new, the
// ones whose content changed, and the ones that went, by id; and the nodes that only moved. A
// subscriber (the window, the voice assistant, an outside client) learns what arrived and from
// whom without reading the document twice and comparing.
//
// Ids only, never content, and at most LIMIT per list: the signal is kept in the journal. A list
// cut short sets `truncated`. A node that only moved or was sized (another place, another page,
// another width) is moved, not changed; a block that only went to another node is neither.
const LIMIT = 50;

const PLACE = new Set(['x', 'y', 'width', 'height', 'page']);
const index = (doc) => {
  const blocks = new Map(), panels = new Map(), nodes = new Map(), places = new Map();
  for (const { node: _node, ...block } of doc?.blocks ?? []) blocks.set(block.id, JSON.stringify(block));
  for (const panel of doc?.panels ?? []) panels.set(panel.id, JSON.stringify([panel.kind, panel.config ?? null]));
  for (const node of doc?.nodes ?? []) {
    nodes.set(node.id, JSON.stringify(Object.entries(node).filter(([key]) => !PLACE.has(key)).sort()));
    places.set(node.id, JSON.stringify([node.page, node.x, node.y, node.width, node.height]));
  }
  return { blocks, panels, nodes, places };
};

function canvasDiff(before, after, limit = LIMIT) {
  const was = index(before), is = index(after);
  let truncated = false;
  const cut = (ids) => { if (ids.length > limit) truncated = true; return ids.slice(0, limit); };
  const compare = (kind) => ({
    added: cut([...is[kind].keys()].filter((id) => !was[kind].has(id))),
    changed: cut([...is[kind].keys()].filter((id) => was[kind].has(id) && was[kind].get(id) !== is[kind].get(id))),
    removed: cut([...was[kind].keys()].filter((id) => !is[kind].has(id))),
  });
  const blocks = compare('blocks'), panels = compare('panels'), nodes = compare('nodes');
  const diff = {};
  for (const part of ['added', 'changed', 'removed']) {
    if (blocks[part].length || panels[part].length || nodes[part].length) diff[part] = { blocks: blocks[part], panels: panels[part], nodes: nodes[part] };
  }
  const moved = cut([...is.places.keys()].filter((id) => was.places.has(id) && was.places.get(id) !== is.places.get(id)));
  if (moved.length) diff.moved = { nodes: moved };
  if (truncated) diff.truncated = true;
  return diff;
}

// Who a change is by, as the signal says it: the window (the user's own hand), the voice
// assistant, a helper run, an outside client, a widget's own script, or the host itself.
function authorOf(principal) {
  if (principal?.window) return { kind: 'user' };
  if (principal?.kind === 'worker') return { kind: 'worker', ...(principal.runId ? { runId: principal.runId } : {}) };
  if (['voice', 'client', 'widget'].includes(principal?.kind)) return { kind: principal.kind };
  return { kind: 'host' };
}

module.exports = { canvasDiff, authorOf, LIMIT };
