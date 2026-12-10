// What moves when a block of text is Ctrl-dragged, and where it lands. Text is an outline as
// Markdown has it: a heading stands over what follows it, a list item over the items nested in it.
//
//   a block among several selected   the selected blocks, as they stand
//   a heading                        it and everything after it up to the next heading of its rank
//                                    or above (a title takes its whole part; a heading stops at
//                                    the next heading or title), without the empty lines that end it
//   a list item                      it and the items nested under it
//   anything else                    itself
//   alone (Alt held)                 itself, whatever it is
//
// Pure, for tests; moves.mjs wires it to the page.
import { isBlank } from '../blocks/document.mjs';
import { levelOf } from '../blocks/lists.mjs';

const RANK = { heading1: 1, heading2: 2 };

// blocks: the page's blocks in order. Returns the ids that move with block `id`, in page order.
export function moveSet(blocks, id, { selected = [], alone = false } = {}) {
  const at = blocks.findIndex(block => block.id === id);
  if (at === -1) return [];
  if (selected.length > 1 && selected.includes(id)) return blocks.filter(block => selected.includes(block.id)).map(block => block.id);
  if (alone) return [id];
  const block = blocks[at];
  let end = at + 1;
  const rank = RANK[block.kind];
  if (rank) {
    while (end < blocks.length && !(RANK[blocks[end].kind] <= rank)) end++;
    while (end > at + 1 && isBlank(blocks[end - 1])) end--;
  } else if (block.kind === 'listItem') {
    const level = levelOf(block);
    while (end < blocks.length && blocks[end].kind === 'listItem' && levelOf(blocks[end]) > level) end++;
  }
  return blocks.slice(at, end).map(item => item.id);
}

// Whether dropping the set before block `before` (null: the end) would leave the page as it is:
// onto one of its own blocks, or, for blocks that stand together, right after them.
export function staysPut(blocks, ids, before) {
  const places = ids.map(id => blocks.findIndex(block => block.id === id));
  const together = places.every((place, index) => place !== -1 && (index === 0 || place === places[index - 1] + 1));
  return ids.includes(before) || (together && before === (blocks[places.at(-1) + 1]?.id ?? null));
}

// Takes the set out of `from` and puts it into `into` (the same array, or another page's) before
// block `before`; null: at the end; 'end': after the writing, before the empty lines that end it.
// A block of the set as `before` means where the set already is. Only the order changes: where
// the blocks then stand is the layout's to say. Returns whether anything changed; nothing is
// changed when it did not.
export function relocate(from, into, ids, before) {
  if (!ids.length) return false;
  const moving = from.filter(block => ids.includes(block.id));
  if (moving.length !== ids.length) return false;
  if (ids.includes(before)) {
    if (from !== into) return false;
    before = into.slice(into.findIndex(block => block.id === before)).find(block => !ids.includes(block.id))?.id ?? null;
  }
  if (before !== null && before !== 'end' && !into.some(block => block.id === before)) return false;
  const was = JSON.stringify([from, into]);
  for (const block of moving) from.splice(from.indexOf(block), 1);
  let at = into.length;
  if (before === 'end') while (at > 0 && isBlank(into[at - 1])) at--;
  else if (before !== null) at = into.findIndex(block => block.id === before);
  into.splice(at, 0, ...moving);
  return JSON.stringify([from, into]) !== was;
}
