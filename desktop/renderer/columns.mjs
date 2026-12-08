// Writing in the column that was clicked (main.mjs). The page's text is one flow through the
// columns, so a column the text has not reached holds no block: there is nothing in it for the
// caret to be in. A click there used to leave the browser's caret in the bare column, and the
// first key was cancelled and the caret sent to the end of the text, in another column.
// Here is what a click in a column means instead; it needs no DOM.
//
// A block may say which column it starts in (`column`, 1 to MAX_COLUMN): the text before it ends
// where it is and this block begins at the top of that column, or further on when the text has
// already passed it. A block made by a click in an empty column carries it.

const MAX_COLUMN = 8;

// The column a block asks to start in, or 0 when it follows the text before it.
export function startColumn(block) {
  const column = Number(block?.column);
  return Number.isInteger(column) && column >= 1 && column <= MAX_COLUMN ? column : 0;
}

// Whether a block spans both columns of its page (`span: 2`): the text before it ends above it,
// level in both columns, and the text after it goes on in two columns beneath. A table is as
// wide as its content asks, not as it is marked.
export function spansPage(block) {
  return block?.span === 2 && block.kind !== 'table';
}

// What a click at height y in a column means, from the page's blocks in order as they are laid
// out: { id, column (the one it is in), top, bottom, text (it takes a caret), blank, start (the
// column it asks to start in, or 0) }.
//   { caret: id, at }           the caret goes into this block of the column, the nearest to the
//                               click: at its 'start' (the click was above it), its 'end' (below
//                               it) or the 'point' clicked
//   { insert: index, start, drop }
//                               a new block is made before blocks[index] (or at the end): it
//                               starts in column `start` (0: it follows the block before it, which
//                               is already in the column), and the blocks in `drop` go (ids)
// `drop` holds the empty blocks earlier clicks left behind: a blank block that asks for a column
// and has nothing after it for that column, so taking it away moves no text.
export function columnClick(blocks, column, y = 0) {
  const here = blocks.filter(block => block.column === column && block.text);
  if (here.length) {
    const distance = block => y < block.top ? block.top - y : y > block.bottom ? y - block.bottom : 0;
    const nearest = here.reduce((best, block) => distance(block) < distance(best) ? block : best);
    return { caret: nearest.id, at: y < nearest.top ? 'start' : y > nearest.bottom ? 'end' : 'point' };
  }
  const later = blocks.findIndex(block => block.column > column);
  const index = later === -1 ? blocks.length : later;
  const start = blocks.some(block => block.column === column) ? 0 : column;
  const after = [...blocks.slice(0, index), { start }, ...blocks.slice(index)];
  const drop = after.filter((block, at) => block.id && block.blank && block.start &&
    (at === after.length - 1 || after[at + 1].start)).map(block => block.id);
  return { insert: index, start, drop };
}

// The block of a column a caret goes to when it was found outside every block (a key pressed
// with the selection in the bare column, or in the page itself): the last one that takes a
// caret in that column, otherwise the last on the page. `blocks` as for columnClick; null when
// the page has no such block.
export function caretHome(blocks, column) {
  const text = blocks.filter(block => block.text);
  return (text.findLast(block => block.column === column) ?? text.at(-1))?.id ?? null;
}
