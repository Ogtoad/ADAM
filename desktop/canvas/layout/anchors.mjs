// A box in the text (docs/plan-flowing-text.md, "a fixed page"): a panel that stands by itself is
// anchored to a paragraph and comes right after it in the order of the text, so it moves with
// that paragraph and layout puts it where the text has got to. Where it was dropped decides the
// paragraph once, at the drop; after that only the order counts. Its placement says so:
//   blockId  the paragraph
//   flow     'after' it; or 'before' it, for a box dropped above the first paragraph of its page,
//            which has no paragraph above it on that page to come after
//   rank     its turn among the boxes of the same paragraph and side (the lower first)
//   starts   the column of its page it starts, when it was dropped in one the text had not reached
// A panel without `flow` is placed the old way, at a height in a column. No DOM here.

export const flows = placement => placement?.kind === 'page' && (placement.flow === 'after' || placement.flow === 'before');

// The paragraph a box dropped at height y in a column is anchored to: the last one in the order
// of the text that starts at or above the drop. `blocks`: the page's blocks in order as they are
// laid out, { id, column (on the page, from 1), top, wide (it spans the page and ends the band
// of columns above it) }. Within a band the column to the left comes wholly before the one
// dropped in; a band that begins below the drop comes after it.
export function anchorFor(blocks, column, y) {
  let found = null;
  let open = true;
  for (const block of blocks) {
    if (block.wide) {
      open = block.top <= y;
      if (open) found = block.id;
    } else if (open && (block.column < column || (block.column === column && block.top <= y))) found = block.id;
  }
  if (found) return { blockId: found, flow: 'after' };
  return { ...(blocks[0] ? { blockId: blocks[0].id } : {}), flow: 'before' };
}

// The rank of a box dropped among the boxes its paragraph already has: `siblings` are those,
// { rank, column, top } as they are laid out (column 0: not on the page showing, which counts as
// after the drop). The upper comes first, and the left column before the right.
export function rankAmong(siblings, column, y) {
  const sorted = [...siblings].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  const later = sorted.findIndex(box => !box.column || box.column > column || (box.column === column && box.top > y));
  const before = later === -1 ? sorted.at(-1) : sorted[later - 1];
  const after = later === -1 ? undefined : sorted[later];
  if (!before && !after) return 0;
  if (!after) return (before.rank ?? 0) + 1;
  if (!before) return (after.rank ?? 0) - 1;
  return ((before.rank ?? 0) + (after.rank ?? 0)) / 2;
}

// A stored page as the fill goes through it: its blocks in order, each with the boxes anchored
// before and after it. `boxes`: the panels in the text of this page, { id, placement }. A box
// whose paragraph is not on the page comes first. Every entry has `index`: a block's own, a
// box's that of the block that follows it (the number of blocks when none does).
export function flowItems(blocks, boxes) {
  const at = new Map(blocks.map((block, index) => [block.id, index]));
  const before = blocks.map(() => []);
  const after = blocks.map(() => []);
  const first = [];
  for (const panel of boxes) {
    const index = at.get(panel.placement.blockId);
    if (index === undefined) first.push(panel);
    else (panel.placement.flow === 'before' ? before : after)[index].push(panel);
  }
  const turn = (a, b) => ((a.placement.rank ?? 0) - (b.placement.rank ?? 0)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const items = first.sort(turn).map(panel => ({ panel, index: 0 }));
  blocks.forEach((block, index) => {
    for (const panel of before[index].sort(turn)) items.push({ panel, index });
    items.push({ block, index });
    for (const panel of after[index].sort(turn)) items.push({ panel, index: index + 1 });
  });
  return items;
}
