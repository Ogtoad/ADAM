# Keys and gestures
Everything the user does with the mouse and keyboard in the window: turning pages, writing, moving things, menus and shortcuts.

These are the user's own controls. An agent cannot press a key or move the pointer; it uses its tools for the same results (`page.show`, `canvas.move`, `panel.arrange` and so on). Read this topic to tell the user how to do something by hand.

The keys below are the defaults as they are on Linux and Windows. On macOS, Cmd takes the place of Ctrl throughout: Cmd+F, Cmd+Z, Cmd held to move and resize, and Option held to change sizes with the wheel. The user can change them (see *Changing the keys*), so say the key the book has, from `workspace.config`, when it differs.

## Turning pages

| To do this | The user does |
|---|---|
| Go to the next or previous page | Turns the mouse wheel (or swipes on a trackpad) over a part of the page that does not scroll: down for the next page, up for the one before. One notch or one swipe turns one page. |
| Go to a page by number | Clicks its number in the footer. |
| Go to another chapter | Clicks the chapter's name in the footer and picks one from the list; the list also makes a new chapter. A right-click on a chapter opens its own menu (rename, export, move, delete). |
| Find text anywhere in the book | Presses Ctrl+F, types, and picks a result with the arrow keys and Enter. |

The wheel turns no page where something under the pointer scrolls or uses the wheel itself: a panel taller than its column, a log, a terminal, a scripted widget, a browser panel. There it scrolls that thing. It also turns no page while a menu or a dialog is open, or with Ctrl, Shift, Alt or the Command key held.

## Writing

| To do this | The user does |
|---|---|
| Edit a paragraph in place | Clicks it. |
| Start writing at the end of the page | Presses Enter with the page focused. |
| Stop writing | Presses Esc. |
| Start a new paragraph | Presses Enter while writing. |
| Bold, italic, underline | Selects text and presses Ctrl+B, Ctrl+I or Ctrl+U, or uses the right-click menu. A selection may span several paragraphs. |
| Colour text, add a link, add a formula | Selects text, right-clicks, and chooses from the menu. |
| Nest a list item, or lift it back | Presses Tab, or Shift+Tab, while writing in the item. |
| Edit a table cell | Double-clicks the cell. |
| Paste several lines | Pastes as usual: each line becomes a paragraph of its own. |
| Fix a misspelled word | While writing, misspelled words are underlined. Right-clicks one: the menu's *Spelling* section lists suggestions (choosing one replaces the word) and *Add to the dictionary*. |
| Choose the spelling languages, or turn spelling off | Opens Settings, *Workspace*, *Spelling*: up to five languages are checked together; with none chosen the system language is used. An agent does the same with `workspace.configure { spellcheck, spellLanguages }`. |
| Undo, redo | Presses Ctrl+Z, and Ctrl+Shift+Z or Ctrl+Y. Undo covers the user's own changes, never an agent's. |

## Moving and sizing things

Two keys are held for the layout, each for its own gesture. **Ctrl** (Cmd on macOS) moves things and resizes them by their sides. **Alt** (Option on macOS) changes sizes with the wheel. Either can be changed under Settings, *Input*.

| To do this | The user does |
|---|---|
| See what can be moved and resized | Holds Ctrl: the page, its columns and every block and panel show as boxes that fit around their content. The box under the pointer is outlined, with grips on its two sides; under a heading or a list item, what would move with it shows too. Without Ctrl nothing on the page can be moved or resized. |
| Select several nodes | A drag that begins on bare page draws a rectangle that selects the nodes it touches, blocks and widgets alike (with Shift, added to what is selected), writing or not: it takes the caret out of the text. Shift and a click on a node adds it or takes it out, when the caret is not in the text (Esc takes it out). A drag that begins on text, or Shift and a click while writing, selects text instead. Selected nodes are outlined; a plain click elsewhere, or Esc, lets go of them. |
| Act on the selected nodes | Holds Ctrl and drags one of them: they all move, keeping their places beside each other. Drags the side of one: they are all made wider or narrower by as much, a widget too. Turns the wheel over one with Ctrl: they all scale, and selected pictures that stand by themselves grow or shrink together. Right-clicks one: alignment, block style and *Delete* apply to all. Delete or Backspace takes them away. Each is one step to undo. |
| Move a paragraph or other block | Holds Ctrl and drags it. While it is dragged the page is laid out as it would be if it were let go there: the text makes room and the block stands, outlined, where it will land. Letting go keeps it there; onto a page number in the footer it goes to the end of what that page shows. |
| Move a block that spans the page | Holds Ctrl and drags it like any block: it goes between the blocks it is dropped between. Only the order is kept; where a block stands is worked out from the window and the settings. |
| Move a paragraph to the end of the page | Holds Ctrl and drags it into a column of the canvas the text has not reached: it goes after the page's text. (*New page* in the page menu, or `+` in the footer, makes a new canvas, on a page of its own, and puts the caret in it.) A block dragged onto another canvas's page goes into that canvas. |
| Move a heading with its text | Holds Ctrl and drags the heading: everything under it comes along, up to the next heading of the same kind (a title takes its headings too). |
| Move a list item with its nested items | Holds Ctrl and drags the item. |
| Move several paragraphs at once | Selects across them, then holds Ctrl and drags one of them. |
| Move only the heading or item itself | Holds Alt as well as Ctrl while dragging it. |
| Move a panel | Holds Ctrl and drags it, from anywhere on it but its sides. The page shows where it will land as it is dragged. On a page it becomes a box in the text: it comes right after the last paragraph that starts at or above the drop, and stays with that paragraph when the text moves. No column or height is kept for it. A pinned panel keeps the height it was dropped at. |
| Make a block or a panel wider or narrower | Holds Ctrl and drags one of its sides. The width snaps to whole columns of its page: a block is one column or both, a panel one up to the page's width. The page is laid out at the new width as the side is dragged, and a label says the width. The blocks selected with a block change with it. The page menu also has *Span both columns* and *Keep to one column*. |
| Make a panel taller or shorter | Nothing: a panel is as tall as its content. One taller than its column is capped there and scrolls inside. |
| Reorder pages | Holds Ctrl and drags a page number in the footer. |
| Reorder chapters | Opens the chapter list, holds Ctrl and drags a chapter. |
| Cancel a drag or a resize | Presses Esc, or releases Ctrl: the page goes back to how it was. |
| Scale what is in a node | Holds Ctrl and turns the wheel over it: a paragraph, a heading, a list, code, maths, a table, a picture or a widget. Its content grows or shrinks, and a readout says by how much; the node's place and width stay as they are. A picture's 100% is at most a column wide (a block made wider gives it room and does not stretch it; widened, a picture stands in the middle unless it was aligned). Ctrl+Z takes it back. Ctrl+wheel never zooms the page. |
| Change the canvas's layout with the wheel | Holds Alt and rests the pointer on it: the region is marked and a readout names what the wheel will change. Over a column, how many columns the canvas has (1 to 4); at a column's inner edge, its column padding; between two columns, its gap; in the page's margin, its margin; at a panel's edge, the panel's padding; in the room beside the page, the scale the page is drawn at. What a canvas has not changed is the book's (Settings, Layout), and the book's text size is set there. |
| Add something where you point | Right-clicks the place: *New ▸ Text or Image…* puts it there (a table is made by an agent); *Widget ▸* lists the book's widgets and places another view of one there (the same widget, its values shared). |
| Move or size the text block | Holds Ctrl: the page's text block is outlined, with a tab at its top left and a grip on each side. Drags the tab to move it, a side to make it narrower, wider, shorter or taller. It comes to rest on the lines near it, as any node does. Its text is set anew in its columns, and what no longer fits goes on in the same block on the next page. Right-clicking the page: *Text in 1 column*, *2*, *3* or *4* sets its columns, and *Text block fills the page* puts it back. One step to undo. |
| Put nodes anywhere on the page | Right-clicks the page: *New ▸ Text* or *Image…*, or *Widget ▸*, makes a node of its own where it was right-clicked; right-clicking a paragraph or a widget in the text, *Lift out of the text* makes it one where it is (*Back into the text* undoes that). Holds Ctrl and drags such a node anywhere; drags one of its sides to make it wider or narrower; turns the wheel over a picture to size it. A node that comes near a line is drawn to it, and the line is shown: the page's edges and middle, a soft grid of twelve columns, and the edges and middles of the other nodes and of the text block. One put where another stands goes under it: they do not overlap. |
| Set a block of text in columns | Right-clicks a block of text that stands by itself: *1 column*, *2*, *3* or *4* sets its text in that many columns within its width. |
| Turn or mirror a node | Holds Ctrl and Shift and turns the wheel over a node that stands by itself: it turns about its middle, fifteen degrees a notch. Or right-clicks it: *Rotate ▸* a quarter turn right or left, a half turn, *Upright*; *Mirror ▸ Left to right* or *Top to bottom*. A quarter turn sets text running down or up the page. What is selected with it turns too. It still moves, snaps and is sized by the box it stands in. |
| Fit the page to the window | Nothing: the window shows as many pages side by side as show the page largest, and stretches or tightens the line spacing by up to about a tenth so a page fills the window's height. What is on a page stays the same. Settings, Layout turns either off; choosing a number of columns there turns the first off. |

## Menus and panels

| To do this | The user does |
|---|---|
| Open the page menu | Right-clicks the page. The page's and the blocks' menus open on a right-click only. A click on empty space makes nothing new: *New ▸ Text* in the page menu writes where it was right-clicked. Its right-click menu offers *Browser…* (the browser over the window, with tabs, recording), *Insert here › Browser panel…*, or add a file to context. Use the book menu for imports. |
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

The actions that have keys: find in the book, go to (Ctrl+P), open Activity, open Settings, undo, redo, bold, italic, underline, and talking to the voice assistant (a key that is held, F9). A key needs Ctrl, Alt or the Command key, or is a function key; a key another action has is refused until it is removed there; copy, paste, cut and select all keep their own keys. In a terminal the search key goes to the program running there, and opens search with Shift added.

An agent changes them only when the user asks, with `workspace.configure { keys, layoutKey, sizeKey }`: `keys` names the actions to change (`search`, `goto`, `processes`, `settings`, `undo`, `redo`, `bold`, `italic`, `underline`, `talk`), each with its whole list of keys written like `Mod+Shift+P`, where `Mod` is Cmd on macOS and Ctrl elsewhere; an action left out keeps the keys it has, and `[]` leaves one without a key. A key that is refused in Settings is refused here, by name: one without Ctrl, Alt or Mod that is not a function key, the clipboard's keys, and a key another action already has (give that action other keys in the same call). `layoutKey` and `sizeKey` are `auto`, `ctrl`, `alt` or `meta`, and differ. `wheelTurnsPages` (true or false), `voiceInput` (`open` or `hold`) and `globalTalk` (`off`, `hold` or `toggle`) are set the same way.

## The voice card and the footer

| To do this | The user does |
|---|---|
| Start or end a voice call, mute the microphone | Clicks the voice card and chooses from its menu. The same menu expands or collapses the log of what was said. |
| Move the voice card, or put it back | Holds Ctrl and drags it; its menu has *Move back to the centre*. |
| Rename a chapter or a book | Double-clicks the chapter's name or the book's title in the footer and types the new name in place; *Rename* in their menus does the same. |
| Open the book menu | Clicks the book's title in the footer: new book, open a book file, save a copy, password, lock. |
