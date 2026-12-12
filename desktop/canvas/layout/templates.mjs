// Design templates: where a page's text blocks stand and how each is set (font size, columns,
// alignment, the kind of its first line), with nothing written in them. A page made from one has
// those blocks, empty, each with a hint of what goes in it (block.hint, shown faintly until it is
// written in), and each as tall at least as the template says (node.minHeight). Filling a page
// is writing in its blocks: the user types in them; an agent says each anew where it stands
// (canvas.write { replace: its block id }), which keeps its place and setting.
//
// A template is laid out on sheets, not on the screen: sheets of a ratio (width over height: √2:1
// landscape and 1:√2 portrait, the A series' shape; a saved page's own ratio), side by side. Its blocks are placed on its sheets, in
// shares of a sheet (u, v across and down from its top left; w, h). Made into a page, the sheets
// are fitted to the canvas as it is then (its width over its height: resolve), as large as they
// go whole, keeping their shape, in the middle: on a wide screen two √2:1 sheets fill it; on a
// narrower one they are smaller, with room above and below. So a template keeps its proportions
// on any screen, and the page made of it holds them in the canvas's own units.
//
// The app has a few templates of its own (BUILT_IN); the user saves more from a page (its text
// blocks' places and settings, on a sheet the shape the canvas had: templateOfPage), kept in the
// book (documents: design-templates). Shared by the window and the host (canvas-write.cjs).
import { blocksOf, nodesOn, readingOrder, round, REFERENCE } from '../blocks/nodes.mjs';

// The shapes of sheets, as their width over their height. The A series (A3, A4) is √2 to 1 at any
// size: landscape √2:1, portrait 1:√2. A template's sheets are a ratio, never a size.
export const RATIO = Object.freeze({ landscape: Math.SQRT2, portrait: Math.SQRT1_2, square: 1 });
const ratioName = (ratio) => (Math.abs(ratio - Math.SQRT2) < 0.001 ? '√2:1' : Math.abs(ratio - Math.SQRT1_2) < 0.001 ? '1:√2' : round(ratio) + ':1');
const MARGIN = 0.012;   // the room at the canvas's edges, a share of its width and of its height
const GUTTER = 0.03;    // the room between sheets, a share of a sheet's height

// Where a template's sheets stand on a canvas of a shape (aspect: its width over its height):
// each sheet's left and top and its width and height, in the canvas's units (nodes.mjs).
export function sheets(paper, aspect = REFERENCE.width / REFERENCE.height) {
  const count = paper.sheets ?? 1;
  // In heights of the canvas: the room there is, and how wide the sheets are for a height of one.
  // (A saved page is the whole canvas: no margin of its own.)
  const margin = paper.whole ? 0 : MARGIN;
  const roomHigh = 1 - 2 * margin, roomWide = (1 - 2 * margin) * aspect;
  const across = count * paper.ratio + (count - 1) * GUTTER;
  const high = Math.min(roomHigh, roomWide / across);
  const wide = high * paper.ratio / aspect, gap = high * GUTTER / aspect;
  const total = count * wide + (count - 1) * gap;
  const left = -total / 2, top = -high / 2;
  return Array.from({ length: count }, (_, i) => ({ x: left + i * (wide + gap), y: top, width: wide, height: high }));
}
// A template's blocks on a canvas of a shape: boxes in the canvas's units, with their settings.
export function resolve(template, aspect) {
  const laid = sheets(template.paper, aspect);
  return template.blocks.map(({ sheet = 0, u, v, w, h, ...setting }) => {
    const s = laid[sheet] ?? laid[0];
    return { x: round(s.x + u * s.width), y: round(s.y + v * s.height), width: round(w * s.width), height: round(h * s.height), ...setting };
  });
}

const on = (sheet, u, v, w, h, setting = {}) => ({ sheet, u, v, w, h, ...setting });

// A zine on two sheets of √2:1 (A paper, landscape): a front (its title, a subtitle, an opening in two columns)
// and an inside (a heading, the story in two columns, a pull quote and small print beside it).
const zine = [
  on(0, 0.06, 0.08, 0.88, 0.30, { fontSize: 72, align: 'center', kind: 'heading1', hint: 'Cover title' }),
  on(0, 0.12, 0.42, 0.76, 0.10, { fontSize: 26, align: 'center', hint: 'Subtitle' }),
  on(0, 0.06, 0.58, 0.88, 0.32, { fontSize: 15, columns: 2, hint: 'Opening: what this issue is about' }),
  on(1, 0.06, 0.06, 0.88, 0.09, { fontSize: 32, kind: 'heading2', hint: 'Heading' }),
  on(1, 0.06, 0.19, 0.58, 0.74, { fontSize: 15, columns: 2, hint: 'Story' }),
  on(1, 0.68, 0.19, 0.26, 0.40, { fontSize: 28, align: 'center', hint: 'Pull quote' }),
  on(1, 0.68, 0.78, 0.26, 0.15, { fontSize: 12, hint: 'Small print, credits' }),
];
// An article on one sheet of √2:1: a title and a standfirst across, the text in three columns.
const article = [
  on(0, 0.05, 0.06, 0.90, 0.12, { fontSize: 44, kind: 'heading1', hint: 'Title' }),
  on(0, 0.05, 0.21, 0.90, 0.08, { fontSize: 20, hint: 'Standfirst: what it is about, in a sentence or two' }),
  on(0, 0.05, 0.33, 0.90, 0.61, { fontSize: 15, columns: 3, hint: 'Text' }),
];
// A spread: two sheets of 1:√2 (A paper, portrait), as an open book: a heading over the text on each.
const spread = [0, 1].flatMap((sheet) => [
  on(sheet, 0.10, 0.07, 0.80, 0.08, { fontSize: 28, kind: 'heading2', hint: sheet ? 'Right page heading' : 'Left page heading' }),
  on(sheet, 0.10, 0.18, 0.80, 0.75, { fontSize: 15, hint: 'Text' }),
]);
// A board on one sheet of √2:1: a title across and six notes, three by two.
const board = [
  on(0, 0.04, 0.05, 0.92, 0.09, { fontSize: 36, kind: 'heading1', hint: 'Title' }),
  ...[0, 1].flatMap((row) => [0, 1, 2].map((col) => on(0, 0.04 + col * 0.31, 0.18 + row * 0.41, 0.29, 0.37, { fontSize: 16, hint: 'Note' }))),
];

export const BUILT_IN = Object.freeze([
  { id: 'zine', name: 'Zine', builtIn: true, note: 'Two sheets of √2:1 side by side: a cover with an opening, and an inside spread', paper: { ratio: RATIO.landscape, sheets: 2 }, blocks: zine },
  { id: 'article', name: 'Article', builtIn: true, note: 'One sheet of √2:1: title, standfirst, text in three columns', paper: { ratio: RATIO.landscape, sheets: 1 }, blocks: article },
  { id: 'spread', name: 'Spread', builtIn: true, note: 'Two sheets of 1:√2 side by side, as an open book', paper: { ratio: RATIO.portrait, sheets: 2 }, blocks: spread },
  { id: 'board', name: 'Board', builtIn: true, note: 'One sheet of √2:1: a title and six notes', paper: { ratio: RATIO.landscape, sheets: 1 }, blocks: board },
]);

// The template of a page: where its text blocks stand and how each is set, nothing of what they
// say, on one sheet the shape of the canvas (aspect) the page is laid out on.
export function templateOfPage(doc, pageId, aspect = REFERENCE.width / REFERENCE.height) {
  const blocks = readingOrder(nodesOn(doc, pageId)).filter((node) => node.type === 'text').map((node) => {
    const first = blocksOf(doc, node.id)[0];
    const kind = first && ['heading1', 'heading2'].includes(first.kind) ? first.kind : undefined;
    return on(0, round(node.x + 0.5), round(node.y + 0.5), round(node.width), round(node.height), {
      ...(Number.isFinite(node.fontSize) ? { fontSize: node.fontSize } : {}),
      ...(node.columns > 1 ? { columns: node.columns } : {}),
      ...(first?.align && first.align !== 'left' ? { align: first.align } : {}),
      ...(kind ? { kind } : {}),
      hint: first?.hint ?? (kind === 'heading1' ? 'Title' : kind === 'heading2' ? 'Heading' : 'Text'),
    });
  });
  if (!blocks.length) throw Error('The page has no text blocks to make a template of');
  // (Saved whole, the canvas as one sheet: made again on a canvas of that shape, it is the same.)
  return { paper: { ratio: round(aspect), sheets: 1, whole: true }, blocks };
}

// How a template's sheets are said: "2 × √2:1".
export const paperName = (paper) => (paper.sheets > 1 ? paper.sheets + ' × ' : '') + ratioName(paper.ratio) + (paper.whole ? ' (the screen it was saved on)' : '');
// The blocks of a page made from a template on a canvas of a shape: for each box a text block (a
// node) holding one empty block of its kind, alignment and hint. ids: { node(), block() }.
export function pageFromTemplate(template, pageId, ids, aspect) {
  const nodes = [], blocks = [];
  for (const item of resolve(template, aspect)) {
    const node = { id: ids.node(), type: 'text', page: pageId, x: item.x, y: item.y, width: item.width, height: item.height, minHeight: item.height,
      ...(Number.isFinite(item.fontSize) ? { fontSize: item.fontSize } : {}), ...(item.columns > 1 ? { columns: item.columns } : {}) };
    nodes.push(node);
    blocks.push({ id: ids.block(), node: node.id, kind: item.kind ?? 'paragraph', align: item.align ?? 'left', runs: [], ...(item.hint ? { hint: item.hint } : {}) });
  }
  return { nodes, blocks };
}
