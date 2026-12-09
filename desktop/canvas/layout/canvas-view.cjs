const { suggestedPlacement } = require('./panel-layout.cjs');
// What agents can see of the canvas: the document, where each block and panel currently sits in
// the rendered columns (from the renderer's measurements), how much room each column has, and
// what the user has selected. The selection is live state, not part of the document.

const { runsMarkdown, formatted, cutRuns } = require('../editing/canvas-write.cjs');
const { tablePlain } = require('../blocks/tables.cjs');
const { windowPages, pageOfBlock } = require('./window-pages.cjs');
const plain = (block) => (block.kind === 'image' ? '[image] ' + (block.alt ?? '') : block.kind === 'table' ? tablePlain(block) : (block.runs ?? []).map((run) => run.text).join(''));
const preview = (text, max = 240) => (text.length > max ? text.slice(0, max - 1) + '…' : text);

// options narrow what comes back: page (a number) or pageId for one page, kinds to keep only
// some block kinds (for instance the headings), preview for how much of each block's text.
// The pages are the window's (window-pages.cjs), numbered as its footer numbers them: `id` is
// the stored page a page is part of (several may share it), `blockId` the block it begins with.
function overviewOf(doc, geometry, selection, viewId, options = {}) {
  const sheets = windowPages(doc, geometry?.sheets);
  const wanted = Number.isInteger(options.page) ? sheets[options.page - 1] : undefined;
  if ((options.pageId !== undefined && !doc.pages.some((page) => page.id === options.pageId)) || (options.page !== undefined && !wanted))
    throw Error('canvas.overview: unknown page ' + (options.pageId ?? options.page) + '. The chapter showing has ' + sheets.length + ' pages.');
  const anchoredOn = (panel, sheet) => sheet.page.blocks.some((block) => block.id === panel.placement.blockId) ? sheet.blocks.some((block) => block.id === panel.placement.blockId) : sheet.start === 0;
  const kinds = Array.isArray(options.kinds) && options.kinds.length ? new Set(options.kinds) : null;
  const length = Number.isInteger(options.preview) ? Math.max(0, Math.min(options.preview, 2000)) : 240;
  const fresh = geometry && geometry.revision === doc.revision && geometry.pageId === doc.pageId;
  const currentPage = doc.pages.find((p) => p.id === doc.pageId);
  const pages = sheets.filter((sheet) => (wanted ? sheet === wanted : options.pageId === undefined || sheet.pageId === options.pageId)).map((sheet) => ({
    id: sheet.pageId,
    number: sheet.number,
    ...(sheet.blockId ? { blockId: sheet.blockId } : {}),
    current: sheet.current,
    blocks: sheet.blocks.map((block, index) => ({ block, position: sheet.start + index })).filter(({ block }) => !kinds || kinds.has(block.kind)).map(({ block, position }) => {
      const text = plain(block);
      // Formatted text (marks, links, colour) also comes as the inline Markdown canvas.write takes, cut to the same preview.
      const markdown = length && !['image', 'math', 'code', 'table'].includes(block.kind) && formatted(block.runs)
        ? runsMarkdown(cutRuns(block.runs, text.length > length ? length - 1 : length)) + (text.length > length ? '…' : '') : undefined;
      return { id: block.id, position: position + 1, kind: block.kind, align: block.align, ...(block.kind === 'listItem' && block.level ? { level: block.level } : {}), length: text.length, ...(length ? { text: preview(text, length) } : {}), ...(markdown ? { markdown } : {}) };
    }),
    panels: doc.panels
      .filter((panel) => panel.placement.kind === 'workspace' || (panel.placement.pageId === sheet.pageId && anchoredOn(panel, sheet)))
      .map((panel) => panelSummary(panel)),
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
            ? { preview: preview(plain(currentPage?.blocks.find((b) => b.id === item.id) ?? {}), 80) }
            : { title: doc.panels.find((p) => p.id === item.id)?.config?.title, panelKind: doc.panels.find((p) => p.id === item.id)?.kind }),
        })),
      }))
    : [];
  return {
    canvasId: doc.id,
    viewId,
    revision: doc.revision,
    pageId: doc.pageId,
    pages,
    view: {
      measured: Boolean(fresh),
      columnCount: columns.length,
      columnHeight: fresh ? Math.round(geometry.height) : undefined,
      columns,
      suggestedPlacement: suggestedPlacement(fresh ? geometry : null),
    },
    selection: selectionOf(doc, selection, geometry?.sheets),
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

function selectionOf(doc, selection, sheets) {
  if (!selection) return null;
  const page = doc.pages.find((p) => p.id === selection.pageId);
  if (!page) return null;
  const blocks = selection.blocks
    .map((range) => {
      const position = page.blocks.findIndex((b) => b.id === range.id);
      if (position === -1) return null;
      const text = plain(page.blocks[position]);
      const start = Math.max(0, Math.min(text.length, range.start));
      const end = Math.max(start, Math.min(text.length, range.end));
      return { id: range.id, position: position + 1, kind: page.blocks[position].kind, start, end, text: text.slice(start, end), blockText: preview(text) };
    })
    .filter(Boolean);
  if (!blocks.length) return null;
  const collapsed = blocks.length === 1 && blocks[0].start === blocks[0].end;
  return {
    pageId: selection.pageId,
    pageNumber: (pageOfBlock(windowPages(doc, sheets), blocks[0].id) ?? { number: doc.pages.indexOf(page) + 1 }).number,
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
    { pageId: str, blocks: { type: 'array' }, text: { type: 'string', maxLength: 16000 } },
    ['pageId', 'blocks'],
    (a) => {
      if (a.blocks.length > 200 || !a.blocks.every((b) => b && typeof b.id === 'string' && Number.isSafeInteger(b.start) && Number.isSafeInteger(b.end)))
        throw Error('Invalid selection');
      selection = a.blocks.length ? { pageId: a.pageId, blocks: a.blocks, text: a.text ?? '', at: new Date().toISOString() } : null;
      return { recorded: true };
    },
    'Record the current selection in the document view.',
  );
  add('canvas.selection', {}, [], () => selectionOf(canvas.read(), selection, geometry()?.sheets),
    'What the user currently has selected in the document: the page, the blocks with character ranges, and the selected text. Null when nothing is selected. A collapsed selection is just the caret position.');
  add('canvas.overview', { page: { type: 'integer' }, pageId: { type: 'string' }, kinds: { type: 'array' }, preview: { type: 'integer' } }, [],
    (options) => overviewOf(canvas.read(), geometry(), selection, viewId, options),
    'The canvas as the user sees it: every page with its blocks (kind, position, text preview, and markdown when the block has formatting: **bold**, _italic_, <u>underline</u>, `code`, [links](…), coloured text as [text]{color=name}) and panels; for the current page, each column\'s measured items with their top offset and height, the free space per column, and a suggested placement for something new; plus the current selection. On a large document ask for less: page or pageId for one page, kinds (for example ["heading1", "heading2"]) to keep only those blocks, preview for how many characters of each block (0 for none). Use block and panel ids with show_target to highlight, select, or scroll to them.');
  return { selection: () => selection };
}

function registerMeasurements({ add, canvas, viewId, getGeometry, setGeometry }) {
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
      pageId: str,
      columns: { type: 'array' },
      overflow: { type: 'boolean' },
      freeSpace: { type: 'number' },
      height: { type: 'number' },
      width: { type: 'number' },
      // The window's pages (window-pages.cjs): each one's stored page and first block.
      sheets: { type: 'array' },
    },
    ['revision', 'pageId'],
    (args) => {
      const doc = canvas.read();
      const authority =
        doc.revision === args.revision && doc.pages.some((page) => page.id === args.pageId);
      if (authority) setGeometry(args);
      return { authority, revision: getGeometry()?.revision };
    },
  );
}

module.exports = { registerMeasurements, registerCanvasView, overviewOf, selectionOf };
