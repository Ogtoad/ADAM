// The port name is the format ID. Its value describes the output extension and labels,
// and renders a captured document into bytes. An optional prepare function can adapt
// the document's page layout before rendering.
const { palette, known } = require('../canvas/blocks/text-colours.cjs');
const port = Object.freeze({ kind: 'request', type: 'canvas.document-export/v1' });

const levelOf = (block) => (block.kind === 'listItem' ? Math.max(0, Math.min(4, Number(block.level) || 0)) : -1);

// A stretch of runs of one colour is wrapped once: wrap(inner, color) for each such stretch.
function byColour(runs, render, wrap) {
  let out = '';
  for (let i = 0; i < runs.length;) {
    const color = known(runs[i].color) ? runs[i].color : undefined;
    let j = i;
    while (j < runs.length && (known(runs[j].color) ? runs[j].color : undefined) === color) j++;
    const inner = runs.slice(i, j).map(render).join('');
    out += color && inner ? wrap(inner, color) : inner;
    i = j;
  }
  return out;
}
const printColour = (name) => palette().find((entry) => entry.name === name)?.print;

const plain = (block) => (block.runs ?? []).map((run) => run.text).join('');
const safeLink = (href) => { try { const url = new URL(href); return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null; } catch { return null; } };
const safeImage = (src) => (/^data:image\/(svg\+xml|png|jpeg|gif|webp)[;,]/i.test(String(src ?? '')) ? src : null);

module.exports = { port, palette, levelOf, byColour, printColour, plain, safeLink, safeImage };
