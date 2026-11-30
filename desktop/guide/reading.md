# Reading the canvas
How to see what is on the pages, what the user has selected, and where things are.

## The whole picture

`canvas.overview { page?, pageId?, kinds?, preview? }` describes the canvas as the user sees it: every page with its blocks (kind, position, a text preview, and Markdown when the block has formatting) and panels. For the page showing it also gives each column's items with their top offset and height, the free space per column, and a suggested placement for something new, plus the current selection.

On a large book ask for less:

```
canvas.overview { "page": 2 }
canvas.overview { "kinds": ["heading1", "heading2"], "preview": 0 }
```

## One page in full

`page.read { number | pageId }` returns every block with its id, kind and whole text, plus `markdown` when the block has formatting, written the way `canvas.write` takes it. A table's Markdown is the whole pipe table; a nested list item carries its level. It also lists the page's panels. With no argument it reads the page showing.

## What the user selected

`canvas.selection {}` returns the page, the blocks with character ranges, and the selected text, or null when nothing is selected. A collapsed selection is the caret position. When the user says "this" or "here", read the selection first.

## Search

`canvas.search { text?, kinds?, chapter?, page?, limit? }` searches the whole book, every chapter.

- `text`: all the words, in any order, case ignored.
- `kinds`: only blocks of those kinds. With `kinds` and no `text` it lists every such block, so `{ "kinds": ["heading1", "heading2"] }` is the outline.
- `chapter` limits it to one chapter, `page` to one page.

Results carry the page number within their chapter, ids and a snippet. Go to one with `canvas.goto { blockId }`.

The user's own search is Ctrl+F.

## Content by reference

`content.read { ref }` reads something by reference:

- `{ "kind": "page", "pageId": "…" }` or `{ "kind": "page", "number": 2 }`;
- `{ "kind": "block", "id": "…" }`;
- a helper run's result;
- a reference carried by a source entry, such as a diff (`{ "kind": "git.diff", "id": "…" }`) or a mail body.

## What changed recently

`changes.search { text?, limit? }` searches the record of changes: source entries that changed, edits committed, runs that started and ended, widget responses. See `sources`.

## The raw document

`canvas.read {}` returns the document as stored, with its revision. `canvas.geometry {}` returns the last layout the window measured. Most work does not need them: prefer `canvas.overview` and `page.read`, and use the revision from `canvas.read` only for tools that take `baseRevision`.
