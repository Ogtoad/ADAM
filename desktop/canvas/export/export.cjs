// Exporting a selection, a page, a chapter or a whole book as a document. Each format is one entry of FORMATS:
// a render function from the collected document to bytes. Markdown and standalone HTML are made
// here; PDF is the HTML printed by Electron (printToPDF, given by the app). Another format is one
// more entry. Exports are written only where the user chooses in a save dialog.
const fs = require('node:fs');
const { checkpoint } = require('../../runtime/cancel.cjs');
const { palette, known } = require('../blocks/text-colours.cjs');
const { tableMarkdown } = require('../blocks/tables.cjs');
const { selectionBlocks } = require('./selection.mjs');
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

// ---------- what is exported ----------
// { title, what, book, chapters: [{ title, pages: [{ id, blocks }] }] }
function collect(canvas, { what = 'chapter', pageId, page, chapterId, chapter, selection } = {}) {
  const doc = canvas.read();
  if (doc.locked) throw Error('The book "' + doc.locked.title + '" is locked; unlock it before exporting.');
  const whole = canvas.whole ? canvas.whole() : { book: { title: 'Document' }, chapterId: doc.chapterId, chapters: [{ id: doc.chapterId, title: '', pages: doc.pages }] };
  const showing = whole.chapters.find((item) => item.id === whole.chapterId) ?? whole.chapters[0];
  const pick = () => {
    if (chapterId !== undefined || chapter !== undefined) {
      const found = chapterId !== undefined ? whole.chapters.find((item) => item.id === chapterId) : whole.chapters[chapter - 1];
      if (!found) throw Error('Unknown chapter ' + (chapterId ?? chapter) + '. Use chapter.list.');
      return found;
    }
    return showing;
  };
  const strip = ({ id, title, pages }) => ({ id, title, pages: pages.map(({ id: pageId, blocks }) => ({ id: pageId, blocks })) });
  if (selection !== undefined && what !== 'selection') throw Error('Use what: selection to export a text range.');
  if (what === 'selection') {
    if (selection?.bookId !== undefined && selection.bookId !== doc.bookId)
      throw Error('The selection belongs to another book.');
    if (selection?.revision !== undefined && selection.revision !== doc.revision)
      throw Error('The document changed. Capture the selection again.');
    const { id, title, pages } = pick();
    const blocks = selectionBlocks(pages, selection);
    return { what, title: (title || whole.book.title) + ' selection', book: whole.book.title,
      chapters: [{ id, title, pages: [{ id, blocks }] }] };
  }
  if (what === 'book') return { what, title: whole.book.title, book: whole.book.title, chapters: whole.chapters.map(strip) };
  if (what === 'chapter') { const found = pick(); return { what, title: found.title || whole.book.title, book: whole.book.title, chapters: [strip(found)] }; }
  if (what !== 'page') throw Error('Export what: selection, page, chapter or book');
  // A page: by id anywhere in the book, by number in a chapter, or the page showing.
  let owner = null;
  let found = null;
  if (pageId) for (const item of whole.chapters) { found = item.pages.find((entry) => entry.id === pageId); if (found) { owner = item; break; } }
  else { owner = pick(); found = page !== undefined ? owner.pages[page - 1] : owner.pages.find((entry) => entry.id === doc.pageId) ?? owner.pages[0]; }
  if (!found) throw Error('Unknown page ' + (pageId ?? page) + '. Use page.list.');
  return { what, title: pageTitle(found) || owner.title || whole.book.title, book: whole.book.title, chapters: [{ id: owner.id, title: owner.title, pages: [{ id: found.id, blocks: found.blocks }] }] };
}
const plain = (block) => (block.runs ?? []).map((run) => run.text).join('');
const pageTitle = (page) => plain(page.blocks.find((block) => block.kind.startsWith('heading') && plain(block)) ?? { runs: [] }).slice(0, 120);
const safeLink = (href) => { try { const url = new URL(href); return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null; } catch { return null; } };
const safeImage = (src) => (/^data:image\/(svg\+xml|png|jpeg|gif|webp)[;,]/i.test(String(src ?? '')) ? src : null);

// ---------- Markdown ----------
const longestRun = (text, char) => Math.max(0, ...(String(text).match(new RegExp('\\' + char + '+', 'g')) ?? []).map((run) => run.length));
const escapeMarkdown = (text) => text.replace(/([\\`*_[\]<>$])/g, '\\$1');
function markdownRuns(runs = []) {
  // Colour is inline HTML, which Markdown viewers show and canvas.write reads back by its name.
  const text = byColour(runs, (run) => {
    if (!run.text) return '';
    const marks = run.marks ?? [];
    if (marks.includes('math')) return '$' + run.text + '$';
    let core;
    if (marks.includes('code')) {
      const fence = '`'.repeat(longestRun(run.text, '`') + 1);
      const pad = /^`|`$/.test(run.text) ? ' ' : '';
      core = fence + pad + run.text + pad + fence;
    } else core = escapeMarkdown(run.text);
    // Emphasis markers hug the text: spaces at either end stay outside them.
    const [, lead, body, trail] = core.match(/^(\s*)([\s\S]*?)(\s*)$/);
    let out = body;
    if (out) {
      if (marks.includes('underline')) out = '<u>' + out + '</u>';
      if (marks.includes('italic')) out = '*' + out + '*';
      if (marks.includes('bold')) out = '**' + out + '**';
      const href = run.link && safeLink(run.link);
      if (href) out = '[' + out + '](' + href.replace(/[()\s]/g, encodeURIComponent) + ')';
    }
    return lead + out + trail;
  }, (inner, color) => '<span data-color="' + color + '" style="color: ' + printColour(color) + '">' + inner + '</span>');
  // A line inside a block is a hard break; a line that would read as Markdown syntax is escaped.
  return text.split('\n').map((line) => line.replace(/^(\s*)(#{1,6}\s|[-+>]\s|\d+[.)]\s)/, '$1\\$2')).join('\\\n');
}
function markdownBlock(block) {
  switch (block.kind) {
    case 'heading1': return '# ' + markdownRuns(block.runs);
    case 'heading2': return '## ' + markdownRuns(block.runs);
    case 'listItem': return '  '.repeat(levelOf(block)) + '- ' + markdownRuns(block.runs);
    case 'table': return tableMarkdown(block, markdownRuns);
    case 'image': { const src = safeImage(block.src); return src ? '![' + escapeMarkdown(block.alt ?? '') + '](' + src + ')' : ''; }
    case 'math': return '$$\n' + plain(block).trim() + '\n$$';
    case 'code': {
      const text = plain(block).replace(/\n$/, '');
      const fence = '`'.repeat(Math.max(3, longestRun(text, '`') + 1));
      return fence + (block.lang ?? '') + '\n' + text + '\n' + fence;
    }
    default: return markdownRuns(block.runs);
  }
}
function toMarkdown(doc) {
  const pages = (chapter) => chapter.pages.map((page) => {
    let out = '';
    let previous = null;
    for (const block of page.blocks) {
      const text = markdownBlock(block);
      if (!text.trim()) continue;
      out += (out ? (previous === 'listItem' && block.kind === 'listItem' ? '\n' : '\n\n') : '') + text;
      previous = block.kind;
    }
    return out;
  }).filter(Boolean).join('\n\n---\n\n');
  const body = doc.what === 'book'
    ? doc.chapters.map((chapter) => '# ' + escapeMarkdown(chapter.title) + '\n\n' + pages(chapter)).join('\n\n---\n\n')
    : pages(doc.chapters[0]);
  return Buffer.from(body.trimEnd() + '\n', 'utf8');
}

// ---------- HTML ----------
const escapeHtml = (text) => String(text ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
let katex;
// Maths is typeset with KaTeX into MathML, which browsers draw natively: no script, stylesheet or
// font is needed, and the TeX source travels with it as an annotation.
function typeset(tex, display) {
  try {
    katex ??= require('katex');
    return katex.renderToString(tex, { displayMode: display, output: 'mathml', throwOnError: false, strict: 'ignore', trust: false });
  } catch {
    return '<code class="tex">' + escapeHtml(tex) + '</code>';
  }
}
function htmlRuns(runs = []) {
  return byColour(runs, (run) => {
    if (!run.text) return '';
    const marks = run.marks ?? [];
    if (marks.includes('math')) return typeset(run.text, false);
    let out = escapeHtml(run.text).replace(/\n/g, '<br>');
    if (marks.includes('code')) out = '<code>' + out + '</code>';
    if (marks.includes('underline')) out = '<u>' + out + '</u>';
    if (marks.includes('italic')) out = '<em>' + out + '</em>';
    if (marks.includes('bold')) out = '<strong>' + out + '</strong>';
    const href = run.link && safeLink(run.link);
    if (href) out = '<a href="' + escapeHtml(href) + '">' + out + '</a>';
    return out;
  }, (inner, color) => '<span class="color-' + color + '">' + inner + '</span>');
}
// The text colours: the print value on the white page and in print, the screen value on the dark one.
const colourStyle = () => {
  const rules = (key) => palette().map((entry) => '.color-' + entry.name + ' { color: ' + entry[key] + '; }').join(' ');
  return '\n  ' + rules('print') + '\n  @media (prefers-color-scheme: dark) { ' + rules('screen') + ' }\n  @media print { ' + rules('print') + ' }\n';
};
function htmlBlock(block) {
  const align = block.align && block.align !== 'left' ? ' style="text-align:' + block.align + '"' : '';
  switch (block.kind) {
    case 'heading1': return '<h1' + align + '>' + htmlRuns(block.runs) + '</h1>';
    case 'heading2': return '<h2' + align + '>' + htmlRuns(block.runs) + '</h2>';
    case 'listItem': return '<li' + align + '>' + htmlRuns(block.runs);
    case 'table': {
      const rows = block.rows ?? [];
      const cell = (tag, runs, column) => '<' + tag + (block.aligns?.[column] && block.aligns[column] !== 'left' ? ' style="text-align:' + block.aligns[column] + '"' : '') + '>' + htmlRuns(runs) + '</' + tag + '>';
      return rows.length ? '<table>\n<thead><tr>' + rows[0].map((runs, column) => cell('th', runs, column)).join('') + '</tr></thead>\n<tbody>\n' +
        rows.slice(1).map((row) => '<tr>' + row.map((runs, column) => cell('td', runs, column)).join('') + '</tr>').join('\n') + '\n</tbody>\n</table>' : '';
    }
    case 'image': { const src = safeImage(block.src); return src ? '<figure' + align + '><img src="' + escapeHtml(src) + '" alt="' + escapeHtml(block.alt ?? '') + '"></figure>' : ''; }
    case 'math': return '<div class="math"' + align + '>' + typeset(plain(block), true) + '</div>';
    case 'code': return '<pre><code' + (block.lang ? ' class="language-' + escapeHtml(block.lang) + '"' : '') + '>' + escapeHtml(plain(block).replace(/\n$/, '')) + '</code></pre>';
    default: return plain(block) ? '<p' + align + '>' + htmlRuns(block.runs) + '</p>' : '';
  }
}
const STYLE = `
  :root { color-scheme: light dark; --ink: #1b1b1a; --paper: #fff; --quiet: #6b6b68; --rule: #e2e2de; --code: #f4f4f1; }
  @media (prefers-color-scheme: dark) { :root { --ink: #ecebe8; --paper: #0b0b0b; --quiet: #9a9a96; --rule: #262624; --code: #161615; } }
  @media print { :root { --ink: #000; --paper: #fff; --quiet: #555; --rule: #ccc; --code: #f4f4f1; } }
  html { background: var(--paper); color: var(--ink); }
  body { max-width: 44em; margin: 0 auto; padding: 3em 1.5em; font: 17px/1.6 Georgia, "Iowan Old Style", "Times New Roman", serif; }
  h1, h2 { line-height: 1.25; font-weight: 600; margin: 1.4em 0 .5em; }
  h1 { font-size: 1.7em; } h2 { font-size: 1.3em; }
  h1.chapter { font-size: 2em; margin-top: 0; padding-bottom: .3em; border-bottom: 1px solid var(--rule); }
  p, ul, pre, figure, .math, table { margin: 0 0 .9em; }
  ul { padding-left: 1.4em; } li > ul { margin: .2em 0 0; }
  table { border-collapse: collapse; } th, td { text-align: left; padding: .25em 1em .25em 0; border-bottom: 1px solid var(--rule); vertical-align: top; } th { font-weight: 600; }
  a { color: inherit; }
  code { font: .88em/1.5 ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; background: var(--code); padding: .08em .3em; border-radius: 3px; }
  pre { background: var(--code); padding: .8em 1em; border-radius: 4px; overflow-x: auto; white-space: pre-wrap; }
  pre code { background: none; padding: 0; }
  figure { margin-left: 0; margin-right: 0; } img { max-width: 100%; height: auto; }
  .math { overflow-x: auto; } math[display="block"] { display: block; margin: .4em 0; }
  hr.page { border: 0; border-top: 1px solid var(--rule); margin: 2.5em 0; }
  @media print { body { max-width: none; padding: 0; } hr.page { border: 0; margin: 0; break-after: page; } h1.chapter { break-before: page; } h1.chapter:first-child { break-before: avoid; } }
`;
function toHtml(doc) {
  const page = (blocks) => {
    let out = '';
    // The open lists, one per level: a deeper item opens a list inside the item before it.
    let depth = -1;
    const close = (to) => { while (depth > to) { out += '</li>\n</ul>\n'; depth--; } };
    for (const block of blocks) {
      const html = htmlBlock(block);
      if (!html) continue;
      const level = levelOf(block);
      if (level < 0) close(-1);
      else if (level > depth) { while (depth < level) { out += '<ul>'; depth++; } }
      else { close(level); out += '</li>\n'; }
      out += html + (level < 0 ? '\n' : '');
    }
    close(-1);
    return out;
  };
  const chapter = (item) => item.pages.map((entry) => '<section class="page">\n' + page(entry.blocks) + '</section>').join('\n<hr class="page">\n');
  const body = doc.what === 'book'
    ? doc.chapters.map((item) => '<article class="chapter">\n<h1 class="chapter">' + escapeHtml(item.title) + '</h1>\n' + chapter(item) + '\n</article>').join('\n')
    : '<article>\n' + chapter(doc.chapters[0]) + '\n</article>';
  return Buffer.from('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<meta name="generator" content="Adam">\n<title>' + escapeHtml(doc.title) + '</title>\n<style>' + STYLE + colourStyle() + '</style>\n</head>\n<body>\n' + body + '\n</body>\n</html>\n', 'utf8');
}

const FORMATS = {
  markdown: { extension: 'md', label: 'Markdown', render: (doc) => toMarkdown(doc) },
  html: { extension: 'html', label: 'HTML document', render: (doc) => toHtml(doc) },
  pdf: { extension: 'pdf', label: 'PDF document', render: async (doc, { printToPDF }) => {
    if (!printToPDF) throw Error('PDF export needs the desktop app');
    return Buffer.from(await printToPDF(toHtml(doc).toString('utf8')));
  } },
};

async function build(canvas, { format = 'markdown', ...options }, context = {}) {
  const kind = FORMATS[format];
  if (!kind) throw Error('Unknown export format ' + format + '. Formats: ' + Object.keys(FORMATS).join(', '));
  const doc = collect(canvas, options);
  // Explicit page and selection exports contain the chosen excerpt. Whole chapters
  // start with logical paragraphs and paginate again for PDF.
  for (const chapter of doc.chapters) {
    chapter.pages = require('../layout/chapter-flow.mjs').sections(chapter.pages);
    if (format === 'pdf') chapter.pages = [{ id: chapter.id, blocks: chapter.pages.flatMap(p => p.blocks) }];
  }
  const bytes = await kind.render(doc, context);
  return { doc, bytes, format, extension: kind.extension, label: kind.label };
}

// choose({ title, extension, label }): the path the user picked in a save dialog, or null.
function registerExport({ add, canvas, choose, printToPDF }) {
  const str = { type: 'string' }, int = { type: 'integer' };
  const point = { type: 'object', additionalProperties: false, required: ['blockId', 'offset'],
    properties: { blockId: str, offset: int } };
  const selection = { type: 'object', additionalProperties: false, required: ['start', 'end'],
    properties: { start: point, end: point, bookId: str, revision: int } };
  add('document.export', { what: { type: 'string', enum: ['page', 'chapter', 'book', 'selection'] },
    format: { type: 'string', enum: Object.keys(FORMATS) }, pageId: str, page: int, chapterId: str, chapter: int, selection }, ['format'],
    async (a) => {
      const built = await build(canvas, a, { printToPDF });
      if (!choose) throw Error('Exporting needs the desktop app\'s save dialog');
      const target = await choose({ title: built.doc.title, extension: built.extension, label: built.label });
      if (!target) return { cancelled: true, what: built.doc.what, format: built.format, note: 'The user closed the save dialog; nothing was written.' };
      checkpoint();
      fs.writeFileSync(target, built.bytes);
      return { saved: target, what: built.doc.what, format: built.format, bytes: built.bytes.length, title: built.doc.title,
        chapters: built.doc.chapters.length, pages: built.doc.chapters.reduce((sum, chapter) => sum + chapter.pages.length, 0) };
    },
    'Export a selection, page, chapter or the whole book as Markdown, standalone HTML (maths as MathML, code and images inline), or PDF. what defaults to chapter. A selection gives start and end logical blockId and UTF-16 offset, optionally guarded by bookId and revision. Choose chapterId or chapter number, defaulting to the current chapter. Choose a page by pageId or page number. The user picks the file in a save dialog. Returns the path or cancelled.',
    { timeoutMs: 600_000 });
}

module.exports = { FORMATS, collect, build, toMarkdown, toHtml, registerExport, markdownBlock };
