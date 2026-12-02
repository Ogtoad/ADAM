# Keys and gestures
Everything the user does with the mouse and keyboard in the window: turning pages, writing, moving things, menus and shortcuts.

These are the user's own controls. An agent cannot press a key or move the pointer; it uses its tools for the same results (`page.show`, `canvas.move`, `panel.arrange` and so on). Read this topic to tell the user how to do something by hand.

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
| Move a paragraph or other block | Holds Ctrl and drags it to its new place, on this page or onto a page number in the footer. |
| Move a panel | Holds Ctrl and drags its header. A copy follows the pointer until the drop. |
| Reorder pages | Holds Ctrl and drags a page number in the footer. |
| Reorder chapters | Opens the chapter list, holds Ctrl and drags a chapter. |
| Make a panel wider or narrower | Holds Ctrl and drags its side edge (a strip shows there while Ctrl is held); the width snaps to whole columns, from one up to all of them. |
| Make a panel taller or shorter | Holds Ctrl and drags its bottom edge; the height shows while dragging. A panel shorter than its content scrolls inside. |
| Let a panel be as tall as its content again | Holds Ctrl and double-clicks its bottom edge. |
| See the layout's containers | Holds Ctrl: outlines, dividers and the panels' resize strips appear, and go when Ctrl is released. Without Ctrl nothing on the page can be moved or resized, and no handle shows. |
| Adjust a container | Holds Ctrl and turns the wheel over it; a readout shows the value. Over the page background it changes the page's width, over a column the gap between columns, over a panel the panel's height. With the workspace setting `ctrlScrollAdjusts` on `padding` it changes the page's margin, the columns' padding or the panel's padding instead. Ctrl+wheel never zooms. |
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

## The voice card and the footer

| To do this | The user does |
|---|---|
| Start or end a voice call, mute the microphone | Clicks the voice card and chooses from its menu. The same menu expands or collapses the log of what was said. |
| Move the voice card, or put it back | Holds Ctrl and drags it; its menu has *Move back to the centre*. |
| Rename a chapter or a book | Double-clicks the chapter's name or the book's title in the footer and types the new name in place; *Rename* in their menus does the same. |
| Open the book menu | Clicks the book's title in the footer: new book, open a book file, save a copy, password, lock. |
