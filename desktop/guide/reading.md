# Reading the canvas
How to see what is on the pages, what the user has selected, and where things are.

## The whole picture

`canvas.overview { page?, kinds?, preview? }` describes the chapter showing as the user sees it: every page with its blocks in reading order (kind, place, a text preview, and Markdown when the block has formatting) and its panels. For the page showing it also gives the free room as rectangles and the current selection.

Places are in the page's own units: `x`, `y` (the top-left corner), `width` and `height`, as shares of the page, with (0, 0) the middle of the page and the page running from −0.5 to 0.5 across and down (see `chapters-and-pages`).

On a large book ask for less:

```
canvas.overview { "page": 2 }
canvas.overview { "kinds": ["heading1", "heading2"], "preview": 0 }
```

## Reading the user's page reference

Use `read.page { "number": 3 }` when the user says “page 3”, or `read.page {}` for “this page”. Numbers start at one in the chapter the user was viewing. Reading a reference leaves their view in place. In a voice request or helper assignment the reference is captured for that request, so subsequent edits and page turns do not change the answer.

The result includes the book ID, chapter ID and title, page number and `pageId`, revision, `items` in reading order (top to bottom, then left to right), and a separate `pinned` list. Text items contain the visible text, its `blockId`, and a half-open `[start, end)` range in UTF-16 units. Use `read.block { "blockId": "…" }` for the whole block. Tables have cell rows, images have alt text, and widget entries identify the widget for further inspection.

Every page is stored, so any page of the chapter can be read the same way. Heights are those the window last measured, or estimated from the type for a block it has not drawn yet. Standalone owner calls read the current view at invocation. Voice tools are named `read_view_page` and `read_view_block`.

## One page in full

`page.read { number | pageId }` returns the page's blocks in reading order. Each has its id, type and place (`x`, `y`, `width`, `height`), with `rotate` and `mirror` when it is turned or mirrored. A text block lists what it holds, each with its id, kind and whole text, plus `markdown` when it has formatting, written the way `canvas.write` takes it. A table's Markdown is the whole pipe table; a nested list item carries its level. A widget block is the panel, by its id. It also gives:

- `freeRoom`: the room on the page where nothing stands, as rectangles in the same units;
- the type: how many letters a line holds across the page's whole width, and how tall a line is as a share of the page's height, so you can tell how tall a text will be before you write it (see `writing`);
- the pinned panels, which stand over every page and are no part of it; the room under them is not free.

With no argument it reads the page showing.

## What the user selected

`canvas.selection {}` returns the page, the blocks with character ranges, and the selected text, or null when nothing is selected. A collapsed selection is the caret position. When the user says "this" or "here", read the selection first.

## Search

`canvas.search { text?, kinds?, chapter?, page?, limit? }` searches the whole book, every chapter.

- `text`: all the words, in any order, case ignored.
- `kinds`: only blocks of those kinds. With `kinds` and no `text` it lists every such block, so `{ "kinds": ["heading1", "heading2"] }` is the outline.
- `chapter` limits the search to one chapter. `page` searches one page of the chapter showing. A page-scoped search includes panels placed on that page. Search without `page` also finds pinned panels.

Every result carries its chapter and page number, IDs and a snippet. For a text match, call `canvas.goto` with its `blockId` and, when present, its `chapterId`: this opens the page that holds it. For a panel match, pass its `panelId` and, when present, its `chapterId` to open the chapter and highlight the panel.

The user's own search is Ctrl+F.

## Content by reference

`content.read { ref }` reads something by reference:

- `{ "kind": "page", "number": 2 }` (a page of the chapter showing, as the footer numbers it);
- `{ "kind": "block", "id": "…" }`;
- a helper run's result;
- a reference carried by a source entry, such as a diff (`{ "kind": "git.diff", "id": "…" }`) or a mail body.

## What changed recently

`changes.search { text?, limit? }` searches the record of changes: source entries that changed, edits committed, runs that started and ended, widget responses. See `sources`.

## The raw document

`canvas.read {}` returns the chapter showing with its revision: its pages in order, the blocks on them (`nodes`, each with its page and place), what the blocks hold (`blocks`, each naming its `node`), its panels, and `pageId`, the page showing. `canvas.geometry {}` returns what the window last measured: the size of its view, the type, and each block's height. Most work does not need them: prefer `canvas.overview` and `page.read`, and use the revision from `canvas.read` only for tools that take `baseRevision`.

## Find records throughout the book

Open Find and choose **Entire book** or a scope. Pages is the default. Choose a passage or panel to navigate there. Choosing another record opens its details inside Find and keeps the chapter in place.

Agents use `book.search { text, scopes?, limit? }`. The scopes are `pages`, `resources`, `sessions`, `conversation`, `changes` and `results`. Pass a result's `ref` to `book.readHit` to read it without navigating. A reference belongs to its book, and both operations use the caller's current permissions. Resource search covers names and descriptions. Credential values stay in the wallet. A helper can discover retained results it created. The user can also find retained files from earlier versions.
