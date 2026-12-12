// canvas.edit: one block replaced by id (in the block of the page it is in), or added as a block
// of its own where there is room on the page showing, else on the next page, made when there is
// none (canvas-places.cjs).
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
        if (at !== -1) { doc.blocks[at] = { ...block, node: block.node ?? doc.blocks[at].node }; return; }
        const N = require('../blocks/nodes.mjs'), P = require('../layout/canvas-places.cjs');
        const type = N.typeFor(block.kind), width = P.defaultWidth(type, N.typeAt());
        const height = N.estimateHeight(null, [block], width, type);
        let pageId = P.pageOf('canvas.edit', doc, {});
        P.keepPage(doc, pageId);
        // Where there is room on the page, else on the next, else on a new one after it: never over
        // another block or a pinned widget. On a new page it may stand cut off at the room there is.
        let spot = P.spotOn(doc, pageId, { width, height });
        if (!spot) {
          const from = pageId;
          pageId = P.pageAfter(doc, from).pageId;
          spot = P.spotOn(doc, pageId, { width, height });
          if (!spot) { pageId = N.newPageId(); P.keepPage(doc, pageId, from); spot = P.spotOn(doc, pageId, { width, height, least: N.LEAST_HEIGHT }); }
        }
        if (!spot) throw Error('canvas.edit: a ' + type + ' block ' + width + ' wide finds no room on a page of its own (widgets pinned over every page take it): write it with canvas.write at a smaller width');
        const node = { id: N.newNodeId(), type, page: pageId, x: spot.x, y: spot.y, width, height: Math.min(height, spot.room) };
        doc.nodes.push(node);
        doc.blocks.push({ ...block, id: block.id || require('node:crypto').randomUUID(), node: node.id });
      }),
    'Replace (by id) one block where it stands, or add one as a block of its own where there is room on the page showing (on the next page when it has none, made when there is none), at baseRevision. block: { id, kind, align, runs } with runs [{ text, marks (bold, italic, underline, code, math), link, color }], or with markdown (inline Markdown as canvas.write takes it, coloured text as [text]{color=name}) in place of runs. color is a palette name: ' + require('../blocks/text-colours.cjs').names().join(', ') + '; an unknown one is an error listing them.',
  );
}

module.exports = { registerBlockEdit };
