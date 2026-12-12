# Tutorial: a first session
A walk through one sitting with Adam: a call, a page, a widget, a command, a chapter and a protected book.

It takes about fifteen minutes. You need Adam running and the `codex` command-line tool installed; everything else is explained as it comes up. Each step says what you do and, in brackets, what happens underneath, so the same page serves a person and an agent reading along.

## 1. Start a call

The card in the middle of the window is the voice. Click it.

- The first time it offers **Sign in**. Choose it and complete the ChatGPT sign-in. Adam keeps this sign-in for later calls.
- After that it offers **Start voice**. Choose it.

The card shows a moving line while it listens and while it speaks. Say:

> "Hello. What can you do here?"

The assistant answers aloud. Click the card again for **Mute microphone** and **End call**; leave the call running for the next steps.

*(The voice hands anything that needs the workspace to its helper model on the same call, which holds the tools. `access.report` is what it consults to answer "what can you do".)*

## 2. Write on a page

You can write yourself: right-click where you want the text to begin and choose *New ▸ Text*, move the pointer to make it as wide (and at least as tall) as it should be, click, and type. Drag a block to move it. Everything on a page is a block that stands where it was put, and none lies over another. A click selects a block; a double click edits it in place. Select text and right-click for formatting, text colour, a link, and to turn a paragraph into a heading or a list item.

Or ask:

> "Write a heading 'Trip to Lisbon' and under it a short packing list."

The text appears on the page as you watch.

*(The assistant calls `canvas.write { markdown: "## Trip to Lisbon\n\n- Passport\n- …" }` and gets back the ids of the new blocks; with no place given, they fill the next empty block of a page made from a template (on a new chapter's first page, its *Title*), and go in free room on a page with none. To change a line later it reads the page with `page.read` and revises it with `canvas.revise`.)*

Try a correction:

> "Make 'Passport' red and add sunscreen to the list."

Press Ctrl+Z if you want to undo what the assistant did; undo is yours.

## 3. Add a widget

A widget is a small interactive box on the page.

> "Make me a checklist widget from that packing list, with a button that says Done."

A panel appears with a checkbox per item and a button. Tick a few boxes. Press **Done**, and the assistant hears it and answers.

*(`widget.create { title, spec: { elements: [ { kind: "checklist", key: "items", items: [...] }, { kind: "actions", buttons: [ { id: "done", label: "Done", primary: true } ] } ] } }`. Your ticks are the widget's live values; the button press reaches the assistant as a response with those values.)*

Move the pointer over the panel to see its controls. Hold Ctrl and drag it to another place: the page shows where it will land before you let go. With Ctrl held, drag its side to make it wider.

## 4. Run a command, and approve it

Commands run on your machine, in the project folder. By default the voice assistant must ask.

> "Show me what's in this folder."

A shell widget appears on the page showing the exact command, for example `ls -la`, with two buttons: **Run** and **Decline**. Nothing has run yet. Read the command, then press **Run**. Its output appears in the widget and the assistant tells you what it found.

*(`shell.run { command: "ls -la" }` returns a process in the state `awaiting-approval`. The assistant calls `shell.wait` with the process id, which returns when you have decided and the command has ended. It does not run the command again to find out.)*

Press **Decline** on a command you do not want; the assistant is told and should ask what you would like instead.

You decide how much to be asked in **Settings › System** (the cog in the top bar): *Ask me for each command*, *Allow*, or *Off*, separately for the voice assistant and for dispatched helpers. Helpers are set to *Allow* at first, because they work in the background.

A command the assistant started ends when the call ends. If it should keep going (a server, say), press **Keep running** in its widget.

## 5. Make a chapter

A book is divided into chapters, each with its own pages. The footer shows the book's title, the chapter showing, and the page numbers.

Click the chapter in the footer and choose **New chapter**, type a name and press Enter. Or ask:

> "Start a new chapter called 'Budget'."

The window turns to the new chapter's first page, made of the book's default template. Click the chapter in the footer again to go back, rename a chapter or change the order. Page numbers count within the chapter showing.

*(`chapter.create { title: "Budget" }`. `chapter.list` shows them all; `chapter.open { number: 1 }` turns back. Deleting a chapter is yours alone, from the same list.)*

## 6. Protect the book

Everything you have made so far is in one file, the book. You can lock it with a password.

Click the **book's title in the footer** to open the book menu and choose **Set password…**. Type a password twice.

- The book keeps working as before while it is open.
- Choose **Lock now** in the same menu, or quit Adam, and the book is sealed: nothing in it can be read without the password. The call ends when you lock it.
- Choose **Unlock…** and type the password to open it again.

There is no way to recover a forgotten password.

The assistant cannot do any of this, by design: no agent has a tool that takes a book's password or that opens, locks or switches a book. If you ask it to, it will tell you where the menu is.

The same menu has **Save a copy…**, to keep a backup of the book as one file, **New book**, and **Open a .librorum file…**.

## Where to go next

- "Put a panel with the changed files on this page." (`panels`, `sources`)
- "Go and do this in the background and tell me when it's done." (`dispatch`)
- "Switch to the 1930s theme." (`themes`)
- "Export this chapter as a PDF." (`export`)
- Right-click empty space and choose *Browser…* for the browser over the window. Press Ctrl+Shift+P to inspect Activity.
- Ask the assistant how to do anything else. It can read this guide; the list of topics is in `index`.
