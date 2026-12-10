// canvas.edit: one block replaced by id, or appended at the end of the chapter.
function registerBlockEdit({ add, change }) {
  const str = { type: 'string' }, obj = { type: 'object' }, int = { type: 'integer' };
  add(
    'canvas.edit',
    { baseRevision: int, block: obj },
    ['baseRevision', 'block'],
    (a) =>
      change(a.baseRevision, (doc) => {
        // A block may give its text as inline Markdown instead of runs (the spelling canvas.write takes).
        const { markdown, ...rest } = a.block;
        const block = typeof markdown === 'string' ? { ...rest, runs: require('./canvas-write.cjs').inlineRuns(markdown) } : a.block;
        const at = block.id ? doc.blocks.findIndex((item) => item.id === block.id) : -1;
        if (at !== -1) doc.blocks[at] = block;
        else doc.blocks.push({ ...block, id: block.id || require('node:crypto').randomUUID() });
      }),
    'Replace (by id) or append one block at the end of the chapter, at baseRevision. block: { id, kind, align, runs } with runs [{ text, marks (bold, italic, underline, code, math), link, color }], or with markdown (inline Markdown as canvas.write takes it, coloured text as [text]{color=name}) in place of runs. color is a palette name: ' + require('../blocks/text-colours.cjs').names().join(', ') + '; an unknown one is an error listing them.',
  );
}

module.exports = { registerBlockEdit };
