# Writing on the canvas
Text goes onto a page as Markdown; blocks can then be replaced, erased or moved by id.

## Write

`canvas.write { markdown, after?, before?, replace?, align?, column?, span?, at? }`

By default the text goes to the end of what the page showing shows (where the text goes on after that page, just before the next page's first block). It goes into the canvas that page is of: on a new canvas (New page, `page.new`), into it. Give `after` or `before` (a block id) to insert there, `replace` (a block id) to swap out one block, `align` (`left`, `center`, `right`) for the alignment. `column`, `span` and `at` make what is written a node of its own, standing there (see *Writing for the layout* below). It returns the ids of the new blocks, the canvas and its `layout`.

The Markdown it takes:

| Write | For |
|---|---|
| `# Title`, `## Heading` | a title, a heading |
| a blank line between paragraphs | paragraphs |
| `- item`, indented under the item before to nest (up to four levels) | lists |
| a pipe table (`| a | b |`, then `| --- | ---: |`, then rows) | a table; one wider than a column spans the adjacent columns |
| `**bold**`, `*italic*`, `<u>underline</u>`, `` `code` ``, `[text](https://…)` | inline formatting; these nest |
| `[text]{color=red}` | coloured text. The names are `red`, `orange`, `green`, `blue`, `purple`, `grey`; an unknown name is an error that lists them |
| `$…$` or `\(…\)` in a line; `$$…$$` or `\[…\]` on its own line | maths, typeset with KaTeX |
| a fenced block (three backticks, an optional language) | code, kept verbatim |
| `![description](data:image/…)` on its own line, or a raw `<svg>…</svg>` | an image, shown inline and scaled to fit |

Example:

```
canvas.write { "markdown": "## Findings\n\n- The build takes [**nine minutes**]{color=red}\n  - most of it in tests\n\n| Step | Time |\n| --- | ---: |\n| compile | 2:10 |\n| test | 6:40 |" }
```

To change a block, read it (`page.read` gives its Markdown), then write the new text with `replace`.

Inside a line: `**bold**`, `_italic_`, `<u>underline</u>`, `` `code` ``, `[a link](https://…)`, `$maths$`, and text set apart as `[text]{color=red size=large font=sans}`, with any of the three and in any order. Colours are the palette's names; sizes are `small`, `large`, `larger` and `huge` (of the text around it); fonts are `serif`, `sans`, `mono`, `rounded`, `slab` and `hand`. They are for a word or a phrase that should stand out: a heading is `#` or `##`, not big text, and a whole piece in another face is the book's font (`workspace.configure`), not a font on every paragraph. The user sets them from the page menu on selected text (*Text colour*, *Text size*, *Font*).

## Erase and move

- `canvas.erase { blockIds: [...] }`: remove blocks.
- `canvas.move { blockIds | panelId, toPage | after | before, show? }`: move blocks (kept in their document order) or one panel within the chapter. `toPage` is a page number (blocks go at the end of its text, a panel is anchored to the block it begins with); `after` and `before` name a block. `show: true` also turns to them. To another chapter: `page.move`.

## Writing for the layout

A page holds nodes. Its text is one of them, the **text block**: it fills the page unless it was put somewhere, sets its text in columns, and goes on in the same block on the next page. Read first: `page.read` gives the page's `textBlock` and the `place` of every node that stands by itself.

**Long text: an essay, a report, notes, a chapter.** Write it into the text block, and the window sets it: it fills the block's columns, goes on to the next page by itself, keeps a heading with what follows it, and is set anew when the window, the settings or the block change. So:

- Write the whole piece in one `canvas.write`, as Markdown, with no `column`, `span` or `at`: one `# ` title, `## ` for each section, a blank line between paragraphs, lists and tables where the content is one. Paragraphs of a few sentences read better than one long block.
- Do not start a page for each section, and do not place its paragraphs: a page is full when the window says so, not when you decide.
- To work on text that is there, change it where it stands (`canvas.revise`, or `canvas.write { replace }`).
- Line length: a column of text is comfortable at about 45 to 75 characters. If the text block is wide and its lines are long, give it more columns (`canvas.layout { textColumns: 3 }`); if a picture or a note is to stand beside the text, make the block narrower (`canvas.layout { textBlock: { column: 1, span: 8 } }`) and put the node in the room that leaves (`column: 9, span: 4`).

**Pieces beside the text, or a page of pieces** (a picture beside a paragraph, a pull quote, a caption, a summary beside a chart, a board, a dashboard of widgets). Each piece is a node of its own with a place, `{ column, span, at }`, on a page measured in twelve columns:

- One idea to a piece: a heading with its few paragraphs, a picture, a table, a widget. Write each piece with its own `canvas.write { column, span }`; the blocks of one write stand under each other there.
- A title across the top: `column: 1, span: 12, at: 0`.
- Widths that read: give running text 4 to 6 of the twelve columns, a picture or a table 4 to 12; never 1 or 2 for text. A wide piece of running text (8 or more) reads better set in two or three columns of its own: `canvas.place { blockId, textColumns: 2 }`.
- Symmetry: keep to whole columns (1, 4, 7, 10 for four pieces of 3; 1 and 7 for two of 6), give pieces that belong side by side the same `at`, and leave the same room between them. That is what the user's own alignment guides do.
- Leave `at` out unless a piece must start at a certain height: without it a piece stands under the one before it, so the page fills from the top and nothing needs measuring.
- Free nodes stand on the page where they are put, and the text makes way for them: its lines go beside a node that leaves room in the column and pass below one that does not, and what no longer fits goes on to the next column or page. So a picture set in a column of text is wrapped by it. For a page of pieces with the text kept apart from them, make the text block narrower or shorter and put the pieces in the room that leaves. On a page that is all pieces, the text block has nothing in it and is no matter.
- What the user has put somewhere stays there: add beside or under it, and move their things only when asked.
- A label down the side of the page, or a stamp at an angle: `canvas.place { blockId, rotate: -90 }` turns a piece about its middle where it stands (`mirror: "h"` flips it). Keep running text upright.
- Then read the page again (`page.read`): each `place` is where it stands. `canvas.place` moves one piece, and `automatic: true` puts it back into the text.

**A short addition** (a note, an answer, a list of a few lines) goes where the user is looking, with no place given: into the text block, at the end of what the page shows.

## What the user does

Click a paragraph to edit in place; Enter starts writing at the end of the page; Tab and Shift+Tab nest a list item; double-click a table cell to edit it. The right-click menu on selected text has formatting and text colour; a table is made with `canvas.write` (a pipe table). Undo is the user's (Ctrl+Z).

Edits by the user and by agents go through the same host and are serialised. If the text you read has changed since, your change may be refused with the current state: read again and resubmit rather than forcing it.
