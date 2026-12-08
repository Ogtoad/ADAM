# Keys and gestures
Everything the user does with the mouse and keyboard in the window: turning pages, writing, moving things, menus and shortcuts.

These are the user's own controls. An agent cannot press a key or move the pointer; it uses its tools for the same results (`page.show`, `canvas.move`, `panel.arrange` and so on). Read this topic to tell the user how to do something by hand.

The keys below are the defaults as they are on Linux and Windows. On macOS, Cmd takes the place of Ctrl throughout: Cmd+F, Cmd+Z, and Cmd held to move and resize. The user can change them (see *Changing the keys*), so say the key the book has, from `workspace.config`, when it differs.

## Turning pages

| To do this | The user does |
|---|---|
| Go to the next or previous page | Turns the mouse wheel (or swipes on a trackpad) over a part of the page that does not scroll: down for the next page, up for the one before. One notch or one swipe turns one page. |
| Go to a page by number | Clicks its number in the footer. |
| Go to another chapter | Clicks the chapter's name in the footer and picks one from the list; the list also makes a new chapter. A right-click on a chapter opens its own menu (rename, export, move, delete). |
| Find text anywhere in the book | Presses Ctrl+F, types, and picks a result with the arrow keys and Enter. |

The wheel turns no page where something under the pointer scrolls or uses the wheel itself: a panel taller than its column, a log, a terminal, a scripted widget, a browser panel. There it scrolls that thing. It also turns no page while a menu or a dialog is open, or with Ctrl, Shift or the Command key held.

## Writing

| To do this | The user does |
|---|---|
| Edit a paragraph in place | Clicks it. |
| Start writing at the end of the page | Presses Enter with the page focused, or chooses *Write* from the right-click menu. |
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

| To do this | The user does |
|---|---|
| Move a paragraph or other block | Holds Ctrl and drags it to its new place, on this page or onto a page number in the footer (it goes to the end of what that page shows). |
| Start a column with a block | Holds Ctrl and drags it into a column the text has not reached, or to the top of a column that another block starts (that block then follows it). Dragged away again, it leaves the column to the block after it. |
| Begin a new page with a paragraph | Holds Ctrl and drags it into a column of the window that no page has reached yet (right of the chapter's last page): it becomes a new page after the last, in that column of it. |
| Move a heading with its text | Holds Ctrl and drags the heading: everything under it comes along, up to the next heading of the same kind (a title takes its headings too). While Ctrl is held, pointing at the heading shows what will come. |
| Move a list item with its nested items | Holds Ctrl and drags the item. |
| Move several paragraphs at once | Selects across them, then holds Ctrl and drags one of them. |
| Move only the heading or item itself | Holds Alt as well as Ctrl while dragging it. |
| Move a panel | Holds Ctrl and drags its header. A copy follows the pointer until the drop. Dropped on a page it becomes a box in the text: it comes right after the last paragraph that starts at or above the drop, and stays with that paragraph when the text moves. Dropped in a column the text has not reached, it starts that column. A pinned panel keeps the height it was dropped at. |
| Reorder pages | Holds Ctrl and drags a page number in the footer. |
| Reorder chapters | Opens the chapter list, holds Ctrl and drags a chapter. |
| Make a panel wider or narrower | Holds Ctrl and drags its side edge (a strip shows there while Ctrl is held); the width snaps to whole columns, from one up to all of them. |
| Make a panel taller or shorter | Holds Ctrl and drags its bottom edge; the height shows while dragging. A panel shorter than its content scrolls inside. |
| Let a panel be as tall as its content again | Holds Ctrl and double-clicks its bottom edge. |
| Make text or an image as wide as the page | Holds Ctrl, points at the block (a strip shows on its outer edge) and drags the strip over the other column; dragging it back keeps the block to one column. The same is in the page menu: Span both columns, Keep to one column. The text before it ends level in two columns above it, and the text after it goes on in two columns beneath. The blocks selected with it change with it. |
| Fit the page to the window | Nothing: the window shows as many pages side by side as show the page largest, and stretches or tightens the line spacing by up to about a tenth so a page fills the window's height. What is on a page stays the same. Settings, Layout turns either off; choosing a number of columns there turns the first off. |
| See the layout's containers | Holds Ctrl: outlines, dividers and the panels' resize strips appear, and go when Ctrl is released. Without Ctrl nothing on the page can be moved or resized, and no handle shows. |
| Adjust a region | Holds Ctrl and rests the pointer on it: the region is marked and a readout names what the wheel will change. Turning the wheel changes it. Over content it scales it: over a column, the document's text size; over a panel, the height of its content; in the room beside the page, the scale the page is drawn at. Over the room around content it changes that room: at a column's inner edge, the columns' padding; between two columns, their gap; at a panel's edge, its padding; in the page's margin, the margin. One paragraph is not scaled by itself. Ctrl+wheel never zooms. |
| Cancel a drag | Presses Esc, or releases Ctrl. |

## Menus and panels

| To do this | The user does |
|---|---|
| Open the page menu | Right-clicks the page. The page's and the blocks' menus open on a right-click only. It holds *Write*, *New page*, *Export…*, *Import from another book…*, *Add here* (*Terminal*, *Browser…*, *Record a workflow…*, *Processes*), *Dispatch work…*, *Add file or directory to context* and *Search recent changes…*. |
| Open a block's menu | Right-clicks the block: *Edit*, *Insert below*, *Copy text*, *Delete* and more, depending on the block. |
| Use a panel's controls | Moves the pointer over the panel, or focuses it: its tools appear in the header. |
| Open the Processes panel | Presses Ctrl+Shift+P. |
| Open Settings | Clicks the cog in the top bar, or presses Ctrl+comma. |
| Close a menu | Presses Esc. |
| Scroll a long panel | Turns the wheel over it, drags or clicks its scrollbar, or focuses the scrollbar and uses the arrow keys, Page Up, Page Down, Home and End. |

## Changing the keys

The user opens Settings, *Keys*. A change there applies at once and is kept with the book.

| To do this | The user does |
|---|---|
| Give an action another key | Clicks *Add…* in the action's row and presses the keys. An action can have up to three. |
| Take a key away | Clicks the key in the action's row. An action may be left with no key. |
| Change the key held to move and resize | Chooses it under *Moving and resizing*: Automatic (Cmd on macOS, Ctrl elsewhere), Ctrl, Alt or the Command key. |
| Go back to the defaults | Clicks *Reset keys*. |
| Use the talk key while another program has the keyboard | Chooses under Settings, Voice, *Where the talk key works*: everywhere while held, or everywhere with each press turning the microphone on or off. The key is then taken from every other program. Off unless chosen. |
| Stop the wheel from turning the page | Unticks *The wheel turns the page* under *Behaviour*. |
| Talk to the voice assistant only while a key is held | Chooses *Only while the talk key is held* under Settings, Voice, *Microphone*. A call then starts muted, and the microphone is on while the talk key (F9 unless changed) is held. With the microphone open through the call, the same key opens a microphone the user has muted for as long as it is held. |

The actions that have keys: find in the book, open the Processes panel, open Settings, undo, redo, bold, italic, underline, and talking to the voice assistant (a key that is held, F9). A key needs Ctrl, Alt or the Command key, or is a function key; a key another action has is refused until it is removed there; copy, paste, cut and select all keep their own keys. In a terminal the search key goes to the program running there, and opens search with Shift added.

An agent changes them only when the user asks, with `workspace.configure { keys, layoutKey }`: `keys` names the actions to change (`search`, `processes`, `settings`, `undo`, `redo`, `bold`, `italic`, `underline`, `talk`), each with its whole list of keys written like `Mod+Shift+P`, where `Mod` is Cmd on macOS and Ctrl elsewhere; an action left out keeps the keys it has, and `[]` leaves one without a key. A key that is refused in Settings is refused here, by name: one without Ctrl, Alt or Mod that is not a function key, the clipboard's keys, and a key another action already has (give that action other keys in the same call). `layoutKey` is `auto`, `ctrl`, `alt` or `meta`. `wheelTurnsPages` (true or false), `voiceInput` (`open` or `hold`) and `globalTalk` (`off`, `hold` or `toggle`) are set the same way.

## The voice card and the footer

| To do this | The user does |
|---|---|
| Start or end a voice call, mute the microphone | Clicks the voice card and chooses from its menu. The same menu expands or collapses the log of what was said. |
| Move the voice card, or put it back | Holds Ctrl and drags it; its menu has *Move back to the centre*. |
| Rename a chapter or a book | Double-clicks the chapter's name or the book's title in the footer and types the new name in place; *Rename* in their menus does the same. |
| Open the book menu | Clicks the book's title in the footer: new book, open a book file, save a copy, password, lock. |
