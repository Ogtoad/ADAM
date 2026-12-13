// Agent-facing canvas commands: write rich text from Markdown, revise and erase it, place and
// move blocks, open and close panels, and read, list, show and make pages. A page is a canvas of
// nodes, called blocks (canvas/blocks/nodes.mjs): each a box { x, y, width, height } on its page,
// holding text, an image, a table, a formula or a widget. Nothing flows and nothing overlaps: a
// block put, moved or grown keeps its place and the blocks in its way make way (nodes.mjs
// makeWay: to the nearest room on their page, else the next page). Only the page's foot stops
// growth: a write puts in as much as fits above it and gives back the rest (notWritten). The
// commands retry on a revision conflict instead of failing when the user is typing elsewhere.
const { registerCanvasSearch } = require('../search/query.cjs');
const { randomUUID } = require('node:crypto');
const { imageSource, svgSource, LIMITS: IMAGE } = require('../blocks/images.cjs');
const { checkColour, names: colourNames } = require('../blocks/text-colours.cjs');
const { checkFont, checkSize } = require('../blocks/text-styles.mjs');
const { tableAt, readTable, tablePlain, tableMarkdown } = require('../blocks/tables.cjs');
const N = require('../blocks/nodes.mjs');
const P = require('../layout/canvas-places.cjs');

const MAX_LEVEL = 4;   // how deep a list item nests (canvas/blocks/lists.mjs)

// Markdown may carry images as data URIs, so its limit is far above what text alone needs.
const LIMITS = { markdown: 16000 + 2 * IMAGE.src, blocks: 200, title: 200 };
const linkUrl = (raw) => {
  try {
    const url = new URL(raw);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : undefined;
  } catch { return undefined; }
};

// Inline Markdown to runs: **bold**, *italic* or _italic_, <u>underline</u>, `code`,
// [text](url), coloured text as [text]{color=red} (a name from the palette, tokens.css), text of
// another size or font as [text]{size=large font=sans} (text-styles.mjs; with color=, in any order), and
// maths written as $…$ or \(…\), kept as its TeX source with the math mark. Emphasis, links and
// colour nest: [**bold** and [a link](https://…)]{color=blue}. <span data-color="red">…</span>,
// as a Markdown export writes it, reads the same as [ ]{color=red}.
const INLINE = /(?<code>`[^`\n]+`)|(?<paren>\\\((?:[^\n]+?)\\\))|(?<dollar>\$(?![\s$])(?!\d+(?:[.,]\d+)*(?:[\s,.;:!?)]|$))(?:[^$\n`]*?[^\s$`])?\$(?!\d))|(?<bold>\*\*[^*\n]+\*\*)|(?<star>\*[^*\s][^*\n]*\*)|(?<under>_[^_\s][^_\n]*_)|(?<u><u>[^\n]*?<\/u>)|(?<span><span\b[^>\n]*\bdata-(?:color|size|font)="[^"]*"[^>\n]*>[^\n]*?<\/span>)|(?<colour>\[(?:[^[\]\n]|\[[^[\]\n]*\]\([^)\s]+\))+\]\{(?:color|size|font)=[^}\s]*(?: +(?:color|size|font)=[^}\s]*)*\})|(?<link>\[[^\]\n]+\]\([^)\s]+\))/g;
function inlineRuns(text) {
  const runs = [];
  const push = (value, { marks = [], link, color, size, font } = {}) => {
    if (!value) return;
    const last = runs.at(-1);
    // A formula is one unit: two side by side stay two.
    const same = last && !marks.includes('math') && !last.marks.includes('math') && last.link === link && last.color === color && last.size === size && last.font === font && JSON.stringify(last.marks) === JSON.stringify(marks);
    if (same) last.text += value;
    else runs.push({ text: value, marks, ...(link ? { link } : {}), ...(color ? { color } : {}), ...(size ? { size } : {}), ...(font ? { font } : {}) });
  };
  // What a span or a { } names, checked: a colour of the palette, a size and a font by name.
  const styled = (pairs) => {
    const out = {};
    for (const [key, value] of pairs) out[key] = key === 'color' ? checkColour(value) : key === 'size' ? checkSize(value) : checkFont(value);
    return Object.fromEntries(Object.entries(out).filter(([, value]) => value));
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
        parse(inner, { ...context, ...styled([...open.matchAll(/\bdata-(color|size|font)="([^"]*)"/g)].map((found) => [found[1], found[2]])) });
      } else if (g.colour) {
        const [, inner, names] = token.match(/^\[([\s\S]*)\]\{([^}]*)\}$/);
        parse(inner, { ...context, ...styled(names.trim().split(/ +/).map((pair) => pair.split('='))) });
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
const formatted = (runs = []) => runs.some((run) => run.marks?.length || run.link || run.color || run.size || run.font);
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
    const names = (run) => ['color', 'size', 'font'].filter((key) => run[key]).map((key) => key + '=' + run[key]).join(' ');
    const style = names(runs[i]);
    let j = i;
    while (j < runs.length && names(runs[j]) === style) j++;
    const inner = runs.slice(i, j).filter((run) => run.text).map(one).join('');
    out += style && inner ? '[' + inner + ']{' + style + '}' : inner;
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

// A block's text for reading: an image has its description, a table its cells.
const plain = (block) => (block.kind === 'image' ? '[image]' : block.kind === 'table' ? tablePlain(block) : (block.runs ?? []).map((run) => run.text).join(''));
const TEXT_KINDS = new Set(N.HOLDS.text);
const describeBlock = (block) => ({ id: block.id, kind: block.kind, text: block.kind === 'image' ? (block.alt ?? '') : plain(block), ...(block.lang ? { lang: block.lang } : {}),
  // (A picture an extension drew: which one, and the source it was drawn from.)
  ...(block.drawn ? { drawn: { by: block.drawn.by, source: block.drawn.source } } : {}),
  // (A block of a page made from a design template, not written in yet: what goes in it.)
  ...(block.hint && !plain(block) ? { empty: true, hint: block.hint, ...(block.slot === 'figure' ? { figure: true } : {}) } : {}),
  ...(block.kind === 'listItem' && block.level ? { level: block.level } : {}),
  ...(block.kind === 'table' ? { markdown: tableMarkdown(block, runsMarkdown) } : !['image', 'math', 'code'].includes(block.kind) && formatted(block.runs) ? { markdown: runsMarkdown(block.runs) } : {}) });
const panelOf = (panel) => ({ id: panel.id, kind: panel.kind, title: panel.config?.title ?? panel.config?.url ?? panel.config?.sourceId ?? panel.kind });
// Blocks as the nodes that hold them: a run of text blocks (tables and displayed formulas among
// them) is one text node, and each image a node of its own, in the order written.
function groupNodes(blocks) {
  const items = [];
  for (const block of blocks) {
    const type = N.typeFor(block.kind);
    if (type === 'text' && items.at(-1)?.type === 'text') items.at(-1).blocks.push(block);
    else items.push({ type, blocks: [block] });
  }
  return items;
}
// What was not written, as canvas.write takes it back.
const markdownOf = (blocks) => blocks.map((block) => require('../export/export.cjs').markdownBlock(block)).filter((text) => text.trim()).join('\n\n');

// config(): the book's workspace settings (its type). geometry(): what the window last measured
// (canvas.measure: { pageId, viewport, type, nodes }).
function registerCanvasWrite({ add, canvas, save, effect = () => {}, geometry = () => null, config = () => ({}), catalog = () => [], templates = null }) {
  const str = { type: 'string' }, int = { type: 'integer' }, num = { type: 'number' }, bool = { type: 'boolean' };
  const mirror = { type: 'string', enum: ['none', 'h', 'v', 'hv'] };
  const type = () => P.typeOf(config(), geometry()?.type);
  const T = require('../layout/templates.mjs');
  // The canvas's shape as the window last measured it (its width over its height).
  const aspect = () => { const seen = geometry()?.viewport; return seen?.width > 0 && seen?.height > 0 ? seen.width / seen.height : N.REFERENCE.width / N.REFERENCE.height; };
  const saved = () => { try { return templates?.read().templates ?? []; } catch { return []; } };
  const allTemplates = () => [...T.BUILT_IN, ...saved()];
  const templateNamed = (name) => {
    const want = String(name ?? '').trim().toLowerCase();
    const found = allTemplates().find((item) => item.id === name || item.name.toLowerCase() === want);
    if (!found) throw Error('Unknown template ' + JSON.stringify(name) + '. The templates: ' + allTemplates().map((item) => item.name).join(', ') + ' (template.list).');
    return found;
  };
  // The book's default template: what a new page, and a chapter's first, is made of ('Blank': none).
  const BLANK = 'Blank';
  const kept = () => { try { return templates?.read() ?? {}; } catch { return {}; } };
  // (A workspace that keeps no templates makes blank pages.)
  // (None unless the user chose one: a page starts empty, and the templates are a reference for
  // laying it out, canvas.write { template, block }.)
  const defaultTemplate = () => (templates ? kept().default ?? BLANK : BLANK);
  const keepTemplates = (change) => templates.write({ ...kept(), ...change });
  // The blocks of a page made from a template that nothing is written in yet, in reading order.
  const emptyOnPage = (doc, pageId) => N.readingOrder(N.nodesOn(doc, pageId)).filter((node) => node.type === 'text')
    .flatMap((node) => N.blocksOf(doc, node.id).filter((block) => block.hint && !plain(block)).map((block) => ({ block, node })));
  // A page of a template, put in the document after another (or at the end).
  const layTemplate = (doc, template, pageId, after = null) => {
    P.keepPage(doc, pageId, after);
    const { nodes, blocks } = T.pageFromTemplate(template, pageId, { node: N.newNodeId, block: randomUUID }, aspect());
    doc.nodes.push(...nodes);
    doc.blocks.push(...blocks);
    P.makeWayForPinned(doc);
    return { nodes, blocks };
  };
  // The document of the chapter showing, for a change. A new page the window turned to stands
  // after the page it was turned from (canvas-places.cjs keepPage).
  const readDoc = () => {
    const doc = canvas.read();
    if (doc.pageId && !doc.pages.some((page) => page.id === doc.pageId))
      Object.defineProperty(doc, 'pendingAfter', { value: canvas.open?.()?.chapter?.(doc.chapterId)?.pageId ?? null, enumerable: false });
    return doc;
  };
  // skip(result): the edit changed nothing, so nothing is saved.
  async function change(edit, skip = () => false) {
    for (let attempt = 0; ; attempt++) {
      const doc = readDoc();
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
  // A locked book has nothing to read: say so rather than answer with its placeholder page.
  const readOpen = () => {
    const doc = readDoc();
    if (doc.locked) throw Error('The book "' + doc.locked.title + '" is locked; the user unlocks it with its password from the book menu (the book\'s title in the footer).');
    return doc;
  };
  // Every chapter as a document like the one showing: { chapterId, number, title, pages, nodes, blocks, panels, pageId }.
  const chapters = (doc) => {
    const whole = canvas.whole?.().chapters;
    if (!whole) return [{ chapterId: doc.chapterId, number: 1, title: '', pages: doc.pages, nodes: doc.nodes, blocks: doc.blocks, panels: doc.panels, pageId: doc.pageId, showing: true }];
    return whole.map((chapter) => chapter.id === doc.chapterId
      ? { chapterId: doc.chapterId, number: chapter.number, title: chapter.title, pages: doc.pages, nodes: doc.nodes, blocks: doc.blocks, panels: doc.panels, pageId: doc.pageId, showing: true }
      : { chapterId: chapter.id, number: chapter.number, title: chapter.title, pages: chapter.pages.map((page, index) => ({ ...page, number: index + 1 })), nodes: chapter.nodes, blocks: chapter.blocks, panels: chapter.panels, pageId: chapter.viewPage ?? chapter.pages[0]?.id ?? null, showing: false });
  };
  const findBlock = (doc, blockId) => {
    const block = doc.blocks.find((item) => item.id === blockId);
    if (!block) throw Error('Unknown block ' + blockId + '. Use read (a page, or a search) for block ids; canvas.goto opens the chapter a block is in.');
    return block;
  };
  // The last node a tool wrote, so the next write goes under it when there is room there.
  let last = null;
  const lastNode = (doc) => (last?.chapterId === doc.chapterId ? doc.nodes.find((node) => node.id === last.nodeId) ?? null : null);

  // ---------- reading a page ----------
  const nodeRead = (doc, node, panels = doc.panels) => {
    const view = P.nodeView(node);
    if (node.type === 'widget') { const panel = panels.find((item) => item.id === node.id); return { ...view, ...(panel ? { panel: panelOf(panel) } : {}) }; }
    return { ...view, blocks: N.blocksOf(doc, node.id).map(describeBlock) };
  };
  const pageFacts = (doc, pageId) => {
    const number = N.pageNumber(doc, pageId);
    const seen = geometry()?.viewport;
    return { number: number || doc.pages.length + 1, id: pageId, current: pageId === doc.pageId, title: P.titleOf(doc, pageId),
      units: P.UNITS, ...(seen?.width && seen?.height ? { viewport: { width: seen.width, height: seen.height, aspect: N.round(seen.width / seen.height) } } : {}) };
  };
  // One page in full: its facts, every block in reading order with its box and what it holds,
  // the free room, and the type, so that what is written next is sized to fit.
  const readPage = (doc, pageId) => ({
    ...pageFacts(doc, pageId),
    nodes: N.readingOrder(N.nodesOn(doc, pageId)).map((node) => nodeRead(doc, node)),
    freeRoom: P.freeRoomOf(doc, pageId),
    type: P.typeGuide(type()),
    ...(doc.panels?.some((panel) => panel.placement?.kind === 'workspace') ? { pinned: doc.panels.filter((panel) => panel.placement?.kind === 'workspace').map((panel) => ({ ...panelOf(panel), ...(['x', 'y', 'width'].some((key) => panel.placement[key] !== undefined) ? { placement: panel.placement } : {}) })) } : {}),
  });
  // A page of any chapter, by id.
  const anyPage = (doc, pageId) => {
    const chapter = chapters(doc).find((item) => item.pages.some((page) => page.id === pageId) || (item.showing && item.pageId === pageId));
    if (!chapter) throw Error('Unknown page ' + pageId + '. page.list gives the pages of the chapter showing, with their ids.');
    return { chapter, page: readPage({ ...chapter, pageId: chapter.showing ? doc.pageId : null }, pageId) };
  };

  // ---------- writing ----------
  // The least height a text block is placed in: three lines (or all of it, when shorter).
  const leastText = (t, width, columns = 1) => N.estimateHeight(t, [{ kind: 'paragraph', runs: [{ text: 'x'.repeat(Math.max(8, Math.floor(width * t.lettersPerWidth / columns)) * 2 * columns + 1) }] }], width, 'text', columns);
  const CANVAS_WRITE = 'Write rich text on a page from Markdown, as a block of its own: "# " title, "## " heading, "- " list item (indent an item under the one before to nest it, up to four levels), blank-line separated paragraphs, pipe tables (| a | b | then | --- | ---: | then rows), with **bold**, *italic*, <u>underline</u>, `code`, [links](https://…) and coloured text as [text]{color=red}, text of another size or font as [text]{size=large font=sans} (sizes: small, large, larger, huge; fonts: serif, sans, mono, rounded, slab, hand; with color=, in any order); these nest, as in [**warning:** see [the log](https://…)]{color=red}. Text colours: ' + colourNames().join(', ') + ' (an unknown name is an error listing them). An image goes on a line of its own, as ![description](data:image/…) with an SVG, PNG, JPEG, GIF or WebP data URI, or as a raw <svg>…</svg> element. Maths is typeset with KaTeX: $…$ or \\(…\\) inside a line, and $$…$$ or \\[…\\] on its own line for a displayed formula. A fenced code block (``` with an optional language) is kept verbatim. A page is a canvas of blocks, each a box that stands where it was put; nothing flows from one to another and nothing overlaps. The text written is one text block (its headings, paragraphs, lists, tables and displayed formulas, in order); an image in it is a block of its own, placed in turn under the one before. Where: ' + P.UNITS + '. Give x and y (and width) to put it there: the blocks in its way make way (each to the nearest room on its page, else the next page; madeWay says which moved and where to); a place past the page\'s edge or over a widget pinned over every page is refused, with the free room. Without them it goes where there is room on the page showing (or page, its number, or pageId): under what was written last when there is room there, else the highest free place; on the next page when this one has no room, which is made when there is none. width defaults, for text, to a reading measure: the widest of the whole page, a half, a third, a quarter, a fifth or a sixth of it whose lines hold at most about ' + N.MEASURE + ' letters in the type the page is set in (page.read gives it as type.readingWidth), for anything else to ' + P.DEFAULT_WIDTH.image + '; columns (2 to ' + N.MAX_COLUMNS + ') sets the text block\'s text in columns of its own, within its width; fontSize (pixels, ' + N.FONT_SIZES.least + ' to ' + N.FONT_SIZES.most + ') sets the text block in a size of its own instead of the book\'s (scaled with the page like the book\'s; headings keep their proportion to it): for a title, a pull quote, a caption or small print, not for each paragraph; height is not given: a block is as tall as its content at its width (page.read gives the type: letters per line at a width, the line height). Size what you write to the room: when the whole text does not fit the room it gets (with no place, the free room; with a place, down to the page\'s foot), as much as fits is written (cut at a word end) and the rest comes back as notWritten { markdown, chars, room }: write that with another canvas.write. On a page made from a design template whose blocks are not all filled yet (page.read marks them empty, with a hint), text written with no place fills the next empty block, where it stands and as it is set (filled names it, stillEmpty the ones left), and x and y are refused until they are filled or erased. rotate (degrees clockwise) and mirror (h, v, hv) turn it. replace (a block id) writes over that block where it stands, in its block on the page, keeping its id; its block on the page may grow down to the page\'s foot (what is under it makes way), and what does not fit is cut and comes back as notWritten too. template and block lay the piece out by a design template (template.list), used as a reference: it goes where that block of the template stands on this page, set as that block is (size, columns, alignment, a title where it is one), and a picture, diagram, table or formula is fitted whole in a place for a figure; block is the start of the block\'s hint ("Title", "Text", "Caption") or its number, and without it the first of the template\'s blocks of that sort that is still free; leave out x, y, width, columns and fontSize. Returns blockIds, the nodes written with their page and box, and notWritten when not all of it went in.';
  add(
    'canvas.write',
    { markdown: { type: 'string', maxLength: LIMITS.markdown }, page: int, pageId: str, replace: str, template: str, block: str, align: { type: 'string', enum: ['left', 'center', 'right'] }, x: num, y: num, width: num, columns: int, fontSize: num, rotate: num, mirror },
    ['markdown'],
    async (a) => {
      const blocks = markdownToBlocks(a.markdown, a.align ?? 'left');
      if (!blocks.length) throw Error('Nothing to write');
      if (blocks.length > LIMITS.blocks) throw Error('Too many blocks in one write');
      return writeBlocks('canvas.write', blocks, a);
    },
    CANVAS_WRITE,
  );
  // The width at which a picture is as tall as a room, when it is taller than that at `width`:
  // by its shape where it says it (block.drawn.ratio; an estimate stops at a page's height, so it
  // cannot say how much too tall it is), else by the estimate. Never under a block's least width.
  const fitted = (t, blocks, width, room) => {
    const ratio = blocks[0]?.drawn?.ratio;
    const one = ratio > 0 ? (t.aspect ?? N.REFERENCE.width / N.REFERENCE.height) * ratio : P.estimate(t, blocks, width, 'image') / width;
    return Math.max(N.LEAST_WIDTH, Math.min(width, Math.floor(room / one * 10000) / 10000));
  };
  // A picture that is fitted, of a shape so tall and narrow that it is taller than its room even
  // at the least width a block has.
  const tooTall = (tool, room) => Object.assign(Error(tool + ': this is too tall and narrow to fit: even at the least width a block has (' + N.LEAST_WIDTH + ' of the page) it is taller than the room it has (' + N.round(room) + ' of the page\'s height). Give it a wider shape, or a place higher on the page.'), { code: 'TOO_TALL' });
  // Blocks put on a page, as canvas.write does it: the tool of an extension writes through here
  // too (extensions.cjs), under its own name. fit: a picture too tall for the room it has is made
  // narrower until it fits, keeping its shape, instead of being refused.
  async function writeBlocks(tool, blocks, a, { fit = false } = {}) {
      P.checkPlace(tool, a);
      P.checkColumns(tool, a.columns);
      P.checkFontSize(tool, a.fontSize);
      if (a.replace) {
        if (['x', 'y', 'width', 'page', 'pageId', 'rotate', 'mirror', 'columns', 'fontSize'].some((key) => a[key] !== undefined)) throw Error(tool + ': replace rewrites a block where it stands, in its block on the page: leave out x, y, width, columns, fontSize, page, rotate and mirror (canvas.place moves, sizes and sets it)');
        // (Said anew where it stands, it keeps the alignment it had unless another is given.)
        const result = await change((doc) => {
          // (A figure written into a template's place for one.)
          const was = findBlock(doc, a.replace);
          if (was.slot === 'figure' && !plain(was) && blocks.length === 1 && !TEXT_KINDS.has(blocks[0].kind)) return fillFigure(doc, { block: was, node: N.nodeOfBlock(doc, a.replace) }, blocks, tool);
          const cut = fitReplace(doc, a.replace, asSet(blocks, findBlock(doc, a.replace), a.align), tool);
          const done = replaceBlock(doc, a.replace, cut.taken, { tool, fit });
          const page = N.nodeOfBlock(doc, a.replace).page;
          return { ...done, ...(cut.rest.length ? { notWritten: { markdown: markdownOf(cut.rest), chars: cut.rest.reduce((sum, block) => sum + plain(block).length, 0),
            room: { page: N.pageNumber(doc, page), pageId: page, freeRoom: P.freeRoomOf(doc, page) },
            do: 'This did not fit in the block, which may grow to the foot of the page and no further. Write it with canvas.write: with no x and y it goes where there is room, on the next page when this one is full; or shorten it.' } } : {}) };
        });
        effect({ kind: 'block', id: result.blockIds[0] }, 'highlight');
        return result;
      }
      // (Laid out by a design template: its place and setting stand for x, y, width and the rest.)
      if (a.template !== undefined || a.block !== undefined) ({ a, blocks } = byTemplate(tool, readOpen(), a, blocks));
      const result = await change((doc) => {
        // (Text of its own size is planned in that type: its lines, its reading width.)
        const t = N.sizedType(type(), a.fontSize || undefined);
        const items = groupNodes(blocks);
        if (a.columns > 1 && !items.some((item) => item.type === 'text')) throw Error(tool + ': columns is for a text block, and this writes none');
        if (a.fontSize && !items.some((item) => item.type === 'text')) throw Error(tool + ': fontSize is for a text block, and this writes none');
        const home = P.pageOf(tool, doc, a);
        // First init: a chapter with nothing on it yet starts from the book's default template, and
        // what is written goes into its blocks.
        if (!doc.nodes.length && a.x === undefined && a.page === undefined && a.pageId === undefined && defaultTemplate() !== BLANK) {
          try { layTemplate(doc, templateNamed(defaultTemplate()), home); } catch { /* an unknown default: a blank page */ }
        }
        // A page of a template with blocks still empty: what is written fills the next of them, where
        // it stands and as it is set; a place of its own is not taken until they are filled.
        // (A place for a figure is taken by a picture, a diagram, a table or a formula written
        // without a place of its own; left empty it holds nothing up.)
        const places = emptyOnPage(doc, home);
        const empty = places.filter(({ block }) => block.slot !== 'figure');
        const forFigure = places.find(({ block }) => block.slot === 'figure');
        if (forFigure && a.x === undefined && a.width === undefined && items.length === 1 && items[0].type !== 'text') return fillFigure(doc, forFigure, blocks, tool);
        if (empty.length && a.x !== undefined)
          throw Error(tool + ': this page was made from a template and its blocks are not all filled yet: ' + empty.map(({ block }) => block.hint + ' (' + block.id + ')').join(', ') +
            '. Write without x and y to fill the next of them, or into one with replace: its block id; erase the ones you leave out (canvas.erase).');
        if (empty.length && blocks.every((block) => TEXT_KINDS.has(block.kind))) return fillEmpty(doc, empty, blocks, a);
        P.keepPage(doc, home);
        let pageId = home;
        let near = a.x === undefined ? lastNode(doc) : null;
        const written = [], madeWay = [];
        let rest = null;
        for (let index = 0; index < items.length; index++) {
          const item = items[index];
          let width = N.round(Math.min(1, a.width ?? P.defaultWidth(item.type, t)));
          const columns = item.type === 'text' && a.columns > 1 ? a.columns : 1;
          let full = P.estimate(t, item.blocks, width, item.type, columns);
          // A picture that is fitted: too tall for the room under the place given, or for a page, it
          // is made narrower, keeping its shape, until it is as tall as that room.
          if (fit && item.type === 'image') {
            const most = index === 0 && a.x !== undefined ? P.roomAt(doc, pageId, { x: a.x, y: a.y, width }, new Set(), { push: true }) : 1 - 2 * N.GAP;
            if (full > most + N.EPS && most > 0) {
              width = fitted(t, item.blocks, width, most);
              full = P.estimate(t, item.blocks, width, item.type, columns);
              if (full > most + N.EPS) throw tooTall(tool, most);
            }
          }
          const least = item.type === 'text' ? Math.min(full, leastText(t, width, columns)) : full;
          let at;
          if (index === 0 && a.x !== undefined) {
            // Given a place: it goes there, and what is in its way makes way. Only the page's foot
            // and the widgets pinned over the page stop it.
            const box = { x: a.x, y: a.y, width, height: least };
            const why = P.refusal(doc, pageId, box);
            if (why) throw P.refuse(tool, doc, pageId, { ...box, height: full }, why);
            at = { x: N.round(a.x), y: N.round(a.y), room: P.roomAt(doc, pageId, box, new Set(), { push: true }), fixed: true };
            if (full > at.room + N.EPS && item.type !== 'text') throw P.refuse(tool, doc, pageId, { ...box, height: full }, 'it is ' + full + ' tall and there is room for ' + at.room + ' under its top');
          } else {
            // With none: where there is room on the page, else on the next, made when there is none.
            at = P.spotOn(doc, pageId, { width, height: full, least }, near);
            if (!at) {
              const from = pageId;
              pageId = P.pageAfter(doc, from).pageId;
              near = null;
              at = P.spotOn(doc, pageId, { width, height: full, least });
              if (!at) { pageId = N.newPageId(); P.keepPage(doc, pageId, from); at = P.spotOn(doc, pageId, { width, height: full, least }); }
            }
            if (!at) throw Error(tool + ': a ' + item.type + ' block ' + width + ' wide is ' + full + ' tall, taller than a page: give it a smaller width');
          }
          let taken = item.blocks;
          if (full > at.room + N.EPS) {
            const cut = P.fit(t, item.blocks, width, at.room, randomUUID, columns);
            taken = cut.taken;
            rest = [...cut.rest, ...items.slice(index + 1).flatMap((other) => other.blocks)];
            if (!taken.length) {
              if (index === 0 && a.x !== undefined) throw P.refuse(tool, doc, pageId, { x: at.x, y: at.y, width, height: full }, 'there is room for ' + at.room + ' under its top, less than a line');
              break;
            }
          }
          const node = { id: N.newNodeId(), type: item.type, page: pageId, x: at.x, y: at.y, width, height: Math.min(at.room, Math.max(N.LEAST_HEIGHT, P.estimate(t, taken, width, item.type, columns))), ...(columns > 1 ? { columns } : {}), ...(item.type === 'text' && columns > 1 && a.columnGap ? { columnGap: a.columnGap } : {}), ...(item.type === 'text' && a.fontSize ? { fontSize: N.round(a.fontSize) } : {}) };
          if (a.rotate !== undefined || a.mirror !== undefined) P.turnNode(tool, node, a);
          P.keepPage(doc, pageId);
          doc.nodes.push(node);
          doc.blocks.push(...taken.map((block) => ({ ...block, node: node.id })));
          if (at.fixed) madeWay.push(...P.makeWay(doc, node));
          written.push(node);
          near = node;
          if (rest) break;
        }
        if (!written.length) throw Error(tool + ': nothing fits');
        last = { chapterId: doc.chapterId, nodeId: written.at(-1).id };
        // Written on the page showing, it may have gone on to another: the window turns to it.
        if (a.page === undefined && a.pageId === undefined && !written.some((node) => node.page === doc.pageId)) doc.pageId = written[0].page;
        const ends = written.at(-1).page;
        return {
          blockIds: written.flatMap((node) => N.blocksOf(doc, node.id).map((block) => block.id)),
          nodes: written.map((node) => ({ ...P.nodeView(node), page: N.pageNumber(doc, node.page), pageId: node.page })),
          ...(madeWay.length ? { madeWay } : {}),
          ...(rest?.length ? { notWritten: { markdown: markdownOf(rest), chars: rest.reduce((sum, block) => sum + plain(block).length, 0),
            room: { page: N.pageNumber(doc, ends), pageId: ends, freeRoom: P.freeRoomOf(doc, ends) },
            do: 'This did not fit where it was written. Write it with canvas.write: with no x and y it goes where there is room, on the next page when this one is full; or give it a place in the free room, or a width that fits.' } } : {}),
        };
      });
      effect({ kind: 'block', id: result.blockIds[0] }, 'highlight');
      return result;
  }
  // What is written into a block, set as the block is: its alignment unless one is given, and in
  // an empty block of a template that is a title or a heading, plain text is that title.
  const asSet = (blocks, was, align) => blocks.map((block, index) => ({ ...block, align: align ?? was.align ?? block.align,
    ...(index === 0 && was.hint && block.kind === 'paragraph' && ['heading1', 'heading2'].includes(was.kind) ? { kind: was.kind } : {}) }));
  // What is written, laid out by a design template without the page being made of it: the
  // template is a reference. block names one of its blocks by its hint (how it starts; or its
  // number in template.list), and the piece goes where that block stands on a page of this shape,
  // set as it is (size, columns on the grid, alignment, a title where it is one); a figure is
  // fitted whole in a place for a figure. With no block: the first of the template's blocks of
  // that sort (for text, for a figure) that nothing stands in yet. Nothing empty is put on the page.
  function byTemplate(tool, doc, a, blocks) {
    if (['x', 'y', 'width', 'columns', 'fontSize'].some((key) => a[key] !== undefined)) throw Error(tool + ': template and block say where it goes and how it is set: leave out x, y, width, columns and fontSize');
    if (a.template === undefined) throw Error(tool + ': block is a block of a design template: give template too (template.list)');
    const template = templateNamed(a.template);
    const boxes = T.resolve(template, aspect());
    const pageId = P.pageOf(tool, doc, a);
    const here = N.nodesOn(doc, pageId);
    const free = (box) => !N.clashes(here, N.boxOf(box)).length;
    const kind = blocks.length === 1 ? N.typeFor(blocks[0].kind) : 'text';
    const figure = kind !== 'text';
    const want = String(a.block ?? '').trim().toLowerCase();
    const named = /^\d+$/.test(want) ? [boxes[Number(want) - 1]].filter(Boolean) : boxes.filter((box) => (want ? box.hint.toLowerCase().startsWith(want) : Boolean(box.figure) === figure));
    const box = named.find(free) ?? named[0];
    if (!box) throw Error(tool + ': the template ' + template.name + ' has no block ' + JSON.stringify(a.block ?? (figure ? 'for a figure' : 'for text')) + '. Its blocks: ' + boxes.map((item, index) => (index + 1) + ' ' + item.hint).join('; ') + '.');
    if (figure !== Boolean(box.figure)) throw Error(tool + ': ' + box.hint + ' is a place for ' + (box.figure ? 'a figure (a picture, a diagram, a table or a formula), and this is text' : 'text, and this is a ' + kind) + '. The template\'s blocks: ' + boxes.map((item, index) => (index + 1) + ' ' + item.hint + (item.figure ? ' (figure)' : '')).join('; ') + '.');
    const { template: _template, block: _block, ...rest } = a;
    if (figure) {
      // (Whole in the place: as wide as it, or as tall; from its top, in the middle of its width.)
      const t = type();
      let width = box.width;
      if (kind === 'image' && P.estimate(t, blocks, width, kind) > box.height + N.EPS) width = fitted(t, blocks, width, box.height);
      return { a: { ...rest, x: N.round(box.x + (box.width - width) / 2), y: box.y, width: N.round(width) }, blocks };
    }
    return { a: { ...rest, x: box.x, y: box.y, width: box.width, ...(box.columns ? { columns: box.columns, columnGap: box.columnGap } : {}), ...(box.fontSize ? { fontSize: box.fontSize } : {}) },
      blocks: blocks.map((block, index) => ({ ...block, align: a.align ? block.align : box.align ?? block.align, ...(index === 0 && box.kind && block.kind === 'paragraph' ? { kind: box.kind } : {}) })) };
  }
  // A figure in a template's place for one: whole in the place's box, as wide as the box or, when
  // that is taller than the box, as tall as it; from the box's top, where what stands beside it
  // starts, and in the middle of its width. The block
  // keeps its id; the text block that held the place becomes the figure's.
  function fillFigure(doc, { block, node }, blocks, tool) {
    const t = type(), kind = N.typeFor(blocks[0].kind);
    const box = { x: node.x, y: node.y, width: node.width, height: node.minHeight ?? node.height };
    let width = box.width, height = P.estimate(t, blocks, width, kind);
    if (kind === 'image' && height > box.height + N.EPS) { width = fitted(t, blocks, width, box.height); height = P.estimate(t, blocks, width, kind); }
    height = Math.max(N.LEAST_HEIGHT, height);
    const at = doc.blocks.indexOf(block);
    doc.blocks.splice(at, 1, { ...blocks[0], id: block.id, node: node.id });
    for (const key of ['minHeight', 'fontSize', 'columns', 'columnGap']) delete node[key];
    Object.assign(node, { type: kind, width: N.round(width), height: N.round(height), x: N.round(box.x + (box.width - width) / 2), y: box.y });
    // (A table or a formula taller than its place: what is under it makes way.)
    const madeWay = height > box.height + N.EPS ? P.makeWay(doc, node) : [];
    last = { chapterId: doc.chapterId, nodeId: node.id };
    const left = emptyOnPage(doc, node.page);
    return { blockIds: [block.id], nodes: [{ ...P.nodeView(node), page: N.pageNumber(doc, node.page), pageId: node.page }], filled: block.hint,
      ...(left.length ? { stillEmpty: left.map(({ block: other }) => ({ hint: other.hint, blockId: other.id, ...(other.slot === 'figure' ? { figure: true } : {}) })) } : {}),
      ...(madeWay.length ? { madeWay } : {}) };
  }
  // What is written on a page of a template goes into its next empty block, set as that block is
  // (its alignment unless one is given); what does not fit in the room it has comes back as
  // notWritten, for the next empty block.
  function fillEmpty(doc, empty, blocks, a) {
    const { block, node } = empty[0];
    const t = N.sizedType(type(), node.fontSize);
    // (It may grow, as a block said anew does: what is under it makes way, down to the page's foot.)
    const room = Math.max(node.minHeight ?? node.height, P.roomAt(doc, node.page, node, new Set([node.id]), { push: true }));
    const cut = P.fit(t, asSet(blocks, block, a.align), node.width, room, randomUUID, node.columns ?? 1);
    if (!cut.taken.length) throw Error('canvas.write: the next empty block of the template, ' + block.hint + ', has room for less than a line of this: write less, or put it elsewhere');
    const done = replaceBlock(doc, block.id, cut.taken);
    last = { chapterId: doc.chapterId, nodeId: node.id };
    const left = emptyOnPage(doc, node.page);
    return { ...done, filled: block.hint,
      ...(left.length ? { stillEmpty: left.map(({ block: other }) => ({ hint: other.hint, blockId: other.id, ...(other.slot === 'figure' ? { figure: true } : {}) })) } : {}),
      ...(cut.rest.length ? { notWritten: { markdown: markdownOf(cut.rest), chars: cut.rest.reduce((sum, item) => sum + plain(item).length, 0),
        room: { page: N.pageNumber(doc, node.page), pageId: node.page, freeRoom: P.freeRoomOf(doc, node.page) },
        do: 'This did not fit in ' + block.hint + '. ' + (left.length ? 'Write it with canvas.write again: it goes into the next empty block, ' + left[0].hint + '; or shorten it.' : 'Shorten it, or write it on a new page (page.new).') } } : {}) };
  }
  // What of the text written over a block fits: its text block may grow down to the page's foot
  // (what is under it makes way), and what would run past it is cut (P.fit). Returns { taken, rest }.
  function fitReplace(doc, blockId, blocks, tool) {
    const old = findBlock(doc, blockId);
    const node = N.nodeOfBlock(doc, blockId);
    const whole = { taken: blocks, rest: [] };
    if (node.type !== 'text' || !blocks.every((block) => TEXT_KINDS.has(block.kind))) return whole;
    const before = N.blocksOf(doc, node.id), others = before.filter((block) => block !== old);
    const room = P.roomAt(doc, node.page, node, new Set([node.id]), { push: true });
    if (P.heightAfter(type(), node, before, [...others, ...blocks]) <= Math.max(node.height, room) + N.EPS) return whole;
    // (As tall as its text is estimated may be: the room, less what its measured height is over the
    // estimate of what it holds now; a box with room in it fills that first. heightAfter has the rule.)
    const t = N.sizedType(type(), node.fontSize), columns = node.columns ?? 1;
    const boxed = Number.isFinite(node.minHeight) && node.height <= node.minHeight + N.EPS;
    const most = boxed ? room : room - node.height + P.estimate(t, before, node.width, 'text', columns);
    const cut = P.fit(t, blocks, node.width, most, randomUUID, columns, others);
    if (!cut.taken.length) throw Error(tool + ': block ' + node.id + ' has room for less than a line of this under its top, to the foot of the page (' + P.SHORT + '). Say it shorter, make the block wider or move it up (canvas.place), or write it as a block of its own.');
    return cut;
  }
  // Write over a block where it stands: in the same node, keeping its id.
  function replaceBlock(doc, blockId, blocks, { tool = 'canvas.write', fit = false } = {}) {
    const old = findBlock(doc, blockId);
    const node = N.nodeOfBlock(doc, blockId);
    const before = N.blocksOf(doc, node.id);
    if (node.type === 'text' ? !blocks.every((block) => TEXT_KINDS.has(block.kind)) : blocks.length !== 1)
      throw Error(tool + ': block ' + blockId + ' is in a ' + node.type + ' block, which holds ' + (node.type === 'text' ? 'text, tables and formulas: write an image as a block of its own (canvas.write without replace)' : 'one ' + node.type + ': replace it with one'));
    blocks[0].id = old.id;
    const at = doc.blocks.indexOf(old);
    doc.blocks.splice(at, 1, ...blocks.map((block) => ({ ...block, node: node.id })));
    if (node.type !== 'text') node.type = N.typeFor(blocks[0].kind);
    // (A picture that is fitted: said anew in another shape, it is as tall as that shape makes it at
    // its width, and narrower when that is taller than the room under its top.)
    if (fit && node.type === 'image') {
      const room = P.roomAt(doc, node.page, node, new Set([node.id]), { push: true });
      let height = P.estimate(type(), blocks, node.width, 'image');
      if (height > room + N.EPS) { node.width = fitted(type(), blocks, node.width, room); height = P.estimate(type(), blocks, node.width, 'image'); }
      if (height > room + N.EPS) throw tooTall(tool, room);
      const grew = height > node.height + N.EPS;
      node.height = Math.max(N.LEAST_HEIGHT, height);
      delete node.minHeight;
      const madeWay = grew ? P.makeWay(doc, node) : [];
      return { blockIds: blocks.map((block) => block.id), nodes: [{ ...P.nodeView(node), page: N.pageNumber(doc, node.page), pageId: node.page }], ...(madeWay.length ? { madeWay } : {}) };
    }
    const madeWay = resize(doc, node, before, tool);
    return { blockIds: blocks.map((block) => block.id), nodes: [{ ...P.nodeView(node), page: N.pageNumber(doc, node.page), pageId: node.page }], ...(madeWay.length ? { madeWay } : {}) };
  }
  // A node's height after its blocks changed. It grows down to the page's foot, and what is
  // under it makes way; past the foot it does not grow (refused). Returns the blocks that moved.
  const resize = (doc, node, before, tool) => {
    const height = P.heightAfter(type(), node, before, N.blocksOf(doc, node.id));
    const grew = height > node.height + N.EPS;
    if (grew) {
      const room = P.roomAt(doc, node.page, node, new Set([node.id]), { push: true });
      if (height > room + N.EPS) throw Error(tool + ': block ' + node.id + ' would grow to ' + height + ' tall, and there is room for ' + room + ' under its top, to the foot of the page (' + P.SHORT + '). Say it shorter, make the block wider or move it up (canvas.place), or write the rest as a block of its own.');
    }
    node.height = height;
    return grew ? P.makeWay(doc, node) : [];
  };
  add('canvas.erase', { blockIds: { type: 'array' }, nodeIds: { type: 'array' } }, [], async (a) => {
    if (a.sections !== undefined) throw Error('canvas.erase: sections are not taken: headings make no structure. Give blockIds, or nodeIds for whole blocks of the page.');
    const ids = a.blockIds ?? [], nodeIds = a.nodeIds ?? [];
    if (!Array.isArray(ids) || !Array.isArray(nodeIds) || !(ids.length + nodeIds.length) || ids.length > LIMITS.blocks || nodeIds.length > LIMITS.blocks || ![...ids, ...nodeIds].every((id) => typeof id === 'string')) throw Error('canvas.erase: give blockIds or nodeIds (block ids from read)');
    return change((doc) => {
      const removed = new Set(), gone = new Set();
      for (const id of nodeIds) {
        const node = doc.nodes.find((item) => item.id === id);
        if (!node) throw Error('Unknown block ' + id + ' on the pages of the chapter showing');
        if (node.type === 'widget') throw Error('canvas.erase: ' + id + ' is a widget: close it with widget.close or panel.close');
        for (const block of N.blocksOf(doc, id)) removed.add(block.id);
        gone.add(id);
      }
      const touched = new Map();
      for (const id of ids) {
        const node = N.nodeOfBlock(doc, findBlock(doc, id).id);
        if (!touched.has(node.id)) touched.set(node.id, N.blocksOf(doc, node.id));
        removed.add(id);
      }
      doc.blocks = doc.blocks.filter((block) => !removed.has(block.id));
      // A block of the page whose last block went goes with it.
      for (const [id, before] of touched) {
        const node = doc.nodes.find((item) => item.id === id);
        if (!N.blocksOf(doc, id).length) gone.add(id);
        else if (!gone.has(id)) resize(doc, node, before, 'canvas.erase');   // (it only gets shorter)
      }
      doc.nodes = doc.nodes.filter((node) => !gone.has(node.id));
      return { removed: [...removed], ...(gone.size ? { removedNodes: [...gone] } : {}) };
    });
  }, 'Remove text from the page, any number of blocks in one call: blockIds (paragraphs, headings, list items, images, tables, formulas, by id) or nodeIds (whole blocks of the page, with everything they hold). A block of the page whose last text goes goes with it; one that keeps some is as tall as what is left. Not the way to change what a block says: canvas.revise changes text where it stands.');
  // Text that is already on the page is changed where it stands. canvas.write puts blocks in;
  // this changes what a block says and leaves the block, its id and its place as they are: a
  // wording, a sentence worked into a paragraph, a paragraph said anew, with no erase and no
  // second copy. (Asked to work set theory into an essay, a session appended a section at its
  // end, having no way to change a paragraph but to write the whole of it again: 2026-12-08.)
  // An edit is made on the block's Markdown as page.read gives it, and the block is read back
  // from the result, so the text around the place keeps its marks.
  const REVISABLE = new Set(['paragraph', 'heading1', 'heading2', 'listItem']);
  add('canvas.revise', { edits: { type: 'array', maxItems: 60 } }, ['edits'], async (a) => {
    if (!Array.isArray(a.edits) || !a.edits.length || a.edits.length > 60) throw Error('Give one to sixty edits');
    return change((doc) => {
      const revised = [];
      const touched = new Map();
      for (const one of a.edits) {
        if (!one || typeof one.blockId !== 'string' || typeof one.with !== 'string') throw Error('Each edit is { blockId, find, with }: find is left out to say the whole block anew');
        const block = findBlock(doc, one.blockId);
        if (!REVISABLE.has(block.kind)) throw Error('Block ' + one.blockId + ' is a ' + block.kind + ', not text to revise: replace it whole with canvas.write (replace).');
        const node = N.nodeOfBlock(doc, block.id);
        if (!touched.has(node.id)) touched.set(node.id, structuredClone(N.blocksOf(doc, node.id)));
        const now = runsMarkdown(block.runs);
        let next = one.with;
        if (one.find !== undefined && one.find !== '') {
          if (typeof one.find !== 'string') throw Error('find is the text to change, as the block has it');
          const count = now.split(one.find).length - 1;
          if (count !== 1) throw Error((count ? 'The text to find occurs ' + count + ' times in block ' + one.blockId + ': give more of the text around the place.' : 'The text to find is not in block ' + one.blockId + ' as it stands.') + ' The block says, whole: ' + now);
          // Text with characters that read as Markdown and are not (a lone * or _) would come back changed.
          if (runsMarkdown(inlineRuns(now)) !== now) throw Error('Block ' + one.blockId + ' has characters that would be read as formatting. Say the whole block anew instead: the same edit with find left out and with holding all of it. The block says, whole: ' + now);
          next = now.replace(one.find, () => one.with);
        }
        if (/\n\s*\n/.test(next)) throw Error('An edit stays inside its block, so it has no blank line. A new paragraph, heading or displayed formula is a new block: canvas.write.');
        if (!next.trim()) throw Error('That would leave block ' + one.blockId + ' empty: a block is removed with canvas.erase.');
        if (next.length > LIMITS.markdown) throw Error('That is too long for one block');
        block.runs = inlineRuns(next.replace(/\s*\n\s*/g, ' '));
        revised.push({ blockId: block.id, kind: block.kind, text: next.length > 400 ? next.slice(0, 400) + '…' : next });
      }
      const madeWay = [];
      for (const [id, before] of touched) madeWay.push(...resize(doc, doc.nodes.find((node) => node.id === id), before, 'canvas.revise'));
      return { revised, ...(madeWay.length ? { madeWay } : {}) };
    });
  }, 'Change text that is already on the page, where it stands: a wording, a sentence worked into a paragraph, a paragraph or heading said anew. edits: a list of { blockId, find, with }, all made together. find is the text to change exactly as the block has it (its Markdown as read gives it), and must occur once in that block; with is what stands there instead, with the same inline Markdown as canvas.write (**bold**, _italic_, `code`, $maths$, links, colours). To put a sentence in, find the words before the place and give them back with the sentence after them. Leave find out to say the whole block anew. The block keeps its id, its kind and its place. A block grows downwards, and what is under it makes way (madeWay); an edit that would make it run past the foot of the page is refused, with the room there is. An edit stays inside its block: a new paragraph, heading or displayed formula is a new block, written with canvas.write. Works on paragraphs, headings and list items.');

  // ---------- panels ----------
  add(
    'panel.open',
    { sourceId: str, url: str, title: str, fields: { type: 'array' }, entryKinds: { type: 'array' }, where: { type: 'array' }, order: { type: 'array' },
      presentation: { type: 'string', enum: ['list', 'count'] }, place: { type: 'object' }, x: num, y: num, width: num, page: int, pageId: str, pinned: bool },
    [],
    async (a, principal) => {
      if (Boolean(a.sourceId) === Boolean(a.url)) throw Error('Give either a sourceId or a url');
      // (place { x, y, width }, as widget.create takes it, or x, y and width themselves.)
      if (a.place && typeof a.place === 'object') { for (const key of ['x', 'y', 'width']) if (a.place[key] !== undefined && a[key] === undefined) a[key] = a.place[key]; delete a.place; }
      if (a.title !== undefined && (typeof a.title !== 'string' || a.title.length > LIMITS.title)) throw Error('Title is too long');
      P.checkPlace('panel.open', a);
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
        // A helper's panel is marked as its run's, so that run can close it again (panel.close).
        const panel = { id, kind, config, placement: { kind: 'page' }, ...(principal?.kind === 'worker' && principal.runId ? { openedBy: { runId: principal.runId } } : {}) };
        doc.panels.push(panel);
        if (a.pinned) { panel.placement = P.pinnedPlacement('panel.open', {}, a); const madeWay = P.makeWayForPinned(doc); return { panelId: id, pinned: true, ...(madeWay.length ? { madeWay } : {}) }; }
        const node = P.placeWidget('panel.open', doc, panel, { x: a.x, y: a.y, width: a.width }, { pageId: P.pageOf('panel.open', doc, a) });
        if (node.page !== doc.pageId && a.page === undefined && a.pageId === undefined) doc.pageId = node.page;
        return { panelId: id, page: N.pageNumber(doc, node.page), pageId: node.page, ...P.rectOf(node), ...(node.madeWay?.length ? { madeWay: node.madeWay } : {}) };
      });
      effect({ kind: 'panel', id: result.panelId }, 'show');
      return result;
    },
    'Pull something up on the canvas: a live panel for a registered source (sourceId from sources.list, with optional fields, entryKinds, where, order, presentation list or count) or a browser panel (url). It is a block of the page: at x, y (width defaults to ' + P.DEFAULT_WIDTH.widget + '; ' + P.UNITS + '), where the blocks in its way make way (madeWay says which moved, and where to), or, with no x and y, where there is room on the page showing (or page, pageId), the next page when that one is full. pinned true floats it over every page instead (x, y, width optional); the blocks under it on every page make way. Returns the panelId and where it stands.',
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
      P.removePanel(doc, a.panelId);
      return { closed: a.panelId };
    });
  }, 'Close a panel by id. A helper can close the panels its own assignment opened with panel.open (close them when you are done with them); a widget is closed with widget.close.');

  // What a writer needs to size what it writes, given with the page in view (page.context) so that it
  // has it before its first call: the units boxes are in, the canvas's shape, and the type (the line
  // height, the letters a line holds at a width, and the width running text gets: readingWidth).
  const layoutFacts = () => {
    const t = type();
    const seen = geometry()?.viewport;
    const reading = N.readingWidth(t);
    return {
      units: P.UNITS,
      ...(seen?.width && seen?.height ? { viewport: { width: seen.width, height: seen.height, aspect: N.round(seen.width / seen.height) } } : {}),
      type: { fontSize: t.size, lineHeight: t.lineHeight, lettersPerWidth: t.lettersPerWidth, readingWidth: reading, lettersAtReadingWidth: Math.floor(reading * t.lettersPerWidth),
        note: 'A line of a text block w wide holds about w × lettersPerWidth letters (at fontSize; a block of its own size s holds × fontSize / s). Running text reads well at 45 to 75 letters a line: readingWidth, the default width. Wider text: give it columns, or a narrower width.' },
    };
  };
  // ---------- pages ----------
  add('page.read', { number: int, pageId: str, numbers: { type: 'array', maxItems: 20 }, blocks: { type: 'array', maxItems: 60 } }, [], async (a) => {
    if (a.sections !== undefined) throw Error('page.read: sections are not taken: headings make no structure. Read pages (numbers or pageId) or blocks.');
    const doc = readOpen();
    const pageFor = (number) => {
      const found = doc.pages[number - 1];
      if (found) return found.id;
      if (number === doc.pages.length + 1 && doc.pageId && !doc.pages.some((page) => page.id === doc.pageId)) return doc.pageId;
      throw Error('Unknown page ' + number + '. The chapter showing has ' + doc.pages.length + (doc.pages.length === 1 ? ' page' : ' pages') + '; use page.list.');
    };
    if (a.numbers === undefined && a.blocks === undefined) {
      if (a.pageId !== undefined) { const { chapter, page } = anyPage(doc, a.pageId); return chapter.showing ? page : { chapter: chapter.number, chapterTitle: chapter.title, ...page }; }
      const pageId = a.number !== undefined ? pageFor(a.number) : doc.pageId ?? doc.pages[0]?.id;
      return pageId ? readPage(doc, pageId) : { number: 1, current: true, title: '', units: P.UNITS, nodes: [], freeRoom: P.freeRoomOf(doc, ''), type: P.typeGuide(type()) };
    }
    // Single blocks of any chapter, whole, with the page they are on.
    const all = chapters(doc);
    const blocks = (a.blocks ?? []).map((id) => {
      for (const chapter of all) {
        const found = chapter.blocks.find((block) => block.id === id);
        if (!found) continue;
        const node = chapter.nodes.find((item) => item.id === found.node);
        return { ...describeBlock(found), ...(all.length > 1 ? { chapter: chapter.number } : {}), nodeId: node?.id, page: N.pageNumber(chapter, node?.page) };
      }
      throw Error('Unknown block ' + id + '.');
    });
    return { ...(a.numbers?.length ? { pages: a.numbers.map((number) => readPage(doc, pageFor(number))) } : {}), ...(a.blocks?.length ? { blocks } : {}) };
  }, 'Read a page in full, as you need it to write on it: its number, id and title; units: how places are given (' + P.UNITS + '); every block on it in reading order (top to bottom, then left to right) with its id, type, box (x, y, width, height), rotate and mirror when turned, and what it holds: a text block its blocks (each with id, kind, whole text, and markdown when it has formatting, as canvas.write takes it: **bold**, _italic_, <u>underline</u>, `code`, [links](…), [text]{color=name}, [text]{size=large font=sans}; a table its pipe table; a nested list item its level), a widget its panel. freeRoom: the empty boxes of the page, largest first, where a new block fits. type: the line height and how many letters a line holds at a width, to size text before you write it. Give number (in the chapter showing) or pageId (any chapter); without, the page showing. numbers: several pages of the chapter showing at once. blocks: single blocks of any chapter by id, whole, with the page they are on.');
  // What a session of a call is given with its turn (codex-backend.cjs): the page in view in
  // full, so that it can act on it without reading first, and the pages of the chapter by title.
  // all: every page of the book (of one chapter, with chapter), by chapter, number and title.
  // (sections: what an older caller asks for, the outline's length; pages have none to cut.)
  add('page.context', { room: int, sections: int, all: bool, chapter: int }, [], async (a) => {
    const doc = readOpen();
    const store = canvas.open?.();
    const times = store?.blockTimes?.(doc.chapterId) ?? {};
    const latest = (chapter, nodeIds, stamps) => { let at; for (const block of chapter.blocks) if (nodeIds.has(block.node) && stamps[block.id]?.lastEditedAt > (at ?? '')) at = stamps[block.id].lastEditedAt; return at; };
    const listPages = (chapter, stamps) => chapter.pages.map((page, index) => {
      const nodes = chapter.nodes.filter((node) => node.page === page.id);
      const edited = latest(chapter, new Set(nodes.map((node) => node.id)), stamps);
      return { number: index + 1, id: page.id, title: P.titleOf(chapter, page.id), blocks: nodes.length, ...(edited ? { lastEditedAt: edited } : {}), ...(chapter.showing && page.id === doc.pageId ? { current: true } : {}) };
    });
    const showing = doc.chapters?.find((chapter) => chapter.current)?.number;
    if (a.all) {
      const outline = [];
      for (const chapter of chapters(doc)) {
        if (a.chapter !== undefined && chapter.number !== a.chapter) continue;
        const stamps = chapter.showing ? times : store?.blockTimes?.(chapter.chapterId) ?? {};
        for (const page of listPages(chapter, stamps)) outline.push({ chapter: chapter.number, chapterTitle: chapter.title, page: page.number, pageId: page.id, title: page.title, blocks: page.blocks, ...(page.lastEditedAt ? { lastEditedAt: page.lastEditedAt } : {}), ...(page.current ? { open: true } : {}) });
      }
      return { revision: doc.revision, chapter: showing, chapters: doc.chapters?.length, outline };
    }
    const room = Number.isInteger(a.room) ? Math.max(0, a.room) : 12000;
    let used = 0, cut = false;
    const open = doc.pageId ? N.readingOrder(N.nodesOn(doc, doc.pageId)).map((node) => {
      // (Its box and setting: alignment, and the least it is tall when it was drawn or templated.)
      const first = N.blocksOf(doc, node.id)[0];
      const view = { ...P.nodeView(node), ...(node.type === 'text' && first?.align && first.align !== 'left' ? { align: first.align } : {}), ...(Number.isFinite(node.minHeight) ? { minHeight: N.round(node.minHeight) } : {}) };
      if (node.type === 'widget') { const panel = doc.panels.find((item) => item.id === node.id); return { ...view, ...(panel ? { panel: panelOf(panel) } : {}) }; }
      return { ...view, blocks: N.blocksOf(doc, node.id).map((block) => {
        const whole = describeBlock(block);
        const text = whole.markdown ?? whole.text;
        const fits = used + text.length <= room;
        used += fits ? text.length : 120;
        if (!fits) cut = true;
        return { id: block.id, kind: block.kind, ...(whole.level ? { level: whole.level } : {}), ...(whole.empty ? { empty: true, hint: whole.hint } : {}), text: fits ? text : text.slice(0, 120) + '…', ...(times[block.id]?.lastEditedAt ? { lastEditedAt: times[block.id].lastEditedAt } : {}) };
      }) };
    }) : [];
    const self = { ...chapters(doc).find((chapter) => chapter.showing), showing: true };
    return { revision: doc.revision, chapter: showing, chapters: doc.chapters?.length, page: doc.pageId ? N.pageNumber(doc, doc.pageId) || doc.pages.length + 1 : 1, pageId: doc.pageId,
      pages: listPages(self, times), open, ...(cut ? { openCut: true } : {}), freeRoom: P.freeRoomOf(doc, doc.pageId ?? ''),
      // (Widgets floating over every page: no block may stand under them.)
      ...(P.obstaclesOf(doc).length ? { pinned: doc.panels.filter((panel) => panel.placement?.kind === 'workspace' && panel.kind !== 'voice').map((panel) => ({ ...panelOf(panel), x: panel.placement.x, y: panel.placement.y, width: panel.placement.width, height: panel.placement.height })) } : {}),
      // (Blocks of a template not filled yet: the next canvas.write without a place fills the first.)
      ...(doc.pageId && emptyOnPage(doc, doc.pageId).length ? { toFill: emptyOnPage(doc, doc.pageId).map(({ block }) => ({ hint: block.hint, blockId: block.id, ...(block.slot === 'figure' ? { figure: true } : {}) })) } : {}),
      template: defaultTemplate(), ...layoutFacts() };
  }, 'The page in view in full and the pages of the chapter showing. open: every block of the page in reading order with its box and what it holds (each text block\'s blocks with id, kind and whole text, as Markdown where it has formatting); freeRoom: where there is room on it; units, viewport (the size the page is drawn at in the window, in pixels; its shape is the same in every window) and type (line height, letters a line holds at a width, readingWidth: the width running text gets) to size what you write; pages: the chapter\'s pages (number, id, title: the first heading or line, how many blocks, lastEditedAt). room: the most characters of text of the open page (beyond it blocks are cut and openCut is true; page.read has them whole). all true: instead, every page of the book by chapter (outline), with chapter to keep one.');
  add('page.list', {}, [], async () => {
    const doc = readOpen();
    const pages = doc.pages.map((page, index) => {
      const nodes = N.nodesOn(doc, page.id);
      return { number: index + 1, id: page.id, current: page.id === doc.pageId, title: P.titleOf(doc, page.id), blocks: nodes.length, panels: nodes.filter((node) => node.type === 'widget').length };
    });
    // (The new page the window shows, with nothing on it yet.)
    if (doc.pageId && !doc.pages.some((page) => page.id === doc.pageId)) pages.push({ number: pages.length + 1, id: doc.pageId, current: true, title: '', blocks: 0, panels: 0, new: true });
    return pages;
  }, 'List the pages of the chapter showing (chapter.list has the others): number (its place in the chapter, as the footer shows it), id (stable: a page keeps it when pages are moved), whether it is the one showing, title (its first heading or line), and how many blocks and panels it holds. A page with nothing on it is not kept.');
  registerCanvasSearch({ add, canvas, readOpen, chapters, plain });
  // A page to show: by number in the chapter showing, or by id in any chapter (that chapter opens).
  const showPage = async (pageId) => {
    const where = canvas.locate?.(pageId);
    if (where?.chapterId && where.chapterId !== canvas.read().chapterId) canvas.openChapter({ chapterId: where.chapterId });
    // (Asked for even when it is showing: what was asked before, an agent's effect still on its
    // way to show another page, does not turn the window away from it then.)
    canvas.showPage({ pageId });
    const now = canvas.read();
    return { number: N.pageNumber(now, pageId) || now.pages.length + 1, pageId, chapter: now.chapters?.find((chapter) => chapter.current)?.number, revision: now.revision };
  };
  const pageByNumber = (doc, number) => {
    const found = doc.pages[number - 1];
    if (!found) throw Error('Unknown page ' + number + '. The chapter showing has ' + doc.pages.length + (doc.pages.length === 1 ? ' page' : ' pages') + '; use page.list.');
    return found.id;
  };
  add('page.show', { number: int, pageId: str }, [], async (a) => {
    if ((a.number === undefined) === (a.pageId === undefined)) throw Error('page.show: give number (in the chapter showing) or pageId');
    const pageId = a.pageId ?? pageByNumber(readOpen(), a.number);
    if (a.pageId !== undefined && !canvas.locate?.(a.pageId)) throw Error('Unknown page ' + a.pageId + '. page.list gives the pages of the chapter showing.');
    return showPage(pageId);
  }, 'Show a page: number (its place in the chapter showing, as page.list and the footer number them) or pageId (any chapter; that chapter opens).');
  // ---------- design templates (templates.mjs) ----------
  add('template.list', {}, [], () => allTemplates().map((item) => ({ name: item.name, ...(item.name === defaultTemplate() ? { default: true } : {}), ...(item.builtIn ? { builtIn: true } : {}), ...(item.note ? { note: item.note } : {}),
    blocks: T.resolve(item, aspect()).map((block) => ({ hint: block.hint, x: block.x, y: block.y, width: block.width, height: block.height, ...(block.fontSize ? { fontSize: block.fontSize } : {}), ...(block.columns ? { columns: block.columns, columnGap: block.columnGap } : {}), ...(block.align ? { align: block.align } : {}), ...(block.kind ? { kind: block.kind } : {}), ...(block.figure ? { figure: true } : {}) })) })),
  'The design templates, a reference for laying out a page (canvas.write { template, block } puts a piece where a block of one stands; a page starts empty unless the book has a default template): the app\'s own (builtIn) and those the user saved. The app\'s own are laid out on a column grid that fills the page whatever its shape (four columns of a comfortable line each, up to six on an ultrawide page; every block spans whole columns, and text set in columns stands on the same grid); one the user saved stands at the same shares of the page as on the page it was saved from. blocks: where its text blocks stand on the page (x, y, width, height) and how each is set (fontSize, columns, align, kind), with a hint of what goes in it; figure true: a place for a figure, which a picture, a diagram, a table or a formula written without x and y takes, fitted whole in it. page.new { template } makes a page of one.');
  add('template.save', { name: str }, ['name'], (a) => {
    if (!templates) throw Error('template.save: this workspace keeps no templates');
    const name = String(a.name ?? '').trim().slice(0, 80);
    if (!name) throw Error('template.save: give the template a name');
    if (T.BUILT_IN.some((item) => item.name.toLowerCase() === name.toLowerCase())) throw Error('template.save: ' + name + ' is one of the app\'s own templates: give another name');
    const doc = readOpen();
    if (!doc.pageId) throw Error('template.save: the page showing has nothing on it');
    const template = { id: 't-' + randomUUID().slice(0, 12), name, ...T.templateOfPage(doc, doc.pageId), saved: new Date().toISOString() };
    const list = saved().filter((item) => item.name.toLowerCase() !== name.toLowerCase());
    keepTemplates({ templates: [...list, template] });
    return { name, blocks: template.blocks.length, replaced: list.length < saved().length };
  }, 'Save the page showing as a design template, by name (a template of that name is replaced): where its text blocks stand and how each is set, nothing of what they say, as shares of the page. The user\'s own, or a client\'s the user has given it to.');
  add('template.default', { name: str }, ['name'], (a) => {
    if (!templates) throw Error('template.default: this workspace keeps no templates');
    const name = String(a.name ?? '').trim().toLowerCase() === BLANK.toLowerCase() ? BLANK : templateNamed(a.name).name;
    keepTemplates({ default: name });
    return { default: name };
  }, 'Set the book\'s default template: what a new page, and the first page of a chapter, is made of (Blank: an empty page). The user\'s own, or a client\'s the user has given it to.');
  add('template.delete', { name: str }, ['name'], (a) => {
    const found = templateNamed(a.name);
    if (found.builtIn) throw Error('template.delete: ' + found.name + ' is one of the app\'s own templates');
    keepTemplates({ templates: saved().filter((item) => item.id !== found.id), ...(defaultTemplate() === found.name ? { default: BLANK } : {}) });
    return { deleted: found.name };
  }, 'Delete a design template the user saved. The user\'s own, or a client\'s the user has given it to.');
  add('page.new', { template: str, init: bool }, [], async (a) => {
    const doc = readOpen();
    // (First init, as the window asks for it: only while the chapter still has nothing on it, for
    // a write may have laid out its first page already.)
    if (a.init && doc.nodes.length) return { pageId: doc.pageId, number: N.pageNumber(doc, doc.pageId), already: true };
    const pageId = N.newPageId();
    // (Without one, the book's default template; Blank: an empty page.)
    const name = a.template ?? defaultTemplate();
    if (String(name).toLowerCase() !== BLANK.toLowerCase()) {
      // A page of a template: its text blocks, empty, each with its hint; kept at once.
      const template = templateNamed(name);
      const made = await change((next) => {
        const { nodes, blocks } = layTemplate(next, template, pageId, next.pageId);
        next.pageId = pageId;
        return { pageId, number: N.pageNumber(next, pageId), template: template.name,
          blocks: nodes.map((node) => { const block = blocks.find((item) => item.node === node.id); return { blockId: block.id, nodeId: node.id, hint: block.hint, ...(block.slot === 'figure' ? { figure: true } : {}), ...P.nodeView(node) }; }) };
      });
      canvas.showPage({ pageId });
      return made;
    }
    canvas.showPage({ pageId });
    const showing = N.pageNumber(doc, doc.pageId);
    return { pageId, number: (showing || doc.pages.length) + 1, revision: canvas.read().revision };
  }, 'Turn to a new page after the one showing, made from template (a name from template.list; Blank: empty), or without it from the book\'s default template (template.list says which). An empty page is kept once something is put on it: write on it with canvas.write (it is the page showing) or with its pageId. With template (a name from template.list) it has that template\'s text blocks, empty, each with a hint of what goes in it (blocks: blockId, hint, box): fill each with canvas.write { replace: its blockId }, which keeps its place, size, font size, columns and alignment; write to fit its box.');
  add(
    'canvas.move',
    { nodeIds: { type: 'array' }, blockIds: { type: 'array' }, panelId: str, page: int, pageId: str, chapter: int, chapterId: str, show: bool, baseRevision: int },
    [],
    async (a) => {
      for (const key of ['after', 'before', 'toPage']) if (a[key] !== undefined) throw Error('canvas.move: ' + key + ' is not taken. Blocks move to a page (page or pageId), each where there is room there; canvas.place puts one at a place on its page.');
      const doc = readOpen();
      const all = chapters(doc);
      const target = a.chapterId !== undefined ? all.find((chapter) => chapter.chapterId === a.chapterId) : a.chapter !== undefined ? all.find((chapter) => chapter.number === a.chapter) : all.find((chapter) => chapter.showing);
      if (!target) throw Error('canvas.move: unknown chapter ' + (a.chapterId ?? a.chapter) + '. Use chapter.list.');
      let pageId = null;
      if (a.pageId !== undefined) {
        if (!target.pages.some((page) => page.id === a.pageId)) throw Error('canvas.move: page ' + a.pageId + ' is not in chapter ' + target.number + '. page.list gives the pages of the chapter showing.');
        pageId = a.pageId;
      } else if (a.page !== undefined) {
        if (a.page === target.pages.length + 1) pageId = null;   // a new page at the chapter's end
        else if (!target.pages[a.page - 1]) throw Error('canvas.move: chapter ' + target.number + ' has ' + target.pages.length + ' pages; give page 1 to ' + (target.pages.length + 1) + ' (the last: a new page at its end).');
        else pageId = target.pages[a.page - 1].id;
      } else if (target.showing) pageId = doc.pageId && doc.pages.some((page) => page.id === doc.pageId) ? doc.pageId : null;
      // A pinned panel goes onto a page of the chapter showing.
      const pinned = a.panelId && doc.panels.find((panel) => panel.id === a.panelId && panel.placement?.kind === 'workspace');
      if (a.panelId === 'panel.voice') throw Error('canvas.move: the voice card is not on a page');
      if (pinned) {
        if (!target.showing) throw Error('canvas.move: a pinned panel goes onto a page of the chapter showing');
        return change((next) => {
          const panel = next.panels.find((item) => item.id === a.panelId);
          const node = P.placeWidget('canvas.move', next, panel, {}, { pageId: pageId ?? P.pageOf('canvas.move', next, {}) });
          if (a.show) next.pageId = node.page;
          return { moved: [panel.id], chapter: target.number, page: N.pageNumber(next, node.page), pageId: node.page };
        });
      }
      // Blocks of the page are moved whole: a block id names the block of the page it is in.
      const ids = [...(a.nodeIds ?? []), ...(a.panelId ? [a.panelId] : [])];
      for (const blockId of a.blockIds ?? []) {
        const owner = all.find((chapter) => chapter.blocks.some((block) => block.id === blockId));
        if (!owner) throw Error('Unknown block ' + blockId + '. read or canvas.search give block ids.');
        const nodeId = owner.blocks.find((block) => block.id === blockId).node;
        if (!ids.includes(nodeId)) ids.push(nodeId);
      }
      if (!ids.length || ids.length > LIMITS.blocks || !ids.every((id) => typeof id === 'string')) throw Error('canvas.move: give nodeIds (blocks of the page), blockIds (the blocks of the page that hold them move) or a panelId');
      const moved = canvas.moveNodes({ nodeIds: ids, chapterId: target.chapterId, pageId, show: a.show === true, ...(a.baseRevision !== undefined ? { baseRevision: a.baseRevision } : {}) });
      const now = canvas.whole?.().chapters.find((chapter) => chapter.id === moved.chapterId);
      const numberOf = (id) => (now ? now.pages.findIndex((page) => page.id === id) + 1 : N.pageNumber(canvas.read(), id));
      if (a.show) effect({ kind: 'block', id: ids[0] }, 'highlight');
      return { moved: moved.nodeIds, chapter: moved.chapter, pages: moved.pageIds.map((id) => ({ number: numberOf(id), pageId: id })), revision: moved.revision };
    },
    'Move blocks of the page, whole, with everything they hold: nodeIds (or blockIds: the blocks of the page that hold them; or panelId, a widget). Where to: a page of the chapter showing (page: its number, or pageId), or of another chapter (chapter: its number, or chapterId, with page or pageId there); page one past the last makes a new page at the end, and with no page they go onto the page showing (in another chapter: a new page at its end). Each keeps its size and goes where there is room on that page, on to a new page after it when there is none. A pinned panel moved goes onto the page. show true turns to them. canvas.place puts a block at a place on its page.',
  );
  add('canvas.goto', { page: int, pageId: str, blockId: str, nodeId: str, panelId: str, chapterId: str }, [], async (a) => {
    if (!a.page && !a.pageId && !a.blockId && !a.nodeId && !a.panelId) throw Error('canvas.goto: give a blockId, a panelId, a pageId or a page number');
    const target = a.blockId ?? a.nodeId ?? a.panelId ?? a.pageId;
    if (a.chapterId && a.chapterId !== canvas.read().chapterId) canvas.openChapter({ chapterId: a.chapterId });
    // A block, a block of the page, a panel or a page in another chapter: that chapter opens first.
    const where = target ? canvas.locate?.(target) : null;
    if (target && !where && !canvas.read().panels.some((panel) => panel.id === target)) throw Error('Unknown ' + (a.blockId ? 'block ' : a.nodeId ? 'block ' : a.panelId ? 'panel ' : 'page ') + target + ': canvas.search and page.list give ids.');
    if (where?.chapterId && where.chapterId !== canvas.read().chapterId) canvas.openChapter({ chapterId: where.chapterId });
    const doc = canvas.read();
    let pageId;
    if (a.page !== undefined && !target) pageId = pageByNumber(doc, a.page);
    else if (a.pageId) pageId = a.pageId;
    else {
      const node = a.blockId ? N.nodeOfBlock(doc, a.blockId) : doc.nodes.find((item) => item.id === (a.nodeId ?? a.panelId));
      // (A pinned panel is on every page: the page stays.)
      pageId = node?.page ?? doc.pageId;
    }
    const shown = pageId && pageId !== doc.pageId ? await showPage(pageId) : { number: N.pageNumber(doc, pageId) || 1, pageId };
    if (a.blockId || a.nodeId || a.panelId) effect(a.panelId ? { kind: 'panel', id: a.panelId } : { kind: 'block', id: a.blockId ?? a.nodeId }, 'highlight');
    return { page: shown.number, pageId, ...(a.blockId ? { blockId: a.blockId } : {}), ...(a.nodeId ? { nodeId: a.nodeId } : {}), ...(a.panelId ? { panelId: a.panelId } : {}) };
  }, 'Go to a place in the book: a page (page: its number in the chapter showing, or pageId), or the page that holds a block (blockId), a block of the page (nodeId) or a panel (panelId), which is highlighted. A place in another chapter opens that chapter. Returns the page now showing.');
  // Where a block or a widget stands on its page.
  add('canvas.place', { blockId: str, nodeId: str, panelId: str, x: num, y: num, width: num, columns: int, fontSize: num, rotate: num, mirror, page: int, pageId: str }, [], async (a) => {
    if ([a.blockId, a.nodeId, a.panelId].filter(Boolean).length !== 1) throw Error('canvas.place: give one of blockId, nodeId or panelId');
    if (a.panelId === 'panel.voice') throw Error('canvas.place: the voice card is not on a page');
    P.checkPlace('canvas.place', a, { together: false });
    P.checkColumns('canvas.place', a.columns);
    P.checkFontSize('canvas.place', a.fontSize);
    const moving = ['x', 'y', 'width', 'page', 'pageId', 'columns', 'fontSize'].some((key) => a[key] !== undefined);
    if (!moving && a.rotate === undefined && a.mirror === undefined) throw Error('canvas.place: give what changes: x, y, width, columns, fontSize, page or pageId, rotate or mirror');
    return change((doc) => {
      const panel = a.panelId ? doc.panels.find((item) => item.id === a.panelId) : null;
      if (a.panelId && !panel) throw Error('Unknown panel ' + a.panelId);
      // A pinned panel floats over every page: its place is the view's, and nothing is in its way.
      if (panel?.placement?.kind === 'workspace') {
        if (a.columns !== undefined || a.fontSize !== undefined) throw Error('canvas.place: columns and fontSize are for a text block');
        if (a.page !== undefined || a.pageId !== undefined || a.rotate !== undefined || a.mirror !== undefined) throw Error('canvas.place: panel ' + a.panelId + ' is pinned over every page: give x, y and width only (canvas.move puts it on a page)');
        panel.placement = P.pinnedPlacement('canvas.place', panel.placement, a);
        const madeWay = P.makeWayForPinned(doc);
        return { panelId: panel.id, pinned: true, placement: panel.placement, ...(madeWay.length ? { madeWay } : {}) };
      }
      const node = a.blockId ? (findBlock(doc, a.blockId), N.nodeOfBlock(doc, a.blockId)) : doc.nodes.find((item) => item.id === (a.nodeId ?? a.panelId));
      if (!node) throw Error('Unknown block ' + (a.nodeId ?? a.panelId) + ' on the pages of the chapter showing');
      const skip = new Set([node.id]);
      const pageId = a.page !== undefined || a.pageId !== undefined ? P.pageOf('canvas.place', doc, a) : node.page;
      if ((a.columns !== undefined || a.fontSize !== undefined) && node.type !== 'text') throw Error('canvas.place: columns and fontSize are for a text block; block ' + node.id + ' is a ' + node.type);
      const width = N.round(a.width ?? node.width);
      const columns = a.columns ?? node.columns ?? 1;
      const fontSize = a.fontSize === undefined ? node.fontSize : a.fontSize || undefined;
      const blocks = N.blocksOf(doc, node.id);
      const height = width === node.width && columns === (node.columns ?? 1) && fontSize === node.fontSize ? node.height : P.heightAfter(type(), node, blocks, blocks, width, columns, fontSize);
      let x = a.x ?? node.x, y = a.y ?? node.y;
      if (pageId !== node.page && a.x === undefined) {
        const spot = P.spotOn({ ...doc, nodes: doc.nodes.filter((item) => item.id !== node.id) }, pageId, { width, height });
        if (!spot) throw P.refuse('canvas.place', doc, pageId, { x: -0.5, y: -0.5, width, height }, 'that page has no room for it', skip);
        ({ x, y } = spot);
      }
      if (moving) {
        const box = { x, y, width, height };
        const why = P.refusal(doc, pageId, box, skip);
        if (why) throw P.refuse('canvas.place', doc, pageId, box, why + (width !== node.width && height !== node.height ? ' (at width ' + width + ' its content is ' + height + ' tall)' : ''), skip);
      }
      P.keepPage(doc, pageId);
      Object.assign(node, { page: pageId, x: N.round(x), y: N.round(y), width, height });
      if (columns > 1) node.columns = columns; else delete node.columns;
      if (fontSize) node.fontSize = N.round(fontSize); else delete node.fontSize;
      P.turnNode('canvas.place', node, a);
      // Put there, it keeps its place: what is in its way makes way.
      const madeWay = moving ? P.makeWay(doc, node) : [];
      return { ...(a.blockId ? { blockId: a.blockId } : {}), nodeId: node.id, ...(a.panelId ? { panelId: a.panelId } : {}), page: N.pageNumber(doc, pageId), pageId, ...P.nodeView(node), ...(madeWay.length ? { madeWay } : {}), freeRoom: P.freeRoomOf(doc, pageId) };
    });
  }, 'Move, size or turn a block of the page (nodeId; blockId: the block of the page that holds it; panelId: a widget or panel). ' + P.UNITS + '. Give only what changes: x and y (the top-left corner), width, columns (a text block\'s own columns, 1 to ' + N.MAX_COLUMNS + '; its height follows), fontSize (a text block\'s own text size in pixels, ' + N.FONT_SIZES.least + ' to ' + N.FONT_SIZES.most + '; 0: the book\'s; its height follows), page or pageId (another page of the chapter showing: it goes where there is room there unless x and y are given), rotate (degrees clockwise about its middle) and mirror (h, v, hv, none). Height is not given: it follows the content, so a narrower text block is taller. Nothing overlaps: the blocks in the way of where it is put make way, each to the nearest room on its page (else the next page), and madeWay says which moved and where to. A place past the page\'s edge, or over a widget pinned over every page, is refused, with the free room. A pinned panel (over every page) takes x, y and width only, and the blocks under it make way on every page. Returns its box, its page and the page\'s free room.');
  // Blocks of one page lined up by a side.
  add('canvas.align', { nodeIds: { type: 'array' }, blockIds: { type: 'array' }, side: { type: 'string', enum: [...N.ALIGN_SIDES] }, baseRevision: int }, ['side'], async (a) => {
    if (!N.ALIGN_SIDES.includes(a.side)) throw Error('canvas.align: side is ' + N.ALIGN_SIDES.join(', '));
    return change((doc) => {
      if (a.baseRevision !== undefined && a.baseRevision !== doc.revision) throw Error('Revision conflict. Reload current canvas.');
      const ids = [...(a.nodeIds ?? [])];
      for (const blockId of a.blockIds ?? []) { const id = N.nodeOfBlock(doc, findBlock(doc, blockId).id).id; if (!ids.includes(id)) ids.push(id); }
      if (ids.length < 2 || ids.length > LIMITS.blocks || !ids.every((id) => typeof id === 'string')) throw Error('canvas.align: give two or more blocks of one page (nodeIds, or blockIds: the blocks of the page that hold them)');
      const nodes = ids.map((id) => { const node = doc.nodes.find((item) => item.id === id); if (!node) throw Error('Unknown block ' + id + ' on the pages of the chapter showing'); return node; });
      if (new Set(nodes.map((node) => node.page)).size > 1) throw Error('canvas.align: the blocks are on different pages; align the blocks of one page at a time');
      const page = nodes[0].page;
      const moved = N.alignNodes(N.nodesOn(doc, page), ids, a.side, { obstacles: P.obstaclesOf(doc) });
      return { side: a.side, page: N.pageNumber(doc, page), pageId: page,
        moved: moved.map((id) => { const node = doc.nodes.find((item) => item.id === id); return { id, x: node.x, y: node.y }; }) };
    }, (result) => !result.moved.length);
  }, 'Line up blocks of one page by a side: nodeIds (or blockIds: the blocks of the page that hold them), side left, right, top or bottom (their edges on one line), center or middle (their middles on one vertical or horizontal line, the first block\'s). Each goes as close to the line as it can without lying over another block or a pinned widget. Returns the blocks moved, with their new x and y.');
  return { writeBlocks, read: readOpen };
}

module.exports = { registerCanvasWrite, markdownToBlocks, inlineRuns, runsMarkdown, formatted, cutRuns, groupNodes, describeBlock, plain };
