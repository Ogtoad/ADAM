# Keys and gestures
Everything the user does with the mouse and keyboard in the window: turning pages, writing, moving things, menus and shortcuts.

These are the user's own controls. An agent cannot press a key or move the pointer; it uses its tools for the same results (`page.show`, `canvas.move`, `canvas.place` and so on). Read this topic to tell the user how to do something by hand.

The keys below are the defaults as they are on Linux and Windows. On macOS, Cmd takes the place of Ctrl throughout: Cmd+F, Cmd+Z, Cmd held to move and resize, and Option held to change sizes with the wheel. The user can change them (see *Changing the keys*), so say the key the book has, from `workspace.config`, when it differs.

## Turning pages

| To do this | The user does |
|---|---|
| Go to the next or previous page | Turns the mouse wheel (or swipes on a trackpad) over a part of the page that does not scroll: down for the next page, up for the one before. One notch or one swipe turns one page. |
| Go to a page by number | Clicks its number in the footer. |
| Make a new page | Clicks `+` after the page numbers in the footer (or *New page* in the page menu): a new page after the one showing, made of the book's default design template and kept at once. |
| Go to another chapter | Clicks the chapter's name in the footer and picks one from the list; the list also makes a new chapter. A right-click on a chapter opens its own menu (rename, export, move, delete). |
| Find text anywhere in the book | Presses Ctrl+F, types, and picks a result with the arrow keys and Enter. |

The wheel turns no page where something under the pointer scrolls or uses the wheel itself: a panel that scrolls inside, a log, a terminal, a scripted widget, a browser panel. There it scrolls that thing. It also turns no page while a menu or a dialog is open, or with Ctrl, Shift, Alt or the Command key held.

## Writing

| To do this | The user does |
|---|---|
| Edit a paragraph in place | Double-clicks it. |
| Select a block, or edit it | Clicks a block to select it (it is outlined; no caret). Double-clicks it to write in it, with the caret where it was clicked. A click on bare page lets go of what is selected and ends writing; it never makes a block. |
| Start a new text block | Right-clicks the page where it should begin and chooses *New ▸ Text*. The block follows the pointer at once, no button held: its width, and the least height it keeps (it grows down as its text does). What would be in its way shows where it will go. A click sets it and starts writing in it (so does Enter); typing keeps it. Esc drops it. *New ▸ Image…* is sized the same way. A table or a formula is text: right-click a paragraph for *Table below* or *Formula below…*. *New ▸ Widget ▸* places another view of any widget the book has, closed ones too. The browser opens over the window from *Browser…* in the page menu, not on the page. A click or a drag on bare page never makes anything. |
| Stop writing | Presses Esc. |
| Start a new paragraph | Presses Enter while writing. The paragraph is in the same text block, under the one before. |
| Write more than fits | A text block grows downwards as you type, and what is under it makes way. At the foot of the page it stops: nothing more goes in there. Make the block wider, or start a new block elsewhere. |
| Bold, italic, underline | Selects text and presses Ctrl+B, Ctrl+I or Ctrl+U, or uses the right-click menu. A selection may span several paragraphs. |
| Colour text, add a link, add a formula | Selects text, right-clicks, and chooses from the menu. |
| Nest a list item, or lift it back | Presses Tab, or Shift+Tab, while writing in the item. |
| Edit a table cell | Double-clicks the cell. |
| Paste several lines | Pastes as usual: each line becomes a paragraph of its own. What would take the block past the foot of the page is left out, and a note says so. |
| Fix a misspelled word | While writing, misspelled words are underlined. Right-clicks one: the menu's *Spelling* section lists suggestions (choosing one replaces the word) and *Add to the dictionary*. |
| Choose the spelling languages, or turn spelling off | Opens Settings, *Canvas*, *Spelling*: up to five languages are checked together; with none chosen the system language is used. An agent does the same with `workspace.configure { spellcheck, spellLanguages }`. |
| Undo, redo | Presses Ctrl+Z, and Ctrl+Shift+Z or Ctrl+Y. Undo covers the user's own changes, never an agent's. What a step puts back keeps its place: a block that has come to stand there since makes way. |

## Moving and sizing things

Blocks move with a plain drag. Two keys are held for the rest of the layout, each for its own gesture. **Ctrl** (Cmd on macOS) resizes things by their sides and moves a widget from anywhere on it. **Alt** (Option on macOS) changes sizes with the wheel. Either can be changed under Settings, *Input*.

Every block on a page stands where it was put, and none lies over another. A block can be put anywhere on the page: what is in its way makes way, each moving to the nearest place on the page with room for it, or on to the next page when there is none. Nothing comes back by itself afterwards.

| To do this | The user does |
|---|---|
| See what can be moved and resized | Holds Ctrl: every block and panel on the page shows as a box that fits around its content. The box under the pointer is outlined, with grips on its two sides and at its bottom-right corner (the sides make it wider or narrower, the corner scales it). |
| Select several blocks | A drag that begins on bare page draws a rectangle that selects the blocks it touches, widgets too (with Shift, added to what is selected), writing or not: it takes the caret out of the text. Shift and a click on a block adds it or takes it out, when the caret is not in the text (Esc takes it out). A drag that begins on text, or Shift and a click while writing, selects text instead. Selected blocks are outlined; a plain click elsewhere, or Esc, lets go of them. |
| Act on the selected blocks | Drags one of them: they all move, keeping their places beside each other, and what is in their way makes way. Drags the corner of one: they all scale with their content. Drags the side of one: they are all made wider or narrower by as much, a widget too. Turns the wheel over one with Ctrl: what each of them holds scales by as much (a picture is made as much wider). Right-clicks one: *Align*, *Rotate*, *Mirror*, *Move to a new page* and *Delete* apply to all; *Font size* and *Columns* apply to every selected block of text and skip the others. What is in the way of a block that grows makes way; when one of them would pass the foot of the page, none is changed and a note says so. Delete or Backspace takes them away. Each is one step to undo. |
| Move a block or a panel | Drags it: a block from anywhere on it, a widget by its title bar. The block being written in, or any part of a widget, moves with Ctrl held, from anywhere but its sides. While it is dragged, the place it would land is outlined. Letting go anywhere on the page puts it there, and the blocks in its way move to the nearest room, on the page or on the next. Dropped onto a page number in the footer, it goes in free room on that page, or on a new page after it when there is none. |
| Line things up | Nothing more: a block that is moved, or a side that is dragged, is drawn to a line when it comes near one, and the line is shown. The lines are the page's edges and its middle, and the edges of the other blocks. `workspace.configure { alignGuides: false }` turns that off. |
| Scale a block with what it holds | Selects it (or holds Ctrl) and drags the grip at its bottom-right corner: the box and its content grow or shrink together, its top left staying. A text block's font size follows, so its lines stay as they were; a picture, a formula, a table and a widget's content scale too. What is selected with it scales by as much, and what is in the way makes way. Esc puts it back. |
| Make a block or a panel wider or narrower | Selects it (or holds Ctrl) and drags one of its sides. Only the width is set: the height follows the content, so a narrower block of text is taller. What a wider or taller block would lie over makes way; a side stops where the block would pass the edge of the page or, made narrower, its foot. A label says the width. The blocks selected with it change with it. |
| Make a block or a panel taller or shorter | Nothing: a block is as tall as its content. A panel with more to show than its room scrolls inside. |
| Move or size a pinned panel | Holds Ctrl and drags it; with Ctrl held it also shows a block's grips: a side sets its width, the corner scales it with what it holds. A pinned panel stands over every page and keeps its place when the page is turned. Blocks make way for it on every page, so pinning one leaves less of the page for them; nothing comes back when it is unpinned. |
| Reorder pages | Holds Ctrl and drags a page number in the footer. |
| Reorder chapters | Opens the chapter list, holds Ctrl and drags a chapter. |
| Cancel a drag or a resize | Presses Esc, or releases Ctrl: the page goes back to how it was. |
| Scale what is in a block | Holds Ctrl and turns the wheel over it: a paragraph, a heading, a list, code, maths, a table, a picture or a widget. Its content grows or shrinks, and a readout says by how much; its place and width stay as they are. What is under it makes way, down to the foot of the page. Over one of several selected blocks, all of them scale. Ctrl+Z takes it back. Ctrl+wheel never zooms the page. |
| Change sizes with the wheel | Holds Alt and rests the pointer on a region: the region is marked and a readout names what the wheel will change. At a panel's edge, the panel's padding. The book's text size is set in Settings, Layout. |
| Add something where you point | Right-clicks the place: *New ▸ Text* or *Image…* puts it there (for a table, right-click a paragraph and choose *Table below*); *Widget ▸* lists the book's widgets and places another view of one there (the same widget, its values shared). What is in its way makes way. |
| Turn or mirror a block | Holds Ctrl and Shift and turns the wheel over a block: it turns about its middle, fifteen degrees a notch. Or right-clicks it: *Rotate ▸* a quarter turn right or left, a half turn, *Upright*; *Mirror ▸ Left to right* or *Top to bottom*. A quarter turn sets text running down or up the page. What is selected with it turns too. It still moves, snaps and is sized by the box it stands in. |
| Fit the page to the window | Nothing: the page has one shape (16 to 10) and the window shows the whole of it, as large as fits, in the middle. Everything on it, the type too, grows and shrinks with it, so a line holds the same words and every block stands where it stood in a window of any size or shape. |

## Menus and panels

| To do this | The user does |
|---|---|
| Open the page menu | Right-clicks the page. The page's and the blocks' menus open on a right-click only. *New ▸ Text* in the page menu starts a new text block where it was right-clicked, to be sized as above. Its right-click menu offers *Browser…* (the browser over the window, with tabs, recording), *Insert here › Browser panel…*, or add a file to context. Use the book menu for imports. |
| Open a block's menu | Right-clicks text, a table cell, a formula or an image. Inside a selection the menu applies to the selected content. Outside it the menu applies to the clicked item. |
| Use a panel's controls | Moves the pointer over the panel, or focuses it: its tools appear in the header. |
| Change the size or the font of text | Selects text, right-clicks, and chooses *Text size* (Small, Large, Larger, Huge) or *Font* (Serif, Sans, Mono, Rounded, Slab, Hand); *Default* takes it off. |
| Go to a chapter, a page, a heading or words in the text | Presses Ctrl+P, types a few letters (or a page number), chooses with the arrow keys and presses Enter. Esc closes it. |
| Open Activity | Presses Ctrl+Shift+P. |
| Open Settings | Clicks the cog in the top bar, or presses Ctrl+comma. |
| Close a menu | Presses Esc. |
| Scroll a long panel | Turns the wheel over it, drags or clicks its scrollbar, or focuses the scrollbar and uses the arrow keys, Page Up, Page Down, Home and End. |

## Changing the keys

The user opens Settings, *Input*. A change there applies at once and is kept on this computer, so the keys are the same in every book; so are the microphone and the talk key under Settings, Voice. Menus show the current shortcut beside a bound action.

| To do this | The user does |
|---|---|
| Give an action another key | Clicks *Add…* in the action's row and presses the keys. An action can have up to three. |
| Take a key away | Clicks the key in the action's row. An action may be left with no key. |
| Change the key held to move and resize | Chooses it under *Moving and resizing*: Automatic (Cmd on macOS, Ctrl elsewhere), Ctrl, Alt or the Command key. |
| Change the key held to change sizes with the wheel | Chooses it under *Moving and resizing*: Automatic (Alt, Option on macOS; the other key when the move key is Alt), Ctrl, Alt or the Command key. The two keys must differ. |
| Go back to the defaults | Clicks *Reset keys*. |
| Use the talk key while another program has the keyboard | Chooses under Settings, Voice, *Where the talk key works*: everywhere while held, or everywhere with each press turning the microphone on or off. The key is then taken from every other program. Off unless chosen. |
| Stop the wheel from turning the page | Unticks *The wheel turns the page* under *Behaviour*. |
| Talk to the voice assistant only while a key is held | Chooses *Only while the talk key is held* under Settings, Voice, *Microphone*. A call then starts muted, and the microphone is on while the talk key (F9 unless changed) is held. With the microphone open through the call, the same key opens a microphone the user has muted for as long as it is held. |

The actions that have keys: find in the book, go to (Ctrl+P), open Activity, open Settings, undo, redo, bold, italic, underline, and talking to the voice assistant (a key that is held, F9). Adding or deleting a table's row or column and renaming the chapter have no key until they are given one. A key needs Ctrl, Alt or the Command key, or is a function key; a key another action has is refused until it is removed there; copy, paste, cut and select all keep their own keys. In a terminal the search key goes to the program running there, and opens search with Shift added.

An agent changes them only when the user asks, with `workspace.configure { keys, layoutKey, sizeKey }`: `keys` names the actions to change (`search`, `goto`, `processes`, `settings`, `undo`, `redo`, `bold`, `italic`, `underline`, `table.add-row`, `table.add-column`, `table.delete-row`, `table.delete-column`, `chapter.rename`, `talk`), each with its whole list of keys written like `Mod+Shift+P`, where `Mod` is Cmd on macOS and Ctrl elsewhere; an action left out keeps the keys it has, and `[]` leaves one without a key. A key that is refused in Settings is refused here, by name: one without Ctrl, Alt or Mod that is not a function key, the clipboard's keys, and a key another action already has (give that action other keys in the same call). `layoutKey` and `sizeKey` are `auto`, `ctrl`, `alt` or `meta`, and differ. `wheelTurnsPages` (true or false), `voiceInput` (`open` or `hold`) and `globalTalk` (`off`, `hold` or `toggle`) are set the same way.

## The voice card and the footer

| To do this | The user does |
|---|---|
| Start or end a voice call, mute the microphone | Clicks the voice card and chooses from its menu. The same menu expands or collapses the log of what was said. |
| Move the voice card, or put it back | Holds Ctrl and drags it; its menu has *Move back to its place* (the right edge of the window, halfway down). |
| Rename a chapter or a book | Double-clicks the chapter's name or the book's title in the footer and types the new name in place; *Rename* in their menus does the same. |
| Open the book menu | Clicks the book's title in the footer: new book, open a book file, save a copy, password, lock. |
