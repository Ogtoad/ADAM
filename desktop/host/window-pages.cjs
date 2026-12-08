// The pages a page number means: the window's (docs/plan-flowing-text.md, decision 4). What the
// document stores is text with page breaks; how much of it one page shows depends on the window,
// which works its pages out and reports them with its measurements (canvas.measure, `sheets`:
// each page's stored page and first block). A page number given to a command, said by the voice
// or shown in the footer is a number in that list, so all three mean the same page.
//
// A page number is where something is for the window now. It is not an address: blocks are, and
// every page here comes with the id of the block it begins with.
//
// Pure. doc: { pages: [{ id, blocks }], pageId, blockId? }. reported: the window's last report,
// [{ pageId, first }], or nothing (no window has measured: each stored page is one page). A
// report may be older than the document: a page whose first block is gone, or has moved to
// another stored page, is left out, and its text is read with the page before it.
function windowPages(doc, reported) {
  const out = [];
  for (const page of doc.pages) {
    const starts = new Set([0]);
    for (const sheet of Array.isArray(reported) ? reported : []) {
      if (sheet?.pageId !== page.id) continue;
      const at = page.blocks.findIndex((block) => block.id === sheet.first);
      if (at > 0) starts.add(at);
    }
    const list = [...starts].sort((a, b) => a - b);
    list.forEach((start, index) => out.push({ page, start, end: list[index + 1] ?? page.blocks.length }));
  }
  const shown = doc.pages.find((page) => page.id === doc.pageId);
  const at = Math.max(0, shown?.blocks.findIndex((block) => block.id === doc.blockId) ?? 0);
  return out.map((item, index) => ({
    number: index + 1, pageId: item.page.id, page: item.page, start: item.start, end: item.end,
    blocks: item.page.blocks.slice(item.start, item.end),
    // The block the page begins with, and the one the next page of the same stored page begins with.
    blockId: item.page.blocks[item.start]?.id ?? null, next: item.page.blocks[item.end]?.id ?? null,
    current: item.page === shown && at >= item.start && (at < item.end || item.end === item.start),
  }));
}
// The page a block is on; the first page of a stored page (by id).
const pageOfBlock = (pages, blockId) => pages.find((item) => item.blocks.some((block) => block.id === blockId)) ?? null;
const pageOfStored = (pages, pageId) => pages.find((item) => item.pageId === pageId) ?? null;

// Where a panel made on the page showing comes when nobody said where: after the last block of
// that page with something in it (its last block when none has), as a box in the text
// (renderer/anchors.mjs: flow, rank), after the boxes that block already has. Nothing when the
// page has no block.
function boxAfterText(doc, reported) {
  const shown = windowPages(doc, reported).find((item) => item.current);
  const blocks = shown?.blocks ?? [];
  const filled = (block) => block.kind === 'image' || block.kind === 'math' || block.kind === 'table' || (block.runs ?? []).some((run) => run.text);
  const anchor = blocks.findLast(filled) ?? blocks.at(-1);
  if (!anchor) return {};
  const ranks = doc.panels.filter((panel) => panel.placement?.kind === 'page' && panel.placement.blockId === anchor.id && panel.placement.flow === 'after')
    .map((panel) => panel.placement.rank ?? 0);
  return { blockId: anchor.id, flow: 'after', rank: ranks.length ? Math.max(...ranks) + 1 : 0 };
}

module.exports = { windowPages, pageOfBlock, pageOfStored, boxAfterText };
