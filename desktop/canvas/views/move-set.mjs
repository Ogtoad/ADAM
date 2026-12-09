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
import { startColumn } from '../layout/columns.mjs';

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
// onto one of its own blocks, or, for blocks that stand together, right after them. With
// `column` given (the column the set would start, 0 for none: see relocate), the set must also
// start the column it already starts.
export function staysPut(blocks, ids, before, column) {
  const places = ids.map(id => blocks.findIndex(block => block.id === id));
  const together = places.every((place, index) => place !== -1 && (index === 0 || place === places[index - 1] + 1));
  const same = ids.includes(before) || (together && before === (blocks[places.at(-1) + 1]?.id ?? null));
  if (!same || column === undefined) return same;
  return startColumn(blocks.find(block => block.id === ids[0])) === column;
}

// Takes the set out of `from` and puts it into `into` (the same array, or another page's) before
// block `before`; null: at the end; 'end': after the writing, before the empty lines that end it.
// A block of the set as `before` means where the set already is (only what it starts changes).
//
// A block may start a column (`column`, columns.mjs). That mark says where the text breaks, so
// it stays with the place and not with the block that happened to carry it:
//   - the set takes none of its marks along; the block left behind after it takes over the last
//     of them (unless it has its own), so what stood under the set stays in its column
//   - `column`: the set starts that column where it lands (a drop at the top of a column that a
//     block starts, or into a column the text has not reached). The block it lands before, when
//     it started that same column, now follows the set.
// Returns whether anything changed; nothing is changed when it did not.
export function relocate(from, into, ids, before, { column = 0 } = {}) {
  if (!ids.length) return false;
  const moving = from.filter(block => ids.includes(block.id));
  if (moving.length !== ids.length) return false;
  if (ids.includes(before)) {
    if (from !== into) return false;
    before = into.slice(into.findIndex(block => block.id === before)).find(block => !ids.includes(block.id))?.id ?? null;
  }
  if (before !== null && before !== 'end' && !into.some(block => block.id === before)) return false;
  const was = JSON.stringify([from, into]);
  let left = 0;
  for (const block of from) {
    if (ids.includes(block.id)) { left = startColumn(block) || left; delete block.column; }
    else { if (left && !startColumn(block)) block.column = left; left = 0; }
  }
  for (const block of moving) from.splice(from.indexOf(block), 1);
  let at = into.length;
  if (before === 'end') while (at > 0 && isBlank(into[at - 1])) at--;
  else if (before !== null) at = into.findIndex(block => block.id === before);
  if (column) {
    moving[0].column = column;
    if (startColumn(into[at]) === column) delete into[at].column;
  }
  into.splice(at, 0, ...moving);
  return JSON.stringify([from, into]) !== was;
}
