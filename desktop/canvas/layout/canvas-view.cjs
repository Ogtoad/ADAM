// What agents can see of the canvas: every page of the chapter showing with the blocks on it (each
// a box on its page, nodes.mjs) and the free room, what the window last measured, and what the
// user has selected. The selection is live state, not part of the document.
const N = require('../blocks/nodes.mjs');
const { runsMarkdown, formatted, cutRuns } = require('../editing/canvas-write.cjs');
const { tablePlain } = require('../blocks/tables.cjs');
const P = require('./canvas-places.cjs');
const plain = (block) => (block.kind === 'image' ? '[image] ' + (block.alt ?? '') : block.kind === 'table' ? tablePlain(block) : (block.runs ?? []).map((run) => run.text).join(''));
const preview = (text, max = 240) => (text.length > max ? text.slice(0, max - 1) + '…' : text);

function panelSummary(panel) {
  return {
    id: panel.id,
    kind: panel.kind,
    title: panel.config?.title ?? panel.config?.sourceId ?? panel.config?.url ?? panel.kind,
    pinned: panel.placement?.kind === 'workspace',
    ...(panel.placement?.kind === 'workspace' ? Object.fromEntries(['x', 'y', 'width'].filter((key) => panel.placement[key] !== undefined).map((key) => [key, panel.placement[key]])) : {}),
    ...(panel.placement?.padding !== undefined ? { padding: panel.placement.padding } : {}),
    ...(panel.placement?.scale !== undefined ? { scale: panel.placement.scale } : {}),
  };
}

// options narrow what comes back: page (a number) for one page, kinds to keep only some block
// kinds (for instance the headings), preview for how much of each block's text.
function overviewOf(doc, geometry, selection, viewId, options = {}, times = {}) {
  const pages = doc.pages ?? [];
  if (options.page !== undefined && !pages[options.page - 1])
    throw Error('canvas.overview: unknown page ' + options.page + '. The chapter showing has ' + pages.length + (pages.length === 1 ? ' page.' : ' pages.'));
  const kinds = Array.isArray(options.kinds) && options.kinds.length ? new Set(options.kinds) : null;
  const length = Number.isInteger(options.preview) ? Math.max(0, Math.min(options.preview, 2000)) : 240;
  const describe = (block) => {
    const text = plain(block);
    // Formatted text (marks, links, colour) also comes as the inline Markdown canvas.write takes, cut to the same preview.
    const markdown = length && !['image', 'math', 'code', 'table'].includes(block.kind) && formatted(block.runs)
      ? runsMarkdown(cutRuns(block.runs, text.length > length ? length - 1 : length)) + (text.length > length ? '…' : '') : undefined;
    return { id: block.id, kind: block.kind, ...times[block.id], align: block.align, ...(block.kind === 'listItem' && block.level ? { level: block.level } : {}), length: text.length, ...(length ? { text: preview(text, length) } : {}), ...(markdown ? { markdown } : {}) };
  };
  const shown = pages.filter((page, index) => options.page === undefined || index === options.page - 1).map((page) => ({
    number: N.pageNumber(doc, page.id),
    id: page.id,
    current: page.id === doc.pageId,
    title: P.titleOf(doc, page.id),
    nodes: N.readingOrder(N.nodesOn(doc, page.id)).map((node) => {
      if (node.type === 'widget') { const panel = doc.panels.find((item) => item.id === node.id); return { ...P.nodeView(node), ...(panel ? { panel: panelSummary(panel) } : {}) }; }
      return { ...P.nodeView(node), blocks: N.blocksOf(doc, node.id).filter((block) => !kinds || kinds.has(block.kind)).map(describe) };
    }).filter((node) => !kinds || node.type === 'widget' || node.blocks.length),
    freeRoom: P.freeRoomOf(doc, page.id),
  }));
  const fresh = geometry && geometry.revision === doc.revision;
  return {
    canvasId: doc.id,
    viewId,
    revision: doc.revision,
    units: P.UNITS,
    pages: shown,
    // A new page the window shows, with nothing on it yet.
    ...(doc.pageId && !pages.some((page) => page.id === doc.pageId) ? { newPage: { number: pages.length + 1, id: doc.pageId, current: true } } : {}),
    pinned: (doc.panels ?? []).filter((panel) => panel.placement?.kind === 'workspace').map(panelSummary),
    view: { measured: Boolean(fresh), ...(geometry?.pageId ? { pageId: geometry.pageId } : {}), ...(geometry?.viewport ? { viewport: geometry.viewport } : {}) },
    selection: selectionOf(doc, selection),
  };
}

function selectionOf(doc, selection) {
  if (!selection) return null;
  const blocks = selection.blocks
    .map((range) => {
      const block = doc.blocks.find((b) => b.id === range.id);
      if (!block) return null;
      const text = plain(block);
      const start = Math.max(0, Math.min(text.length, range.start));
      const end = Math.max(start, Math.min(text.length, range.end));
      return { id: range.id, nodeId: block.node, kind: block.kind, start, end, text: text.slice(start, end), blockText: preview(text) };
    })
    .filter(Boolean);
  if (!blocks.length) return null;
  const collapsed = blocks.length === 1 && blocks[0].start === blocks[0].end;
  const node = N.nodeOfBlock(doc, blocks[0].id);
  return {
    pageNumber: (node && N.pageNumber(doc, node.page)) || 1,
    collapsed,
    text: collapsed ? '' : selection.text || blocks.map((b) => b.text).join('\n'),
    blocks,
    reportedAt: selection.at,
  };
}

function registerCanvasView({ add, canvas, geometry, viewId }) {
  let selection = null;
  add(
    'canvas.selectionReport',
    { blocks: { type: 'array' }, text: { type: 'string', maxLength: 16000 } },
    ['blocks'],
    (a) => {
      if (a.blocks.length > 200 || !a.blocks.every((b) => b && typeof b.id === 'string' && Number.isSafeInteger(b.start) && Number.isSafeInteger(b.end)))
        throw Error('Invalid selection');
      selection = a.blocks.length ? { blocks: a.blocks, text: a.text ?? '', at: new Date().toISOString() } : null;
      return { recorded: true };
    },
    'Record the current selection in the document view.',
  );
  add('canvas.selection', {}, [], () => selectionOf(canvas.read(), selection),
    'What the user currently has selected in the document: the page, the blocks with character ranges, and the selected text. Null when nothing is selected. A collapsed selection is just the caret position.');
  add('canvas.overview', { page: { type: 'integer' }, kinds: { type: 'array' }, preview: { type: 'integer' } }, [],
    (options) => overviewOf(canvas.read(), geometry(), selection, viewId, options, canvas.blockTimes?.() ?? {}),
    'The canvas as the user sees it: every page of the chapter showing (number, id, title, whether it is showing) with its blocks in reading order, each with its box ({ x, y, width, height }: ' + P.UNITS + ') and what it holds (each text block\'s blocks: kind, createdAt and lastEditedAt as ISO times where the book has them, a text preview, and markdown when the block has formatting; a widget its panel), and each page\'s freeRoom; the panels pinned over every page; and the current selection. On a large document ask for less: page for one page, kinds (for example ["heading1", "heading2"]) to keep only those blocks, preview for how many characters of each block (0 for none). Use block and panel ids with show_target to highlight, select, or scroll to them.');
  return { selection: () => selection };
}

// What the window reports of the page it shows: { revision, pageId, viewport: { width, height }
// in pixels, type (nodes.typeAt of the book's settings), nodes: [{ id, height, content }] }, the
// heights as shares of the viewport's height. Kept for the tools (the type, the viewport's shape).
function registerMeasurements({ add, canvas, viewId, getGeometry, setGeometry }) {
  const int = { type: 'integer' }, str = { type: 'string' }, obj = { type: 'object' };
  add('canvas.geometry', {}, [], () => {
    const doc = canvas.read();
    const geometry = getGeometry();
    if (!geometry || geometry.revision !== doc.revision) return { viewId, revision: doc.revision, measured: false };
    return { viewId, measured: true, ...geometry };
  });
  add('canvas.measure', { revision: int, pageId: str, viewport: obj, type: obj, nodes: { type: 'array' } }, ['revision'], (args) => {
    const doc = canvas.read();
    const authority = doc.revision === args.revision;
    if (authority) {
      const viewport = args.viewport && Number.isFinite(args.viewport.width) && Number.isFinite(args.viewport.height) ? { width: args.viewport.width, height: args.viewport.height } : undefined;
      const nodes = (Array.isArray(args.nodes) ? args.nodes : []).filter((node) => node && typeof node.id === 'string').slice(0, 2000)
        .map((node) => ({ id: node.id, ...(Number.isFinite(node.height) ? { height: node.height } : {}), ...(Number.isFinite(node.content) ? { content: node.content } : {}) }));
      setGeometry({ revision: args.revision, pageId: args.pageId ?? doc.pageId, ...(viewport ? { viewport } : {}), ...(args.type && Number.isFinite(args.type.lineHeight) ? { type: args.type } : {}), nodes, chapterId: doc.chapterId });
    }
    return { authority, revision: getGeometry()?.revision };
  });
}

module.exports = { registerMeasurements, registerCanvasView, overviewOf, selectionOf, panelSummary };
