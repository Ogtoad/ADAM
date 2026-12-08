// Resolve tool targets against the current projection on every optimistic retry.
// Gather just the requested paragraphs at their first fragment, leaving the
// rest of the chapter and its current page handles available to the caller.
const { joinRuns } = require('../renderer/chapter-flow.mjs');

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
module.exports = { gatherBlocks };
