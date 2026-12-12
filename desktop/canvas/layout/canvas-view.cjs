const { suggestedPlacement } = require('./panel-layout.cjs');
// What agents can see of the canvas: the document, where each block and panel currently sits in
// the rendered columns (from the renderer's measurements), how much room each column has, and
// what the user has selected. The selection is live state, not part of the document.

const { runsMarkdown, formatted, cutRuns } = require('../editing/canvas-write.cjs');
const { tablePlain } = require('../blocks/tables.cjs');
const { windowPages, pageOfBlock, panelOnPage } = require('./window-pages.cjs');
const { canvasIds } = require('../blocks/canvases.mjs');
const { layoutOf, placeOf } = require('./canvas-places.cjs');
const plain = (block) => (block.kind === 'image' ? '[image] ' + (block.alt ?? '') : block.kind === 'table' ? tablePlain(block) : (block.runs ?? []).map((run) => run.text).join(''));
const preview = (text, max = 240) => (text.length > max ? text.slice(0, max - 1) + '…' : text);

// options narrow what comes back: page (a number) for one page, kinds to keep only some block
// kinds (for instance the headings), preview for how much of each block's text. The pages are
// the window's (window-pages.cjs), numbered as its footer numbers them, each with the block it
// begins with (`blockId`).
function overviewOf(doc, geometry, selection, viewId, options = {}, times = {}) {
  const sheets = windowPages(doc, geometry?.pages);
  const wanted = Number.isInteger(options.page) ? sheets[options.page - 1] : undefined;
  if (options.page !== undefined && !wanted)
    throw Error('canvas.overview: unknown page ' + options.page + '. The chapter showing has ' + sheets.length + ' pages.');
  const kinds = Array.isArray(options.kinds) && options.kinds.length ? new Set(options.kinds) : null;
  const length = Number.isInteger(options.preview) ? Math.max(0, Math.min(options.preview, 2000)) : 240;
  const fresh = geometry && geometry.revision === doc.revision;
  // (Each page with the canvas it is of and its text block, and where each free node was put:
  // canvas-places.cjs.)
  const ids = canvasIds(doc.blocks);
  const placed = (kind, record, canvasId) => { const place = placeOf(doc, kind, record, canvasId); return place ? { place } : {}; };
  const pages = sheets.filter((sheet) => !wanted || sheet === wanted).map((sheet) => ({
    number: sheet.number,
    ...(sheet.blockId ? { blockId: sheet.blockId } : {}),
    current: sheet.current,
    ...layoutOf(doc, ids[sheet.start ?? 0] ?? ''),
    blocks: sheet.blocks.map((block, index) => ({ block, position: sheet.start + index })).filter(({ block }) => !kinds || kinds.has(block.kind)).map(({ block, position }) => {
      const text = plain(block);
      // Formatted text (marks, links, colour) also comes as the inline Markdown canvas.write takes, cut to the same preview.
      const markdown = length && !['image', 'math', 'code', 'table'].includes(block.kind) && formatted(block.runs)
        ? runsMarkdown(cutRuns(block.runs, text.length > length ? length - 1 : length)) + (text.length > length ? '…' : '') : undefined;
      return { id: block.id, position: position + 1, kind: block.kind, ...times[block.id], align: block.align, ...(block.kind === 'listItem' && block.level ? { level: block.level } : {}), length: text.length, ...(length ? { text: preview(text, length) } : {}), ...(markdown ? { markdown } : {}), ...placed('block', block, ids[sheet.start ?? 0] ?? '') };
    }),
    panels: doc.panels
      .filter((panel) => panel.placement.kind === 'workspace' || panelOnPage(doc, panel, sheet))
      .map((panel) => ({ ...panelSummary(panel), ...placed('panel', panel, ids[sheet.start ?? 0] ?? '') })),
  }));
  const columns = fresh
    ? geometry.columns.map((column) => ({
        column: column.column,
        height: Math.round(column.height),
        occupied: Math.round(column.occupied),
        available: Math.round(column.available),
        ...(column.freeRegions && { freeRegions: column.freeRegions, largestFree: column.largestFree }),
        overflow: column.overflow,
        items: (column.items ?? []).map((item) => ({
          ...item,
          ...(item.kind === 'block'
            ? { preview: preview(plain(doc.blocks.find((b) => b.id === item.id) ?? {}), 80) }
            : { title: doc.panels.find((p) => p.id === item.id)?.config?.title, panelKind: doc.panels.find((p) => p.id === item.id)?.kind }),
        })),
      }))
    : [];
  return {
    canvasId: doc.id,
    viewId,
    revision: doc.revision,
    pages,
    view: {
      measured: Boolean(fresh),
      columnCount: columns.length,
      columnHeight: fresh ? Math.round(geometry.height) : undefined,
      columns,
      suggestedPlacement: suggestedPlacement(fresh ? geometry : null),
    },
    selection: selectionOf(doc, selection, geometry?.pages),
  };
}

function panelSummary(panel) {
  return {
    id: panel.id,
    kind: panel.kind,
    title: panel.config?.title ?? panel.config?.sourceId ?? panel.config?.url ?? panel.kind,
    pinned: panel.placement.kind === 'workspace',
    column: panel.placement.column ?? 1,
    top: panel.placement.top ?? 0,
    ...require('./panel-layout.cjs').sizeSummary(panel.placement),
  };
}

function selectionOf(doc, selection, reported) {
  if (!selection) return null;
  const blocks = selection.blocks
    .map((range) => {
      const position = doc.blocks.findIndex((b) => b.id === range.id);
      if (position === -1) return null;
      const text = plain(doc.blocks[position]);
      const start = Math.max(0, Math.min(text.length, range.start));
      const end = Math.max(start, Math.min(text.length, range.end));
      return { id: range.id, position: position + 1, kind: doc.blocks[position].kind, start, end, text: text.slice(start, end), blockText: preview(text) };
    })
    .filter(Boolean);
  if (!blocks.length) return null;
  const collapsed = blocks.length === 1 && blocks[0].start === blocks[0].end;
  return {
    pageNumber: pageOfBlock(windowPages(doc, reported), blocks[0].id)?.number ?? 1,
    collapsed,
    text: collapsed ? '' : selection.text || blocks.map((b) => b.text).join('\n'),
    blocks,
    reportedAt: selection.at,
  };
}

function registerCanvasView({ add, canvas, geometry, viewId }) {
  const str = { type: 'string' };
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
  add('canvas.selection', {}, [], () => selectionOf(canvas.read(), selection, geometry()?.pages),
    'What the user currently has selected in the document: the page, the blocks with character ranges, and the selected text. Null when nothing is selected. A collapsed selection is just the caret position.');
  add('canvas.overview', { page: { type: 'integer' }, kinds: { type: 'array' }, preview: { type: 'integer' } }, [],
    (options) => overviewOf(canvas.read(), geometry(), selection, viewId, options, canvas.blockTimes?.() ?? {}),
    'The canvas as the user sees it: every page with the canvas it is of and its textBlock (the node the page\'s text is: page.read explains), its blocks (kind, position, createdAt and lastEditedAt as ISO times where the book has them: when the block was made and when its content last changed, which is how to tell the latest thing written; text preview, and markdown when the block has formatting: **bold**, _italic_, <u>underline</u>, `code`, [links](…), coloured text as [text]{color=name}) and panels, each with its place ({ x, y, width, height }, in hundredths of the page) when it is a node of its own, standing free on the page; for the current page, each column\'s measured items with their top offset and height, the free space per column, and a suggested placement for something new; plus the current selection. On a large document ask for less: page for one page, kinds (for example ["heading1", "heading2"]) to keep only those blocks, preview for how many characters of each block (0 for none). Use block and panel ids with show_target to highlight, select, or scroll to them.');
  return { selection: () => selection };
}

function registerMeasurements({ add, canvas, viewId, getGeometry, setGeometry }) {
  const known = new Map();
  const int = { type: 'integer' }, str = { type: 'string' };
  add('canvas.geometry', {}, [], () => {
    const doc = canvas.read();
    const geometry = getGeometry();
    if (!geometry || geometry.revision !== doc.revision)
      return { viewId, revision: doc.revision, measured: false };
    return { viewId, measured: true, ...geometry };
  });
  add(
    'canvas.measure',
    {
      revision: int,
      // The block the page showing begins with.
      blockId: str,
      columns: { type: 'array' },
      overflow: { type: 'boolean' },
      freeSpace: { type: 'number' },
      height: { type: 'number' },
      width: { type: 'number' },
      // The window's pages (window-pages.cjs): the block each one begins with.
      pages: { type: 'array' },
      // The box of each node that stands free on the page showing (canvas-places.cjs rects).
      nodes: { type: 'array' },
      type: { type: 'object' },
    },
    ['revision'],
    (args) => {
      const doc = canvas.read();
      const authority = doc.revision === args.revision;
      // Boxes are kept from page to page: the window measures the page showing, and a node of
      // another page is as large as it was when its page was last shown (live: measured now).
      if (authority) {
        const now = new Set((args.nodes ?? []).map((node) => node.id));
        const standing = new Set([...doc.blocks.map((block) => block.id), ...doc.panels.map((panel) => panel.id)]);
        for (const [id, node] of known) { if (!standing.has(id)) known.delete(id); else if (!now.has(id)) known.set(id, { ...node, live: false }); }
        for (const node of args.nodes ?? []) known.set(node.id, { ...node, live: true });
        setGeometry({ ...args, nodes: [...known.values()], chapterId: doc.chapterId });
      }
      return { authority, revision: getGeometry()?.revision };
    },
  );
}

module.exports = { registerMeasurements, registerCanvasView, overviewOf, selectionOf };
