const { port, levelOf, byStyle, typeCss, printColour, plain, safeLink, safeImage } = require('../document-renderer.cjs');
const { tableMarkdown } = require('../../canvas/blocks/tables.cjs');

// ---------- Markdown ----------
const longestRun = (text, char) => Math.max(0, ...(String(text).match(new RegExp('\\' + char + '+', 'g')) ?? []).map((run) => run.length));
const escapeMarkdown = (text) => text.replace(/([\\`*_[\]<>$])/g, '\\$1');
function markdownRuns(runs = []) {
  // Colour, size and font are inline HTML, which Markdown viewers show and canvas.write reads
  // back by their names.
  const text = byStyle(runs, (run) => {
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
  }, (inner, style) => '<span' + ['color', 'size', 'font'].filter((key) => style[key]).map((key) => ' data-' + key + '="' + style[key] + '"').join('') +
    ' style="' + [style.color ? 'color: ' + printColour(style.color) : '', ...typeCss(style)].filter(Boolean).join('; ') + '">' + inner + '</span>');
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
  const pages = (chapter) => {
    let out = '';
    let previous = null;
    for (const block of chapter.blocks ?? []) {
      const text = markdownBlock(block);
      if (!text.trim()) continue;
      out += (out ? (previous === 'listItem' && block.kind === 'listItem' ? '\n' : '\n\n') : '') + text;
      previous = block.kind;
    }
    return out;
  };
  const body = doc.what === 'book'
    ? doc.chapters.map((chapter) => '# ' + escapeMarkdown(chapter.title) + '\n\n' + pages(chapter)).join('\n\n---\n\n')
    : pages(doc.chapters[0]);
  return Buffer.from(body.trimEnd() + '\n', 'utf8');
}

const extension = {
  id: 'export-markdown',
  activate(ctx) {
    ctx.provide('markdown', { ...port, value: Object.freeze({
      mediaType: 'text/markdown', extension: 'md', label: 'Markdown', menuLabel: 'Markdown (.md)', render: toMarkdown,
    }) });
  },
};

module.exports = { extension, toMarkdown, markdownBlock };
