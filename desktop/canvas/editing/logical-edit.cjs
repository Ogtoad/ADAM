// Resolve tool targets against the current projection on every optimistic retry.
// Gather just the requested paragraphs at their first fragment, leaving the
// rest of the chapter and its current page handles available to the caller.
const { joinRuns } = require('../layout/chapter-flow.mjs');

function gatherBlocks(pages, ids) {
  const requested = new Set(ids);
  const aliases = new Map();
  for (const page of pages) for (const block of page.blocks) {
    const root = block.logicalId ?? block.id;
    if (requested.has(root)) aliases.set(root, root);
    if (requested.has(block.id)) aliases.set(block.id, root);
  }
  const roots = ids.map(id => {
    if (!aliases.has(id)) throw Error('Unknown block ' + id);
    return aliases.get(id);
  });
  const wanted = new Set(roots);
  const collected = new Map();
  for (const page of pages) {
    page.blocks = page.blocks.filter(block => {
      const root = block.logicalId ?? block.id;
      if (!wanted.has(root)) return true;
      const head = collected.get(root);
      if (head) {
        head.runs = joinRuns(head.runs, block.runs);
        return false;
      }
      block.id = root;
      delete block.logicalId;
      delete block.flowTop;
      delete block.flowColumn;
      collected.set(root, block);
      return true;
    });
  }
  return roots;
}
function registerBlockEdit({ add, change }) {
  const str = { type: 'string' }, obj = { type: 'object' }, int = { type: 'integer' };
  add(
    'canvas.edit',
    { baseRevision: int, pageId: str, block: obj },
    ['baseRevision', 'pageId', 'block'],
    (a) =>
      change(a.baseRevision, (doc) => {
        const page = doc.pages.find((p) => p.id === a.pageId);
        // A block may give its text as inline Markdown instead of runs (the spelling canvas.write takes).
        const { markdown, ...rest } = a.block;
        const block = typeof markdown === 'string' ? { ...rest, runs: require('./canvas-write.cjs').inlineRuns(markdown) } : a.block;
        const existing = block.id && doc.pages.some(p => p.blocks.some(b => b.id === block.id || b.logicalId === block.id));
        if (existing) {
          const [id] = gatherBlocks(doc.pages, [block.id]);
          const home = doc.pages.find(p => p.blocks.some(b => b.id === id));
          home.blocks[home.blocks.findIndex(b => b.id === id)] = { ...block, id };
        }
        else {
          if (!page) throw Error('Unknown page');
          page.blocks.push({ ...block, id: block.id || require('node:crypto').randomUUID() });
        }
      }),
    'Replace (by id) or append one block on a page, at baseRevision. block: { id, kind, align, runs } with runs [{ text, marks (bold, italic, underline, code, math), link, color }], or with markdown (inline Markdown as canvas.write takes it, coloured text as [text]{color=name}) in place of runs. color is a palette name: ' + require('../blocks/text-colours.cjs').names().join(', ') + '; an unknown one is an error listing them.',
  );
}

module.exports = { registerBlockEdit, gatherBlocks };
