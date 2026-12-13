// Design templates: where a page's text blocks stand and how each is set (font size, columns,
// alignment, the kind of its first line), with nothing written in them. A page made from one has
// those blocks, empty, each with a hint of what goes in it (block.hint, shown faintly until it is
// written in), and each as tall at least as the template says (node.minHeight). Filling a page
// is writing in its blocks: the user types in them; an agent says each anew where it stands
// (canvas.write { replace: its block id }), which keeps its place and setting.
//
// A template of the app's own (BUILT_IN) is laid out on a column grid, as a printed page is:
//   - The grid. The page, inside its margins, is so many columns of one width with a gutter
//     between them: as many as keep a column a comfortable line of running text (about 45 to 60
//     letters), four on a page of the reference shape and six on an ultrawide one. Every block
//     spans whole columns, so every left and right edge on the page is a grid line; a block of
//     text set in columns has one for each grid column it spans, the gutter between them
//     (node.columnGap), so its lines stand on the grid too. A wider page gets more columns, never
//     longer lines.
//   - The measure. Nothing is set in lines longer than its type reads well in: a standfirst and
//     a caption span as many columns as that allows and no more.
//   - The rhythm. Heights and the room between rows are whole lines of running text (LINE), so
//     what stands side by side starts and ends on the same lines.
//   - The scale. Sizes are steps of one scale (SCALE: each a quarter larger than the last), which
//     is what makes a title, a heading, a standfirst and a caption read as a hierarchy.
//   - Figures. A place for a figure has a shape (its width to its height), so a picture or a
//     diagram fills it instead of standing small in a strip; text takes the height that is left.
// Everything is measured in pixels of type at REFERENCE size, which is what type scales by
// (nodes.mjs typeScaleOf), so the proportions hold on every page.
//
// The user saves more from a page (its text blocks' places and settings, as shares of the page:
// templateOfPage), kept in the book (documents: design-templates); made into a page they stand at
// the same shares of it. Shared by the window and the host (canvas-write.cjs).
import { blocksOf, nodesOn, readingOrder, round, FONT_SIZES, HEADINGS as KIND, MAX_COLUMNS, REFERENCE, SLACK } from '../blocks/nodes.mjs';

const LEADING = 1.58;                 // running text (the book's default line height: workspace-config)
// A line of running text, in pixels at REFERENCE size: the unit of the page's rhythm.
export const LINE = 16 * LEADING;
export const MARGIN = Math.round(1.5 * LINE);   // from the page's edges
export const GUTTER = Math.round(1.5 * LINE);   // between the grid's columns
export const LEAD = Math.round(LINE);           // between what stands one under another
// The grid's columns: as near COLUMN wide as the page divides into, FEWEST to MOST of them. On a
// page wider than MOST columns of WIDEST, the margins take what is over.
const COLUMN = 380, WIDEST = 460, FEWEST = 4, MOST = 6;
// The type scale: 16 pixels and steps of a quarter up and down.
export const SCALE = Object.freeze({ small: 13, text: 16, lead: 20, quote: 25, heading: 31, title: 49, display: 76 });

// The grid of a page W wide (pixels at REFERENCE size): { n, column, gutter, left }.
export function gridOf(W) {
  const n = Math.min(MOST, Math.max(FEWEST, Math.round((W - 2 * MARGIN + GUTTER) / (COLUMN + GUTTER))));
  const column = Math.min(WIDEST, (W - 2 * MARGIN - (n - 1) * GUTTER) / n);
  return { n, column, gutter: GUTTER, left: (W - n * column - (n - 1) * GUTTER) / 2 };
}

// A layout is a tree, made for a grid of n columns. col(children): one under another, each as
// wide as the col. row(children): side by side, each spanning so many grid columns (span; one
// may leave it out and take what is left). text(hint, setting): a text block; figure(hint,
// setting): a place for a figure; space(): room left empty.
// How tall a part of a col is: lines (so many lines of its type), ratio (a figure: its width to
// its height, and never more than most of the col's height), or a share of what is left (fr; 1).
// A row is as tall as the tallest of its parts that says, or shares what is left.
// size: the size its type is drawn at; kind: heading1 or heading2; align; columns: true for one
// to each grid column it spans.
const col = (children, more = {}) => ({ dir: 'col', children, ...more });
const row = (children, more = {}) => ({ dir: 'row', children, ...more });
const text = (hint, setting = {}) => ({ hint, ...setting });
// A place for a figure: a picture, a diagram, a table or a formula written on the page takes the
// next empty one, fitted whole in its box and in the middle of it (canvas-write.cjs).
const figure = (hint = 'Figure: a picture or a diagram', more = {}) => ({ hint, figure: true, ...more });
const space = (more = {}) => ({ space: true, ...more });
// A caption under a figure k columns wide: one column of it, the rest left empty.
const caption = (k, hint = 'Caption') => k > 1 ? row([text(hint, { size: SCALE.small, lines: 2, span: 1 }), space()]) : text(hint, { size: SCALE.small, lines: 2 });

const lineOf = (leaf) => (leaf.size ?? 16) * (KIND[leaf.kind]?.leading ?? LEADING);
const lines = (px) => Math.ceil(px / LINE - 0.01) * LINE;
// How tall a part of a col is when it says so itself, in a box w wide with h to share;
// undefined: it shares what is left.
function tall(part, w, h, grid) {
  if (part.space && !Number.isFinite(part.lines)) return undefined;
  if (!part.dir) {
    if (Number.isFinite(part.ratio)) return Math.min(lines(w / part.ratio), Math.floor(h * (part.most ?? 0.5) / LINE) * LINE);
    // (As tall as the host takes so many lines to be, nodes.mjs estimateHeight, so that writing
    // them in does not make it grow; in whole lines of running text.)
    return Number.isFinite(part.lines) ? lines(Math.max(part.lines * lineOf(part) + SLACK * (part.size ?? 16) / (KIND[part.kind]?.scale ?? 1) + 1, 1.5 * (part.size ?? 16))) : undefined;
  }
  if (Number.isFinite(part.fr)) return undefined;
  if (part.dir === 'row') {
    const set = widths(part, w, grid).map((width, index) => tall(part.children[index], width, h, grid)).filter(Number.isFinite);
    return set.length ? Math.max(...set) : undefined;
  }
  const sizes = part.children.map((child) => tall(child, w, h, grid));
  return sizes.every(Number.isFinite) ? sizes.reduce((sum, size) => sum + size, 0) + LEAD * (sizes.length - 1) : undefined;
}
// The widths of a row's parts in a box w wide: whole grid columns.
function widths(part, w, grid) {
  const all = Math.round((w + grid.gutter) / (grid.column + grid.gutter));
  const said = part.children.reduce((sum, child) => sum + (child.span ?? 0), 0);
  const open = part.children.filter((child) => !child.span).length;
  return part.children.map((child) => { const k = child.span ?? Math.max(1, (all - said) / open); return k * grid.column + (k - 1) * grid.gutter; });
}
// The boxes of a layout's blocks in a box { x, y, w, h } (pixels at REFERENCE size).
function place(part, box, grid, out) {
  if (part.space) return out;
  if (!part.dir) { out.push({ ...part, box }); return out; }
  if (part.dir === 'row') {
    let x = box.x;
    widths(part, box.w, grid).forEach((w, index) => { place(part.children[index], { x, y: box.y, w, h: box.h }, grid, out); x += w + grid.gutter; });
    return out;
  }
  const sizes = part.children.map((child) => tall(child, box.w, box.h, grid));
  const free = box.h - LEAD * (sizes.length - 1) - sizes.filter(Number.isFinite).reduce((sum, size) => sum + size, 0);
  const shares = part.children.reduce((sum, child, index) => sum + (Number.isFinite(sizes[index]) ? 0 : child.fr ?? 1), 0);
  let y = box.y;
  part.children.forEach((child, index) => {
    const h = Number.isFinite(sizes[index]) ? sizes[index] : Math.max(0, free) * (child.fr ?? 1) / shares;
    place(child, { x: box.x, y, w: box.w, h }, grid, out);
    y += h + LEAD;
  });
  return out;
}

// A template's blocks on a page of a shape (aspect: its width over its height): boxes in the
// page's units (nodes.mjs), with their settings.
export function resolve(template, aspect = REFERENCE.width / REFERENCE.height) {
  // (A template saved from a page: its blocks at the same shares of this page.)
  if (!template.layout) return template.blocks.map(({ sheet: _sheet, u, v, w, h, ...setting }) => ({ x: round(u - 0.5), y: round(v - 0.5), width: round(w), height: round(h), ...setting }));
  // The page in pixels of type at REFERENCE size: type scales by the side the page is smaller on.
  const wide = aspect >= REFERENCE.width / REFERENCE.height;
  const W = wide ? REFERENCE.height * aspect : REFERENCE.width, H = wide ? REFERENCE.height : REFERENCE.width / aspect;
  const grid = gridOf(W);
  const whole = { x: grid.left, y: MARGIN, w: W - 2 * grid.left, h: H - 2 * MARGIN };
  return place(template.layout(grid.n), whole, grid, []).map(({ box, size, kind, align, columns, hint, figure: forFigure }) => {
    // (A block's own size is its running text's: a heading in it is drawn larger, canvas.css.)
    const fontSize = Number.isFinite(size) && size !== 16 ? Math.min(FONT_SIZES.most, Math.max(FONT_SIZES.least, Math.round(size / (KIND[kind]?.scale ?? 1) * 10) / 10)) : undefined;
    // (One column of text to each grid column it spans, the gutter between them.)
    const count = columns ? Math.min(MAX_COLUMNS, Math.round((box.w + grid.gutter) / (grid.column + grid.gutter))) : 1;
    return { x: round(box.x / W - 0.5), y: round(box.y / H - 0.5), width: round(box.w / W), height: round(box.h / H),
      ...(fontSize ? { fontSize } : {}), ...(count > 1 ? { columns: count, columnGap: round(grid.gutter / box.w) } : {}), ...(align ? { align } : {}), ...(kind ? { kind } : {}), ...(forFigure ? { figure: true } : {}), hint };
  });
}

const title = (hint, more = {}) => text(hint, { size: SCALE.title, kind: 'heading1', lines: 1, ...more });
const heading = (hint) => text(hint, { size: SCALE.heading, kind: 'heading2', lines: 1 });
// An article: a title, a standfirst of a readable width under it, the text in columns down to
// the foot, and beside it a figure with its caption and an aside.
const article = (n) => {
  const side = n >= 6 ? 2 : 1;
  return col([
    title('Title'),
    row([text('Standfirst: what it is about, in a sentence or two', { size: SCALE.quote, lines: 2, span: 2 }), space()]),
    row([
      text('Text', { columns: true, span: n - side }),
      col([figure(undefined, { ratio: 4 / 3 }), caption(side), text('Aside: a fact, a list, a note', { size: SCALE.small, columns: true })], { span: side }),
    ]),
  ]);
};
// A zine: a cover on the left (its title, a subtitle, a picture, an opening) and the inside on
// the right (a heading, then the story, with a side column: a pull quote, a figure, small print).
const zine = (n) => row([
  col([
    text('Cover title', { size: SCALE.display, kind: 'heading1', align: 'center', lines: 2 }),
    text('Subtitle', { size: SCALE.quote, align: 'center', lines: 1 }),
    figure('Cover picture', { ratio: 16 / 10, most: 0.4 }),
    text('Opening: what this issue is about', { columns: true }),
  ], { span: 2 }),
  col([
    heading('Heading'),
    row([
      text('Story', { columns: true, span: n - 3 }),
      col([text('Pull quote', { size: SCALE.quote, align: 'center', lines: 4 }), figure(undefined, { ratio: 1, most: 0.4 }), caption(1), text('Small print, credits', { size: SCALE.small })], { span: 1 }),
    ]),
  ], { span: n - 2 }),
]);
// A spread: two pages side by side, as an open book: a heading over the text on the left; a
// heading, a figure with its caption and the text under it on the right.
const spread = (n) => {
  const left = Math.floor(n / 2), right = n - left;
  return row([
    col([heading('Left page heading'), text('Text', { columns: true })], { span: left }),
    col([heading('Right page heading'), figure(undefined, { ratio: right > 2 ? 21 / 9 : 16 / 9, most: 0.45 }), caption(right), text('Text', { columns: true })], { span: right }),
  ]);
};
// A board: a title across, a large figure with notes beside it, and a row of notes under them,
// one to each column of the grid.
const board = (n) => {
  const wide = Math.ceil(n / 2);
  return col([
    title('Title'),
    row([figure('Figure: the diagram or picture the notes are about', { span: wide }), ...Array.from({ length: n - wide }, () => text('Note', { span: 1 }))], { fr: 3 }),
    row(Array.from({ length: n }, () => text('Note', { span: 1 })), { fr: 2 }),
  ]);
};

export const BUILT_IN = Object.freeze([
  { id: 'zine', name: 'Zine', builtIn: true, note: 'A cover on the left (title, subtitle, picture, opening) and the inside on the right (heading, story, and a side column with a pull quote and a figure)', layout: zine },
  { id: 'article', name: 'Article', builtIn: true, note: 'A title, a standfirst, the text in columns, and a figure with its caption beside it', layout: article },
  { id: 'spread', name: 'Spread', builtIn: true, note: 'Two pages side by side, as an open book: a heading over the text on each, and a figure on the right one', layout: spread },
  { id: 'board', name: 'Board', builtIn: true, note: 'A title, a large figure with notes beside it, and a row of notes under them', layout: board },
]);

// The template of a page: where its text blocks stand and how each is set, nothing of what they
// say, as shares of the page.
export function templateOfPage(doc, pageId) {
  const blocks = readingOrder(nodesOn(doc, pageId)).filter((node) => node.type === 'text').map((node) => {
    const first = blocksOf(doc, node.id)[0];
    const kind = first && ['heading1', 'heading2'].includes(first.kind) ? first.kind : undefined;
    return { u: round(node.x + 0.5), v: round(node.y + 0.5), w: round(node.width), h: round(node.height),
      ...(Number.isFinite(node.fontSize) ? { fontSize: node.fontSize } : {}),
      ...(node.columns > 1 ? { columns: node.columns, ...(Number.isFinite(node.columnGap) ? { columnGap: node.columnGap } : {}) } : {}),
      ...(first?.align && first.align !== 'left' ? { align: first.align } : {}),
      ...(kind ? { kind } : {}),
      ...(first?.slot === 'figure' ? { figure: true } : {}),
      hint: first?.hint ?? (kind === 'heading1' ? 'Title' : kind === 'heading2' ? 'Heading' : 'Text'),
    };
  });
  if (!blocks.length) throw Error('The page has no text blocks to make a template of');
  return { blocks };
}


// The blocks of a page made from a template on a canvas of a shape: for each box a text block (a
// node) holding one empty block of its kind, alignment and hint. ids: { node(), block() }.
export function pageFromTemplate(template, pageId, ids, aspect) {
  const nodes = [], blocks = [];
  for (const item of resolve(template, aspect)) {
    const node = { id: ids.node(), type: 'text', page: pageId, x: item.x, y: item.y, width: item.width, height: item.height, minHeight: item.height,
      ...(Number.isFinite(item.fontSize) ? { fontSize: item.fontSize } : {}), ...(item.columns > 1 ? { columns: item.columns, ...(Number.isFinite(item.columnGap) ? { columnGap: item.columnGap } : {}) } : {}) };
    nodes.push(node);
    blocks.push({ id: ids.block(), node: node.id, kind: item.kind ?? 'paragraph', align: item.align ?? 'left', runs: [], ...(item.hint ? { hint: item.hint } : {}), ...(item.figure ? { slot: 'figure' } : {}) });
  }
  return { nodes, blocks };
}
