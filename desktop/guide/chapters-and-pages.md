# Chapters and pages
A book is organised into chapters; these tools list, open, create and move them, and turn the pages of the chapter showing.

A chapter is one text: its blocks, in order, in one or more **canvases**. A canvas is a container of blocks: the space they are laid out in. Each block says which canvas it is in (a block with none is in the canvas of the block before it, so a chapter from before canvases is one canvas). That is all the book stores of it. Blocks never flow from one canvas into the next: each canvas begins on a fresh page of its own. A **page is what the window shows of a canvas at once**: all the columns in view, however many the column setting (or the window's fit) gives. Columns have a fixed size that follows from the font and spacing settings, and the window draws them at whatever scale fits. The text runs through the columns of a page in order, then on to the next page. A paragraph that does not fit the foot of a column is cut between two lines and goes on at the top of the next column, or of the next page. A paragraph that spans both columns goes on at the top of the next page, across both columns there too. It is the page's where it begins: that page holds it, and the next page is named by the block after it. Pages are worked out by the window and stored nowhere, so there are no page ids and no page breaks. The footer numbers canvases: `3` is the third canvas, and `3·2` its second page when it runs onto more than one.

A **page number** is the one in the footer of the user's window, counted within the chapter showing. Every tool that takes or returns a page number means that number, so it is the page the user sees and the voice says. It says where something is now; it is not an address. To keep hold of a place, keep a **block id**: `page.list` and `page.read` give the block each page begins with (`blockId`), and `canvas.goto { blockId }` shows whichever page holds a block.

**New page** (the `+` in the footer, *New page* in the page menu) makes a new canvas after the one showing and puts the caret in it, on a fresh page. Nothing is written until something is typed: left untouched, the new canvas is not kept. An agent's `page.new` makes a new canvas after the chapter's last, with one empty line (`blockId`), and shows it; `canvas.write` with no place writes into the canvas of the page showing, so into it. A block moved by Ctrl-drag, `canvas.move` or `page.move` goes into the canvas of the place it is put. Page numbers given to tools count pages, as the footer shows them from left to right: a canvas's pages one after another, then the next canvas's. `page.list` says which canvas each page is of (`canvas`).

**A page holds nodes.** Its text is one of them: the **text block**. It fills the page until it is put somewhere, sets its text in columns, and what does not fit in it goes on in the same block on the next page. `canvas.layout { page?, textColumns?, textBlock?, columnGap?, columnPadding?, pageMargin?, reset? }` reads or changes the text block of the canvas the page given is of, or of the page showing: `textColumns` is how many columns it sets its text in, and `textBlock { column, span, at, height }` where it stands and how large it is (across in the page's twelve columns; `at` and `height` as shares of the page's height; `{ column: 1, span: 12, at: 0, height: 1 }` fills the page). The user moves it by its tab and sizes it by its sides, with Ctrl held, and sets its columns from the page menu. What a canvas does not set is the book's (Settings ▸ Layout, `workspace.configure`).

**Free nodes.** A picture, a widget, a table or a block of text can be a node of its own, standing where it is put: its `place` is `{ column, span, at }`. Across, the page is measured in twelve columns (the soft grid nodes line up on in the window): `column` is where it starts (1 to 12; a fraction such as 4.5 is allowed) and `span` how many of the twelve it is wide. `at` is where its top is, a share of the page's height (0 at the top to 1 at the foot; left out: under the free node before it). A block or a panel with no place is in the text block, at its place in the order of the text. A free node is on the page its place in the order of the text is on, and stands where it was put: free nodes do not overlap each other (one whose place another covers is shown pushed down under it), and the text makes way for them: its lines go beside a node that leaves room in the column and pass below one that does not, as they go round the voice widget. (Pictures, tables and widgets in the text do not move for a free node: only lines of text do.)

- **Reading.** `page.read` and `canvas.overview` give each page's `canvas` and `textBlock`, and the `place` of each free node (with `rotate` and `mirror` when it is turned or mirrored, and `textColumns` of a free block of text set in columns of its own).
- **Writing.** `canvas.write` with no place writes into the text block, at the end of what the page shows or `after`/`before` a block. `canvas.write { column, span?, at? }` writes free nodes: the first block stands there and the others under it. Written `after` a free block, it stands by it.
- **Placing.** `canvas.place { blockId | panelId, column?, span?, at?, textColumns?, rotate?, mirror? }` puts a block or a panel somewhere, a free node from then on; only what changes is given. `automatic: true` puts it back into the text. `widget.create` and `widget.mount` take `place { column, span, at }` to make a widget a free node.
- **By hand.** With Ctrl held the user drags a free node, or a selection of several kinds together (Shift with a click, or a rectangle drawn on the bare page): the one held goes where it is let go, and the others keep their places beside it. A node moved, or a side dragged, is drawn to a line when it comes near one, and the line is shown: the page's edges and its middle, a soft grid of twelve columns, and the edges and middles of the other nodes and of the text block (`workspace.configure { alignGuides: false }` turns that off). One Ctrl+Z puts them all back. A block in the text, dragged, goes to another place in the order of the text.

## Chapters

- `chapter.list {}`: number, id, title, how many blocks each holds, and which one is showing.
- `chapter.open { chapterId | number }`: turn to a chapter. Its pages then fill the footer and the page tools work in it.
- `chapter.create { title?, position?, open? }`: add a chapter with one empty line to write on. `title` defaults to "Chapter N", `position` (1-based) to the end, `open` to true.
- `chapter.rename { title, chapterId | number }`: with neither id nor number, the chapter showing.
- `chapter.move { position, chapterId | number, baseRevision? }`: put a chapter at another place; the others keep their order.

Deleting a chapter is the user's alone (the chapter list in the footer, *Delete chapter…*): it deletes all of its text and every widget in it at once.

## Pages

- `page.list {}`: the pages of the chapter showing, as the window shows them now: number, whether it is showing, its first heading or line, `blockId` (the block it begins with), and how many blocks and panels it holds.
- `page.read { number }`: one page in full (see `reading`): what the window shows on that page; without a number, the page showing.

**The page showing** (marked `current` in `page.list` and `canvas.overview`) is the page the user's window is on right now. It follows the user when they turn a page, and it follows the window when something brings it to another page: when you write somewhere and show it, the window goes there and that page becomes the current one. So when the user says "here" or "this page", read the current page at that moment rather than relying on what it was earlier in the conversation.
- `page.show { number }`: turn to a page.
- `page.new {}`: turn to the empty page after the last (see above); nothing is written.
- `page.move { page | blockIds, chapterId | chapter, before?, show?, baseRevision? }`: move the text a page shows (by its number; without one, the page showing), or the blocks named, with the panels anchored to them, to another chapter: at its end, or `before` a block there. A chapter left with no text gets an empty line. Within the chapter showing, `canvas.move` moves text.
- `canvas.goto { page | blockId | panelId }`: go to a place. With a block or panel id it opens that item's page, scrolls to it and highlights it; a place in another chapter opens that chapter.

No agent tool deletes a page. To clear one, erase its blocks and close its panels (`writing`, `panels`).

## Examples

```
chapter.create { "title": "Research notes" }
page.move { "page": 3, "chapter": 2, "show": true }
canvas.goto { "blockId": "b-…" }
```

## Safe changes

`chapter.move` and `page.move` take an optional `baseRevision`: the document revision you last read (from `canvas.read`). With it, the move is refused if the book changed in between, so you do not reorder something the user just edited.

## In the window

Click the chapter in the footer for the chapter list: *New chapter*, *Rename*, *Move up*, *Move down*, *Export this chapter…*, *Delete chapter…*, and *Move this page here* on another chapter. Chapters and page numbers can also be dragged.
