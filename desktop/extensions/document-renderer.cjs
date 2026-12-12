// The port name is the format ID. Its value describes the output extension and labels,
// and renders a captured document into bytes. An optional prepare function can adapt
// the document's page layout before rendering.
const { palette, known } = require('../canvas/blocks/text-colours.cjs');
const { TEXT_FONTS, TEXT_SIZES, knownFont, knownSize } = require('../canvas/blocks/text-styles.mjs');
const port = Object.freeze({ kind: 'request', type: 'canvas.document-export/v1' });

const levelOf = (block) => (block.kind === 'listItem' ? Math.max(0, Math.min(4, Number(block.level) || 0)) : -1);

// A stretch of runs of one colour, size and font is wrapped once: wrap(inner, { color, size,
// font }) for each such stretch that has any of them.
const styleOf = (run) => ({ color: known(run.color) ? run.color : undefined, size: knownSize(run.size) ? run.size : undefined, font: knownFont(run.font) ? run.font : undefined });
function byStyle(runs, render, wrap) {
  let out = '';
  for (let i = 0; i < runs.length;) {
    const style = styleOf(runs[i]);
    const key = JSON.stringify(style);
    let j = i;
    while (j < runs.length && JSON.stringify(styleOf(runs[j])) === key) j++;
    const inner = runs.slice(i, j).map(render).join('');
    out += (style.color || style.size || style.font) && inner ? wrap(inner, style) : inner;
    i = j;
  }
  return out;
}
// A size and a font as inline CSS (text-styles.mjs): they are the same on every page.
const typeCss = ({ size, font }) => [size ? 'font-size: ' + TEXT_SIZES[size] + 'em' : '', font ? 'font-family: ' + TEXT_FONTS[font].replace(/"/g, "'") : ''].filter(Boolean);
const printColour = (name) => palette().find((entry) => entry.name === name)?.print;

const plain = (block) => (block.runs ?? []).map((run) => run.text).join('');
const safeLink = (href) => { try { const url = new URL(href); return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null; } catch { return null; } };
const safeImage = (src) => (/^data:image\/(svg\+xml|png|jpeg|gif|webp)[;,]/i.test(String(src ?? '')) ? src : null);

module.exports = { port, palette, levelOf, byStyle, typeCss, printColour, plain, safeLink, safeImage };
