# Block canvas: the contract (branch `block-canvas`)

What the host, the window and the tools agree on. The audit behind it is
[block-canvas-audit.md](block-canvas-audit.md). The rules live in code in
`desktop/canvas/blocks/nodes.mjs`; read it first.

## Model

- **Book → chapters → pages.**
  - A chapter is a section that holds pages, there only to organise the book. Nothing runs
    through a chapter, and headings make no structure.
  - A page is a stored canvas (`book_page` row). Its number is its place in the chapter.
  - Pages are made on demand: by the `+` in the footer (`page.new`), and when a block finds no
    room and there is no next page.
  - A new page, and a chapter's first page when the chapter is first shown, is made of the
    book's default design template (Article unless changed; `canvas/layout/templates.mjs`): its
    text blocks stand placed and set, empty, each with a hint, and the page is stored at once.
    Only a page of the Blank template has nothing on it, and a page with nothing on it is not
    kept.
- **Everything on a page is a node, called a block.** Each node is
  `{ id, type, page, x, y, width, height, turn?, flip?, scale?, minHeight?, fontSize?, columns?, columnGap? }`.
  - The types are `text`, `image`, `table`, `math` and `widget`.
  - A `text` node holds a run of blocks: paragraph, heading1, heading2, listItem, code, and
    tables and displayed formulas among them (`nodes.mjs HOLDS`). A new table or formula always
    goes into a text node.
  - An image node holds exactly one block. A `table` or `math` node, holding one block of its
    kind, is what books written before format 10 have, and stays valid.
  - A text node may be set in 2 to 4 columns of its own (`columns`; `columnGap` is the room
    between them as a share of its width, the grid's gutter in a block of a template), and may have a `fontSize`
    of its own (pixels at the reference size) and a `minHeight`. The page itself has no columns.
  - A widget node holds none: its id is the panel's id, and `doc.panels` has its config.
- **Coordinates are JSON Canvas style.**
  - x and y are the node's top-left corner, and y grows downwards.
  - The origin (0, 0) is the centre of the page.
  - x and width are shares of the page's width; y and height are shares of its height. The
    page spans −0.5 to 0.5 on both axes.
  - No pixels are stored.
- **The page takes the window's shape, and type scales with it (decided 2026-12-12, replacing
  the fixed 16:10 sheet decided earlier that day).** The canvas fills the room between the bar
  and the strip (`canvas.css #desk`), whatever its shape. Text is its size on a page of
  1600×1000 (`nodes.mjs REFERENCE`) and as much larger or smaller as the page is, by the side it
  is smaller on (`typeScaleOf`), with no upper limit: a wider window holds more letters to a
  line. A text block's height is measured in the window that shows it, so the same book in a
  window of another shape may have taller or shorter blocks, and what is under them makes way.
- **Width is set; height follows the content, downwards only.**
  - The window measures each node and writes its height back, as a share of the page's
    height, but only when the new height fits.
  - A node whose content does not fit under it is drawn clipped, with a mark. It is never moved
    or rewritten.
- **Nothing overlaps; what is in the way makes way (changed 2026-12-12).** The rule is
  `nodes.mjs makeWay(doc, pageId, { fixed, obstacles })`.
  - **What triggers it:**
    - a block is put or moved somewhere (it is `fixed` and keeps its place);
    - a block grows as its text grows (`fixed`);
    - a widget is pinned over the page, or a pinned widget is moved or resized;
    - the user undoes or redoes a step: what the step puts back keeps its place, and what has
      come to stand there since makes way.
  - **How a block makes way:** each block in conflict moves to the **nearest place on its page
    with room for it**, on whichever side (`nearestSpot`). One with no room left on its page
    goes to the next page (made if there is none), as near the same place as there is room, and
    that page's blocks make way for it in turn.
  - **While a block is dragged or sized,** the page shows a live projection of the drop: the
    others move to where `makeWay` would put them, and those that would go on to the next page
    are shown leaving. Nothing is stored until the drop, and Esc puts everything back.
  - **Nothing comes back by itself** when the room is free again (an unpin, a block deleted).
  - **Pinned widgets** (`placement.kind: 'workspace'`, with `x, y, width, height` in page units;
    the window writes the height back like a node's) are **obstacles**. They take their area
    away from every page. One the window has not measured yet is `nodes.mjs PINNED_HEIGHT` tall,
    for the window and the host alike. One with no place kept (a pin of a book written before
    format 10) is drawn at the top right, 0.3 wide, and the window writes that place back with
    its height (`main.mjs measurePage`), so it is an obstacle from then on. The user drags one
    no further than the page's edges, by its width and height (`moves.mjs`), as the tools
    refuse a place past them.
  - **A chapter's blocks make way for the pinned widgets when it opens (decided 2026-12-12).**
    A widget pinned, moved or sized makes the blocks of the chapter showing make way; the other
    chapters' blocks do so when their chapter is next opened in the window (`main.mjs
    openChapter`), once as it opens, as a layout step that is not on the undo list. An agent
    writing while a chapter shows goes by the obstacles on the host. With the layout key held a pinned widget has a block's
    grips (a side sets `placement.width`, the corner scales width, height and `placement.scale`);
    a resize is never refused: the blocks make way.
  - **With no position given,** a new block still goes in free room (`freeSpot`, which avoids
    the obstacles too). Only with no room does it go to the next page. This holds for the window
    as for the tools: Enter while reading, *Text below* under a picture, and blocks dropped on a
    page number all go on to the next page (a new one after it when there is none with room)
    when the page is full. `canvas.edit` adding a block, and a widget imported from another book
    (`books/book-import.cjs placeOnShowing`), follow the same rule; an imported chapter's pages
    make way for the book's pinned widgets (`clearOfPinned`).
  - **A paste or a write still puts in only what fits on a page.** A block may grow down to the
    page's foot, pushing what is under it away, but never past the foot. Past that, the rest
    does not go in: the user is told, and an agent gets
    `notWritten: { markdown, chars, room }` (the same from a write that fills a template's block,
    and from `canvas.write { replace }`, decided 2026-12-12: the block said anew grows to the
    foot and the rest is cut).
- **Align:** with several blocks of a page selected, the context menu has *Align* (left edges,
  right edges, tops, bottoms, centres across, middles down), and agents have `canvas.align`.
  Their sides line up as close as each can get without lying over another block
  (`nodes.mjs alignNodes`); nothing else moves.
- **Several blocks selected (decided 2026-12-12):** the layout key's wheel, *Font size* and
  *Columns* change every selected block, as one step to undo. The wheel scales what each holds by
  as much as the one under the pointer (`main.mjs scaleContents`); *Font size* and *Columns* skip
  blocks that are not text (`setOfText`). Each changed block keeps its place in turn and what is
  in its way makes way, another of them too (`makeRoomEach`); if one would pass the page's foot,
  none is changed.
- **Resizing:** a side grip sets the width (text set anew at it; height follows). The corner grip
  scales the block about its top left with what it holds: width and height by the factor, a text
  block's `fontSize`, a formula's or table's block `scale`, a widget's `placement.scale`; a picture by
  its width. Grips show on a selected block, or any block with the layout key held.
- **Clicks:** a click on a block selects it, a plain drag moves it (a widget by its head); a
  double click edits it (caret at the point). A click on bare page only clears the selection and
  never makes a block, and a drag there selects with a rectangle. *New ▸ Text* in the page menu begins
  a block where it was right-clicked, sized at once by following the pointer (no button held) and set
  with a click: its width and its initial height (kept
  as `node.minHeight`: the block is as tall as its content or that, whichever is taller), and it
  is kept once text is typed into it.
- **Reading order** within a page is top to bottom, then left to right (`readingOrder`), and
  nothing about it is stored. Backspace at the start of a text node does not merge it into
  another node.
- **Pinned panels** (`placement.kind: 'workspace'`) are not nodes. They belong to the view and
  stand over every page as obstacles: blocks make way for them. Their
  `placement { x, y, width, height }` uses the same units.

## The document (`canvas.read()`, the window's model, `canvas.save({ baseRevision, canvas })`)

```
{
  id: 'workspace', revision, bookId, chapterId,
  book: { id, title, protected },
  chapters: [{ id, title, number, pages, current }],
  pageId,            // the page showing; an id not in pages is a new page, not kept until something is put on it
  pages:  [{ id, number, settings? }],          // the chapter showing, in order (save ignores number)
  nodes:  [{ id, type, page, x, y, width, height, turn?, flip?, scale?, minHeight?, fontSize?, columns?, columnGap? }],
  blocks: [{ id, node, kind, align, runs, level?, lang?, scale?, rows?, src?, ... }],   // each node's in order
  panels: [{ id, kind, config, placement: { kind: 'page' } | { kind: 'workspace', x?, y?, width?, height? } }],
}
```

- `canvas.read()` also carries `turnedAt` once a page was turned to: the revision at which the
  page showing was last chosen (by the user or by a request).
- `save` validates with `canvas.cjs validate` and `nodes.mjs documentRefusal` and refuses:
  - any old field on a block (`validate`): `columns`, `span`, `at`, `cell`, `region`, `place`,
    `canvas`, `text`, `turn`, `flip`, `column`, `top`;
  - a page panel without a widget node, or a widget node without a panel.
- `save` drops pages that have no node.
- The host (`canvas/blocks/canvas.cjs`) also has:
  - `showPage({ pageId })`: turn to a page, or to a new page;
  - `moveNodes({ nodeIds, chapterId, pageId?, show?, baseRevision? })`;
  - `movePage({ pageId, chapterId?, position, show?, baseRevision? })`;
  - `whole()`, which returns `{ chapters: [{ id, title, number, pages, nodes, blocks, panels, viewPage }] }`;
  - `locate(id)`, which works on a block, a node, a page or a panel.
- Gone from the document and from every tool: `blockId` (the reader's block), `blank`,
  `canvases`, text ids, frames, columns, window pages and `placement.blockId`/`flow`/`rank`.

## Storage (format 10, done)

- `book_page(id, chapter_id, position, settings)`.
- `node(id, chapter_id, page, position, body)`; `body` is the node without its id and page.
- `block` rows hold `node` in their body.
- `chapter(…, view_page)` records the page the reader is at.
- The format-9 migration is in `books/to-nodes.cjs`. It lays each canvas out as pages, cuts a
  paragraph taller than a page, places widgets, and converts old places.
- Format 10 lets a text node hold tables and formulas, and keeps a widget in the book when its
  last view is closed.

## What the window reports (`canvas.measure`)

```
{ pageId, viewport: { width, height } (pixels), type: nodes.typeAt(config), nodes: [{ id, height, content }] }
```

`height` and `content` are shares of the viewport's height. Nothing about columns, pages or
free space per column is reported.
