// A chapter's stored pages, as the page-by-page layout left them, made into flowing text
// (docs/plan-flowing-text.md, decision 2). The layout used to cut a page in two whenever its
// text did not fit the window, and to split the paragraph at the edge into two blocks that
// share a logicalId. Now that the window works its pages out itself, those cuts mean nothing:
//
//   - the two halves of a split paragraph are one block again (the first half's)
//   - a page begins only where the text has a title (a heading1 first on the page); every other
//     boundary goes, and the text flows on
//   - the empty lines a page ended with, kept there to write on, go with its boundary
//   - a panel that was on a page is anchored to the block that page began with, so it is shown
//     with the same text as before; the place the reader was at is that block for their page
//
// Which boundaries the user made on purpose cannot be told from the ones layout made (a whole
// block carried over leaves no trace), which is why a title is the only one kept.
//
// Pure. pages: [{ id, blocks }] in order. panels: [{ id, pageId, blockId? }], those on these
// pages. pageId: the page showing. Returns { pages, panels: [{ id, pageId, blockId }], pageId,
// blockId, joined, dropped } (joined: paragraphs put together; dropped: boundaries gone).
const blank = (block) => block.kind !== 'image' && block.kind !== 'table' && !(block.runs ?? []).some((run) => run.text);
const sameRun = (a, b) => JSON.stringify({ ...a, text: '' }) === JSON.stringify({ ...b, text: '' });
const joinRuns = (first, second) => {
  const runs = structuredClone(first ?? []);
  for (const run of second ?? []) {
    const last = runs.at(-1);
    if (last && sameRun(last, run)) last.text += run.text;
    else runs.push(structuredClone(run));
  }
  return runs;
};

function flow(pages, { panels = [], pageId = null } = {}) {
  const out = [];              // the pages that are left
  const became = new Map();    // an old page's id -> the block it began with, after joining (null: it had none)
  const waiting = [];          // old pages that held no text, until a block comes that they can stand for
  let joined = 0, dropped = 0;
  for (const [index, page] of pages.entries()) {
    const blocks = page.blocks.map((block) => { const { logicalId, ...rest } = block; return { ...rest, ...(logicalId ? { half: logicalId } : {}) }; });
    const previous = out.at(-1);
    const first = blocks[0];
    const last = previous?.blocks.at(-1);
    // The paragraph the boundary cut: its second half goes back onto its first.
    const cut = Boolean(first?.half && last?.half === first.half && first.kind === last.kind && Array.isArray(first.runs) && Array.isArray(last.runs));
    const title = first?.kind === 'heading1';
    if (index === 0 || (title && !cut)) {
      // Kept as a page of its own, unless it holds nothing at all and is not the only one.
      if (blocks.every(blank) && index > 0) { dropped++; waiting.push(page.id); continue; }
      out.push({ id: page.id, blocks });
      became.set(page.id, blocks[0]?.id ?? null);
      for (const id of waiting.splice(0)) became.set(id, blocks[0]?.id ?? null);
      continue;
    }
    dropped++;
    if (blocks.every(blank)) { waiting.push(page.id); continue; }
    // The empty lines the page before ended with go, when text follows them on this one.
    if (!cut) while (previous.blocks.length > 1 && blank(previous.blocks.at(-1)) && !previous.blocks.at(-1).half) previous.blocks.pop();
    if (cut) {
      const head = previous.blocks.at(-1);
      head.runs = joinRuns(head.runs, first.runs);
      blocks.shift();
      joined++;
      became.set(page.id, head.id);
    } else became.set(page.id, first.id);
    for (const id of waiting.splice(0)) became.set(id, became.get(page.id));
    previous.blocks.push(...blocks);
  }
  // Pages with no text after the last text: they stand for the last block there is.
  const end = out.at(-1)?.blocks.at(-1)?.id ?? null;
  for (const id of waiting) became.set(id, end);
  for (const page of out) page.blocks = page.blocks.map(({ half, ...block }) => block);
  const home = new Map(out.flatMap((page) => page.blocks.map((block) => [block.id, page.id])));
  const place = (old, anchor) => {
    const blockId = anchor && home.has(anchor) ? anchor : became.get(old) ?? null;
    return { pageId: home.get(blockId) ?? out[0]?.id ?? null, blockId };
  };
  const shown = place(pageId, null);
  return {
    pages: out,
    panels: panels.filter((panel) => became.has(panel.pageId)).map((panel) => ({ id: panel.id, ...place(panel.pageId, panel.blockId) })),
    pageId: shown.pageId, blockId: shown.blockId, joined, dropped,
  };
}

module.exports = { flow };
