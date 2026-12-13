# Writing on the canvas
Text goes onto a page as Markdown, as a block with a place of its own; blocks can then be revised, replaced, erased, placed and moved by id.

## Blocks and their ids

Everything on a page is a block with a place (see `chapters-and-pages`): a text block, a picture or a widget. A text block holds paragraphs, headings, list items, code, tables and displayed formulas, one under another, each with an id of its own: a table or a formula is text, not a block of its own. (A book written before may still have a table or a formula standing as a block of its own.) `page.read` gives both: each block on the page with its id and place, and inside a text block what it holds, with their ids. `blockIds` name what a block holds (a paragraph, a heading, a table, a formula, a picture); `nodeIds` name whole blocks on the page. Where a tool takes either, a picture can be named by either id.

## Write

`canvas.write { markdown, page? | pageId?, x?, y?, width?, columns?, fontSize?, replace? }`

- **With no place,** what is written goes in free room on the page showing (or on `page` / `pageId`): under the block it follows when there is room there, otherwise the highest free place, then the leftmost. When the page has no room for it, it goes on to the next page, which is made if there is none.
- **With `x` and `y`,** its top-left corner is put there, in the page's own units: −0.5 to 0.5 across and down, 0 the middle of the page. `width` is how wide it is, a share of the page's width. Left out, running text gets a reading measure: the widest of the whole page, a half, a third, a quarter, a fifth or a sixth of it whose lines hold at most about 75 letters (`page.read` gives it as `type.readingWidth`). The blocks it would lie over make way: each moves to the nearest place on the page with room for it, or on to the next page. A place off the page is refused.
- `fontSize` sets a text block in a size of its own, in pixels (8 to 96), instead of the book's; headings in it keep their proportion to it. It is for a title, a pull quote, a caption or small print: running text stays at the book's size. `canvas.place { nodeId, fontSize }` changes it afterwards (0: the book's again), and the user has *Font size* in the block's menu, and scales a block with its text by dragging its corner (which sets its font size).
- `replace` (a block id) says one block anew where it stands, keeping its place. Its block on the page may grow down to the foot; what does not fit is cut and returned as `notWritten`, as from any write.

It returns the ids of the new blocks, the page and the place they were put, and which other blocks moved to make way, and where to. One write makes one text block of its paragraphs, headings, lists and code, with its tables and displayed formulas among them; an image is a block of its own.

**What does not fit on the page is not written.** A block grows downwards only. It may grow down to the foot of the page, and what is under it makes way, but it never grows past the foot. A write puts in as much as fits above the foot, cut at the end of a word, and returns the rest as `notWritten: { markdown, chars, room }`: the Markdown left over, how many characters that is, and the room there was. Write the rest as a new block (`canvas.write` with that Markdown and no place goes in free room, or on the next page). Sizing the text before writing avoids the cut: see *Writing for the layout*.

The Markdown it takes:

| Write | For |
|---|---|
| `# Title`, `## Heading` | a title, a heading |
| a blank line between paragraphs | paragraphs |
| `- item`, indented under the item before to nest (up to four levels) | lists |
| a pipe table (`| a | b |`, then `| --- | ---: |`, then rows) | a table |
| `**bold**`, `*italic*`, `<u>underline</u>`, `` `code` ``, `[text](https://…)` | inline formatting; these nest |
| `[text]{color=red}` | coloured text. The names are `red`, `orange`, `green`, `blue`, `purple`, `grey`; an unknown name is an error that lists them |
| `$…$` or `\(…\)` in a line; `$$…$$` or `\[…\]` on its own line | maths, typeset with KaTeX |
| a fenced block (three backticks, an optional language) | code, kept verbatim |
| `![description](data:image/…)` on its own line, or a raw `<svg>…</svg>` | an image, scaled to the width of its block |

A diagram (an automaton, a flowchart, any graph) is not drawn by hand as SVG: `diagram.write { dot }` takes it in DOT and lays it out (the topic `diagrams`, of the `diagram` extension; see `extensions`).

Example:

```
canvas.write { "markdown": "## Findings\n\n- The build takes [**nine minutes**]{color=red}\n  - most of it in tests\n\n| Step | Time |\n| --- | ---: |\n| compile | 2:10 |\n| test | 6:40 |",
               "x": -0.45, "y": -0.4, "width": 0.4 }
```

Inside a line: `**bold**`, `_italic_`, `<u>underline</u>`, `` `code` ``, `[a link](https://…)`, `$maths$`, and text set apart as `[text]{color=red size=large font=sans}`, with any of the three and in any order. Colours are the palette's names; sizes are `small`, `large`, `larger` and `huge` (of the text around it); fonts are `serif`, `sans`, `mono`, `rounded`, `slab` and `hand`. They are for a word or a phrase that should stand out: a heading is `#` or `##`, not big text, and a whole piece in another face is the book's font (`workspace.configure`), not a font on every paragraph. The user sets them from the page menu on selected text (*Text colour*, *Text size*, *Font*).

## Change text where it stands

`canvas.revise { edits: [{ blockId, find?, with }] }` changes text already on the page: a wording, a sentence worked into a paragraph, a paragraph or heading said anew. `find` is the text to change exactly as the block has it (its Markdown as `page.read` gives it), and must occur once in that block; `with` is what stands there instead. Leave `find` out to say the whole block anew. The block keeps its id, its kind and its place. Blocks under it make way as it grows, but an edit that would make it grow past the foot of the page is refused: write the longer text as a new block. An edit stays inside its block: a new paragraph, heading or displayed formula is written with `canvas.write`.

To replace a picture, a table or a formula, write it anew with `canvas.write { replace }`. The user puts a table or a formula under a paragraph from its menu (*Table below*, *Formula below…*).

## Erase, place and move

- `canvas.erase { blockIds | nodeIds }`: remove what a block holds (`blockIds`) or whole blocks (`nodeIds`). A text block left with nothing in it goes. A widget is closed with `widget.close`.
- `canvas.place { blockId | nodeId | panelId, x?, y?, width?, columns?, fontSize?, rotate?, mirror?, page? }`: put a block or a widget somewhere else on its page, or on another `page` of the chapter, or make it wider or narrower. Give only what changes. What it would lie over makes way, as for a write, and the result says which blocks moved. A place off the page, or over a widget pinned over every page, is refused. `rotate` turns it about its middle (degrees clockwise); `mirror` is `h`, `v`, `hv` or `none`.
- `canvas.move { blockIds | nodeIds, page | pageId, chapter | chapterId, show? }`: move blocks to another page, in this chapter or another. Each goes in free room there, and on to a new page after it when there is none. `show: true` also turns to them.
- `canvas.align { nodeIds | blockIds, side, baseRevision? }`: line up two or more blocks of one page by a side. `side` is `left`, `right`, `top` or `bottom` (their edges on one line), or `center` or `middle` (their middles on one vertical or horizontal line, the first block's). Each goes as close to the line as it can without lying over another block or a pinned widget. The result says which blocks moved, with their new `x` and `y`.

## Writing for the layout

Read the page first. `page.read` gives each block's place (`x`, `y`, `width`, `height`), the free room on the page as rectangles (the room under pinned panels is not free), and the type: how many letters a line holds across the whole page's width, and how tall a line is as a share of the page's height. From these you can tell how tall a text will be at a width: its letters divided by the letters a line of that width holds gives its lines, and its lines times the line height (plus a little between paragraphs) gives its height. Write what fits where you put it, and the cut and `notWritten` stay a safety net.

**Long text: an essay, a report, notes, a chapter.**

- Write it in pieces that fit: a section, or a few paragraphs, to a block. Paragraphs of a few sentences read better than one long block.
- Leave the place out for the next piece: it goes under the piece before when there is room, and on to the next page when there is not. When a write returns `notWritten`, write that Markdown next in the same way.
- Line length: a line of running text is comfortable at about 45 to 75 letters. The width a text block gets when none is given keeps to that. The page takes the window's shape, so a line holds more letters in a wide window: check with the type and the viewport `page.read` gives, and put blocks of text side by side rather than one that spans the page.
- To work on text that is there, change it where it stands (`canvas.revise`, or `canvas.write { replace }`).

**Pieces side by side, or a page of pieces** (a picture beside a paragraph, a pull quote, a caption, a summary beside a chart, a board, a dashboard of widgets). Each piece is a block of its own with a place:

- One idea to a piece: a heading with its few paragraphs, a picture, a table, a widget. Write each with its own `canvas.write { x, y, width }`.
- A title across the top: `x: -0.45, y: -0.45, width: 0.9`.
- Halves, thirds and quarters of the page read well. Leave the same small gap between pieces (about 0.01 to 0.02) and the same margin at the page's edges.
- Give pieces that belong side by side the same `y`, and line up the edges of pieces above each other. That is what the user's own alignment guides do.
- What the user has put somewhere stays there: put new pieces in free room beside or under it. A place given over the user's things moves them out of the way, so give one only when you mean to, and move their things only when asked.
- A label down the side of the page, or a stamp at an angle: `canvas.place { blockId, rotate: -90 }` turns a piece about its middle where it stands (`mirror: "h"` flips it). Keep running text upright.
- Then read the page again (`page.read`): each place is where the piece stands.

**A short addition** (a note, an answer, a list of a few lines) goes where the user is looking, with no place given: in free room on the page showing.

## Design templates

A design template is where a page's text blocks stand and how each is set: its font size, columns, alignment and the kind of its first line, with a hint of what goes in it, and nothing written. `template.list` gives them: the app's own (*Zine*: a cover with a picture and an opening on the left, the inside on the right; *Article*: a title, a standfirst, the text in columns and a figure beside it; *Spread*: two pages as an open book; *Board*: a title, a large figure and notes) and those the user saved from a page (*Save page as template…* in the page menu). The app's own are laid out on a column grid that fills the page whatever its shape: four columns on an ordinary page, up to six on an ultrawide one, each a comfortable line of text wide. Every block spans whole columns, text set in columns stands on the same grid, heights are whole lines of text, and sizes are steps of one scale. Some of their blocks are places for a figure (`figure: true`, framed with a dashed line while empty): a picture, a diagram, a table or a formula written without `x` and `y` takes the next one, fitted whole in its box. One saved from a page stands at the same shares of the page. `template.list` and `page.new` give each block's box on the page.

A page starts empty, and a template is a reference for laying it out: `canvas.write { markdown, template: "Article", block: "Title" }` puts a piece where that block of the template stands on this page, set as the block is (its size, its columns on the grid, its alignment, a title where it is one). `block` is the start of the block's hint or its number in `template.list`; without it the piece goes into the first of the template's blocks of its sort that is still free, so a picture, diagram, table or formula written with `template` alone goes into the next place for a figure, fitted whole. Nothing empty is put on the page: write only the parts the piece has, and keep to one template on a page so everything stands on the same grid.

The user may give the book a default template (*Default template ▸* in the page menu; Blank, which is none, unless they did): a new page (`page.new`, the footer's `+`) and the first page of a chapter are then made of it, with its blocks placed and empty, each showing its hint. `canvas.write` without `x` and `y` on such a page fills its next empty block where it stands, as it is set: the result says which (`filled`), what is still empty (`stillEmpty`) and what did not fit (`notWritten: { markdown, chars, room }`, as from any write: write it again and it goes into the next). A place of your own is refused while blocks are empty: erase the ones the piece does not need. The page in view, as a helper is handed it, lists them as `toFill`.

`page.new { template }` makes a page of a given template after the page showing and turns to it (`Blank`: an empty page). Its blocks are empty, and `page.read` marks each with `empty: true` and its `hint`. Fill each with `canvas.write { markdown, replace: its blockId }`: it keeps its place, width, font size, columns and alignment. Write what the hint asks, sized to the box (its width and height, and the letters a line holds at its font size). Longer text makes the block grow down to the foot of the page, the blocks under it making way, and what does not fit even so is cut and comes back as `notWritten: { markdown, chars, room }`, leave none empty, and add no blocks of your own unless asked. For several pages laid out alike, make each with `page.new { template }`.

## What the user does

A click selects a block and a double click edits it in place; *New ▸ Text* in the page menu begins a text block where the page was right-clicked, sized by the pointer and set with a click, then written in; a drag on a block moves it, and a drag on empty page selects. Tab and Shift+Tab nest a list item; double-click a table cell to edit it. As a block grows, what is under it makes way; typing past the foot of the page does not go in, and a paste puts in what fits and says the rest did not. The right-click menu on selected text has formatting and text colour; a table is made with `canvas.write` (a pipe table). Undo is the user's (Ctrl+Z).

Edits by the user and by agents go through the same host and are serialised. If the text you read has changed since, your change may be refused with the current state: read again and resubmit rather than forcing it.
