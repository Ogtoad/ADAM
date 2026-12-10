// Writing in the column that was clicked (main.mjs). The page's text is one flow through the
// columns, so a column the text has not reached holds no block: there is nothing in it for the
// caret to be in. A click there used to leave the browser's caret in the bare column, and the
// first key was cancelled and the caret sent to the end of the text, in another column.
// Here is what a click in a column means instead; it needs no DOM.
//
// Nothing about where a block is gets stored: not its page, not its column, not its height. The
// layout puts each block at the first place after the block before it where it fits, in the
// window and settings it is drawn in. So a click on bare page does not say where the new text
// stands; it says where in the order it goes: after the text that comes before the click.

// Whether a block spans both columns of its page (`span: 2`): the text before it ends above it,
// level in both columns, and the text after it goes on in two columns beneath. A table is as
// wide as its content asks, not as it is marked.
// Any block: text, a heading, an image, maths or a table. (A table with no span of its own
// takes the columns its width needs, main.mjs placeWide; span 1 keeps it to one column, where
// it scrolls sideways.)
export function spansPage(block) {
  return block?.span === 2;
}

// What a click at height y in a column means, from the page's blocks in order as they are laid
// out: { id, column (the one it is in, on its page), top, bottom, text (it takes a caret), blank,
// wide (it spans the page, laid over its columns) }.
//   { caret: id, at }   the caret goes into this block of the column, the one at the click or
//                       within a few pixels of it: at its 'start' (the click was above it), its
//                       'end' (below it) or the 'point' clicked. An empty line that the click
//                       would write after takes the caret too, at its end.
//   { insert: index }   a new block is made before blocks[index] (or at the end): after the
//                       last block that comes before the click in the order of the text
export function columnClick(blocks, column, y = 0) {
  const near = blocks.find(block => block.column === column && block.text && !block.wide && y >= block.top - 6 && y <= block.bottom + 6);
  if (near) return { caret: near.id, at: y < near.top ? 'start' : y > near.bottom ? 'end' : 'point' };
  // What comes before the click: within a band of columns the columns to the left wholly, and
  // what is above it in its own; a block that spans the page begins a band, and a band that
  // begins below the click comes after it.
  let index = -1;
  let open = true;
  blocks.forEach((block, at) => {
    if (block.wide) { open = block.top <= y; if (open) index = at; }
    else if (open && (block.column < column || (block.column === column && block.top <= y))) index = at;
  });
  const before = blocks[index];
  if (before?.text && before.blank) return { caret: before.id, at: 'end' };
  return { insert: index + 1 };
}

// The block of a column a caret goes to when it was found outside every block (a key pressed
// with the selection in the bare column, or in the page itself): the last one that takes a
// caret in that column, otherwise the last on the page. `blocks` as for columnClick; null when
// the page has no such block.
export function caretHome(blocks, column) {
  const text = blocks.filter(block => block.text);
  return (text.findLast(block => block.column === column) ?? text.at(-1))?.id ?? null;
}
