// Collect the requested content and save the rendered document at a user-selected path.
const fs = require('node:fs');
const { checkpoint } = require('../../runtime/cancel.cjs');
const { MountRegistry } = require('../../extensions/registry.cjs');
const { port, plain } = require('../../extensions/document-renderer.cjs');
const markdown = require('../../extensions/export-markdown/index.cjs');
const html = require('../../extensions/export-html/index.cjs');
const pdf = require('../../extensions/export-pdf/index.cjs');
const N = require('../blocks/nodes.mjs');
const { selectionBlocks } = require('./selection.mjs');

// ---------- what is exported ----------
// { title, what, book, chapters: [{ id, title, pages: [{ id, blocks }], blocks }] }: a chapter is
// read page by page, each page in reading order (top to bottom, then left to right: nodes.mjs
// readingOrder), each text block's blocks in their order. A widget exports nothing. A page is one
// of the chapter showing, by its number, or the page showing.
function pagesOf(chapter) {
  return (chapter.pages ?? []).map((page) => ({ id: page.id,
    blocks: N.readingOrder(N.nodesOn(chapter, page.id)).flatMap((node) => N.blocksOf(chapter, node.id)) }));
}
function collect(canvas, { what = 'chapter', page, chapterId, chapter, selection } = {}) {
  const doc = canvas.read();
  if (doc.locked) throw Error('The book "' + doc.locked.title + '" is locked; unlock it before exporting.');
  const whole = canvas.whole ? canvas.whole() : { book: { title: 'Document' }, chapterId: doc.chapterId, chapters: [{ id: doc.chapterId, title: '', pages: doc.pages, nodes: doc.nodes, blocks: doc.blocks }] };
  const shape = (item) => { const pages = pagesOf(item); return { id: item.id, title: item.title, pages, blocks: pages.flatMap((one) => one.blocks) }; };
  const showing = whole.chapters.find((item) => item.id === whole.chapterId) ?? whole.chapters[0];
  const pick = () => {
    if (chapterId !== undefined || chapter !== undefined) {
      const found = chapterId !== undefined ? whole.chapters.find((item) => item.id === chapterId) : whole.chapters[chapter - 1];
      if (!found) throw Error('Unknown chapter ' + (chapterId ?? chapter) + '. Use chapter.list.');
      return found;
    }
    return showing;
  };
  if (selection !== undefined && what !== 'selection') throw Error('Use what: selection to export a text range.');
  if (what === 'selection') {
    if (selection?.bookId !== undefined && selection.bookId !== doc.bookId)
      throw Error('The selection belongs to another book.');
    if (selection?.revision !== undefined && selection.revision !== doc.revision)
      throw Error('The document changed. Capture the selection again.');
    const found = shape(pick());
    const blocks = selectionBlocks(found.blocks, selection);
    return { what, title: (found.title || whole.book.title) + ' selection', book: whole.book.title,
      chapters: [{ id: found.id, title: found.title, pages: [{ id: null, blocks }], blocks }] };
  }
  if (what === 'book') return { what, title: whole.book.title, book: whole.book.title, chapters: whole.chapters.map(shape) };
  if (what === 'chapter') { const found = pick(); return { what, title: found.title || whole.book.title, book: whole.book.title, chapters: [shape(found)] }; }
  if (what !== 'page') throw Error('Export what: selection, page, chapter or book');
  // A page is one of the chapter showing.
  if ((chapterId !== undefined || chapter !== undefined) && pick() !== showing)
    throw Error('A page is one of the chapter showing: open that chapter first (chapter.open), or export what: chapter.');
  const pages = pagesOf(showing);
  const found = page !== undefined ? pages[page - 1] : pages.find((item) => item.id === doc.pageId) ?? pages[0];
  if (!found) throw Error('Unknown page ' + (page ?? '') + '. The chapter showing has ' + pages.length + ' pages; use page.list.');
  return { what, title: pageTitle(found) || showing.title || whole.book.title, book: whole.book.title, chapters: [{ id: showing.id, title: showing.title, pages: [found], blocks: found.blocks }] };
}
const pageTitle = (page) => plain(page.blocks.find((block) => block.kind.startsWith('heading') && plain(block)) ?? { runs: [] }).slice(0, 120);

function mountFormats(registry, printToPDF) {
  registry.mount(markdown.extension.id, markdown.extension);
  const htmlMount = registry.mount(html.extension.id, html.extension);
  registry.mount(pdf.extension.id, pdf.extension, {
    htmlRef: { mountId: htmlMount.id, name: 'html' }, printToPDF,
  });
}

function watchFormats(registry) {
  const formats = new Map();
  // The command schema reads this array as mounts appear and disappear.
  const names = [];
  registry.watch(port, {
    add(ref, renderer, signal) {
      if (!renderer || typeof renderer.render !== 'function' || typeof renderer.mediaType !== 'string' ||
          !renderer.menuLabel || !renderer.label || !/^[a-z0-9]+$/i.test(renderer.extension ?? ''))
        throw Error('Invalid document export renderer: ' + ref.name);
      if (formats.has(ref.name)) throw Error('Duplicate document export format ' + ref.name);
      formats.set(ref.name, { ref, signal });
      names.push(ref.name);
      return () => {
        formats.delete(ref.name);
        names.splice(names.indexOf(ref.name), 1);
      };
    },
  });
  return { formats, names };
}

async function render(registry, formats, canvas, { format = 'markdown', ...options }) {
  const binding = formats.get(format);
  if (!binding) throw Error('Unknown export format ' + format + '. Formats: ' + [...formats.keys()].join(', '));
  const kind = registry.resolve(binding.ref, port);
  const captured = collect(canvas, options);
  const doc = kind.prepare ? kind.prepare(captured) : captured;
  const bytes = await kind.render(doc, { signal: binding.signal });
  binding.signal.throwIfAborted();
  return { doc, bytes, format, extension: kind.extension, label: kind.label };
}

async function build(canvas, options, { printToPDF } = {}) {
  const registry = new MountRegistry();
  try {
    mountFormats(registry, printToPDF);
    const { formats } = watchFormats(registry);
    return await render(registry, formats, canvas, options);
  } finally {
    registry.close();
  }
}

// choose({ title, extension, label }): the path the user picked in a save dialog, or null.
function registerExport({ add, canvas, choose, printToPDF, registry = new MountRegistry() }) {
  mountFormats(registry, printToPDF);
  const { formats, names } = watchFormats(registry);
  add('document.export.formats', {}, [], () => [...formats].map(([id, { ref }]) => ({
    id, label: registry.resolve(ref, port).menuLabel,
  })), 'List the mounted document export formats.');
  const str = { type: 'string' }, int = { type: 'integer' };
  const point = { type: 'object', additionalProperties: false, required: ['blockId', 'offset'],
    properties: { blockId: str, offset: int } };
  const selection = { type: 'object', additionalProperties: false, required: ['start', 'end'],
    properties: { start: point, end: point, bookId: str, revision: int } };
  add('document.export', { what: { type: 'string', enum: ['page', 'chapter', 'book', 'selection'] },
    format: { type: 'string', enum: names }, page: int, chapterId: str, chapter: int, selection }, ['format'],
    async (a) => {
      const binding = formats.get(a.format);
      const built = await render(registry, formats, canvas, a);
      if (!choose) throw Error('Exporting needs the desktop app\'s save dialog');
      const target = await choose({ title: built.doc.title, extension: built.extension, label: built.label });
      if (!target) return { cancelled: true, what: built.doc.what, format: built.format, note: 'The user closed the save dialog; nothing was written.' };
      checkpoint();
      binding.signal.throwIfAborted();
      fs.writeFileSync(target, built.bytes);
      return { saved: target, what: built.doc.what, format: built.format, bytes: built.bytes.length, title: built.doc.title,
        chapters: built.doc.chapters.length };
    },
    'Export a selection, page, chapter or the whole book as Markdown, standalone HTML (maths as MathML, code and images inline), or PDF. what defaults to chapter. A selection gives start and end logical blockId and UTF-16 offset, optionally guarded by bookId and revision. Choose chapterId or chapter number, defaulting to the current chapter. A page is one of the chapter showing, by its number, defaulting to the page showing; a chapter or the book is exported page by page, each page in reading order (top to bottom, then left to right); widgets are not exported. The user picks the file in a save dialog. Returns the path or cancelled.',
    { timeoutMs: 600_000 });
}

module.exports = { collect, build, toMarkdown: markdown.toMarkdown, toHtml: html.toHtml, registerExport, markdownBlock: markdown.markdownBlock };
