# Guide index
The topics of the Adam guide, each with what it covers; read one with `guide.read { topic }`.

This guide is written for both readers of Adam: the person using it and the agents working in it (the voice assistant and dispatched helpers). It names tools by their workspace names, such as `canvas.write`. An agent's own tool list may use other names for the same operations; `access.report` (the voice assistant's `my_access`) lists the tools you actually hold, under the names you call them by.

Start here:

| Topic | What it covers |
|---|---|
| `tutorial` | A first session, step by step: a call, a page, a widget, a command, a chapter, a protected book. |
| `overview` | What Adam is, who acts in it, and the words this guide uses. |
| `access` | How to find out what you can do before you try, and how refusals read. |
| `user-only` | The actions no agent can take, and where the user does each. |
| `keys-and-gestures` | What the user does with the mouse and keyboard: turning pages with the wheel, writing, moving things, menus, shortcuts. |

The book and its pages:

| Topic | What it covers |
|---|---|
| `books` | Books as files: listing, renaming, and everything that is the user's alone. |
| `chapters-and-pages` | Chapters and pages, what a page is, where blocks go: listing, opening, creating, moving. |
| `reading` | Reading the canvas: overview, pages, selection, search, content references. |
| `writing` | Writing rich text from Markdown as blocks that fit the page; revising, erasing, placing and moving them. |
| `export` | Exporting a page, a chapter or the book as Markdown, HTML or PDF. |
| `extensions` | Extensions a book mounts: what there is, mounting and unmounting, the blocks they draw (diagrams from DOT: the topic `diagrams` while `diagram` is mounted). |

What sits on a page:

| Topic | What it covers |
|---|---|
| `panels` | Panels: opening, placing, sizing, closing, pointing at things. |
| `widgets` | Interactive widgets: elements, live state, events, waiting for the user. |
| `widget-scripts` | The script API inside an html element: `adam.call`, `adam.on`, `adam.state`, `adam.resize`. |
| `widget-libraries` | External libraries for scripted widgets and their approval. |
| `sources` | Live sources: files, Git, processes, feeds, mail; reading, watching, connecting. |
| `themes` | Appearance: type, spacing, density, themes and the approval of a new theme. |

Doing things:

| Topic | What it covers |
|---|---|
| `commands` | Running local commands, approval, following a process to its end. |
| `dispatch` | Handing work to a helper, following it, reading its log and result. |
| `browser` | The embedded browser: reading pages and traffic, signing in, recording a workflow. |
| `apis` | Turning a recording into an API contract and reusable utilities. |
| `secrets` | The Secrets Wallet: names not values, and how a secret is used. |
| `triggers-and-schedules` | Work that starts by itself: on a source change or at a time. |
| `memory-and-context` | The assistant's notes across calls, and files linked to the conversation. |
| `mcp-and-sharing` | Using external MCP servers, and what other programs may see of this workspace. |
| `models` | Which model runs what, and what "signed in" means. |
| `troubleshooting` | Timeouts, refusals, a closed workspace, missing programs. |
