// Agent-facing canvas commands: write rich text from Markdown, erase blocks, open and close
// panels, and turn or show pages. They are block- and panel-targeted, so they retry on a
// revision conflict instead of failing when the user is typing elsewhere.
const { suggestedPlacement } = require('./panel-layout.cjs');
const { gatherBlocks } = require('./logical-edit.cjs');
const { decodeAddress, locateOffset } = require('../renderer/chapter-flow.mjs');
const { randomUUID } = require('node:crypto');
const { imageSource, svgSource, LIMITS: IMAGE } = require('./images.cjs');
const { checkColour, names: colourNames } = require('./text-colours.cjs');
const { tableAt, readTable, tablePlain, tableMarkdown } = require('./tables.cjs');

const MAX_LEVEL = 4;   // how deep a list item nests (renderer/lists.mjs)

// Markdown may carry images as data URIs, so its limit is far above what text alone needs.
const LIMITS = { markdown: 16000 + 2 * IMAGE.src, blocks: 200, title: 200 };
const linkUrl = (raw) => {
  try {
    const url = new URL(raw);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : undefined;
  } catch { return undefined; }
};

// Inline Markdown to runs: **bold**, *italic* or _italic_, <u>underline</u>, `code`,
// [text](url), coloured text as [text]{color=red} (a name from the palette, tokens.css), and
// maths written as $…$ or \(…\), kept as its TeX source with the math mark. Emphasis, links and
// colour nest: [**bold** and [a link](https://…)]{color=blue}. <span data-color="red">…</span>,
// as a Markdown export writes it, reads the same as [ ]{color=red}.
const INLINE = /(?<code>`[^`\n]+`)|(?<paren>\\\((?:[^\n]+?)\\\))|(?<dollar>\$(?![\s$])(?!\d+(?:[.,]\d+)*(?:[\s,.;:!?)]|$))(?:[^$\n`]*?[^\s$`])?\$(?!\d))|(?<bold>\*\*[^*\n]+\*\*)|(?<star>\*[^*\s][^*\n]*\*)|(?<under>_[^_\s][^_\n]*_)|(?<u><u>[^\n]*?<\/u>)|(?<span><span\b[^>\n]*\bdata-color="[^"]*"[^>\n]*>[^\n]*?<\/span>)|(?<colour>\[(?:[^[\]\n]|\[[^[\]\n]*\]\([^)\s]+\))+\]\{color=[^}\s]*\})|(?<link>\[[^\]\n]+\]\([^)\s]+\))/g;
function inlineRuns(text) {
  const runs = [];
  const push = (value, { marks = [], link, color } = {}) => {
    if (!value) return;
    const last = runs.at(-1);
    // A formula is one unit: two side by side stay two.
    const same = last && !marks.includes('math') && !last.marks.includes('math') && last.link === link && last.color === color && JSON.stringify(last.marks) === JSON.stringify(marks);
    if (same) last.text += value;
    else runs.push({ text: value, marks, ...(link ? { link } : {}), ...(color ? { color } : {}) });
  };
  const mark = (context, name) => ({ ...context, marks: [...new Set([...(context.marks ?? []), name])].sort() });
  // A dollar pair is maths only when it hugs its content and does not open on a bare amount,
  // so "$5 and $10" stays text.
  function parse(source, context) {
    let at = 0;
    for (const match of source.matchAll(new RegExp(INLINE))) {
      push(source.slice(at, match.index), context);
      const token = match[0];
      const g = match.groups;
      if (g.code) push(token.slice(1, -1), mark(context, 'code'));
      else if (g.paren) push(token.slice(2, -2).trim(), { ...context, marks: ['math'] });
      else if (g.dollar) push(token.slice(1, -1), { ...context, marks: ['math'] });
      else if (g.bold) parse(token.slice(2, -2), mark(context, 'bold'));
      else if (g.star || g.under) parse(token.slice(1, -1), mark(context, 'italic'));
      else if (g.u) parse(token.slice(3, -4), mark(context, 'underline'));
      else if (g.span) {
        const [, open, inner] = token.match(/^(<span\b[^>]*>)([\s\S]*)<\/span>$/);
        parse(inner, { ...context, color: checkColour(open.match(/\bdata-color="([^"]*)"/)[1]) });
      } else if (g.colour) {
        const [, inner, name] = token.match(/^\[([\s\S]*)\]\{color=([^}]*)\}$/);
        parse(inner, { ...context, color: checkColour(name) });
      } else {
        const [, label, href] = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        parse(label, { ...context, link: linkUrl(href) });
      }
      at = match.index + token.length;
    }
    push(source.slice(at), context);
  }
  parse(text, {});
  return runs;
}

// Runs back to the inline Markdown inlineRuns reads, so an agent sees what it would write:
// marks hug the text, a link wraps its marks, and a stretch of one colour is one [ ]{color=}.
const formatted = (runs = []) => runs.some((run) => run.marks?.length || run.link || run.color);
function runsMarkdown(runs = []) {
  const one = (run) => {
    const marks = run.marks ?? [];
    if (marks.includes('math')) return '$' + run.text + '$';
    let core = run.text;
    if (marks.includes('code')) { const fence = '`'.repeat(Math.max(0, ...(core.match(/`+/g) ?? []).map((ticks) => ticks.length)) + 1); core = fence + core + fence; }
    const [, lead, body, trail] = core.match(/^(\s*)([\s\S]*?)(\s*)$/);
    let out = body;
    if (out) {
      if (marks.includes('underline')) out = '<u>' + out + '</u>';
      if (marks.includes('italic')) out = '_' + out + '_';
      if (marks.includes('bold')) out = '**' + out + '**';
      if (run.link) out = '[' + out + '](' + run.link + ')';
    }
    return lead + out + trail;
  };
  let out = '';
  for (let i = 0; i < runs.length;) {
    const color = runs[i].color;
    let j = i;
    while (j < runs.length && runs[j].color === color) j++;
    const inner = runs.slice(i, j).filter((run) => run.text).map(one).join('');
    out += color && inner ? '[' + inner + ']{color=' + color + '}' : inner;
    i = j;
  }
  return out;
}
// The first max characters of a block's text, as runs.
function cutRuns(runs = [], max) {
  const out = [];
  let left = max;
  for (const run of runs) {
    if (left <= 0) break;
    out.push({ ...run, text: run.text.slice(0, left) });
    left -= run.text.length;
  }
  return out;
}

// Markdown to canvas blocks: # title, ## heading, - list item (nested by indenting it under the
// item before, up to four levels deeper), blank-line separated paragraphs; pipe tables (a header
// row, a | --- | line, then rows); images (![alt](data:image/…) on a line of its own, or a raw <svg>…</svg> element); display
// maths ($$…$$ or \[…\], on one line or fenced); and fenced code blocks (``` with a language).
function markdownToBlocks(markdown, align = 'left') {
  const blocks = [];
  let paragraph = [];
  const flush = () => {
    if (!paragraph.length) return;
    blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };
  const image = (src, alt) => { flush(); blocks.push({ kind: 'image', src, alt: alt.trim().slice(0, IMAGE.alt) }); };
  const math = (tex) => { flush(); if (tex.trim()) blocks.push({ kind: 'math', raw: tex.trim() }); };
  // The indents of the list items above, one per open level: an item indented past the last one
  // is its sub-item; one indented as an earlier one is that one's sibling.
  let indents = [];
  const levelFor = (indent) => {
    while (indents.length && indents.at(-1) > indent) indents.pop();
    if (!indents.length || indents.at(-1) < indent) indents.push(indent);
    if (indents.length > MAX_LEVEL + 1) indents.pop();
    return indents.length - 1;
  };
  const indentOf = (raw) => raw.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length;
  const source = String(markdown).replace(/\r\n?/g, '\n');
  // Code fences first: nothing inside one is Markdown, maths or an image.
  const fenced = source.split(/^(```[^\n]*\n[\s\S]*?\n```[ \t]*$|```[^\n]*\n```[ \t]*$)/m);
  for (const [fenceIndex, section] of fenced.entries()) {
    if (fenceIndex % 2) {
      const [, lang, code] = section.match(/^```([^\n]*)\n([\s\S]*?)\n?```[ \t]*$/);
      flush();
      blocks.push({ kind: 'code', raw: code, lang: lang.trim().split(/\s+/)[0].replace(/[^A-Za-z0-9+#._-]/g, '').slice(0, 40) });
      continue;
    }
    // Raw SVG can span lines, so it is cut out before the text is read line by line.
    const parts = section.split(/(<svg\b[\s\S]*?<\/svg\s*>)/i);
    let display = null;   // lines of a $$ or \[ block still open, with the line that closes it
    for (const [index, part] of parts.entries()) {
      if (index % 2) {
        image(svgSource(part), part.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? '');
        continue;
      }
      const lines = part.split('\n');
      for (let at = 0; at < lines.length; at++) {
        const raw = lines[at];
        const line = raw.trim();
        if (!display && !/^(?:[-*+]|\d+[.)])\s+/.test(line) && line) indents = [];
        if (display) {
          if (line === display.close) { math(display.lines.join('\n')); display = null; }
          else if (line.endsWith(display.close)) { display.lines.push(line.slice(0, -display.close.length)); math(display.lines.join('\n')); display = null; }
          else display.lines.push(raw);
          continue;
        }
        if (!line) { flush(); continue; }
        if (tableAt(lines, at)) {
          flush();
          const table = readTable(lines, at);
          blocks.push({ kind: 'table', rows: table.rows, aligns: table.aligns });
          at = table.next - 1;
          continue;
        }
        let match;
        if ((match = line.match(/^\$\$(.+)\$\$$/)) || (match = line.match(/^\\\[(.+)\\\]$/))) math(match[1]);
        else if (line === '$$' || line === '\\[') { flush(); display = { close: line === '$$' ? '$$' : '\\]', lines: [] }; }
        else if ((match = line.match(/^(\$\$|\\\[)(.+)$/))) { flush(); display = { close: match[1] === '$$' ? '$$' : '\\]', lines: [match[2]] }; }
        else if ((match = line.match(/^#\s+(.*)$/))) { flush(); blocks.push({ kind: 'heading1', text: match[1] }); }
        else if ((match = line.match(/^#{2,6}\s+(.*)$/))) { flush(); blocks.push({ kind: 'heading2', text: match[1] }); }
        else if ((match = line.match(/^!\[([^\]]*)\]\(\s*(data:.+?)(?:\s+"[^"]*")?\s*\)$/i))) image(imageSource(match[2]), match[1]);
        else if ((match = line.match(/^(?:[-*+]|\d+[.)])\s+(.*)$/))) { flush(); blocks.push({ kind: 'listItem', text: match[1], level: levelFor(indentOf(raw)) }); }
        else paragraph.push(line);
      }
    }
    if (display) math(display.lines.join('\n'));
  }
  flush();
  return blocks.map(({ kind, text, raw, lang, src, alt, level, rows, aligns }) => {
    if (kind === 'table') return { id: randomUUID(), kind, align: 'left', runs: [], rows: rows.map((row) => row.map((cell) => inlineRuns(cell))), aligns };
    if (kind === 'listItem' && level) return { id: randomUUID(), kind, align, runs: inlineRuns(text), level };
    if (kind === 'image') return { id: randomUUID(), kind, align, runs: [], src, ...(alt ? { alt } : {}) };
    // A formula's TeX and a code block's text are the block's text, verbatim.
    if (kind === 'math') return { id: randomUUID(), kind, align: 'center', runs: [{ text: raw, marks: [] }] };
    if (kind === 'code') return { id: randomUUID(), kind, align: 'left', runs: raw ? [{ text: raw, marks: [] }] : [], ...(lang ? { lang } : {}) };
    return { id: randomUUID(), kind, align, runs: inlineRuns(text) };
  });
}

// An image block has no text but is not an empty line; a table's text is its cells.
const plain = (block) => (block.kind === 'image' ? '[image]' : block.kind === 'table' ? tablePlain(block) : (block.runs ?? []).map((run) => run.text).join(''));

function registerCanvasWrite({ add, canvas, save, effect = () => {}, geometry = () => null, catalog = () => [] }) {
  const str = { type: 'string' }, int = { type: 'integer' }, num = { type: 'number' };
  // skip(result): the edit changed nothing, so nothing is saved.
  async function change(edit, skip = () => false) {
    for (let attempt = 0; ; attempt++) {
      const doc = canvas.read();
      const result = edit(doc);
      if (skip(result)) return { ...result, revision: doc.revision };
      try {
        const saved = await save({ baseRevision: doc.revision, canvas: doc });
        return { ...result, revision: saved?.revision ?? doc.revision + 1 };
      } catch (error) {
        if (attempt >= 3 || !/conflict|revision/i.test(error.message)) throw error;
      }
    }
  }
  const locate = (doc, blockId) => {
    for (const page of doc.pages) {
      const index = page.blocks.findIndex((block) => block.id === blockId);
      if (index !== -1) return { page, index };
    }
    throw Error('Unknown block ' + blockId);
  };
  const emptyBlock = () => ({ id: randomUUID(), kind: 'paragraph', align: 'left', runs: [] });
  function roomiest(doc) {
    const g = geometry();
    return suggestedPlacement(g?.revision === doc.revision ? g : null) ?? { column: 1, top: 0 };
  }

  add(
    'canvas.write',
    { markdown: { type: 'string', maxLength: LIMITS.markdown }, pageId: str, after: str, before: str, replace: str, align: { type: 'string', enum: ['left', 'center', 'right'] } },
    ['markdown'],
    async (a) => {
      const blocks = markdownToBlocks(a.markdown, a.align ?? 'left');
      if (!blocks.length) throw Error('Nothing to write');
      if (blocks.length > LIMITS.blocks) throw Error('Too many blocks in one write');
      if ([a.after, a.before, a.replace].filter(Boolean).length > 1) throw Error('Give at most one of after, before, replace');
      const result = await change((doc) => {
        let page;
        let index;
        if (a.after || a.before || a.replace) {
          const [id] = gatherBlocks(doc.pages, [a.after || a.before || a.replace]);
          const found = locate(doc, id);
          page = found.page;
          if (a.replace) {
            blocks[0].id = id;
            page.blocks.splice(found.index, 1);
          }
          index = a.after ? found.index + 1 : found.index;
        } else {
          page = doc.pages.find((p) => p.id === (a.pageId ?? doc.pageId));
          if (!page) throw Error('Unknown page');
          // Keep the user's trailing empty line at the end; fill an empty page in place.
          index = page.blocks.length;
          while (index > 0 && !plain(page.blocks[index - 1])) index--;
          if (index === 0 && page.blocks.every((block) => !plain(block))) page.blocks.splice(0, page.blocks.length, emptyBlock());
        }
        page.blocks.splice(index, 0, ...blocks);
        return { pageId: page.id, blockIds: blocks.map((b) => b.id) };
      });
      effect({ kind: 'block', id: result.blockIds[0] }, 'highlight');
      return result;
    },
    'Write rich text into the document from Markdown: "# " title, "## " heading, "- " list item (indent an item under the one before to nest it, up to four levels), blank-line separated paragraphs, pipe tables (| a | b | then | --- | ---: | then rows; a table wider than a column spans adjacent columns), with **bold**, *italic*, <u>underline</u>, `code`, [links](https://…) and coloured text as [text]{color=red}; these nest, as in [**warning:** see [the log](https://…)]{color=red}. Text colours: ' + colourNames().join(', ') + ' (an unknown name is an error listing them). An image goes on a line of its own, either as ![description](data:image/…) with an SVG, PNG, JPEG, GIF or WebP data URI, or as a raw <svg>…</svg> element; it is shown inline in the column, scaled to fit, and flows with the text. Maths is typeset with KaTeX: $…$ or \\(…\\) inside a line, and $$…$$ or \\[…\\] on its own line (or fenced over several lines) for a displayed formula. A fenced code block (``` with an optional language, closed by ```) is kept verbatim in a monospaced block. By default it is appended to the current page; give after or before (a block id) to insert there, or replace to swap out one block. Returns the new block ids.',
  );
  add('canvas.erase', { blockIds: { type: 'array' } }, ['blockIds'], async (a) => {
    if (!a.blockIds.length || a.blockIds.length > LIMITS.blocks || !a.blockIds.every((id) => typeof id === 'string')) throw Error('Invalid block ids');
    return change((doc) => {
      const removed = [];
      for (const id of new Set(gatherBlocks(doc.pages, a.blockIds))) {
        const { page, index } = locate(doc, id);
        page.blocks.splice(index, 1);
        if (!page.blocks.length) page.blocks.push(emptyBlock());
        removed.push(id);
      }
      return { removed };
    });
  }, 'Remove blocks from the document by id.');
  add(
    'panel.open',
    { sourceId: str, url: str, title: str, fields: { type: 'array' }, entryKinds: { type: 'array' }, where: { type: 'array' }, order: { type: 'array' },
      presentation: { type: 'string', enum: ['list', 'count'] }, column: int, top: num, pinned: { type: 'boolean' } },
    [],
    async (a, principal) => {
      if (Boolean(a.sourceId) === Boolean(a.url)) throw Error('Give either a sourceId or a url');
      if (a.title !== undefined && (typeof a.title !== 'string' || a.title.length > LIMITS.title)) throw Error('Title is too long');
      let kind;
      let config;
      if (a.url) {
        const url = URL.parse(String(a.url));
        if (!url || !['http:', 'https:'].includes(url.protocol)) throw Error('Unsupported browser URL: panel.open needs a full http or https address, not ' + JSON.stringify(a.url));
        kind = 'browser';
        config = { url: url.href };
      } else {
        const source = catalog().find((s) => s.id === a.sourceId);
        if (!source) throw Error('Unknown source ' + a.sourceId + '. Use sources.list.');
        kind = 'source';
        const firstKind = Object.values(source.fields ?? {})[0];
        const fields = a.fields?.length ? a.fields : (firstKind ? [...firstKind.required].slice(0, 3) : undefined);
        config = { sourceId: a.sourceId, title: a.title || a.sourceId.split('.').at(-1).replace(/^./, (c) => c.toUpperCase()),
          presentation: a.presentation ?? 'list', ...(fields ? { fields } : {}),
          ...(a.entryKinds ? { entryKinds: a.entryKinds } : {}), where: a.where ?? [], order: a.order ?? [] };
      }
      const result = await change((doc) => {
        const id = 'panel.' + kind + '.' + randomUUID();
        const fit = a.column === undefined ? roomiest(doc) : { column: a.column, top: a.top ?? 0 };
        const column = Math.min(8, Math.max(1, fit.column));
        const top = Math.min(1, Math.max(0, a.top ?? fit.top));
        // A helper's panel is marked as its run's, so that run can close it again (panel.close).
        doc.panels.push({ id, kind, config, placement: a.pinned ? { kind: 'workspace', column, top } : { kind: 'page', pageId: doc.pageId, column, top },
          ...(principal?.kind === 'worker' && principal.runId ? { openedBy: { runId: principal.runId } } : {}) });
        return { panelId: id, pageId: doc.pageId };
      });
      effect({ kind: 'panel', id: result.panelId }, 'show');
      return result;
    },
    'Pull something up on the canvas: a live panel for a registered source (sourceId from sources.list, with optional fields, entryKinds, where, order, presentation list or count) or a browser panel (url). Placed where there is room unless column and top are given. Returns the panelId.',
  );
  add('panel.close', { panelId: str }, ['panelId'], async (a, principal) => {
    if (a.panelId === 'panel.voice') throw Error('The voice card cannot be closed');
    return change((doc) => {
      const panel = doc.panels.find((p) => p.id === a.panelId);
      if (!panel) throw Error('Unknown panel');
      // A helper closes what its own assignment opened (a panel it put up to work with), nothing else.
      const opener = panel.openedBy?.runId;
      if (principal?.kind === 'worker' && !(opener && [principal.runId, principal.parentRunId].includes(opener)))
        throw Object.assign(Error('This panel was not opened by this assignment, so it is not this assignment\'s to close; the user closes it from its header.'), { code: 'NOT_YOUR_PANEL' });
      doc.panels = doc.panels.filter((p) => p.id !== a.panelId);
      return { closed: a.panelId };
    });
  }, 'Close a panel by id. A helper can close the panels its own assignment opened with panel.open (close them when you are done with them); a widget is closed with widget.close.');
  // A locked book has nothing to read: say so rather than answer with its placeholder page.
  const readOpen = () => {
    const doc = canvas.read();
    if (doc.locked) throw Error('The book "' + doc.locked.title + '" is locked; the user unlocks it with its password from the chapter button in the footer.');
    return doc;
  };
  const pageOf = (doc, a) => {
    const page = a.pageId ? doc.pages.find((p) => p.id === a.pageId) : doc.pages[(a.toPage ?? a.number ?? 0) - 1];
    if (!page) throw Error('Unknown page ' + (a.pageId ?? a.toPage ?? a.number) + '. The document has ' + doc.pages.length + ' pages; use page.list.');
    return page;
  };
  const titleOf = (page) => plain(page.blocks.find((block) => block.kind.startsWith('heading') && plain(block)) ?? page.blocks.find((block) => plain(block)) ?? { runs: [] }).slice(0, 120);
  // The whole content of one page, as an agent needs it to work on the text.
  const readPage = (doc, page) => ({ pageId: page.id, number: doc.pages.indexOf(page) + 1, current: page.id === doc.pageId,
    blocks: page.blocks.map((block) => ({ id: block.id, kind: block.kind, text: block.kind === 'image' ? (block.alt ?? '') : plain(block), ...(block.lang ? { lang: block.lang } : {}),
      ...(block.kind === 'listItem' && block.level ? { level: block.level } : {}),
      ...(block.kind === 'table' ? { markdown: tableMarkdown(block, runsMarkdown) } : !['image', 'math', 'code'].includes(block.kind) && formatted(block.runs) ? { markdown: runsMarkdown(block.runs) } : {}) })),
    panels: doc.panels.filter((panel) => panel.placement.kind === 'page' && panel.placement.pageId === page.id).map((panel) => ({ id: panel.id, kind: panel.kind, title: panel.config?.title ?? panel.config?.url ?? panel.config?.sourceId })) });
  add('page.read', { number: int, pageId: str }, [], (a) => {
    const doc = readOpen();
    if (a.pageId) a = { ...a, pageId: canvas.locate?.(a.pageId)?.pageId ?? a.pageId };
    // A page of another chapter, by id, is read from that chapter.
    const other = a.pageId && !doc.pages.some((page) => page.id === a.pageId) && !doc.locked && canvas.whole?.().chapters.find((chapter) => chapter.pages.some((page) => page.id === a.pageId));
    if (other) return { ...readPage({ ...other, panels: other.panels }, other.pages.find((page) => page.id === a.pageId)), chapterId: other.id, chapter: other.number };
    return readPage(doc, a.number === undefined && a.pageId === undefined ? doc.pages.find((page) => page.id === doc.pageId) : pageOf(doc, a));
  }, 'Read a projected page by its current number or id. For a page the user referred to in a request, use read.page (voice: read_view_page). Returns every block with its id, kind and whole text (plain), plus markdown when the block has formatting: its inline Markdown as canvas.write takes it, with **bold**, _italic_, <u>underline</u>, `code`, [links](…) and coloured text as [text]{color=name}. A table\'s markdown is the whole pipe table; a nested list item has its level (1 to 4). Also the page\'s panels. Give number (in the chapter showing) or pageId (any chapter); with neither it is the page showing.');
  add('page.list', {}, [], () => {
    const doc = readOpen();
    return doc.pages.map((page, index) => ({ pageId: page.id, number: index + 1, current: page.id === doc.pageId, title: titleOf(page),
      blocks: page.blocks.filter((block) => plain(block)).length, panels: doc.panels.filter((panel) => panel.placement.kind === 'page' && panel.placement.pageId === page.id).length }));
  }, 'List the pages of the chapter showing (chapter.list has the others): number, id, whether it is the one showing, its first heading or line, and how many blocks and panels it holds.');
  add(
    'canvas.search',
    { text: { type: 'string', maxLength: 200 }, kinds: { type: 'array' }, page: int, chapter: int, limit: int },
    [],
    ({ text = '', kinds, page, chapter, limit }) => {
      const words = text.toLowerCase().split(/\s+/).filter(Boolean);
      const wanted = Array.isArray(kinds) && kinds.length ? new Set(kinds) : null;
      // Either some text, or a kind of block to list (every heading, every image…).
      if (!words.length && !wanted) throw Error('canvas.search: give text to look for, or kinds to list (for example ["heading1", "heading2"])');
      const doc = readOpen();
      // The whole book, chapter by chapter; page numbers count within each chapter.
      const chapters = canvas.whole ? canvas.whole().chapters
        : [{ id: doc.chapterId, number: 1, title: '', pages: doc.pages, panels: doc.panels.filter((panel) => panel.placement.kind === 'page') }];
      const results = [];
      // A snippet around the first word, and where in the snippet that word starts, so a
      // reader can mark it.
      const snippet = (content, at) => {
        const start = Math.max(0, at - 60);
        const body = content.slice(start, at + 140);
        const lead = body.length - body.trimStart().length;
        const text = (start ? '…' : '') + body.trim() + (content.length > at + 140 ? '…' : '');
        return { text, at: Math.max(0, at - start - lead) + (start ? 1 : 0) };
      };
      const titles = new Map();
      const title = (item) => titles.get(item.id) ?? titles.set(item.id, titleOf(item)).get(item.id);
      if (chapter !== undefined && !chapters[chapter - 1]) throw Error('canvas.search: unknown chapter ' + chapter + '. The book has ' + chapters.length + ' chapters.');
      const showing = chapters.find((item) => item.id === doc.chapterId) ?? chapters[0];
      // page alone means a page of the chapter showing.
      const scope = chapter !== undefined ? chapters[chapter - 1] : page !== undefined ? showing : null;
      if (page !== undefined && !scope.pages[page - 1]) throw Error('canvas.search: unknown page ' + page + '. That chapter has ' + scope.pages.length + ' pages.');
      const where = (item, index) => ({ pageId: item.pages[index].id, page: index + 1, ...(chapters.length > 1 ? { chapterId: item.id, chapter: item.number, chapterTitle: item.title } : {}) });
      for (const item of chapters) {
        if (scope && item !== scope) continue;
        const passages = new Map();
        item.pages.forEach((entry, index) => {
          for (const block of entry.blocks) {
            if (wanted && !wanted.has(block.kind)) continue;
            const id = block.logicalId ?? block.id;
            const passage = passages.get(id) ?? { text: '', parts: [] };
            const text = block.kind === 'image' ? block.alt ?? '' : plain(block);
            passage.parts.push({ block, index, entry, start: passage.text.length, text });
            passage.text += text;
            passages.set(id, passage);
          }
        });
        for (const [logicalId, passage] of passages) {
          const parts = page === undefined ? passage.parts : passage.parts.filter(p => p.index === page-1);
          if (!parts.length) continue;
          const content = parts.map(p => p.text).join('');
          const lower = content.toLowerCase();
          if (!content || !words.every(word => lower.includes(word))) continue;
          const start = words.length ? lower.indexOf(words[0]) : 0;
          const offset = parts[0].start + start;
          const { block, entry, index } = parts.find(p => p.start+p.text.length > offset) ?? parts[0];
          const { text: excerpt, at } = snippet(content, start);
          results.push({ ...where(item,index), ...(words.length ? { title: title(entry) } : {}), blockId: block.id,
            ...((words.length || passage.parts.length > 1) && { logicalId, offset }), kind: block.kind, text: excerpt, ...(words.length ? { at } : {}) });
        }
      }
      const pinned = doc.panels.filter((panel) => panel.placement.kind !== 'page');
      const placed = chapters.flatMap((item) => (scope && item !== scope ? [] : item.panels.map((panel) => ({ panel, item }))));
      for (const { panel, item } of wanted || !words.length ? [] : [...placed, ...pinned.map((panel) => ({ panel }))]) {
        const name = String(panel.config?.title ?? panel.config?.url ?? panel.config?.sourceId ?? '');
        if (!name || !words.every((word) => name.toLowerCase().includes(word))) continue;
        const index = item ? item.pages.findIndex((entry) => entry.id === panel.placement.pageId) : -1;
        results.push({ ...(index !== -1 ? { ...where(item, index), title: titleOf(item.pages[index]) } : { pinned: true }), panelId: panel.id, kind: panel.kind + ' panel', text: name.slice(0, 200), at: Math.max(0, name.toLowerCase().indexOf(words[0])) });
      }
      // Listing a kind of block returns all of them unless told otherwise: an outline cut short
      // without saying so is worse than a long one.
      const listing = Boolean(wanted) && !words.length;
      const max = Math.max(1, Math.min(limit ?? (listing ? 500 : 20), listing ? 500 : 100));
      return { matches: results.length, pages: doc.pages.length, currentPage: doc.pages.findIndex((item) => item.id === doc.pageId) + 1,
        ...(chapters.length > 1 ? { chapters: chapters.length, currentChapter: showing.number } : {}), results: results.slice(0, max),
        ...(results.length > max ? { truncated: true, note: 'Showing ' + max + ' of ' + results.length + '. Raise limit, or narrow by chapter, page or text.' } : {}) };
    },
    'Search the whole book, every chapter. text: all the words, in any order, case ignored. kinds: only blocks of those kinds; with kinds and no text it lists every such block, so kinds ["heading1", "heading2"] is the outline. chapter (number) limits it to one chapter; page to one page of that chapter, or of the chapter showing. Returns the matching blocks and panels with their page number (within their chapter) and title, their chapter when the book has more than one, ids, and a snippet (text, with at: where the first word starts in it), so you can go there (canvas.goto opens the chapter too), point at the block (ui.effect) or move it (canvas.move).',
  );
  add(
    'canvas.move',
    { blockIds: { type: 'array' }, panelId: str, toPage: int, pageId: str, after: str, before: str, show: { type: 'boolean' } },
    [],
    async (a) => {
      const ids = a.blockIds ?? [];
      if (!ids.length === !a.panelId) throw Error('canvas.move: give either blockIds or a panelId');
      if (ids.length > LIMITS.blocks || !ids.every((id) => typeof id === 'string')) throw Error('canvas.move: invalid block ids');
      if (a.after && a.before) throw Error('canvas.move: give at most one of after and before');
      const result = await change((doc) => {
        if (a.panelId) {
          const panel = doc.panels.find((item) => item.id === a.panelId);
          if (!panel) throw Error('Unknown panel ' + a.panelId);
          if (panel.id === 'panel.voice') throw Error('canvas.move: the voice card is not on a page');
          const page = pageOf(doc, a);
          panel.placement = { ...panel.placement, kind: 'page', pageId: page.id };
          delete panel.placement.originPageId;
          if (a.show) doc.pageId = page.id;
          return { moved: [panel.id], pageId: page.id, page: doc.pages.indexOf(page) + 1 };
        }
        // Lift the blocks out in document order, then set them down together.
        const target = a.after || a.before;
        const roots = gatherBlocks(doc.pages, target ? [...ids, target] : ids);
        const relative = target && roots.pop();
        const wanted = new Set(roots);
        if (wanted.has(relative)) throw Error('canvas.move: the target block is among the blocks being moved');
        const lifted = [];
        for (const page of doc.pages) {
          const kept = [];
          for (const block of page.blocks) (wanted.has(block.id) ? lifted : kept).push(block);
          page.blocks = kept;
        }
        let page;
        let index;
        if (a.after || a.before) {
          const found = locate(doc, relative);
          page = found.page;
          index = a.after ? found.index + 1 : found.index;
        } else {
          page = pageOf(doc, a);
          index = page.blocks.length;
          while (index > 0 && !plain(page.blocks[index - 1])) index--;
        }
        page.blocks.splice(index, 0, ...lifted);
        for (const item of doc.pages) if (!item.blocks.length && !decodeAddress(item.id)) item.blocks.push(emptyBlock());
        if (a.show) doc.pageId = page.id;
        return { moved: lifted.map((block) => block.id), pageId: page.id, page: doc.pages.indexOf(page) + 1 };
      });
      if (a.show) effect(a.panelId ? { kind: 'panel', id: a.panelId } : { kind: 'block', id: result.moved[0] }, 'highlight');
      return result;
    },
    'Move content to another page. blockIds: the blocks to move, kept in their document order; or panelId: one panel. Give the destination as toPage (page number), pageId, or after / before a block id on the destination page. Blocks moved to a page go at the end of its text. show true also turns to that page. Returns what moved and where.',
  );
  add('canvas.goto', { pageId: str, page: int, blockId: str, panelId: str, chapterId: str, offset: int }, [], async (a) => {
    if (!a.pageId && !a.page && !a.blockId && !a.panelId) throw Error('canvas.goto: give a blockId, a panelId, a pageId or a page number');
    // A block or page in another chapter: that chapter opens first.
    const elsewhere = (a.blockId || a.pageId) && canvas.locate?.(a.blockId || a.pageId);
    if (elsewhere?.fragmentId) a = { ...a, ...(a.blockId ? { blockId: elsewhere.fragmentId } : { pageId: elsewhere.pageId }) };
    const chapterId = a.chapterId ?? elsewhere?.chapterId;
    if (chapterId && chapterId !== canvas.read().chapterId) canvas.openChapter({ chapterId });
    const result = await change((doc) => {
      // A block knows its page, and so does a panel placed on one; a page alone just opens.
      let target;
      let fragmentId;
      if (a.offset !== undefined) {
        if (!a.blockId || a.offset < 0) throw Error('A passage offset needs a block ID and a nonnegative offset');
        const hit = locateOffset(doc.pages, a.blockId, a.offset);
        if (!hit) throw Error('Unknown block ' + a.blockId);
        target = hit.page;
        fragmentId = hit.block.id;
      } else if (a.panelId) {
        const panel = doc.panels.find((item) => item.id === a.panelId);
        if (!panel) throw Error('canvas.goto: unknown panel ' + a.panelId + '. Use canvas.search or canvas.overview for ids.');
        target = panel.placement.kind === 'page' ? doc.pages.find((page) => page.id === panel.placement.pageId) : doc.pages.find((page) => page.id === doc.pageId);
      } else target = a.blockId ? locate(doc, a.blockId).page : pageOf(doc, { pageId: a.pageId, number: a.page });
      const same = doc.pageId === target.id;
      doc.pageId = target.id;
      return { pageId: target.id, page: doc.pages.indexOf(target) + 1, ...(a.blockId ? { blockId: a.blockId } : {}), ...(fragmentId && { fragmentId }), ...(a.panelId ? { panelId: a.panelId } : {}), same };
    }, (found) => found.same);
    if (a.blockId || a.panelId) effect(a.panelId ? { kind: 'panel', id: a.panelId } : { kind: 'block', id: result.fragmentId ?? a.blockId }, 'highlight');
    const { same, ...view } = result;
    return view;
  }, 'Go to a place in the book: open a page (pageId, or page number in the chapter showing), or with blockId (or panelId) open that block\'s (or panel\'s) page and scroll to it, highlighting it. A block or page in another chapter opens that chapter. Returns the page now showing.');
  add('page.new', {}, [], () => change((doc) => {
    const id = randomUUID();
    doc.pages.push({ id, blocks: [emptyBlock()] });
    doc.pageId = id;
    return { pageId: id, number: doc.pages.length };
  }), 'Turn to a fresh page at the end of the document.');
  add('page.show', { number: int, pageId: str }, [], (a) => change((doc) => {
    const id = a.pageId && (canvas.locate?.(a.pageId)?.pageId ?? a.pageId);
    const page = id ? doc.pages.find(p => p.id === id) : doc.pages[(a.number ?? 0) - 1];
    if (!page) throw Error('Unknown page');
    doc.pageId = page.id;
    return { pageId: page.id, number: doc.pages.indexOf(page) + 1 };
  }), 'Show a page by number (1-based) or id.');
}

module.exports = { registerCanvasWrite, markdownToBlocks, inlineRuns, runsMarkdown, formatted, cutRuns };
