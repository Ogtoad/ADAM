# Chapters and pages
A book is organised into chapters; these tools list, open, create and move them, and turn the pages of the chapter showing.

A chapter is one text: its blocks, in order. That is all the book stores of it. A **page is what the canvas shows at once**: all the columns in view, however many the column setting (or the window's fit) gives. Columns have a fixed size that follows from the font and spacing settings, and the window draws them at whatever scale fits. The text runs through the columns of a page in order, then on to the next page. A paragraph that does not fit the foot of a column is cut between two lines and goes on at the top of the next column, or of the next page. A paragraph that spans both columns goes on at the top of the next page, across both columns there too. It is the page's where it begins: that page holds it, and the next page is named by the block after it. Pages are worked out by the window and stored nowhere, so there are no page ids and no page breaks.

A **page number** is the one in the footer of the user's window, counted within the chapter showing. Every tool that takes or returns a page number means that number, so it is the page the user sees and the voice says. It says where something is now; it is not an address. To keep hold of a place, keep a **block id**: `page.list` and `page.read` give the block each page begins with (`blockId`), and `canvas.goto { blockId }` shows whichever page holds a block.

**New page** (the `+` in the footer, *New page* in the page menu) puts the caret at the first place after the chapter's last block where a line fits, in this window and its settings: on the last page when it has room, otherwise at the top of a new page after it. Nothing is written until something is typed, and no page is stored: the book keeps only the order of the blocks, so there is no other empty page to write on. An agent's `page.new` turns the window to an empty page after the last, as a place to look at; what is written there goes on at the end of the chapter, and the window goes with it.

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
