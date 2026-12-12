const { port, palette, levelOf, byStyle, typeCss, plain, safeLink, safeImage } = require('../document-renderer.cjs');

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
  return byStyle(runs, (run) => {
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
  }, (inner, style) => '<span' + (style.color ? ' class="color-' + style.color + '"' : '') + (style.size || style.font ? ' style="' + typeCss(style).join('; ') + '"' : '') + '>' + inner + '</span>');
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
  // Each page of the book a section of its own, and a page break between them in print.
  const chapter = (item) => (item.pages ?? [{ blocks: item.blocks }]).filter((one) => one.blocks.length).map((one) => '<section class="page">\n' + page(one.blocks) + '</section>').join('\n<hr class="page">\n');
  const body = doc.what === 'book'
    ? doc.chapters.map((item) => '<article class="chapter">\n<h1 class="chapter">' + escapeHtml(item.title) + '</h1>\n' + chapter(item) + '\n</article>').join('\n')
    : '<article>\n' + chapter(doc.chapters[0]) + '\n</article>';
  return Buffer.from('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<meta name="generator" content="Adam">\n<title>' + escapeHtml(doc.title) + '</title>\n<style>' + STYLE + colourStyle() + '</style>\n</head>\n<body>\n' + body + '\n</body>\n</html>\n', 'utf8');
}

const extension = {
  id: 'export-html',
  activate(ctx) {
    ctx.provide('html', { ...port, value: Object.freeze({
      mediaType: 'text/html', extension: 'html', label: 'HTML document', menuLabel: 'HTML (.html)', render: toHtml,
    }) });
  },
};

module.exports = { extension, toHtml };
