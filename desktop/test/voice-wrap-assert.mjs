// Checks the page text against the voice widget as it is on screen, from the line boxes the
// browser actually drew. Every function here runs inside the renderer (in the Vite preview with
// `await import('/test/voice-wrap-assert.mjs')`, in the app through executeJavaScript with the
// function's source), so each one is self-contained: no imports, no outside names.
//
// wrapReport() reads every line of text in the columns, character by character, and answers:
// - intersecting: lines whose glyphs touch the widget's shape (head or stem). Must be none.
// - unmet: lines that end early (the next line's first word would have fitted) without the
//   widget's shape, grown by the clear space, being anywhere beside them. Must be none: only
//   what collides with the widget may move.
// - heldAway: lines beside the widget that end so far from it that the next word would have
//   fitted before the clear space began. Must be none: the wrap is tight.
// The widget's shape is read from the page too, not from voice-wrap.mjs: the head is the
// widget's own box, the stem is the log's box down to the foot, whenever the log shows a line.
export function wrapReport({ gap = 6, slack = 4 } = {}) {
  const voice = document.querySelector('#canvas > .voice[data-floating="true"]');
  if (!voice) return { error: 'no floating voice widget' };
  const box = voice.getBoundingClientRect();
  const head = { cx: box.left + box.width / 2, cy: box.top + box.height / 2, r: box.width / 2 };
  const log = voice.querySelector('.voice-log');
  const shown = log && getComputedStyle(log).display !== 'none' && [...log.children].some((li) => li.getClientRects().length);
  let stem = null;
  if (shown) {
    const frame = log.getBoundingClientRect();
    const foot = voice.querySelector('.voice-log-foot')?.getBoundingClientRect();
    stem = { left: frame.left, right: frame.right, top: head.cy, bottom: Math.max(frame.bottom, foot?.height ? foot.bottom : -Infinity) };
  }
  // The shape's horizontal extent over a band of heights, grown by `grow` px all round.
  const extent = (top, bottom, grow) => {
    let left = Infinity, right = -Infinity;
    const R = head.r + grow;
    const near = Math.max(top, Math.min(bottom, head.cy));
    const dy = Math.abs(near - head.cy);
    if (dy <= R) { const half = Math.sqrt(R * R - dy * dy); left = head.cx - half; right = head.cx + half; }
    if (stem && bottom >= stem.top - grow && top <= stem.bottom + grow) { left = Math.min(left, stem.left - grow); right = Math.max(right, stem.right + grow); }
    return right > left ? { left, right } : null;
  };
  const meets = (rect, grow) => { const span = extent(rect.top, rect.bottom, grow); return !!span && rect.right > span.left && rect.left < span.right; };

  const lines = [];
  for (const column of document.querySelectorAll('#canvas > .column')) {
    const view = column.getBoundingClientRect();
    for (const block of column.querySelectorAll(':scope > .block')) {
      const style = getComputedStyle(block);
      const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
      const frame = block.getBoundingClientRect();
      const contentLeft = frame.left + (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.borderLeftWidth) || 0);
      const contentRight = frame.right - (Number.parseFloat(style.paddingRight) || 0) - (Number.parseFloat(style.borderRightWidth) || 0);
            // Every character with its box, in order.
      const chars = [];
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.data.length; i++) {
          range.setStart(node, i); range.setEnd(node, i + 1);
          // Where the browser hyphenates a word itself (macOS has the dictionaries), the letter after
          // the break has two boxes: the hyphen drawn at the end of the line above, then its own.
          // Its own is the last one with any width.
          const rects = [...range.getClientRects()];
          const rect = rects.filter((item) => item.height && item.width).at(-1) ?? rects[0];
          if (!rect || !rect.height) continue;
          // An inline box's own padding (a code span's) belongs to the line, not to a float.
          const parent = node.parentElement !== block ? getComputedStyle(node.parentElement) : null;
          const lead = parent && i === 0 ? (Number.parseFloat(parent.paddingLeft) || 0) + (Number.parseFloat(parent.borderLeftWidth) || 0) : 0;
          const tail = parent && i === node.data.length - 1 ? (Number.parseFloat(parent.paddingRight) || 0) + (Number.parseFloat(parent.borderRightWidth) || 0) : 0;
          chars.push({ ch: node.data[i], left: rect.left - lead, right: rect.right + tail, top: rect.top, bottom: rect.bottom });
        }
      }
      // Grouped into lines in reading order: a new line starts where the text steps down by a good
      // part of a line. (Stepping back left is not asked for: beside a shape that widens downwards
      // each line starts further right than the one above, and two lines taken as one would seem
      // to reach into the shape.)
      const ordered = [];
      let prev = null;
      for (const c of chars) {
        if (!prev || c.top > prev.top + lineHeight * .5) ordered.push([]);
        ordered.at(-1).push(c);
        prev = c;
      }
      const align = style.textAlign;
      ordered.forEach((list, index) => {
        const ink = list.filter((c) => /\S/.test(c.ch));
        if (!ink.length) return;
        const glyphs = { left: Math.min(...ink.map((c) => c.left)), right: Math.max(...ink.map((c) => c.right)), top: Math.min(...ink.map((c) => c.top)), bottom: Math.max(...ink.map((c) => c.bottom)) };
        if (glyphs.bottom < view.top || glyphs.top > view.bottom) return;   // scrolled out of sight
        // The line box: a line-height centred on the text (a code span can make a line taller
        // than the rest, so counting line-heights from the top of the block drifts).
        const middle = (glyphs.top + glyphs.bottom) / 2;
        const band = { top: middle - lineHeight / 2, bottom: middle + lineHeight / 2 };
        const next = ordered[index + 1];
        let wanted = null;   // what the next line's first word would need on this line
        if (next) {
          const word = [];
          for (const c of next) { if (/\s/.test(c.ch)) { if (word.length) break; continue; } word.push(c); }
          const space = list.find((c) => c.ch === ' ')?.right - list.find((c) => c.ch === ' ')?.left || lineHeight * .25;
          // A word broken across the two lines (hyphenated) says nothing about room.
          const broken = /\S/.test(list.at(-1).ch) && word.length && /[\p{L}\p{N}]/u.test(list.at(-1).ch) && !list.some((c) => c.ch === '­');
          if (word.length && !broken) wanted = space + Math.max(...word.map((c) => c.right)) - Math.min(...word.map((c) => c.left));
        }
        lines.push({ text: list.map((c) => c.ch).join('').trim().slice(0, 48), glyphs, band, contentLeft, contentRight, wanted, align, column: column.dataset.column,
          next: next ? next.map((c) => c.ch).join('').trim().slice(0, 24) : null, font: style.fontFamily.slice(0, 60) });
      });
    }
  }
  const intersecting = [];
  const unmet = [];
  const heldAway = [];
  let clearance = Infinity;
  for (const line of lines) {
    const { glyphs, band } = line;
    if (meets(glyphs, 0)) intersecting.push(line);
    const span = extent(glyphs.top, glyphs.bottom, 0);
    if (span) clearance = Math.min(clearance, glyphs.right <= span.left ? span.left - glyphs.right : glyphs.left >= span.right ? glyphs.left - span.right : 0);
    if (line.wanted === null || !['left', 'start'].includes(line.align)) continue;
    const startsLate = glyphs.left > line.contentLeft + slack;
    const endsEarly = glyphs.right + line.wanted < line.contentRight - slack;
    const beside = meets({ top: band.top, bottom: band.bottom, left: line.contentLeft, right: line.contentRight }, gap + slack);
    if ((startsLate || endsEarly) && !beside) unmet.push(line);
    // Beside the widget: the next word would have fitted before the shape's clear space began.
    const near = extent(band.top, band.bottom, gap);
    if (endsEarly && near && near.left > glyphs.right && glyphs.right + line.wanted < Math.min(near.left, line.contentRight) - slack) heldAway.push({ ...line, room: Math.round(near.left - glyphs.right) });
  }
  const brief = (list) => list.map((line) => ({ text: line.text, column: line.column, top: Math.round(line.glyphs.top), left: Math.round(line.glyphs.left), right: Math.round(line.glyphs.right), ...(line.room ? { room: line.room, wanted: Math.round(line.wanted) } : {}) }));
  return {
    lines: lines.length,
    beside: lines.filter((line) => meets({ top: line.band.top, bottom: line.band.bottom, left: line.contentLeft, right: line.contentRight }, gap)).length,
    head: { cx: Math.round(head.cx), cy: Math.round(head.cy), r: Math.round(head.r) },
    stem: stem && { left: Math.round(stem.left), right: Math.round(stem.right), bottom: Math.round(stem.bottom) },
    clearance: Number.isFinite(clearance) ? Math.round(clearance * 10) / 10 : null,
    // An unmet line with what decided it: where its block's text may reach, what the next line's
    // first word needed, how that line begins, and the face (line breaks differ between systems).
    intersecting: brief(intersecting), heldAway: brief(heldAway),
    unmet: brief(unmet).map((item, index) => ({ ...item, contentLeft: Math.round(unmet[index].contentLeft), contentRight: Math.round(unmet[index].contentRight), wanted: Math.round(unmet[index].wanted * 10) / 10, next: unmet[index].next, font: unmet[index].font })),
    ok: !intersecting.length && !unmet.length && !heldAway.length,
  };
}

// The page the wrap is checked on: two columns' worth of real text on both sides of the widget,
// with headings, lists and code spans.
export function wrapPageBlocks() {
  const run = (text, marks = []) => ({ text, marks });
  let n = 0;
  const block = (kind, runs) => ({ id: 'wrapcheck.' + (++n), kind, align: 'left', runs: Array.isArray(runs) ? runs : [run(runs)] });
  const prose = [
    'The layout keeps every block whole where it can and splits it where it must, carrying its marks and alignment across the break so a paragraph reads the same on either side.',
    [run('A block that changes is measured again with '), run('canvas.measure', ['code']), run(' and the page settles once, rather than jumping as each line arrives in the log beside it.')],
    'Writing beside a floating object is the oldest problem in setting type: the lines must come as close as the shape allows and no closer, and none may slip beneath it.',
    [run('The wrap is reserved for '), run('the whole stem', ['italic']), run(' of the widget, so a new line in its log never moves a word of the page; only '), run('Show', ['bold']), run(' and expansion change it.')],
    'Long words such as Donaudampfschifffahrtsgesellschaftskapitän and internationalisation test what happens when a word meets the edge of a curve at the wrong moment.',
  ];
  const blocks = [];
  for (let section = 1; section <= 8; section++) {
    blocks.push(block(section % 2 ? 'heading1' : 'heading2', ['Around the keyhole', 'Lines that make way', 'What the stem keeps', 'Margins and notches'][(section - 1) % 4]));
    for (const text of prose) blocks.push(block('paragraph', text));
    blocks.push(block('listItem', [run('Each item of a list wraps like prose, '), run('wrapAround()', ['code']), run(' shapes the float.')]));
    blocks.push(block('listItem', 'A second item, long enough to run over two or three lines in a column of ordinary width.'));
    blocks.push(block('listItem', [run('Code spans such as '), run('voiceShape(size)', ['code']), run(' keep their padding.')]));
  }
  return blocks;
}

// Make a page of that text the one shown, and put the widget at placement `at` ({x, y} as
// fractions of the canvas, or null for its default place on the gutter), with its Show level and
// expansion. Works on the app's host and on the mock bridge alike.
export async function showWrapPage({ at = null, show = 'essential', logExpanded = false, blocks } = {}) {
  // The page saves its own changes too: on a revision conflict, read again and retry.
  for (let attempt = 0; ; attempt++) {
    const doc = await window.adam.call('canvas.read', {});
    const { book, chapters, bookId, chapterId, locked, ...canvas } = doc;
    // The same full page each time: the app moves text that overflows a page on to the next
    // one, so what an earlier placement pushed out is gathered back first.
    const ours = (b) => String(b.id).startsWith('wrapcheck.');
    canvas.pages = canvas.pages.map((item) => ({ ...item, blocks: item.blocks.filter((b) => !ours(b)) }))
      .filter((item) => item.blocks.length || item.id === 'page.wrapcheck');
    let page = canvas.pages.find((item) => item.id === 'page.wrapcheck');
    if (!page) { page = { id: 'page.wrapcheck', blocks: [] }; canvas.pages.push(page); }
    page.blocks = structuredClone(blocks);
    canvas.pageId = page.id;
    canvas.panels = canvas.panels.map((panel) => {
      if (panel.kind !== 'voice') return panel;
      const { x, y, ...placement } = panel.placement;
      return { ...panel, placement: at ? { ...placement, x: at.x, y: at.y } : placement, config: { ...panel.config, show, logExpanded } };
    });
    try {
      const saved = await window.adam.call('canvas.save', { baseRevision: doc.revision, canvas: { ...canvas, ...(chapterId ? { chapterId } : {}) } });
      window.__mockAdam?.emit({ type: 'canvas.updated', payload: { revision: saved.revision } });
      break;
    } catch (error) {
      if (attempt >= 5 || !/conflict/i.test(error.message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  // Wait for the page to be drawn and the wrap to settle on it.
  const sameShape = () => [...document.querySelectorAll('#canvas .voice-wrap')].map((node) => node.hidden ? '' : node.style.shapeOutside + node.style.height).join('|');
  const where = () => { const node = document.querySelector('#canvas > .voice'); return node ? node.style.left + node.style.top + node.style.getPropertyValue('--voice-tail') : ''; };
  const before = where();
  // The save is read back and drawn asynchronously; give it time to start before looking for rest.
  for (let tries = 0; tries < 20 && where() === before; tries++) await new Promise((resolve) => setTimeout(resolve, 50));
  await new Promise((resolve) => setTimeout(resolve, 600));
  for (let tries = 0, last = null, still = 0; tries < 80; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 80));
    const ready = document.querySelector('[data-block-id="wrapcheck.1"]') && document.querySelector('#canvas > .voice')?.querySelector('.voice-control')?.dataset.show === show;
    const now = sameShape() + where();
    still = ready && now === last ? still + 1 : 0;
    last = now;
    if (still >= 6) return true;
  }
  return false;
}
