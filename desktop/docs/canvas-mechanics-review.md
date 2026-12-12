# The canvas: blocks laid out, nothing placed

> **Superseded (2026-12-12).** The block canvas (format 9) replaces what this note describes: a
> page is a stored canvas of blocks, each with a place of its own, and there are no columns and no
> text that flows. The model is in
> [dev_docs/block-canvas-contract.md](../../dev_docs/block-canvas-contract.md). This note is kept
> as a record of what came before.

> **Since then (2026-12-10).** This note is the first stage, and still holds for a canvas whose
> text flows. A chapter is now one or more canvases, and a canvas may instead have separate
> columns or a grid, where a thing *is* put somewhere and that is stored: the column it starts
> in, how many it is wide, and where its top is. At that date this was described in
> [chapters and pages](../guide/chapters-and-pages.md) and in `canvas/blocks/canvases.mjs`, which
> is deleted since; neither is current for it now (see the banner above).

Agreed 2026-12-09. The canvas is a container of block objects. The book keeps:
- the blocks in order;
- what each block is, including intrinsic properties such as "spans the page" (`span: 2`).

Nothing about *where* a block stands is stored: no page, no column, no height. Pages, columns and
places are worked out every time the chapter is drawn, from the window and the settings.

## The rule

- **A block is a rectangle one or two columns wide.**
  - A page is two columns, or one in a narrow window.
  - A block marked to span, or a table wider than a column, takes both columns of its page.
  - Nothing ever spans the edge between two pages (columns 2 and 3 of a four-column view).
- **Each block goes to the first place, after the block before it, where it fits.** Nothing
  fills a gap earlier in the order, so the order you read in is the stored order.
- **Text between two spanning blocks on one page** is split over both columns, column 1 then
  column 2 to its right, so the spanning block below sits right under it with no gap.
- **After the last spanning block on a page,** text fills column 1 to the foot of the page, then
  column 2.
- **A spanning paragraph that does not fit the foot of its page** is cut after its last line that
  fits, and the rest goes on at the top of the next page, spanning both columns there too. Its
  width is a property of the block (`span: 2`), so both parts keep it.
- **Clicks and moves only change the order.**
  - A click on bare page makes nothing new: it puts the caret into a block that is there, or ends writing. New text comes from the page menu (*New ▸ Text*, at the place right-clicked) or Enter.
  - A drag puts blocks between the blocks they are dropped between, spanning ones included.
  - The layout then decides where things stand.
- **New page** puts the caret at the first place after the last block where a line fits. That is
  on the last page if it has room, and otherwise at the top of a new page.

## Stage 1 (done)

- **Blocks:** the `column` mark (where a block started a column) and `top` (the height a click
  made it at) are gone. The host reads past them in older books and never writes them.
- **Boxes in the text:** `starts`, `column` and `top` go too; a box is anchored to its paragraph.
  Pinned panels and the voice widget keep their column and height: they belong to the view, not
  to the chapter.
- **Spanning blocks** are drop targets, and they are dragged like any block.
- **New page** works as above.

## Stage 2 (done)

**A paragraph that does not fit carries on.** At the foot of a column it is cut after its last
line that fits, and the rest goes on at the top of the next column, or of the next page
(`main.mjs`: `placeText` in `fill`, `settleSplits`).
- **Which text kinds are cut:** paragraphs, list items and code. Headings, images, maths and
  tables still move on whole. A part of one or two lines is not made: then it moves whole.
- **Each part holds its own text**, cut by text offset at a line end. Each part lays out its
  lines in its own column, around the voice widget where it stands there. A copy shifted up and
  clipped could not be used: a float inside the paragraph cannot sit above the column's own
  floats, so the copy broke its lines differently.
- **The block keeps one node, which takes the caret.** It shows either the whole paragraph
  clipped below the cut, or the rest, with the text before the cut kept in it but hidden. The
  other part is a copy (`.block-echo`), with no block id, no caret and no drop target.
  - When the caret goes past the cut, the node moves to the rest.
  - A press on the copy brings the node there.
- **Splitting into halves is gone** (`halved`).
- **Text spread over both columns above a spanning block** is cut at that band's foot, not at
  the page's foot. Before, the first part ran to the foot of the page and pushed the spanning
  block down.
- **Page numbers:** the page a paragraph begins on holds it, and the next page is named by the
  block after it. A page that holds only the rest of a paragraph is reported with `rest: true`,
  and the host counts it as a page with no block of its own (`window-pages.cjs`).
- **Same width for every column:** a page's first column beside another page is now as wide as
  every other column. Before, the gap between pages was taken out of its width.
- **Not done:**
  - A paragraph taller than a whole page still runs past the foot of the page's second column:
    it is cut once, not twice. The same goes for a spanning paragraph taller than two pages.
  - The rest of a spanning paragraph at the top of the next page does not move below the voice
    widget when it would not fit there; the widget stands over it, as over any spanning block.
  - Arrow keys do not move from the rest back into the first part; a click on the first part
    does.
  - The browser's own CSS columns were not used: the layout keeps its own columns, which the
    voice widget's wrap, panels and slots already rely on.

**Gestures (done):** two keys, each for its own gesture. The layout key (Ctrl; Cmd on macOS)
outlines every block and panel as the box it is; a box is dragged from anywhere on it, and made
one or two columns wide (a panel up to its page) by dragging either side (`canvas/views/edges.mjs`).
While a drag or a resize is under way the page is laid out as it would be if it were let go
there (`main.mjs previewLayout`): nothing is stored until it is let go, and Esc or letting go of
the key puts the page back. Heights are never dragged: a panel is as tall as its content (no
stored `height`). The size key (Alt; Option on macOS; `sizeKey`) with the wheel changes the
region under the pointer: text size, page scale, margins, gaps and paddings.

**Canvases (in a worktree, being tried):** a chapter is a run of canvases, each a container of
blocks laid out on its own from a fresh page (`canvas/blocks/canvases.mjs`). Which canvas a block
is in is a property of the block (`canvas`), so the format does not change. New page makes a new
canvas; a move puts blocks into the canvas of the place they are put. Next: per-canvas layout
(columns, then grids) with Alt + wheel changing it, and a *scale to fit* mode.

**Still open:** page panels that agents place by column and height (`panel.open`,
`panel.arrange` with `column`/`top`). Under this rule they would become boxes in the text, which
changes those tools.
