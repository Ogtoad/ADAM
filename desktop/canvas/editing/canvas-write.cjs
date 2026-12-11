const { registerCanvasSearch } = require('../search/query.cjs');
// Agent-facing canvas commands: write rich text from Markdown, erase blocks, open and close
// panels, and turn or show pages. They are block- and panel-targeted, so they retry on a
// revision conflict instead of failing when the user is typing elsewhere.
const { suggestedPlacement } = require('../layout/panel-layout.cjs');
const { randomUUID } = require('node:crypto');
const { imageSource, svgSource, LIMITS: IMAGE } = require('../blocks/images.cjs');
const { checkColour, names: colourNames } = require('../blocks/text-colours.cjs');
const { tableAt, readTable, tablePlain, tableMarkdown } = require('../blocks/tables.cjs');
const { windowPages, pageOfBlock, panelOnPage } = require('../layout/window-pages.cjs');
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
    { markdown: { type: 'string', maxLength: LIMITS.markdown }, after: str, before: str, replace: str, align: { type: 'string', enum: ['left', 'center', 'right'] } },
    ['markdown'],
    async (a) => {
      const blocks = markdownToBlocks(a.markdown, a.align ?? 'left');
      if (!blocks.length) throw Error('Nothing to write');
      if (blocks.length > LIMITS.blocks) throw Error('Too many blocks in one write');
      if ([a.after, a.before, a.replace].filter(Boolean).length > 1) throw Error('Give at most one of after, before, replace');
      const result = await change((doc) => {
        let index;
        if (a.after || a.before || a.replace) {
          const id = a.after || a.before || a.replace;
          const found = locate(doc, id);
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
          // Keep the user's trailing empty line at the end; fill an empty chapter in place.
          index = next > 0 ? next : doc.blocks.length;
          if (next < 1) while (index > 0 && !plain(doc.blocks[index - 1])) index--;
          if (index === 0 && doc.blocks.every((block) => !plain(block))) doc.blocks.splice(0, doc.blocks.length, emptyBlock());
          if (doc.blank) { delete doc.blank; doc.blockId = blocks[0].id; }
        }
        doc.blocks.splice(index, 0, ...blocks);
        return { blockIds: blocks.map((b) => b.id) };
      });
      effect({ kind: 'block', id: result.blockIds[0] }, 'highlight');
      return result;
    },
    'Write rich text into the document from Markdown: "# " title, "## " heading, "- " list item (indent an item under the one before to nest it, up to four levels), blank-line separated paragraphs, pipe tables (| a | b | then | --- | ---: | then rows; a table wider than a column spans adjacent columns), with **bold**, *italic*, <u>underline</u>, `code`, [links](https://…) and coloured text as [text]{color=red}; these nest, as in [**warning:** see [the log](https://…)]{color=red}. Text colours: ' + colourNames().join(', ') + ' (an unknown name is an error listing them). An image goes on a line of its own, either as ![description](data:image/…) with an SVG, PNG, JPEG, GIF or WebP data URI, or as a raw <svg>…</svg> element; it is shown inline in the column, scaled to fit, and flows with the text. Maths is typeset with KaTeX: $…$ or \\(…\\) inside a line, and $$…$$ or \\[…\\] on its own line (or fenced over several lines) for a displayed formula. A fenced code block (``` with an optional language, closed by ```) is kept verbatim in a monospaced block. By default it goes at the end of what the page showing shows; give after or before (a block id) to insert there, or replace to swap out one block. Returns the new block ids.',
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
    ...(block.kind === 'listItem' && block.level ? { level: block.level } : {}),
    ...(block.kind === 'table' ? { markdown: tableMarkdown(block, runsMarkdown) } : !['image', 'math', 'code'].includes(block.kind) && formatted(block.runs) ? { markdown: runsMarkdown(block.runs) } : {}) });
  const panelOf = (panel) => ({ id: panel.id, kind: panel.kind, title: panel.config?.title ?? panel.config?.url ?? panel.config?.sourceId });
  // The whole content of one of the window's pages, as an agent needs it to work on the text.
  const readPage = (doc, page) => ({ number: page.number, current: page.current, ...(page.blockId ? { blockId: page.blockId } : {}),
    blocks: page.blocks.map(describeBlock), panels: doc.panels.filter((panel) => panelOnPage(doc, panel, page)).map(panelOf) });
  add('page.read', { number: int }, [], async (a) => {
    await measured();
    const doc = readOpen();
    const pages = pagesOf(doc);
    return readPage(doc, a.number === undefined ? pages.find((item) => item.current) ?? pages[0] : sheetOf(doc, a));
  }, 'Read one page in full: every block with its id, kind and whole text (plain), plus markdown when the block has formatting: its inline Markdown as canvas.write takes it, with **bold**, _italic_, <u>underline</u>, `code`, [links](…) and coloured text as [text]{color=name}. A table\'s markdown is the whole pipe table; a nested list item has its level (1 to 4). Also the page\'s panels. Give number (in the chapter showing, as the footer numbers it); without it, the page showing. A page of another chapter: canvas.search finds its blocks, chapter.open turns to it.');
  add('page.list', {}, [], async () => {
    await measured();
    const doc = readOpen();
    return pagesOf(doc).map((sheet) => ({ number: sheet.number, blockId: sheet.blockId, current: sheet.current, title: titleOf(sheet),
      blocks: sheet.blocks.filter((block) => plain(block)).length, panels: doc.panels.filter((panel) => panelOnPage(doc, panel, sheet)).length }));
  }, 'List the pages of the chapter showing (chapter.list has the others), as the user\'s window shows them now: number (the one in the footer), whether it is the one showing, its first heading or line, blockId (the block it begins with), and how many blocks and panels it holds. A page is what the window shows at once, so a page number is where something is for the window now and changes with the window\'s size and settings; to keep hold of a place, keep a block id.');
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
        // Lift the blocks out in document order, then set them down together.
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
      delete doc.blank;
      doc.blockId = at;
      const now = pagesOf(doc).find((item) => item.current);
      return { page: now?.number, ...(a.blockId ? { blockId: a.blockId } : {}), ...(a.panelId ? { panelId: a.panelId } : {}), same: !switched && !before?.blank && before?.number === now?.number };
    }, (found) => found.same);
    if (a.blockId || a.panelId) effect(a.panelId ? { kind: 'panel', id: a.panelId } : { kind: 'block', id: a.blockId }, 'highlight');
    const { same, ...view } = result;
    return view;
  }, 'Go to a place in the book: open a page (page number in the chapter showing), or with blockId (or panelId) open the page that holds that block (or panel) and scroll to it, highlighting it. A block or panel in another chapter opens that chapter. Returns the page now showing.');
  // A fresh page is a place in the view, not in the text: the window turns to the empty page
  // after the chapter's last. Nothing is written; what is typed there goes on at the end of the
  // chapter, and so shows on the page before when that has room.
  add('page.new', {}, [], () => change((doc) => {
    doc.blank = true;
    return { number: pagesOf(doc).length };
  }), 'Turn to a fresh, empty page after the last page of the chapter showing. Nothing is written: text written there (canvas.write with no place) goes on at the end of the chapter.');
  add('page.show', { number: int }, ['number'], async (a) => (await measured(), change((doc) => {
    const sheet = sheetOf(doc, a);
    delete doc.blank;
    doc.blockId = sheet.blockId;
    return { number: sheet.number, ...(sheet.blockId ? { blockId: sheet.blockId } : {}) };
  })), 'Show a page, by number, as the footer of the user\'s window numbers them now (page.list).');
}

module.exports = { registerCanvasWrite, markdownToBlocks, inlineRuns, runsMarkdown, formatted, cutRuns };
