const { registerCanvasSearch } = require('../search/query.cjs');
// Agent-facing canvas commands: write rich text from Markdown, erase blocks, open and close
// panels, and turn or show pages. They are block- and panel-targeted, so they retry on a
// revision conflict instead of failing when the user is typing elsewhere.
const { suggestedPlacement } = require('../layout/panel-layout.cjs');
const { randomUUID } = require('node:crypto');
const { imageSource, svgSource, LIMITS: IMAGE } = require('../blocks/images.cjs');
const { checkColour, names: colourNames } = require('../blocks/text-colours.cjs');
const { RUN_STYLES, checkFont, checkSize } = require('../blocks/text-styles.mjs');
const { tableAt, readTable, tablePlain, tableMarkdown } = require('../blocks/tables.cjs');
const { windowPages, pageOfBlock, panelOnPage } = require('../layout/window-pages.cjs');
const { canvasIds, canvasRuns, changedLayout, layoutRefusal, newCanvasId, putInCanvas, settleCanvases } = require('../blocks/canvases.mjs');
const { askedPlace, anyPlace, canvasOfBlock, canvasOfPanel, layoutOf, placeOf, putAnywhere, putAt, textFrame, turnTo } = require('../layout/canvas-places.cjs');
// A new panel on the text: anchored to the reader's block, or after the last text on the empty page (window-pages.cjs anchorOf).
const anchoredAt = (doc) => { const id = require('../layout/window-pages.cjs').anchorOf(doc); return id ? { blockId: id } : {}; };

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

// An image block has no text but is not an empty line; a table's text is its cells.
const plain = (block) => (block.kind === 'image' ? '[image]' : block.kind === 'table' ? tablePlain(block) : (block.runs ?? []).map((run) => run.text).join(''));

// measured(): waits (briefly) until the window has reported the pages of the chapter showing, which
// a page number needs; just after a chapter opens, its pages are not known yet.
function registerCanvasWrite({ add, canvas, save, effect = () => {}, geometry = () => null, catalog = () => [], measured = async () => {} }) {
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
  // Where a block is in the chapter showing.
  const locate = (doc, blockId) => {
    const index = doc.blocks.findIndex((block) => block.id === blockId);
    if (index === -1) throw Error('Unknown block ' + blockId + '. Use page.read or canvas.search for block ids.');
    return index;
  };
  const emptyBlock = () => ({ id: randomUUID(), kind: 'paragraph', align: 'left', runs: [] });
  function roomiest(doc) {
    const g = geometry();
    return suggestedPlacement(g?.revision === doc.revision ? g : null) ?? { column: 1, top: 0 };
  }

  add(
    'canvas.write',
    { markdown: { type: 'string', maxLength: LIMITS.markdown }, after: str, before: str, replace: str, align: { type: 'string', enum: ['left', 'center', 'right'] }, column: num, span: num, at: num },
    ['markdown'],
    async (a) => {
      const blocks = markdownToBlocks(a.markdown, a.align ?? 'left');
      if (!blocks.length) throw Error('Nothing to write');
      if (blocks.length > LIMITS.blocks) throw Error('Too many blocks in one write');
      if ([a.after, a.before, a.replace].filter(Boolean).length > 1) throw Error('Give at most one of after, before, replace');
      const asked = askedPlace('canvas.write', a);
      const result = await change((doc) => {
        let index;
        // The canvas what is written goes into (canvases.mjs): the named block's, or the page's.
        settleCanvases(doc.blocks);
        let into;
        if (a.after || a.before || a.replace) {
          const id = a.after || a.before || a.replace;
          const found = locate(doc, id);
          into = doc.blocks[found].canvas;
          if (a.replace) {
            blocks[0].id = id;
            doc.blocks.splice(found, 1);
          }
          index = a.after ? found + 1 : found;
        } else {
          // With no place named: the end of what the page showing shows. On a page the text goes
          // on after, that is before the block the next page begins with, so what is written
          // lands where the user is looking and not screens further on. On the empty page after
          // the last (New page), the end of the chapter, and the window goes with it.
          const shown = windowPages(doc, geometry()?.pages).find((item) => item.current);
          const next = shown?.next ? doc.blocks.findIndex((block) => block.id === shown.next) : -1;
          into = doc.blocks[shown?.start ?? 0]?.canvas;
          // Keep the user's trailing empty line at the end (of the chapter, or of the canvas the
          // page is of); fill an empty chapter in place.
          const from = shown && !shown.blank ? shown.start : 0;
          index = next > 0 ? next : doc.blocks.length;
          if (next < 1 || doc.blocks[next]?.canvas !== into) while (index > from && !plain(doc.blocks[index - 1])) index--;
          const emptyPage = shown && !shown.blank && shown.blocks.every((block) => !plain(block));
          if (index === 0 && doc.blocks.every((block) => !plain(block))) doc.blocks.splice(0, doc.blocks.length, emptyBlock());
          if (doc.blank || emptyPage) { delete doc.blank; doc.blockId = blocks[0].id; }
        }
        for (const block of blocks) putInCanvas(block, into);
        doc.blocks.splice(index, 0, ...blocks);
        // With a place asked (column, span, at), what is written stands free there: the first
        // block there and the others under it, in the order written (at the same height: the
        // layout puts one under the other). Written after or before a free block, it stands by
        // it the same way. Otherwise it is in the text, at that place in its order.
        const beside = a.after || a.before ? placeOf(doc, 'block', doc.blocks.find((block) => block.id === (a.after || a.before)), into) : null;
        const wanted = anyPlace(asked) ? asked : !a.replace && beside ? { column: beside.column, span: beside.span, ...(beside.at !== undefined ? { at: beside.at } : {}) } : null;
        let place;
        if (wanted) for (const block of blocks) place = putAt('canvas.write', doc, 'block', block, into, wanted);
        return { blockIds: blocks.map((b) => b.id), ...layoutOf(doc, into), ...(place ? { place } : {}) };
      });
      effect({ kind: 'block', id: result.blockIds[0] }, 'highlight');
      return result;
    },
    'Write rich text into the document from Markdown: "# " title, "## " heading, "- " list item (indent an item under the one before to nest it, up to four levels), blank-line separated paragraphs, pipe tables (| a | b | then | --- | ---: | then rows; a table wider than a column spans adjacent columns), with **bold**, *italic*, <u>underline</u>, `code`, [links](https://…) and coloured text as [text]{color=red}, text of another size or font as [text]{size=large font=sans} (sizes: small, large, larger, huge; fonts: serif, sans, mono, rounded, slab, hand; with color=, in any order); these nest, as in [**warning:** see [the log](https://…)]{color=red}. Text colours: ' + colourNames().join(', ') + ' (an unknown name is an error listing them). An image goes on a line of its own, either as ![description](data:image/…) with an SVG, PNG, JPEG, GIF or WebP data URI, or as a raw <svg>…</svg> element; it is shown inline in the column, scaled to fit, and flows with the text. Maths is typeset with KaTeX: $…$ or \\(…\\) inside a line, and $$…$$ or \\[…\\] on its own line (or fenced over several lines) for a displayed formula. A fenced code block (``` with an optional language, closed by ```) is kept verbatim in a monospaced block. By default it goes at the end of what the page showing shows; give after or before (a block id) to insert there, or replace to swap out one block. A page holds nodes: its text block, which what is written goes into at that place in the order of the text, and what stands free. Give column (where it starts across the page, which is twelve columns wide: 1 to 12), span (how many of the twelve it is wide) and at (where its top is, 0 at the top of the page to 1 at its foot) to write a free node instead: the first block stands there and the others under it. Written after or before a free block, it stands by it, as wide as it, under it. Which to use: long text (an essay, a report, notes) belongs on a flowing canvas, written whole in one call with headings (# and ##) and blank-line separated paragraphs and no column, span or at: the window sets it in columns and pages by itself, so never start a page per section or place its paragraphs. Free nodes are for pieces set beside the text or beside each other (a picture, a note, a caption, a pull quote): one write for each piece, with its column and span (text 4 to 6 of the twelve columns wide). They stand over the page: make room for one that should stand beside the text by making the text block narrower (canvas.layout { textBlock }) (guide: writing, "Writing for the layout"). Returns the new block ids, the canvas and its text block, and the place when it was given one.',
  );
  add('canvas.erase', { blockIds: { type: 'array' } }, ['blockIds'], async (a) => {
    if (!a.blockIds.length || a.blockIds.length > LIMITS.blocks || !a.blockIds.every((id) => typeof id === 'string')) throw Error('Invalid block ids');
    return change((doc) => {
      const removed = [];
      for (const id of new Set(a.blockIds)) {
        doc.blocks.splice(locate(doc, id), 1);
        removed.push(id);
      }
      if (!doc.blocks.length) doc.blocks.push(emptyBlock());
      return { removed };
    });
  }, 'Remove blocks from the document by id. Not the way to change what a block says: canvas.revise changes text where it stands.');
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
      for (const one of a.edits) {
        if (!one || typeof one.blockId !== 'string' || typeof one.with !== 'string') throw Error('Each edit is { blockId, find, with }: find is left out to say the whole block anew');
        const block = doc.blocks[locate(doc, one.blockId)];
        if (!REVISABLE.has(block.kind)) throw Error('Block ' + one.blockId + ' is a ' + block.kind + ', not text to revise: replace it whole with canvas.write (replace).');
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
        if (/\n\s*\n/.test(next)) throw Error('An edit stays inside its block, so it has no blank line. A new paragraph, heading or displayed formula is a new block: canvas.write with after ' + one.blockId + '.');
        if (!next.trim()) throw Error('That would leave block ' + one.blockId + ' empty: a block is removed with canvas.erase.');
        if (next.length > LIMITS.markdown) throw Error('That is too long for one block');
        block.runs = inlineRuns(next.replace(/\s*\n\s*/g, ' '));
        revised.push({ blockId: block.id, kind: block.kind, text: next.length > 400 ? next.slice(0, 400) + '…' : next });
      }
      return { revised };
    });
  }, 'Change text that is already on the page, where it stands: a wording, a sentence worked into a paragraph, a paragraph or heading said anew. edits: a list of { blockId, find, with }, all made together. find is the text to change exactly as the block has it (its Markdown as page.read gives it), and must occur once in that block; with is what stands there instead, with the same inline Markdown as canvas.write (**bold**, _italic_, `code`, $maths$, links, colours). To put a sentence in, find the words before the place and give them back with the sentence after them. Leave find out to say the whole block anew. The block keeps its id, its kind and its place. Read the page whole first (page.read): what you were given of it is the start of each block. An edit stays inside its block: a new paragraph, heading or displayed formula is a new block, written with canvas.write and after. Works on paragraphs, headings and list items.');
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
        doc.panels.push({ id, kind, config, placement: a.pinned ? { kind: 'workspace', column, top } : { kind: 'page', ...anchoredAt(doc), column, top,
          ...(a.column === undefined ? require('../layout/window-pages.cjs').boxAfterText(doc, geometry()?.pages) : {}) },
          ...(principal?.kind === 'worker' && principal.runId ? { openedBy: { runId: principal.runId } } : {}) });
        // Opened while the window is on the empty page: it turns to where the panel is.
        if (!a.pinned) delete doc.blank;
        return { panelId: id };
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
  // A page number is the window's (window-pages.cjs): the pages as the user's window shows them
  // now, which the footer numbers too.
  const pagesOf = (doc) => windowPages(doc, geometry()?.pages);
  // The window's page a command names by number.
  const sheetOf = (doc, a) => {
    const pages = pagesOf(doc);
    const number = a.toPage ?? a.number ?? a.page;
    const sheet = pages[(number ?? 0) - 1];
    if (!sheet) throw Error('Unknown page ' + number + '. The chapter showing has ' + pages.length + (pages.length === 1 ? ' page' : ' pages') + '; use page.list.');
    return sheet;
  };
  const titleOf = (page) => plain(page.blocks.find((block) => block.kind.startsWith('heading') && plain(block)) ?? page.blocks.find((block) => plain(block)) ?? { runs: [] }).slice(0, 120);
  const describeBlock = (block) => ({ id: block.id, kind: block.kind, text: block.kind === 'image' ? (block.alt ?? '') : plain(block), ...(block.lang ? { lang: block.lang } : {}),
    ...(block.kind === 'listItem' && block.level ? { level: block.level } : {}), ...(block.columns > 1 ? { textColumns: block.columns } : {}),
    ...(block.kind === 'table' ? { markdown: tableMarkdown(block, runsMarkdown) } : !['image', 'math', 'code'].includes(block.kind) && formatted(block.runs) ? { markdown: runsMarkdown(block.runs) } : {}) });
  const panelOf = (panel) => ({ id: panel.id, kind: panel.kind, title: panel.config?.title ?? panel.config?.url ?? panel.config?.sourceId });
  // The whole content of one of the window's pages, as an agent needs it to work on the text.
  // (With the canvas the page is of and its text block, and where each free node was put:
  // canvas-places.cjs.)
  const readPage = (doc, page) => {
    const canvasId = canvasIds(doc.blocks)[page.start ?? 0] ?? '';
    const placed = (kind, record) => { const place = placeOf(doc, kind, record, canvasId); return place ? { place } : {}; };
    return { number: page.number, current: page.current, ...(page.blockId ? { blockId: page.blockId } : {}), ...layoutOf(doc, canvasId),
      blocks: page.blocks.map((block) => ({ ...describeBlock(block), ...placed('block', block) })),
      panels: doc.panels.filter((panel) => panelOnPage(doc, panel, page)).map((panel) => ({ ...panelOf(panel), ...placed('panel', panel) })) };
  };
  add('page.read', { number: int }, [], async (a) => {
    await measured();
    const doc = readOpen();
    const pages = pagesOf(doc);
    return readPage(doc, a.number === undefined ? pages.find((item) => item.current) ?? pages[0] : sheetOf(doc, a));
  }, 'Read one page in full: every block with its id, kind and whole text (plain), plus markdown when the block has formatting: its inline Markdown as canvas.write takes it, with **bold**, _italic_, <u>underline</u>, `code`, [links](…) and coloured text as [text]{color=name}, text of another size or font as [text]{size=large font=sans} (sizes: small, large, larger, huge; fonts: serif, sans, mono, rounded, slab, hand; with color=, in any order). A table\'s markdown is the whole pipe table; a nested list item has its level (1 to 4). Also the page\'s panels, the canvas the page is of (its number), and its textBlock: the node the page\'s text is ({ column, span, at, height, textColumns }: where it stands across the page\'s twelve columns, where its top is and how tall it is as shares of the page\'s height, and how many columns it sets its text in; { column: 1, span: 12, at: 0, height: 1 } fills the page). A block or a panel with a place is a free node, standing on the page where it was put: { column, span, at } (column and span may be fractions, 4.5), with rotate (degrees clockwise) and mirror (h, v, hv) when it is turned or mirrored. One with no place is in the text block, at its place in the order of the text. canvas.write and canvas.place take the same. Give number (in the chapter showing, as the footer numbers it); without it, the page showing. A page of another chapter: canvas.search finds its blocks, chapter.open turns to it.');
  add('page.list', {}, [], async () => {
    await measured();
    const doc = readOpen();
    const runs = canvasRuns(doc.blocks);
    const canvasNumber = (start) => runs.findIndex((run) => start >= run.from && start < run.to) + 1 || runs.length;
    const ids = canvasIds(doc.blocks);
    return pagesOf(doc).map((sheet) => ({ number: sheet.number, canvas: canvasNumber(sheet.start), textColumns: doc.canvases?.[ids[sheet.start ?? 0] ?? '']?.columns ?? 2, blockId: sheet.blockId, current: sheet.current, title: titleOf(sheet),
      blocks: sheet.blocks.filter((block) => plain(block)).length, panels: doc.panels.filter((panel) => panelOnPage(doc, panel, sheet)).length }));
  }, 'List the pages of the chapter showing (chapter.list has the others), as the user\'s window shows them now: number (the one in the footer), canvas (the number of the canvas it is a page of: each canvas begins on a page of its own), textColumns (how many columns that canvas\'s text block sets its text in; page.read has the rest), whether it is the one showing, its first heading or line, blockId (the block it begins with), and how many blocks and panels it holds. A page is what the window shows at once, so a page number is where something is for the window now and changes with the window\'s size and settings; to keep hold of a place, keep a block id.');
  registerCanvasSearch({ add, canvas, readOpen, pagesOf, titleOf, plain });
  add(
    'canvas.move',
    { blockIds: { type: 'array' }, panelId: str, toPage: int, after: str, before: str, show: { type: 'boolean' } },
    [],
    async (a) => {
      const ids = a.blockIds ?? [];
      if (!ids.length === !a.panelId) throw Error('canvas.move: give either blockIds or a panelId');
      if (a.toPage !== undefined) await measured();
      if (ids.length > LIMITS.blocks || !ids.every((id) => typeof id === 'string')) throw Error('canvas.move: invalid block ids');
      if (a.after && a.before) throw Error('canvas.move: give at most one of after and before');
      const result = await change((doc) => {
        if (a.panelId) {
          const panel = doc.panels.find((item) => item.id === a.panelId);
          if (!panel) throw Error('Unknown panel ' + a.panelId);
          if (panel.id === 'panel.voice') throw Error('canvas.move: the voice card is not on a page');
          // Onto a page: anchored to the block that page begins with.
          const sheet = sheetOf(doc, a);
          panel.placement = { ...panel.placement, kind: 'page', ...(sheet.blockId ? { blockId: sheet.blockId } : {}) };
          if (!sheet.blockId) delete panel.placement.blockId;
          if (a.show) { delete doc.blank; doc.blockId = sheet.blockId; }
          return { moved: [panel.id], page: sheet.number };
        }
        const target = a.after || a.before;
        if (target && ids.includes(target)) throw Error('canvas.move: the target block is among the blocks being moved');
        for (const id of [...ids, ...(target ? [target] : [])]) locate(doc, id);
        // Found before the blocks are lifted out: the page they go to, when it is named by number.
        const sheet = target ? null : sheetOf(doc, a);
        const wanted = new Set(ids);
        // The block the next page begins with, or the first after it that stays where it is: when
        // that page begins with a block being moved, the one after it marks the end of this page.
        const order = doc.blocks.map((block) => block.id);
        const ending = sheet?.next ? order.slice(order.indexOf(sheet.next)).find((id) => !wanted.has(id)) ?? null : null;
        // Lift the blocks out in document order, then set them down together. (Each block's
        // canvas written out first: a canvas whose first block goes keeps the rest.)
        settleCanvases(doc.blocks);
        const lifted = doc.blocks.filter((block) => wanted.has(block.id));
        doc.blocks = doc.blocks.filter((block) => !wanted.has(block.id));
        let index;
        if (target) index = locate(doc, target) + (a.after ? 1 : 0);
        else {
          // To the end of what that page shows: before the block the next page begins with, or,
          // on the last page, after the writing (before the empty lines that end it).
          const next = ending ? doc.blocks.findIndex((block) => block.id === ending) : -1;
          index = next === -1 ? doc.blocks.length : next;
          if (next === -1) while (index > 0 && !plain(doc.blocks[index - 1])) index--;
        }
        // They go into the canvas of the block they are put beside, or of the page they go to.
        const near = target ? doc.blocks[locate(doc, target)] : doc.blocks.find((block) => block.id === sheet?.blockId) ?? doc.blocks[Math.max(0, index - 1)];
        for (const block of lifted) putInCanvas(block, near?.canvas);
        doc.blocks.splice(index, 0, ...lifted);
        if (a.show) { delete doc.blank; doc.blockId = lifted[0].id; }
        return { moved: lifted.map((block) => block.id), page: pageOfBlock(pagesOf(doc), lifted[0].id)?.number };
      });
      if (a.show) effect(a.panelId ? { kind: 'panel', id: a.panelId } : { kind: 'block', id: result.moved[0] }, 'highlight');
      return result;
    },
    'Move content within the chapter showing. blockIds: the blocks to move, kept in their document order; or panelId: one panel. Give the destination as toPage (a page number, as the footer numbers it), or after / before a block id. Blocks moved to a page go at the end of its text. show true also turns to them. Returns what moved and the page it is on now. To another chapter: page.move.',
  );
  add('canvas.goto', { page: int, blockId: str, panelId: str, chapterId: str }, [], async (a) => {
    if (!a.page && !a.blockId && !a.panelId) throw Error('canvas.goto: give a blockId, a panelId or a page number');
    // A block or panel in another chapter: that chapter opens first.
    const elsewhere = (a.blockId || a.panelId) && canvas.locate?.(a.blockId || a.panelId);
    const chapterId = a.chapterId ?? elsewhere?.chapterId;
    // A page number is one of the chapter showing: another chapter's pages are not measured yet.
    if (a.page && !a.blockId && !a.panelId && chapterId && chapterId !== canvas.read().chapterId)
      throw Error('canvas.goto: page numbers are those of the chapter showing; open the chapter first (chapter.open), or go to a blockId in it');
    const switched = Boolean(chapterId && chapterId !== canvas.read().chapterId);
    if (switched) canvas.openChapter({ chapterId });
    if (switched || a.page) await measured();
    const result = await change((doc) => {
      // The place is a block: the one named, the one a panel is anchored to, or the one the page
      // begins with. The window shows the page that holds it.
      let at;
      if (a.panelId) {
        const panel = doc.panels.find((item) => item.id === a.panelId);
        if (!panel) throw Error('canvas.goto: unknown panel ' + a.panelId + '. Use canvas.search or canvas.overview for ids.');
        at = panel.placement.kind === 'page' ? panel.placement.blockId ?? doc.blocks[0]?.id ?? null : doc.blockId ?? null;
      } else if (a.blockId) { locate(doc, a.blockId); at = a.blockId; }
      else at = sheetOf(doc, a).blockId;
      const before = pagesOf(doc).find((item) => item.current);
      const was = doc.blockId ?? null;
      delete doc.blank;
      doc.blockId = at;
      const now = pagesOf(doc).find((item) => item.current);
      // (Nothing to write when the reader is there already. A block named on the page showing is
      // written all the same: it is where the reader is from then on, which is what a panel
      // opened next is anchored to.)
      return { page: now?.number, ...(a.blockId ? { blockId: a.blockId } : {}), ...(a.panelId ? { panelId: a.panelId } : {}),
        same: !switched && !before?.blank && before?.number === now?.number && (was === (at ?? null) || !(a.blockId || a.panelId)) };
    }, (found) => found.same);
    if (a.blockId || a.panelId) effect(a.panelId ? { kind: 'panel', id: a.panelId } : { kind: 'block', id: a.blockId }, 'highlight');
    const { same, ...view } = result;
    return view;
  }, 'Go to a place in the book: open a page (page number in the chapter showing), or with blockId (or panelId) open the page that holds that block (or panel) and scroll to it, highlighting it. A block or panel in another chapter opens that chapter. Returns the page now showing.');
  // A fresh page is a new canvas (canvases.mjs): after the chapter's last, with one empty line,
  // shown. Its blocks never flow back into the canvas before it.
  add('page.new', {}, [], async () => {
    const block = { id: randomUUID(), kind: 'paragraph', align: 'left', runs: [], canvas: newCanvasId() };
    const result = await change((doc) => {
      doc.blocks.push(block);
      delete doc.blank;
      doc.blockId = block.id;
      // (A canvas begins a page of its own: the page after the last.)
      return { number: pageOfBlock(pagesOf(doc), block.id)?.number };
    });
    return { number: result.number, blockId: block.id, canvas: block.canvas, revision: result.revision };
  }, 'Start a new canvas after the last of the chapter showing, and show it: a fresh, empty page whose text never flows back onto the pages before. It holds one empty line (blockId); write into it with canvas.write { after: blockId } or with no place while it shows.');
  // The layout of a canvas (canvases.mjs): of the page given, or of the page showing.
  add('canvas.layout', { page: int, textColumns: int, textBlock: { type: 'object' }, columns: int, columnGap: num, columnPadding: num, pageMargin: num, reset: { type: 'boolean' } }, [], async (a) => {
    if (a.page !== undefined) await measured();
    // (textColumns: how many columns the page's text is set in. columns is its older name.)
    const patch = Object.fromEntries(['columnGap', 'columnPadding', 'pageMargin'].filter((key) => a[key] !== undefined).map((key) => [key, a[key]]));
    if ((a.textColumns ?? a.columns) !== undefined) patch.columns = a.textColumns ?? a.columns;
    const why = layoutRefusal(patch);
    if (why) throw Error('canvas.layout: ' + why);
    return change((doc) => {
      const sheet = a.page !== undefined ? sheetOf(doc, a) : windowPages(doc, geometry()?.pages).find((item) => item.current) ?? windowPages(doc, geometry()?.pages)[0];
      const id = canvasIds(doc.blocks)[sheet?.start ?? 0] ?? '';
      const all = { ...(doc.canvases ?? {}) };
      // (What a change of layout carries over, and what it does not: canvases.mjs changedLayout.)
      const next = changedLayout(all[id], patch, a.reset === true);
      // (The text block put somewhere on the page, or filling it again.)
      if (a.textBlock !== undefined) {
        if (!a.textBlock || typeof a.textBlock !== 'object') throw Error('canvas.layout: textBlock is { column, span, at, height, textColumns }');
        const frame = textFrame('canvas.layout', next, a.textBlock);
        if (frame) next.frame = frame; else delete next.frame;
        if (a.textBlock.textColumns !== undefined) next.columns = a.textBlock.textColumns;
        const why = layoutRefusal(next);
        if (why) throw Error('canvas.layout: ' + why);
      }
      if (Object.keys(next).length) all[id] = next; else delete all[id];
      doc.canvases = all;
      // (As page.read gives it, and `own`: what the canvas sets itself.)
      return { ...layoutOf(doc, id), own: next };
    }, () => !Object.keys(patch).length && !a.reset && a.textBlock === undefined);
  }, 'Read or change the text block of a page: the canvas the page given is of (page, as page.list numbers it), or of the page showing. A page holds nodes, and its text is one of them: a text block, which fills the page unless it is put somewhere, sets its text in columns, and goes on in the same block on the next page when the text does not fit. textColumns: how many columns it sets its text in (1 to 24; 2 where nothing was set). textBlock { column, span, at, height }: where it stands on the page and how large it is: across in the page\'s twelve columns (column 1 to 12, span how many), at where its top is and height how tall it is, as shares of the page\'s height (0 to 1); give only what changes, and { column: 1, span: 12, at: 0, height: 1 } fills the page again. columnGap and pageMargin (0 to 4, multiples of the normal spacing), columnPadding (0 to 80 pixels). What a canvas does not set is the book\'s (workspace.configure). reset true clears what is not given. Called with nothing to change, it only reads. Returns the canvas number, textBlock (its place, size and textColumns) and own (what this canvas sets itself). The text block is the user\'s page: change it when asked, or to make room for something that is to stand beside the text.');
  // Where a block or a panel stands on its page, as a node of its own (canvas-places.cjs).
  add('canvas.place', { blockId: str, panelId: str, column: num, span: num, at: num, textColumns: int, rotate: num, mirror: { type: 'string', enum: ['none', 'h', 'v', 'hv'] }, automatic: { type: 'boolean' }, col: num, colSpan: num }, [], async (a) => {
    if (!a.blockId === !a.panelId) throw Error('canvas.place: give a blockId or a panelId');
    const asked = askedPlace('canvas.place', a);
    if (a.textColumns !== undefined && (!Number.isInteger(a.textColumns) || a.textColumns < 1 || a.textColumns > 4 || !a.blockId)) throw Error('canvas.place: textColumns is 1 to 4, for a block of text');
    const turning = a.rotate !== undefined || a.mirror !== undefined;
    if (!a.automatic && !anyPlace(asked) && a.textColumns === undefined && !turning) throw Error('canvas.place: give a column, a span or at, textColumns, rotate or mirror, or automatic true');
    return change((doc) => {
      const kind = a.panelId ? 'panel' : 'block';
      const record = a.panelId ? doc.panels.find((item) => item.id === a.panelId) : doc.blocks[locate(doc, a.blockId)];
      if (!record) throw Error('Unknown panel ' + a.panelId);
      if (a.panelId === 'panel.voice') throw Error('canvas.place: the voice card is not on a canvas');
      // (A panel on no block yet goes on the canvas of the page showing.)
      const shown = windowPages(doc, geometry()?.pages).find((item) => item.current);
      const canvasId = a.blockId ? canvasOfBlock(doc, a.blockId) : record.placement?.kind === 'page' && record.placement.blockId ? canvasOfPanel(doc, record) : canvasIds(doc.blocks)[shown?.start ?? 0] ?? '';
      const id = a.panelId ? { panelId: a.panelId } : { blockId: a.blockId };
      // (The columns a block of text sets its own text in.)
      if (a.textColumns !== undefined) { if (['image', 'table', 'math', 'code'].includes(record.kind)) throw Error('canvas.place: textColumns is for a block of text'); if (a.textColumns > 1) record.columns = a.textColumns; else delete record.columns; }
      // Back into the text; or where it stands (it is free from then on), then how it is turned.
      if (a.automatic) putAnywhere(kind, record);
      else {
        if (anyPlace(asked)) putAt('canvas.place', doc, kind, record, canvasId, asked);
        if (turning) turnTo('canvas.place', doc, kind, record, canvasId, a);
      }
      const place = placeOf(doc, kind, record, canvasId);
      return { ...id, canvas: layoutOf(doc, canvasId).canvas, place: place ?? null, inText: !place, ...(a.textColumns !== undefined ? { textColumns: a.textColumns } : {}) };
    });
  }, 'Put a block or a panel (a widget) somewhere on its page: it stands free there, as a node of its own, from then on (page.read shows each node\'s place; one with none is in the text block, at its place in the order of the text). Across, the page is twelve columns wide: column is where it starts (1 to 12; a fraction such as 4.5 is allowed) and span how many of the twelve it is wide (half the page where none is given). at is where its top is: 0 at the top of the page, 1 at its foot (left out: under the free node before it). Give only what changes: the rest stays as it was put. Free nodes do not overlap: one whose place another covers is shown pushed down under it. textColumns (1 to 4) sets a free block of text in columns of its own, within its width. rotate turns it about its middle (degrees clockwise: 90 and -90 set text running down or up the page, 180 upside down, 0 upright) and mirror flips it (h left to right, v top to bottom, hv both, none): the box it stands in stays where it is. automatic true puts it back into the text block. A panel pinned to the view is put on the page showing. Returns the canvas, the place (null when it is in the text) and inText.');
  add('page.show', { number: int }, ['number'], async (a) => (await measured(), change((doc) => {
    const sheet = sheetOf(doc, a);
    delete doc.blank;
    doc.blockId = sheet.blockId;
    return { number: sheet.number, ...(sheet.blockId ? { blockId: sheet.blockId } : {}) };
  })), 'Show a page, by number, as the footer of the user\'s window numbers them now (page.list).');
}

module.exports = { registerCanvasWrite, markdownToBlocks, inlineRuns, runsMarkdown, formatted, cutRuns };
