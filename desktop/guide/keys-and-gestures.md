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
| Insert a table | Right-clicks a text block and chooses *Insert table below*. |
| Paste several lines | Pastes as usual: each line becomes a paragraph of its own. |
| Fix a misspelled word | While writing, misspelled words are underlined. Right-clicks one: the menu's *Spelling* section lists suggestions (choosing one replaces the word) and *Add to the dictionary*. |
| Choose the spelling languages, or turn spelling off | Opens Settings, *Workspace*, *Spelling*: up to five languages are checked together; with none chosen the system language is used. An agent does the same with `workspace.configure { spellcheck, spellLanguages }`. |
| Undo, redo | Presses Ctrl+Z, and Ctrl+Shift+Z or Ctrl+Y. Undo covers the user's own changes, never an agent's. |

## Moving and sizing things

Two keys are held for the layout, each for its own gesture. **Ctrl** (Cmd on macOS) moves things and resizes them by their sides. **Alt** (Option on macOS) changes sizes with the wheel. Either can be changed under Settings, *Keys*.

| To do this | The user does |
|---|---|
| See what can be moved and resized | Holds Ctrl: the page, its columns and every block and panel show as boxes that fit around their content. The box under the pointer is outlined, with grips on its two sides; under a heading or a list item, what would move with it shows too. Without Ctrl nothing on the page can be moved or resized. |
| Move a paragraph or other block | Holds Ctrl and drags it. While it is dragged the page is laid out as it would be if it were let go there: the text makes room and the block stands, outlined, where it will land. Letting go keeps it there; onto a page number in the footer it goes to the end of what that page shows. |
| Move a block that spans the page | Holds Ctrl and drags it like any block: it goes between the blocks it is dropped between. Only the order is kept; where a block stands is worked out from the window and the settings. |
| Move a paragraph to the end of the page | Holds Ctrl and drags it into a column of the canvas the text has not reached: it goes after the page's text. (*New page* in the page menu, or `+` in the footer, puts the caret where writing goes on after the last block.) |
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
| Change a size with the wheel | Holds Alt and rests the pointer on it: the region is marked and a readout names what the wheel will change. Turning the wheel changes it. Over a column, the document's text size; in the room beside the page, the scale the page is drawn at. At a column's inner edge, the columns' padding; between two columns, their gap; at a panel's edge, its padding; in the page's margin, the margin. One paragraph is not scaled by itself. Ctrl+wheel never zooms. |
| Fit the page to the window | Nothing: the window shows as many pages side by side as show the page largest, and stretches or tightens the line spacing by up to about a tenth so a page fills the window's height. What is on a page stays the same. Settings, Layout turns either off; choosing a number of columns there turns the first off. |

## Menus and panels

| To do this | The user does |
|---|---|
| Open the page menu | Right-clicks the page. The page's and the blocks' menus open on a right-click only. Click empty space to write there. Its right-click menu offers *Browser…* (the browser over the window, with tabs, recording), *Insert here › Browser panel…*, or add a file to context. Use the book menu for imports. |
| Open a block's menu | Right-clicks text, a table cell, a formula or an image. Inside a selection the menu applies to the selected content. Outside it the menu applies to the clicked item. |
| Use a panel's controls | Moves the pointer over the panel, or focuses it: its tools appear in the header. |
| Open Activity | Presses Ctrl+Shift+P. |
| Open Settings | Clicks the cog in the top bar, or presses Ctrl+comma. |
| Close a menu | Presses Esc. |
| Scroll a long panel | Turns the wheel over it, drags or clicks its scrollbar, or focuses the scrollbar and uses the arrow keys, Page Up, Page Down, Home and End. |

## Changing the keys

The user opens Settings, *Keys*. A change there applies at once and is kept with the book. Menus show the current shortcut beside a bound action.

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

The actions that have keys: find in the book, open Activity, open Settings, undo, redo, bold, italic, underline, and talking to the voice assistant (a key that is held, F9). A key needs Ctrl, Alt or the Command key, or is a function key; a key another action has is refused until it is removed there; copy, paste, cut and select all keep their own keys. In a terminal the search key goes to the program running there, and opens search with Shift added.

An agent changes them only when the user asks, with `workspace.configure { keys, layoutKey, sizeKey }`: `keys` names the actions to change (`search`, `processes`, `settings`, `undo`, `redo`, `bold`, `italic`, `underline`, `talk`), each with its whole list of keys written like `Mod+Shift+P`, where `Mod` is Cmd on macOS and Ctrl elsewhere; an action left out keeps the keys it has, and `[]` leaves one without a key. A key that is refused in Settings is refused here, by name: one without Ctrl, Alt or Mod that is not a function key, the clipboard's keys, and a key another action already has (give that action other keys in the same call). `layoutKey` and `sizeKey` are `auto`, `ctrl`, `alt` or `meta`, and differ. `wheelTurnsPages` (true or false), `voiceInput` (`open` or `hold`) and `globalTalk` (`off`, `hold` or `toggle`) are set the same way.

## The voice card and the footer

| To do this | The user does |
|---|---|
| Start or end a voice call, mute the microphone | Clicks the voice card and chooses from its menu. The same menu expands or collapses the log of what was said. |
| Move the voice card, or put it back | Holds Ctrl and drags it; its menu has *Move back to the centre*. |
| Rename a chapter or a book | Double-clicks the chapter's name or the book's title in the footer and types the new name in place; *Rename* in their menus does the same. |
| Open the book menu | Clicks the book's title in the footer: new book, open a book file, save a copy, password, lock. |
