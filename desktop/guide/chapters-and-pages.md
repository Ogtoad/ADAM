# Chapters and pages
A book is organised into chapters, each with its own pages; these tools list, open, create and move them.

Page numbers count within the chapter that is showing. The footer shows the book's title, the chapter showing and the page numbers of that chapter.

## Chapters

- `chapter.list {}`: number, id, title, how many pages each holds, and which one is showing.
- `chapter.open { chapterId | number }`: turn to a chapter. Its pages then fill the footer and the page tools work in it.
- `chapter.create { title?, position?, open? }`: add a chapter with one empty page. `title` defaults to "Chapter N", `position` (1-based) to the end, `open` to true.
- `chapter.rename { title, chapterId | number }`: with neither id nor number, the chapter showing.
- `chapter.move { position, chapterId | number, baseRevision? }`: put a chapter at another place; the others keep their order.

Deleting a chapter is the user's alone (the chapter list in the footer, *Delete chapter…*): it deletes every page and widget in it at once.

## Pages

- `page.list {}`: the pages of the chapter showing: number, id, whether it is showing, its first heading or line, and how many blocks and panels it holds.
- `page.read { number | pageId }`: one page in full (see `reading`). With neither, the page showing.

**The page showing** (marked `current` in `page.list`, and `pageId` in `canvas.overview`) is the page the user's window is on right now. It follows the user when they turn a page, and it follows the window when something brings it to another page: when you write somewhere and show it, the window goes there and that page becomes the current one. So when the user says "here" or "this page", read the current page at that moment rather than relying on what it was earlier in the conversation.
- `page.show { number | pageId }`: turn to a page.
- `page.new {}`: turn to a fresh page at the end.
- `page.move { pageId | page, chapterId | chapter, position?, show?, baseRevision? }`: move a page, with the panels on it, to another chapter or to another place in its own. A chapter left with no page gets an empty one.
- `canvas.goto { pageId | page | blockId | panelId }`: go to a place. With a block or panel id it opens that item's page, scrolls to it and highlights it; a place in another chapter opens that chapter.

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
