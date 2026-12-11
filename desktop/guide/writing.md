# Writing on the canvas
Text goes onto a page as Markdown; blocks can then be replaced, erased or moved by id.

## Write

`canvas.write { markdown, after?, before?, replace?, align? }`

By default the text goes to the end of what the page showing shows (where the text goes on after that page, just before the next page's first block). On the empty page after the last (New page), the end of the chapter. Give `after` or `before` (a block id) to insert there, `replace` (a block id) to swap out one block, `align` (`left`, `center`, `right`) for the alignment. It returns the ids of the new blocks.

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

## Erase and move

- `canvas.erase { blockIds: [...] }`: remove blocks.
- `canvas.move { blockIds | panelId, toPage | after | before, show? }`: move blocks (kept in their document order) or one panel within the chapter. `toPage` is a page number (blocks go at the end of its text, a panel is anchored to the block it begins with); `after` and `before` name a block. `show: true` also turns to them. To another chapter: `page.move`.

## Pages fill and turn

A page holds what fits its columns; `canvas.overview` reports the free space per column on the page showing. When a page is full, `page.new {}` turns to a fresh one.

## What the user does

Click a paragraph to edit in place; Enter starts writing at the end of the page; Tab and Shift+Tab nest a list item; double-click a table cell to edit it. The right-click menu on selected text has formatting and text colour, and on a text block *Insert table below*. Undo is the user's (Ctrl+Z).

Edits by the user and by agents go through the same host and are serialised. If the text you read has changed since, your change may be refused with the current state: read again and resubmit rather than forcing it.
