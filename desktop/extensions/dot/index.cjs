// The dot package: diagrams written in DOT, Graphviz's graph language (automata, flowcharts,
// trees, dependency graphs, any nodes and edges), laid out and drawn by Graphviz itself, which
// runs here as WebAssembly (@viz-js/viz): nothing is fetched and no program is started.
// A diagram is a picture that keeps its DOT (drawing.cjs).
//
// Mounted as `diagram`, it provides the command port `write` (the tool diagram.write) and the
// guide topic `diagrams`. Its input is draw: the host's capability to put a drawing on a page.
const path = require('node:path');
const { topicPort } = require('../guide/topics.cjs');

const ENGINES = ['dot', 'neato', 'fdp', 'sfdp', 'circo', 'twopi', 'osage', 'patchwork'];
// How a diagram is drawn unless its DOT says otherwise: no background of its own, and a plain face.
const FONT = 'Helvetica,Arial,sans-serif';
const DEFAULTS = { graphAttributes: { bgcolor: 'transparent', fontname: FONT }, nodeAttributes: { fontname: FONT }, edgeAttributes: { fontname: FONT } };

let graphviz = null;
const viz = () => (graphviz ??= require('@viz-js/viz').instance());

// DOT drawn as SVG. A graph Graphviz cannot read is an error that says what it said.
async function render(dot, engine = 'dot') {
  const result = (await viz()).render(dot, { format: 'svg', engine, ...DEFAULTS });
  if (result.status !== 'success') {
    const said = [...new Set((result.errors ?? []).map((item) => String(item.message ?? '').trim()).filter(Boolean))].join('; ');
    throw Object.assign(Error('diagram.write: Graphviz could not read this DOT' + (said ? ': ' + said : '') +
      '. A graph is "digraph { a -> b }" or "graph { a -- b }"; names with spaces or punctuation go in double quotes.'), { code: 'INVALID_DOT' });
  }
  // (Only the drawing: the XML declaration and doctype before it are not part of a picture.)
  return result.output.slice(result.output.search(/<svg\b/i));
}

const num = { type: 'number' }, int = { type: 'integer' }, str = { type: 'string' };
const fields = {
  dot: { type: 'string', maxLength: 64 * 1024 }, engine: { type: 'string', enum: ENGINES }, alt: { type: 'string', maxLength: 500 },
  page: int, pageId: str, replace: str, align: { type: 'string', enum: ['left', 'center', 'right'] }, x: num, y: num, width: num,
};
const description = 'Draw a diagram on a page from DOT, Graphviz\'s graph language: an automaton, a flowchart, a tree, a dependency graph, any nodes and edges. dot: the graph ("digraph { rankdir=LR; q0 -> q1 [label=a]; q1 [shape=doublecircle] }"); Graphviz lays it out, so give no coordinates. It goes on the page as a picture that keeps its DOT: with no x and y in free room on the page showing (or page / pageId), with x, y (and width) there, as canvas.write places a block. It is drawn at its own size, or as wide as width, and made smaller when it would not fit its room; scale in the result says by how much. replace: the blockId of a diagram to draw anew where it stands (read gives its DOT as drawn.source). engine: dot (layered, the default), neato, fdp, sfdp, circo, twopi, osage or patchwork. alt: what it shows, in words. Move, size and erase it with canvas.place, canvas.move and canvas.erase. See the guide topic diagrams.';

function activate(ctx, { draw } = {}) {
  if (typeof draw !== 'function') throw Error('The dot package needs draw: the host\'s drawing capability');
  ctx.provide('write', {
    kind: 'request', type: 'adam.command/v1',
    value: {
      fields, required: ['dot'], description,
      async run(a) {
        if (!a.dot.trim()) throw Error('diagram.write: dot is the graph, in DOT: "digraph { a -> b }"');
        const svg = await render(a.dot, a.engine);
        const { dot, engine, alt, ...place } = a;
        let result;
        try { result = await draw('diagram.write', { svg, source: dot, alt }, place); }
        catch (error) {
          if (error?.code !== 'TOO_TALL') throw error;
          throw Object.assign(Error(error.message + ' In DOT: lay it out left to right (rankdir=LR), or split it into two diagrams.'), { code: error.code });
        }
        return { ...result, ...(result.scale < 0.6 ? { small: 'The diagram is drawn at ' + result.scale + ' of its own size to fit its room, so its text is small. Give it more room (a wider block higher on the page, or a page of its own), lay it out the other way (rankdir=LR or TB), or split it into two diagrams.' } : {}) };
      },
    },
  });
  ctx.provide('diagrams', { ...topicPort, value: Object.freeze({ topic: 'diagrams', file: path.join(__dirname, 'diagrams.md') }) });
}

const extension = { id: 'dot', activate };
module.exports = { extension, render, ENGINES };
