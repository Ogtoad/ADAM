const { canvasRuns } = require('../blocks/canvases.mjs');
// The pages a page number means: the window's. The book stores a chapter as its blocks in order
// and nothing about pages; a page is what the window shows at once (all the columns in view), so
// how much of the text one holds depends on the window, which works its pages out and reports
// them with its measurements (canvas.measure, `pages`: the block each one begins with). A page
// number given to a command, said by the voice or shown in the footer is a number in that list,
// so all three mean the same page.
//
// A page number is where something is for the window now. It is not an address: blocks are, and
// every page here comes with the id of the block it begins with.
//
// A paragraph that does not fit the foot of a page goes on at the top of the next: it is the
// page's where it begins, and the next page is named by the block after it. A canvas begins a
// page of its own.
//
// Pure. doc: { blocks, blockId?, blank? }. reported: the window's last report, [{ first, rest? }], or
// nothing (no window has measured: the chapter is one page). A report may be older than the
// document: a page whose first block is gone is left out, and its text is read with the page
// before it. blank: the window is on the empty page after the last (New page), which holds nothing.
function windowPages(doc, reported) {
  const blocks = doc.blocks ?? [];
  // Where each page begins: at the block it begins with, wherever that block is now. A page the
  // window drew with no block of its own (only boxes of the text that did not fit under the
  // block before them, `start` the place in the text it stands at) is a page too, so the
  // numbers stay the footer's: it begins and ends where the next one begins.
  const starts = new Set([0]);
  const empty = [];
  for (const page of Array.isArray(reported) ? reported : []) {
    if (Number.isInteger(page?.start) && page.start === page.end) { empty.push(Math.min(Math.max(0, page.start), blocks.length)); continue; }
    const at = blocks.findIndex((block) => block.id === page?.first);
    // A page that holds only the rest of a paragraph cut at the foot of the page before
    // (`rest`): the paragraph is that page's, where it begins, so this one holds no block of
    // its own, as a page of boxes does; it stands after the paragraph.
    if (page?.rest && at >= 0) { empty.push(at + 1); continue; }
    if (at > 0) starts.add(at);   // its block is gone: its text is read with the page before
  }
  // A canvas always begins a page of its own (canvases.mjs), whether the window has laid it out
  // yet or not.
  for (const run of canvasRuns(blocks)) starts.add(run.from);
  // An empty one comes before the page that begins where it stands.
  const list = [...[...starts].map((at) => [at, 1]), ...empty.map((at) => [at, 0])]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([at]) => at);
  const at = Math.max(0, blocks.findIndex((block) => block.id === doc.blockId));
  const out = list.map((start, index) => {
    const end = list[index + 1] ?? blocks.length;
    const last = index === list.length - 1;
    return { number: index + 1, start, end, blocks: blocks.slice(start, end),
      // The block the page begins with, and the one the next page begins with.
      blockId: start < end ? blocks[start]?.id ?? null : null, next: blocks[end]?.id ?? null,
      current: !doc.blank && (start < end ? at >= start && at < end : last && at >= start) };
  });
  if (doc.blank) out.push({ number: out.length + 1, start: blocks.length, end: blocks.length, blocks: [], blockId: null, next: null, current: true, blank: true });
  return out;
}
// The page a block is on.
const pageOfBlock = (pages, blockId) => pages.find((item) => item.blocks.some((block) => block.id === blockId)) ?? null;
// Whether a panel is on a page: a panel on the text is on the page that holds its block (one
// with no block, or whose block is gone, is on the first page); a pinned one is on every page.
const panelOnPage = (doc, panel, page) => {
  if (panel.placement.kind !== 'page') return false;
  const anchored = (doc.blocks ?? []).some((block) => block.id === panel.placement.blockId);
  return anchored ? page.blocks.some((block) => block.id === panel.placement.blockId) : page.start === 0 && !page.blank;
};

// Where a panel made on the page showing comes when nobody said where: after the last block of
// that page with something in it (its last block when none has), as a box in the text
// (renderer/anchors.mjs: flow, rank), after the boxes that block already has. Nothing when the
// page has no block.
function boxAfterText(doc, reported) {
  // On the empty page after the last (New page) there is no block: it goes after the last text.
  const pages = windowPages(doc, reported);
  const shown = doc.blank ? pages.filter((item) => !item.blank).at(-1) : pages.find((item) => item.current);
  const blocks = shown?.blocks ?? [];
  const filled = (block) => block.kind === 'image' || block.kind === 'math' || block.kind === 'table' || (block.runs ?? []).some((run) => run.text);
  const anchor = blocks.findLast(filled) ?? blocks.at(-1);
  if (!anchor) return {};
  const ranks = doc.panels.filter((panel) => panel.placement?.kind === 'page' && panel.placement.blockId === anchor.id && panel.placement.flow === 'after')
    .map((panel) => panel.placement.rank ?? 0);
  return { blockId: anchor.id, flow: 'after', rank: ranks.length ? Math.max(...ranks) + 1 : 0 };
}

// The block a new panel on the text is anchored to: the reader's, or on the empty page after the
// last (where the window's own placement puts it too) the last block. Whoever places it there
// also turns from the empty page to where it is (delete doc.blank), so the user sees it.
const anchorOf = (doc) => (doc.blank ? doc.blocks?.at(-1)?.id : doc.blockId) ?? null;

module.exports = { windowPages, pageOfBlock, panelOnPage, boxAfterText, anchorOf };
