// What a save changed in the canvas, for the `canvas.updated` signal: the blocks and panels that
// are new, the ones whose content changed, and the ones that went, by id. A subscriber (the
// window, the voice assistant, an outside client) learns what arrived and from whom without
// reading the document twice and comparing.
//
// Ids only, never content, and at most LIMIT per list: the signal is kept in the journal. A list
// cut short sets `truncated`. A block or panel that only moved (another page, another column) is
// neither new nor changed.
const LIMIT = 50;

const index = (doc) => {
  const blocks = new Map(), panels = new Map();
  for (const page of require('../renderer/chapter-flow.mjs').sections(doc?.pages ?? [])) for (const block of page.blocks ?? []) blocks.set(block.id, JSON.stringify(block));
  for (const panel of doc?.panels ?? []) panels.set(panel.id, JSON.stringify([panel.kind, panel.config ?? null]));
  return { blocks, panels };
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
  const blocks = compare('blocks'), panels = compare('panels');
  const diff = {};
  for (const part of ['added', 'changed', 'removed']) {
    if (blocks[part].length || panels[part].length) diff[part] = { blocks: blocks[part], panels: panels[part] };
  }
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
