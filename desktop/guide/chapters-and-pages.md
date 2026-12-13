# Chapters and pages
A book is chapters, and a chapter is numbered pages; these tools list, open, create and move them, and turn the pages of the chapter showing.

## What a page is

- **A book is chapters, and a chapter is pages.** A chapter is a section that holds pages, there only to organise the book. Nothing runs through a chapter from one page to the next, and headings make no structure: a heading is a text block like any other.
- **A page is a canvas of blocks.** Everything on it is a block with a place of its own: a text block (paragraphs, headings, list items, code, tables and formulas), a picture or a widget. A page is stored with the book. Its number is its place in its chapter, and it does not change with the window.
- **Places are shares of the page.** Each block has `x`, `y` (its top-left corner), `width` and `height`. The origin (0, 0) is the middle of the page, so the page runs from −0.5 to 0.5 across and down, and y grows downwards. `x` and `width` are shares of the page's width; `y` and `height` are shares of its height. The page is the window: it fills it, whatever its shape. Type is its size on a page of 1,600 by 1,000 pixels and scales with the page, by the side it is smaller on, so a wider window holds more letters to a line. A text block's height is measured in the window that shows it, so in a window of another shape a block may be taller or shorter, and what is under it makes way.
- **Width is set, height follows the content.** A block's width is set when it is placed or sized. Its text wraps inside that width, and the block grows downwards as text is added.
- **Nothing overlaps; what is in the way makes way.** When a block is put or moved somewhere, or grows as its text grows, it keeps its place, and each block it would lie over moves to the nearest place on its page with room for it, on whichever side. A block with no room left on its page goes on to the next page (made if there is none), as near the same place as there is room, and the blocks there make way for it in turn. Nothing comes back by itself when the room is free again.
- **Given no place,** a block goes in free room on the page: under the block it follows when there is room right there, otherwise the highest free place, then the leftmost. Only when the page has no room does it go on to the next page, which is made if there is none.
- **Given a place,** a block is put there, and what it would lie over makes way. A place off the page is refused.
- **A block never grows past the foot of the page.** It may grow down to the foot, moving what is under it out of the way, but no further: typing past the foot does not go in, and a paste or a write puts in as much as fits and says what did not (see `writing`).
- **Reading order** is top to bottom, then left to right. It is worked out from the places and stored nowhere. `page.read`, search, export and the voice all read in this order.
- **Pinned panels** are not blocks. They belong to the view and stand over every page, keeping their place across page turns. They take their room away from every page: blocks make way for them, so pinning a panel leaves less of the page for blocks (see `panels`).

**Pages are made on demand.** The `+` in the footer (*New page* in the page menu) turns to a new page after the one showing. It has nothing on it, and is kept only once something is put on it. When the book has a default design template (*Default template ▸* in the page menu), the page is made of it: its text blocks stand placed and empty, and the page is kept at once. A block that finds no room on its page also makes a new page when there is no next one.

**A page number** is the one in the footer, counted within its chapter. It names the same page until pages are added, moved or removed before it. To keep hold of a page, keep its `pageId`; to keep hold of a place on it, keep a block id: `canvas.goto { blockId }` shows whichever page holds that block.

## Chapters

- `chapter.list {}`: number, id, title, how many pages each has, and which one is showing.
- `chapter.open { chapterId | number }`: turn to a chapter, at the page the reader was last at. Its pages then fill the footer and the page tools work in it.
- `chapter.create { title?, position?, open? }`: add a chapter. Its first page is empty, or made of the book's default design template when it has one. `title` defaults to "Chapter N", `position` (1-based) to the end, `open` to true.
- `chapter.rename { title, chapterId | number }`: with neither id nor number, the chapter showing.
- `chapter.move { position, chapterId | number, baseRevision? }`: put a chapter at another place; the others keep their order.

Deleting a chapter is the user's alone (the chapter list in the footer, *Delete chapter…*): it deletes all of its pages and every widget on them at once.

## Pages

- `page.list {}`: the pages of the chapter showing: number, `id`, whether it is showing, its first heading or line, and how many blocks and panels it holds.
- `page.read { number | pageId }`: one page in full (see `reading`): its blocks in reading order, each with its place and its whole text, the free room on the page, and the type (how many letters a line of a given width holds, and how tall a line is). Without a number, the page showing.
- `page.context { all?, chapter? }`: the page in view in full and the pages of the chapter showing, in order (number, id, title, how many blocks, when last edited). With `all: true` it returns instead every page of the book by chapter, or of one `chapter`. A voice call or a helper is given this with its turn.
- `page.show { number | pageId }`: turn to a page.
- `page.new { template? }`: turn to a new page after the page showing, made of the named design template or, without one, the book's default (see [writing](writing.md)). Its blocks are empty and the page is kept at once; a `Blank` page is kept only once something is put on it.
- `page.move { page | pageId, chapter | chapterId, position?, show?, baseRevision? }`: move a page, with all that is on it, to a chapter (another, or its own) at a 1-based `position` among its pages (the end by default). Without `page` or `pageId`, the page showing. `show: true` also turns to it.
- `canvas.move { blockIds | nodeIds, page | pageId, chapter | chapterId, show? }`: move blocks to another page, of this chapter or another. Each goes in free room on that page, and on to a new page after it when there is none. See `writing`.
- `canvas.goto { page | pageId | blockId | panelId }`: go to a place. With a block or panel id it opens that item's page, scrolls to it and highlights it; a place in another chapter opens that chapter.

**The page showing** (marked `current` in `page.list` and `canvas.overview`) is the page the user's window is on right now. It follows the user when they turn a page, and it follows the window when something brings it to another page: when you write somewhere and show it, the window goes there and that page becomes the current one. So when the user says "here" or "this page", read the current page at that moment rather than relying on what it was earlier in the conversation.

No agent tool deletes a page. To clear one, erase its blocks and close its panels (`writing`, `panels`); a page with nothing left on it is not kept.

## Examples

```
chapter.create { "title": "Research notes" }
page.move { "page": 3, "chapter": 2, "show": true }
canvas.move { "blockIds": ["b-…"], "page": 4 }
canvas.goto { "blockId": "b-…" }
```

## Safe changes

`chapter.move` and `page.move` take an optional `baseRevision`: the document revision you last read (from `canvas.read`). With it, the move is refused if the book changed in between, so you do not reorder something the user just edited.

## In the window

Click the chapter in the footer for the chapter list: *New chapter*, *Rename*, *Move up*, *Move down*, *Export this chapter…*, *Delete chapter…*, and *Move this page here* on another chapter. Each page has its number in the footer, and the `+` after them opens a new page. With Ctrl held, page numbers and chapters can be dragged to reorder them.
