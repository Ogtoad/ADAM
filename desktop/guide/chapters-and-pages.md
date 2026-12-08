# Chapters and pages
A book is organised into chapters, each with its own pages; these tools list, open, create and move them.

A chapter is one text. A page is two columns of a fixed size that follows from the font and spacing settings, and the window draws it at whatever scale fits: a small window shows the same page smaller, not a different page. The column setting says how many columns the window shows, two to a page, so four columns is two pages side by side. What is on a page depends on the text, the settings and the widgets on it, not on the window; pages are still worked out when shown and stored nowhere.

A **page number** is the one in the footer of the user's window, counted within the chapter showing. Every tool that takes or returns a page number means that number, so it is the page the user sees and the voice says. It says where something is now; it is not an address. To keep hold of a place, keep a **block id**: `page.list` and `page.read` give the block each page begins with (`blockId`), and `canvas.goto { blockId }` shows whichever page holds a block.

A **page break** is the one thing about pages that is stored: text after it begins on a page of its own in every window. `page.new` makes one, and so does *New page* in the page menu. A `pageId` names the text between two page breaks (a stored page), which may take several of the window's pages; several entries of `page.list` then carry the same `pageId`.

## Chapters

- `chapter.list {}`: number, id, title, how many pages each holds, and which one is showing.
- `chapter.open { chapterId | number }`: turn to a chapter. Its pages then fill the footer and the page tools work in it.
- `chapter.create { title?, position?, open? }`: add a chapter with one empty page. `title` defaults to "Chapter N", `position` (1-based) to the end, `open` to true.
- `chapter.rename { title, chapterId | number }`: with neither id nor number, the chapter showing.
- `chapter.move { position, chapterId | number, baseRevision? }`: put a chapter at another place; the others keep their order.

Deleting a chapter is the user's alone (the chapter list in the footer, *Delete chapter…*): it deletes every page and widget in it at once.

## Pages

- `page.list {}`: the pages of the chapter showing, as the window shows them now: number, whether it is showing, its first heading or line, `blockId` (the block it begins with), `pageId` (the stored page it is part of), and how many blocks and panels it holds.
- `page.read { number | pageId }`: one page in full (see `reading`). By number, what the window shows on that page; with neither, the page showing. By `pageId`, the whole stored page, with `pages`: the numbers it takes.

**The page showing** (marked `current` in `page.list`, and `pageId` in `canvas.overview`) is the page the user's window is on right now. It follows the user when they turn a page, and it follows the window when something brings it to another page: when you write somewhere and show it, the window goes there and that page becomes the current one. So when the user says "here" or "this page", read the current page at that moment rather than relying on what it was earlier in the conversation.
- `page.show { number | pageId }`: turn to a page: by number, or the first page of a stored page.
- `page.new {}`: a page break at the end of the chapter, and the view on the fresh page after it.
- `page.move { pageId | page, chapterId | chapter, position?, show?, baseRevision? }`: move a stored page (all of the text between two page breaks; by `page`, the one that page number is part of), with the panels on it, to another chapter or to another place in its own. A chapter left with no page gets an empty one.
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
