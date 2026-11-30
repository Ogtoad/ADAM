# What Adam is
Adam is a book of pages with a voice assistant and background helpers that read, write and act on it.

## The pieces

- **The book.** Everything you see belongs to the open book: its chapters, their pages, the text on them and the panels and widgets placed among the text. A book is one file (`.librorum`). See `books`.
- **The canvas.** The window shows one page of one chapter, laid out in columns. Text is made of blocks (title, headings, paragraphs, list items, tables, code, maths, images); every block and every panel has a stable id.
- **Panels and widgets.** A panel is a box on the page that shows something live: a source (files, Git, processes), a terminal, a browser, a running command, or a widget. A widget is a panel an agent or the user composed: fields, buttons, tables, drawings.
- **Sources.** Things that change by themselves (the project folder, Git, running work, a feed, a mailbox) are registered sources. Panels and widgets show them and agents can read and watch them.
- **The project folder.** The folder the workspace works in. Commands run there and the files and Git sources read it.

## Who acts

- **The user** sits at the window. Some actions are theirs alone: see `user-only`.
- **The voice assistant** is the agent the user talks to during a call. It works on the canvas directly for small things and dispatches larger work.
- **Dispatched helpers** are background runs, one per assignment, each on the model provider chosen in Settings › Models. A helper has its own, smaller set of workspace tools and reports back when it ends. See `dispatch`.
- **Widget scripts** act with the tools of whoever wrote the widget.
- **Outside clients** are other programs the user chose to share with. See `mcp-and-sharing`.

Which tools each of these holds is not fixed by this guide: call `access.report` to see your own. See `access`.

## How tools answer

Every tool takes one object of named arguments and answers with a result or an error that names the tool and says what was wrong. Three habits make work reliable:

1. **Read before you write.** Ids come from reading (`canvas.overview`, `page.read`, `widget.list`, `sources.list`); do not guess them.
2. **Do not repeat an action to learn its outcome.** A call that times out is still running or has finished: ask `operation.status` with the operation id from the error. For a command, read its process again. See `troubleshooting`.
3. **Long results come in parts.** A result too long to return at once is kept and you get a `resultId`; read it with `result.read { resultId, fromLine, lines }` or search it with `result.search { resultId, pattern }`.
