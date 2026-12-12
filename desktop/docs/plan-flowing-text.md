# Plan: a chapter is one text, pages are computed

> **Superseded (2026-12-12).** The block canvas (format 9) replaces what this note describes: a
> page is a stored canvas of blocks, each with a place of its own, and there are no columns and no
> text that flows. The model is in
> [dev_docs/block-canvas-contract.md](../../dev_docs/block-canvas-contract.md). This note is kept
> as a record of what came before.

Written 2026-12-07. Steps 1 and 2 are built, the storage half of step 3, and the window's half of step 4; each says below what it did and what it left.

## Why

A page is a stored thing today: a row with its own ID holding a list of blocks, and its number
is its position in the chapter. How much fits on a page depends on the number of columns, the
window, the font and spacing settings, and the widgets on it. So a stored page is only right for
the view that cut it. Three problems come from that one fact:

1. **Looking at a page can change the document.** When the last column runs over, the window
   cuts the text that does not fit out of the page and writes it into a new page after it
   (`renderer/main.mjs` `handleOverflow`, `newPage({ overflow })`). A paragraph across the edge
   is split into two blocks that share a `logicalId` and are never joined again. This happens
   for typing, where it is wanted, and equally when the only cause is a pinned widget, a smaller
   window, a larger font or fewer columns.
2. **A pinned widget scatters pages.** A pinned widget (placement kind `workspace`) is drawn on
   every page and takes real room in its column. Each page that was full runs over the first
   time it is viewed after the pin, and gets split. Unpinning does not undo it.
3. **Page numbers are used as addresses.** Widgets are placed by page ID, the book's position is
   a page ID, commands take page numbers, and the voice says "page twenty-three". None of these
   is stable under the two points above.

A smaller, related fault: a block can be pinned to start a column (`column` on the block,
`renderer/columns.mjs`). Ctrl-dragging does not know about that mark, so a drop at the top of a
pinned column lands in the column before it, and a pinned block dragged elsewhere jumps back to
its column.

## The structure to build towards

- **A chapter is one text**: its blocks in order. Headings are its structure, as in Markdown
  (`renderer/move-set.mjs` already reads it that way).
- **Layout never edits the document.** A page is what fits this window with these settings,
  worked out when it is shown and never saved. Two windows may show different pages of the same
  chapter.
- **Marks on blocks say where the text must break.** `column: N` (exists): this block starts
  column N. `break: 'page'` (new): this block starts a page. These are the only stored layout
  facts in the text, and they belong to a block, so they move with it.
- **Stable addresses are blocks.** The place the reader is at is a block. A widget on the text is
  anchored to a block and is shown on whichever page that block falls on, at its column and
  height there. A pinned widget belongs to the view, not to any page.
- **A page number is a reading aid.** It is where something is for this window now. It can be
  shown and spoken, and it is never stored or used to find anything.

## What rests on stored pages today

| Area | Where | What it uses |
|---|---|---|
| Storage | `host/book-store.cjs` (`page` table: `chapter_id`, `position`, `blocks`), `host/LIBRORUM-FORMAT.md` | one row per page |
| Document shape | `host/canvas.cjs`, `host/canvas-diff.cjs` | `pages[]`, `pageId` (current page) |
| Overflow | `renderer/main.mjs` `handleOverflow`, `newPage`, `logicalId` | writes pages |
| Layout | `renderer/main.mjs` `render`, `scheduleMeasure` | lays out one stored page |
| Widgets | `placement.pageId`, `originPageId`, `host/layout.cjs`, `host/panel-layout.cjs`, `host/widgets.cjs` | page ID + column + top |
| Position | `book.chapter_id`, `chapter.page_id`, `viewPageId` in the window | page ID |
| Page strip | `renderer/chapters.mjs`, `renderer/moves.mjs` (reorder pages, drop onto a number) | page IDs |
| Undo | `renderer/history.mjs` | blocks per page |
| Commands | `page.new`, `page.show`, `page.read`, `page.list`, `page.move`, `canvas.turnPage`, `canvas.goto { page }`, `canvas.overview { page }`, `canvas.write { pageId }` | page number or ID |
| Outside clients | `host/sharing.cjs` resources `adam://canvas/pages/<pageId>` | page ID |
| Files | `host/export.cjs`, `host/book-import.cjs` | pages |
| Voice | tool guides in `voice/startup.cjs`; what it says | page numbers |

## Decisions (settled 2026-12-07: all five as recommended)

1. **A paragraph at the edge of a page.** Recommended: blocks are never split by layout; a block
   that does not fit goes whole to the next page, and one taller than a whole page scrolls in its
   column. Showing one paragraph in two halves on two pages, editable in both, is a large piece
   of work and can come later without changing the stored format.
2. **Old page boundaries when a book is converted.** They cannot all be told apart: a split
   paragraph shows it was an overflow, a whole block carried over does not. Recommended: join
   every `logicalId` pair, keep a boundary as `break: 'page'` only where the next page begins
   with a title (`heading1`), and let everything else flow.
3. **Where a widget on the text sits.** Recommended: anchored to a block, shown on that block's
   page at the widget's own column and height (what it has now, minus the page ID). Conversion
   anchors each widget to the first block of the page it was on.
4. **What agents and outside clients address.** They have no window, so no pages. Recommended:
   chapter, heading and block. `page` arguments stay only where they mean "the window's page N
   right now" (`page.show`, `canvas.goto`), answered by the window.
5. **Page numbers before everything is measured.** Pages are counted from the chapter's start
   with estimated heights, corrected as blocks are measured. A number can shift by one while a
   long chapter settles. Recommended: accept that; explicit breaks limit how far a shift carries.

## Steps

Each step leaves the app working and is tried in the real app before the next.

### 1. Layout stops writing pages on its own (interim, on today's storage)

Built 2026-12-07. The window keeps the pages whose blocks changed (its own edits, and the
difference of each revision that arrives) until they are seen to fit; only such a page is cut
(`renderer/main.mjs` `written`, `noteWritten`, `handleOverflow`). A column that holds more than
fits scrolls, without a scrollbar that would narrow it (`canvas.css`). Tried in the real app (`test/editing-check.cjs`): an
agent writing and the user typing past the end both continue on a new page; a pinned widget on
full pages, each opened, cuts none. Known limit: the set is the window's memory, so a page an
agent overfilled while no window showed it is not cut after a restart; it scrolls.

The first half of "layout never edits the document". The overflow split stays only where text
was just written on that page: the user typing or pasting there, or an agent's write to it. A
page that runs over for any other reason (a pinned widget, a widget resized or moved, the window,
the settings, a page merely opened) lets its last column scroll and is left as it is.

- In `handleOverflow`: go on only when the change that led to this layout was a text change on
  this page, known from what was changed (the operation, or the diff of the revision that
  arrived), never from wording or timing.
- Check in the real app: pin a tall widget, visit a full page, nothing is written and the page
  count holds; unpin, it fits again; typing past the end still continues on a new page.

### 2. Column pins follow the block (on today's storage, in the final form)

Built 2026-12-07 (`relocate` and `staysPut` in `renderer/move-set.mjs`, the place in
`renderer/moves.mjs` `textPlace`), with unit tests and the real-app move check. One rule was
added to the list below: a set that held a column start in its middle leaves the last of its
starts to the block after it, and takes none along.

The rules live in `renderer/move-set.mjs`, which works on a list of blocks and knows nothing of
pages, so they carry over unchanged to step 3.

- A drop at the top of a column whose first block is pinned: the dropped block takes the pin and
  the old first block follows it. The column pointed at decides between this and "the end of the
  column before".
- A pinned block dragged away loses its pin; the block that followed it inherits the pin, so the
  rest of that column stays where it is.
- A drop into an empty column pins the block to that column, as a click there does for writing.
- A drop at the top of a column the text only flowed into makes no pin.
- Unit tests for each rule; the real-app move check gets the pinned and the empty column.

### 3. The chapter's text as one list

Storage built 2026-12-07, in a form that keeps the app working before step 4. Book format 2:
the `page` table is gone, and a chapter row holds `blocks` (its one text) and `cuts` (where the
old pages begin: `[{ id, at }]`). `BookStore.text()` is the new reading; `pages()`, `writeChapter`
and the rest still answer in pages, cut at the cuts, so nothing above `host/book-store.cjs`
changed. The conversion is lossless on purpose (no paragraphs joined, every boundary kept, read
back and compared before the rows are dropped): decision 2 is applied when the cuts go, in step
4, where a boundary stops meaning anything. Tried on copies of the real books (27 pages, the same
before and after). The document shape callers see, validation, diff, writes and undo below are
not changed yet: they change with step 4, when the window stops needing pages.

- Document shape: `chapters[].blocks`, with `break` and `column` marks; no `pages`. The position
  is `{ chapterId, blockId }`.
- Book format: a new version in `LIBRORUM-FORMAT.md`; the store converts a book when it is
  opened (decision 2), keeping the old rows until the conversion has been read back.
- `host/canvas.cjs` validation, `canvas-diff.cjs`, `canvas-write.cjs` (writes go after a block
  or at the end of a chapter), import and export.
- Undo (`renderer/history.mjs`) records blocks of the chapter.

### 4. Pages computed in the window

Built 2026-12-07, on the cuts of step 3: the window shows a stored page (the text between two
cuts) one screenful at a time. `render()` in `renderer/main.mjs` has one `fill`, run without
nodes to find every screenful of the chapter (`sheets`) and with nodes for the one showing. The
strip has a number for each, turning and the wheel go through them, the view is a block
(`viewBlock`) and follows the block being written in. Nothing the layout does is saved:
`handleOverflow`, the overflow path of `newPage` and the writing of `logicalId` are gone, and so
is step 1's memory of written pages, which is no longer needed. A block that does not fit goes
whole to the next screenful (decision 1). A panel is on the screenful of the block it is
anchored to (`placement.blockId`, set when a panel is made, dropped or unpinned on a screenful;
without one, the page's first). Tried in the real app: an agent's writing and the user's typing
go on, on the next screenful, the caret and the view with them; a pinned widget on every
screenful; every block reachable exactly once.

Not done yet, and why. The cuts are still there, so are the halves of paragraphs that overflow
split before: dropping the cuts (decision 2) makes agents' page numbers mean something else
than the strip's, and widgets need their anchors first, so it goes with steps 5 and 6. Until
then "New page" still makes a stored page (asked for on a screenful that is not its page's last,
the text after it becomes a page of its own), pages are still reordered in the strip (a page
with several screenfuls moves as one), and agents' `page` numbers count stored pages, which the
strip's numbers no longer do once a page takes more than one screen. The chapter list still
counts stored pages. The points below are the plan as first written.

- `render` lays out from a starting block and stops when the last column is full; the next page
  starts at the next block, or earlier at a `break: 'page'`.
- Page starts for the chapter are counted from heights kept per block and layout settings
  (measured where known, estimated otherwise).
- The page strip shows computed pages; turning pages moves the starting block. Reordering pages
  goes away: sections are moved by dragging their heading. A block or widget can still be
  dropped onto a page number, meaning "to the end of what that page shows".
- `handleOverflow`, the overflow path of `newPage`, and `logicalId` are removed. "New page"
  becomes a `break: 'page'` on a new empty block.

### 5 and 6, as built (2026-12-07)

What was built differs from the points below in one thing, on purpose: the document keeps its
shape (`pages`, `pageId`), and a stored page now means the text between two page breaks. That is
the same information as a `break: 'page'` mark on a block, without rewriting every command, test
and client that reads the document; re-encoding it is left to step 7, if it is still wanted.

- **Book format 3** (`host/chapter-flow.cjs`, `BookStore.toFlow`): decision 2. The cuts layout
  made are dropped, split paragraphs are whole again, a cut stays only before a title, and each
  widget is anchored to the block its old page began with. Tried on copies of the real books:
  25 pages became 7, the text the same, 10 of 10 widgets anchored.
- **Widgets are anchored to blocks** (`placement.blockId`). The window shows a widget on the page
  that holds its block; the host anchors a widget it makes to the block the reader is at; a save
  moves the anchor to the block before when its block is gone, and the widget to its block's
  stored page when the block has moved (`host/canvas.cjs` save).
- **The reader's place is a block** (`blockId` beside `pageId`, `chapter.block_id`), written by
  the window when the view goes to another page and followed by it when a command changes it.
- **A page number is the window's** (`host/window-pages.cjs`, decision 4). The window reports its
  pages with its measurements; `page.list`, `page.read`, `page.show`, `page.move`, `canvas.goto`,
  `canvas.overview`, `canvas.search`, `canvas.move`, the selection and the voice's workspace
  summary all count in them, so a number means the same page in the footer, to the voice and to
  an agent. Every page comes with the block it begins with, which is the address to keep.
  `canvas.write` with no place named writes at the end of what the page showing shows.

Left: other chapters are counted in stored pages (no window has laid them out), in
`chapter.list`, the chapter list and search hits there; resources for outside clients are still
`adam://canvas/pages/<pageId>`, one per stored page; undo does not restore the reader's block;
a block that arrives on another page of the stored page showing is not marked in the strip.

### 5. Widgets

- A widget on the text: `placement { kind: 'block', blockId, column, top, ... }`; conversion per
  decision 3. Deleting the anchor block moves the anchor to the block before it.
- A pinned widget is the view's: drawn on every computed page, taking room there. With pages
  computed, pinning and unpinning change nothing in the text, which closes problem 2 for good.
- Moving a widget to another page (drag onto a page number) re-anchors it to that page's first
  block.

### 6. Commands, the voice and outside clients

- `page.list`, `page.read`, `page.move`, `page.new`, `canvas.turnPage`: replaced by chapter,
  heading and block forms, or answered by the window where they mean its current pages
  (decision 4). Resources become `adam://canvas/chapters/<id>` and sections under them.
- `canvas.overview` gives the outline (headings with their block IDs) and, from the window, the
  range of blocks on screen and its page number.
- Voice guides: refer to headings and blocks; a page number is only said as where something is
  for the user now.

### 7. Clean up

Remove what steps 3 to 6 made dead, update `guide/` and the README, and note the format change
in `RELEASE.md`.

## Next: a fixed page (decided 2026-12-07; the page and its scaling built, the rest not)

Flowing text made pages relative to the window, and it showed: text cut at the frame, a
column scrolling by itself, the page settling in view after text was written. The user's
answer is a fixed format, in the spirit of JSON Canvas (objects with a place) but stored in
the book as now:

- **A page is two columns**, of a fixed size that follows from the document's font size, which
  becomes a document setting. The window scales the page to fit and never reflows it, so what
  is on a page is the same in every window, and a page and column are an address again.
- **The column count stays a layout option**: it says how many columns the window shows, two to
  a page (four columns: two pages side by side).
- **A column holds objects**: text boxes, images, widgets. A text box can be resized or dragged
  to span both columns of its page.
- **Text moves by the paragraph.** A text box of one paragraph moves whole when it does not fit;
  one of several paragraphs lets go of the paragraphs that do not fit, which makes it a section
  object. No paragraph is cut in two by layout.
- **The stored order is the order**, heading hierarchy and all; layout never changes it. A page
  is a stack of bands, each one full-width column or two columns, and text runs through them in
  order: a full-width band, then the left column under it, then the right, then the next band.
  Spanning is a mark on a block or section, not a place: a box dragged to span both columns
  gets the mark, and the text after it goes on in two columns beneath.
- **A stand-alone box is anchored to a paragraph**: the last one, top to bottom and left before
  right, that starts at or above where it was dropped. It comes right after that paragraph in
  the order (two beside the same paragraph: the upper first, then the left), belongs to that
  paragraph's section, and moves with it. Position decides once, at the drop.
- **Export.** PDF: a page is a page. HTML: the same pages, or one column. Markdown: the stored
  text. Widgets are left out of Markdown, except one that can draw itself as a figure, which
  goes in as an SVG or PNG where it is anchored. A page break that a heading follows is not
  written; one in the middle of text is a horizontal rule, and an import may read it back.
- Open: how sections relate to headings and their parent and child order, and to pages; what
  happens to a single paragraph taller than a column (for now it continues in the next column).

What carries over: the chapter stored as text with page breaks (formats 2 and 3), blocks as
addresses, widgets anchored to blocks, page numbers answered from one list of pages. What is
replaced: the window working its pages out from its own size (step 4's fill against the
window), and the scrolling column.

Built 2026-12-07: the fixed page and its scaling. `renderer/scale.mjs` has the page's size (two
columns, each 26 em of the body font wide and 44 of its lines tall) and the scale. `render()`
fills one page at a time; the view shows as many pages side by side as the column setting says,
two columns to a page, and turns by that many. The canvas is laid out at its own size and drawn
with a transform (`fitPage`), so the window's size changes the scale and nothing else; the page
width setting is how much of the room the page takes. Everything that puts a screen measurement
into the layout converts it (`pageRect`, `unscaled`): the heights the layout keeps, drop lines,
resizing, the outlines, the voice widget's wrap. The page's gutters follow the text size, not the
window. The scrolling column is gone. A panel's column and a block's column mark count on the
page (1 and 2); one from the old layout that is higher counts on from 1 again.

Also built 2026-12-07: the page's size is its own (442 by 1122 pixels a column) and no longer
follows the text size, so the text size is a setting that changes how much fits a page. With
the layout key held the pointer selects: the region it rests on is marked, and the wheel changes
that region (`renderer/outlines.mjs` `regionAt`, `ADJUSTERS` in `layout.mjs`): content is
scaled, the room around content is resized, and no modifier or setting chooses between them.

Also built 2026-12-07: bands and blocks that span the page. A block marked `span: 2`
(`columns.mjs` `spansPage`; any block but a table, which is as wide as its content asks) ends
the band of two columns above it and begins one beneath. `fill` lays the text of the band above
out again so its columns end level (it tries the band's foot at each height the first column
could end at, from an even split down, and takes the first that holds the text; with none, the
text stays as it was), then puts the block under both at full width: a slot in each column and
the block laid over them, as a wide panel is. Panels whose place is above the block go in above
it, in each column; it starts below the voice widget, not under it; with no room left under the
text it begins the next page. The mark is made by dragging the handle of the block the pointer
rests on while the layout key is held (`renderer/spanning.mjs`) or from the page menu, and is
undone like any change. The arrow keys cross it in the order of the text (`crossSpan`). Known
gaps: a selection dragged from the text above a spanning block to the text below it goes by the
page's own order of nodes, where the spanning block comes last; a drop beside a spanning block
goes before or after the text in the columns, not next to it; the mark is a block's, not yet a
section's; and a block is not yet made to span by dragging the block itself onto the gutter.

Also built 2026-12-07: stand-alone boxes anchored to a paragraph (`renderer/anchors.mjs`). A
panel dropped on a page gets `flow: 'after'` and the block it is anchored to in its placement:
the last paragraph, in the order of the text, that starts at or above the drop (a band that
begins below the drop comes after it; dropped above the first paragraph of the page it is
`'before'` that one). `rank` is its turn among the boxes of the same paragraph, from where it
was dropped among them, and `starts` the column it begins when it was dropped in one the text
had not reached. `fill` goes through a page's items (`flowItems`: each block with its boxes) and
lays a box where the text has got to, as it does a block; one that is two columns wide ends the
band above it and spans the page, as a spanning block does; one that does not fit under its
paragraph begins the next page. The host moves the anchor to the block before when its block is
gone, and `panel.arrange` with a column or a height makes the panel one placed by those again.
Known gaps: only a drop makes a box (a panel an agent or the menu makes, or one unpinned, is
still placed at a height in a column, as every panel made before this is until it is dropped
again); the line shown while dragging is where the pointer is, not where the box will come;
dropped on a page number it comes after that page's first block; and a box belongs to its
paragraph, not yet to a section.

Also built 2026-12-07: the page fitted to the window (`scale.mjs` `fitFor`, `bestFit`;
`main.mjs` `fitPage`). The width of a column is the page's own, so the window's width only
chooses the scale, and, when the window chooses (`autoColumns`, on unless a number of columns is
asked for), how many pages stand side by side: the number that shows the page largest, and of
those within a tenth of it the most. The window's height is met by stretching the line spacing
(`stretchLines`): `--stretch`, from 0.9 to 1.14, set on the canvas. Every height in a column is
that many times its own, so a column holds the same at every stretch and is that many times as
tall: text by its line height and the room around it (`canvas.css`), what has a height of its
own (an image, a formula, a table, a panel) cannot be made lower, so it is as tall as it is at
the tightest stretch and has room around it above that, from its height as measured (`--box`,
`--room`; a ninth of its height at the spacing as set), and the room kept in the text for the voice widget (`voice-wrap.mjs` `outlineOf`).
The fill counts in the column's pixels as before; the heights it keeps are scaled when the
stretch changes. What the width has left over goes between pages, up to two gutters. The page
stands in the middle of the window both ways: what the height has left over, with the stretch
at its end or turned off, is above the page as below it. Checked in
the real app (`ADAM_CHECK_ONLY=fit`): every page begins with the same block at three stretches.
Not exact: a line made taller than its line height by something in it (a tall formula in a
sentence) does not stretch with the rest; and the voice widget's log changes the room kept for it as it comes and goes, as before.

Also built 2026-12-08:

- **Laid out before it is shown.** A change of the text's size or face threw the measured heights
  away, laid the page out from guessed ones, measured it and laid it out again, and both were
  seen. `settleNow` (`main.mjs`) now does the wrap, the measuring and the second layout in the
  same turn as the first, before anything is drawn (`measurePage` is what the frame after a
  render runs, as a function). Only after a setting changes; a render for typing still measures
  on the next frame.
- **A block of text taller than a column** was set in two columns across its page, half in
  each. Since 2026-12-09 a paragraph that does not fit is cut between lines instead and goes on
  in the next column or on the next page (docs/canvas-mechanics-review.md, stage 2). A spanning block starts below the voice widget only when it fits the page from there;
  otherwise it stays where the text ends and the widget stands over it.
- **Every new panel on a page is a box in the text.** One the host makes with no column named
  (`widget.create`, `panel.open`, a shell's widget) comes after the last block with something in
  it on the page showing (`window-pages.cjs` `boxAfterText`); one made from the page menu comes
  where the menu was opened, one made while writing after the block being written in, and one
  unpinned where it stands (`main.mjs` `boxPlace`). A column and height named by an agent are
  still that place. Panels made before 2026-12-07 stay at their height until they are dropped.
- **The line shown while a panel is dragged** is where the box will come: under the paragraph it
  will be anchored to, or under the boxes of that paragraph that come before it, or at the top
  of a column the text has not reached (`boxPlace`, used by the drop as well). A pinned panel's
  line is at the pointer, as it is placed there.

Not built: the export rules, and the font size as the document's own setting (it
is the workspace's, as before). A narrow window (680 px or less) still shows the old single
column, sized by the window. The voice widget's wrap belongs to the view, so the text beside it
is laid out for the view it is in: that is the one thing on a page that still depends on how
many pages the window shows.

## Pages removed (format 6, 2026-12-09)

What step 7 left open is done, and further than planned: the document has no pages at all. A
chapter is its blocks (`block` rows, format 6); the stored pages, their ids and page breaks are
gone, with the compatibility projection that rebuilt pages from marks in the text
(`openProjection`, `restoreAnchors`, `content_alias`, the `flow:` addresses and fragments). Every
save had written the window's pages back as such marks, so a page break was anything that had
ever been a page. Now:

- A page is what the canvas shows at once: all the columns in view, two to a sheet, sheets side
  by side. Page numbers count canvases; the window reports where each begins, and every command
  that takes or gives a page number counts in that report (`window-pages.cjs`).
- New page is a place in the view: an empty canvas after the last, kept in memory
  (`doc.blank`). What is written there goes on at the end of the chapter.
- A widget is in a chapter (`widget.chapter_id`) and anchored to a block; the reader's place is a
  block. `page.move` moves the text a page shows to another chapter; reordering within a chapter
  is moving blocks.
- A block marked to span is as wide as its sheet (two columns), not the whole canvas.

## Not in this plan

- Telling the voice about canvas edits and selections as they happen. It caused most of the
  confusion on 2026-12-07 and is worth doing, but it does not depend on this structure.
- One paragraph shown across two pages (decision 1).
