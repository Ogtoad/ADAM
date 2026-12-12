# Adam

**A desktop workspace you talk to.** You speak; the assistant answers aloud and writes, builds and runs things on the page in front of you.

![The voice card during a call: it listens, the assistant writes three steps onto the page, then speaks its answer](docs/media/voice.gif)

Adam keeps one piece of work in one place. The notes, the running commands, the Git status, the feeds and mail you follow and the models working on it are all on the same pages, and all of it is saved in one SQLite database you can copy, back up, query or protect with a password.

It runs locally on Linux and Windows (x64); a macOS build is in preview. The models it uses are the ones you are already signed in to through the Codex and Claude Code command-line tools, or any OpenAI-compatible endpoint.

**[Download](https://github.com/Ogtoad/ADAM/releases)** · [Install](#install) · [First run](#first-run) · [Guide](desktop/guide/index.md) · [Security model](#security-model)

## The essential concepts

Five ideas carry the whole application.

```mermaid
flowchart LR
  you([You]) <-- speech --> voice[Voice assistant]
  voice -- dispatches --> helper[Helpers]
  voice -- writes, builds, runs --> page
  helper -- writes, builds, runs --> page
  subgraph book [The book: one SQLite database]
    page[Text, panels, widgets]
    source[Sources and signals]
    source -- keep current --> page
  end
  world[(Files, Git, processes, feeds, mail, web apps)] -- connections --> source
  source -. signals .-> voice
  you -- writes, approves --> page
```

### 1. The workspace is a SQLite database

A **book** (`.librorum`) is an ordinary SQLite database, and it holds everything, not only what you wrote: the widgets, the transcript of every call, every helper's log, the record of commands, connections, saved logins and settings. Nothing of yours is in the program folder, so copying the database moves the whole workspace, any SQLite tool can open it, and giving it a password encrypts all of it (it is then sealed until Adam unlocks it). The text leaves as Markdown, standalone HTML or PDF, by page, chapter or whole book. More in [Your data is the book](#your-data-is-the-book); the schema is in [LIBRORUM-FORMAT.md](desktop/books/LIBRORUM-FORMAT.md).

### 2. You talk to one assistant; it hands long work to helpers

The card in the middle of the page is the call: its line is an eye that opens when the **voice assistant** listens, turns towards whatever is being written for you, and becomes the waveform of the voice when it answers.

Small talk is answered at once. Work that takes time is *dispatched* to a **helper**: a model run in the background for that one piece of work, which reports back when it is done, so the conversation is never held up. Say "never mind" or "actually, instead …" and the work you just asked for is cancelled or replaced.

### 3. Widgets are built on the spot and wired to the host

![A release checklist is built and ticked, a source panel displays two commands, a table fills with the changed files from Git, and a connected feed arrives](docs/media/widgets.gif)

A **widget** is not picked from a catalogue. You say what you want ("show me the open issues in a table and let me tick the ones to close") and the assistant *describes* it as parts: text, fields, choices, checklists, tables, progress bars, buttons. Adam builds it from that description, and the page lays out text around its panel. **Add view** creates another panel for the same widget and live values.

A widget is not a picture of your machine's state; it is connected to it:

- **Live data.** A table or checklist is bound to a source (the project's directory tree, the Git status, the running processes, a feed, a mailbox) and fills and refreshes itself as the host changes, with no model in the loop.
- **Live signals.** A widget can follow a source or a kind of change ("a file changed", "a run finished", "a command exited") and redraw the moment the signal arrives.
- **Host access.** A button or a script in a widget calls the workspace's own tools: read a directory or a file's content, list and stop processes, run a command (which still waits for your *Run* where that is the rule), open a page, run a utility. It acts with the tools of whoever made the widget and never with yours, so a widget cannot approve its own command or read a secret.
- **Both ways.** What you tick, choose or press goes back to the assistant, in the call or the next time it looks.

More in [Widgets made on the fly](#widgets-made-on-the-fly).

### 4. Sources keep the page current; connections add new ones

A **source** is something Adam watches: the project's files, its Git state, running work. A panel or a widget table bound to a source fills and refreshes itself, with no model in the loop. A **signal** is a recorded change in a source ("this file changed", "this run finished"); the assistant can be told about signals, and a trigger can act on them while no call is on.

A **connection** wires something outside into the book as one more source: an RSS or Atom feed, a mail folder, the repository's CI runs.

**A web app with no API can become a connection too.** You do the task once by hand in the embedded browser while Adam records the requests the page makes. The assistant reverse-engineers the recording into a contract (which calls the service answers and what they mean), you approve it, and it builds small named utilities on top: "unread mail", "open orders". Their results are sources like any other. Passwords, cookies and tokens are stripped from the recording before any agent reads it. More in [Connections built from web apps](#connections-built-from-web-apps).

### 5. Commands run in the open, and some things only you can do

A **command** the assistant wants to run appears in a panel on the page and, by default, waits there until you click *Run* or *Decline*. Every process belongs to the command, helper run, call or book that started it and is ended with it, with everything it started, even if Adam crashes.

Logins and keys are kept in the book's **Secrets Wallet**: agents use a secret by name and never see its value. And no agent has a tool to open, lock or delete a book, set a password, approve its own command, change permissions or models, or share the workspace. Those are yours alone. Adam acts with your user account and adds no sandbox of its own, so read the [Security model](#security-model) before pointing it at anything you care about.

### And when text is not enough: figures you can handle

![Formulas typeset on the page beside two figures: a slider adds terms to a Fourier series, and a point is dragged round the unit circle](docs/media/maths.gif)

Formulas are part of the text: write `$…$` or `$$…$$` and they are typeset with KaTeX, on the page and in exports. When a formula is not enough, ask for the figure. The assistant gives a widget a script that draws it, and it responds to you: drag the slider and the partial sum gains terms, drag the point and the sine follows. A scripted widget runs in a sealed frame with no network and no storage, and can use a charting library (D3, uPlot) once you have approved it in Settings › Widgets.

<sub>The animations are recorded from the running app by [desktop/dev/readme-media.cjs](desktop/dev/readme-media.cjs), with the same calls the assistant makes. Two things stand in: the call's audio is the card's own test signal, and the pointer is drawn in.</sub>

## Install

Download the file for your system and the `SHA256SUMS` file from the Releases page of this repository.

**Linux**

```sh
sha256sum --ignore-missing -c SHA256SUMS
tar -xzf adam-<version>-linux-x64.tar.gz
./adam-<version>-linux-x64/adam
```

**Windows**

Run the installer, `adam-<version>-win32-x64-setup.exe`. It installs for your user only and asks for no administrator rights: the program goes to `%LOCALAPPDATA%\Programs\Adam` (you can choose another folder), Adam appears in the Start menu and under Settings › Apps, and `.librorum` book files open in it. Uninstalling removes all of that and leaves your books and settings where they are.

To check the download first, in PowerShell:

```powershell
Get-FileHash .\adam-<version>-win32-x64-setup.exe -Algorithm SHA256   # compare with the line in SHA256SUMS
```

If you would rather not install, the same program is in `adam-<version>-win32-x64.zip`: unpack it anywhere and run `Adam.exe`.

The Windows installer and program are **not code-signed**. On first run Windows SmartScreen shows "Windows protected your PC"; choose *More info*, then *Run anyway*, or run `Unblock-File` on the downloaded file first. Checking the checksum above is what tells you the file is the one that was published.

The Windows installer registers `.librorum` book files for you. On Linux Adam registers itself for your user the first time it starts: that gives it its entry in the application menu, its icon, and book files that open by double-click. `adam --unregister-file-type` takes that away and Adam leaves it so; `adam --register-file-type` puts it back. From the Windows zip, run `Adam.exe --register-file-type` once. All of it is per user and needs no administrator rights.

## What you need

| | |
|---|---|
| **Linux** | Nothing more for terminals and for the guard that ends every process Adam starts when its owner ends: the package carries a helper for them. Chromium's sandbox needs either unprivileged user namespaces or `chrome-sandbox` made setuid root. |
| **Windows** | Windows 10 version 1809 or later, or Windows 11. Nothing else: the process helper is in the package. |
| **Both** | Git, for the Git panel. A microphone and speakers for voice. |
| **Models** | For the helpers that think and act for a call: the `codex` command-line tool on `PATH`, signed in to a ChatGPT account (the default provider), or the `claude` command-line tool (Claude Code), signed in, or an OpenAI-compatible endpoint with an API key. For the voice itself: a ChatGPT sign-in, which Adam's own call module uses with no `codex` tool (a build without the module needs the tool), or an API key for an OpenAI-compatible endpoint or for xAI's voice API. |
| **Optional** | The `gh` command-line tool, signed in, to show GitHub Actions runs in the Git panel. On Linux, a systemd user manager: Adam then also puts long-running process trees in a scope, which catches the rare tree that outlives its guard. |

Adam only uses the two command-line tools; it does not sign in for you outside them. If `codex` or `claude` is missing or signed out, Settings › Accounts and Settings › Voice say so by name.

## First run

1. Start Adam. It opens an empty book in a private folder. To work in a project folder, start it with `--workspace=/absolute/path`, or choose the folder in Settings › Canvas.
2. **Click the voice card** at the right edge of the window, halfway down. If you are not signed in yet it offers *Sign in*, otherwise *Start voice*. Speak; the assistant answers aloud and acts on the page. Click the card again for *Mute microphone* and *End call*.
3. **Double-click a paragraph** to edit it in place. **Right-click empty space** for *New ▸ Text*, *Image…* or *Widget ▸* (begun where you right-clicked and sized by the pointer; a click on empty space makes nothing new), *Browser…* (opens over the window) and context actions. Right-click a paragraph for *Table below* or *Formula below…*. Use the book menu in the footer to import or start a workflow recording. Press **Ctrl+F** to search the book or **Ctrl+Shift+P** to open Activity. Turn the mouse wheel over a part of the page that does not scroll to turn a page. See the [keys and gestures guide](desktop/guide/keys-and-gestures.md).
4. **The footer** holds the book's title (the book menu: new book, open a book file, save a copy, password, lock), the chapter showing (the chapter list) and the page numbers.
5. **The cog** in the top bar opens Settings. Its sections follow how Adam works: the call (Voice, Coordination); where work is done (Canvas, Widgets, Web apps and connections, System); what comes from outside (Extensions, Sharing); and what is yours (Wallet, Accounts, Input, Diagnostics). Secrets are typed only in the Wallet; other sections name its entries.

A fuller walk-through is in [desktop/guide/tutorial.md](desktop/guide/tutorial.md). The same guide is available to the assistant itself, so you can also ask it how to do something.

## Your data is the book

**Everything you make or connect in Adam lives in the book file.** That means your pages and widgets, the transcript of every voice call and the assistant's notes, every helper run with its full log, the record of commands and of what changed in your sources, saved logins and keys, connections (your feeds, and your mail: every message a connected mail folder delivers is taken into the book and read from there), recorded browser sessions, settings and themes. Nothing of it is in the program folder, and nothing of it is in this repository. The few things kept outside a book are listed below.

A book is an ordinary SQLite database in Adam's own layout, with the extension `.librorum`. You can copy it, move it or back it up as one file, and open it on another machine.

**Give a book a password and the whole file is encrypted** (scrypt and AES-256-GCM): not single fields, the entire database. A protected book is unreadable while it is closed or locked. While it is open, its decrypted contents are held in memory-backed storage and never written to disk, and it is sealed again a few seconds after each change. Without a password the file is plain, like any document.

The format is described in [desktop/books/LIBRORUM-FORMAT.md](desktop/books/LIBRORUM-FORMAT.md).

### Where the book file is

A new book is created in Adam's own folder, so that is where your data is until you put the book somewhere else (*Save a copy* in the book menu, then open the copy).

| What | Linux | Windows |
|---|---|---|
| **Books made in Adam** (your data), with the list of books for each project folder | `~/.config/Adam/libraries/` | `%APPDATA%\Adam\libraries\` |
| A book you saved or opened elsewhere | where you put it | where you put it |
| App settings that are not personal content and are the same in every book: key bindings, the microphone and the talk key (`input-settings.json`), voice device settings, the window's browser profile | `~/.config/Adam` | `%APPDATA%\Adam` |
| The voice sign-in (a Codex profile of Adam's own, with the thread history of voice calls) | `~/.config/Adam Voice/codex-profile` | `%APPDATA%\Adam Voice\codex-profile` |
| An open book's working folder: a local socket, files written out for tools, a protected book's decrypted copy | `$XDG_RUNTIME_DIR/adam-…` (memory-backed), else `/dev/shm`, else the temporary folder | `%TEMP%\adam-…`; a protected book is held in the app's memory instead |

Set `ADAM_STATE_DIR` to run a separate instance with its own folder.

### What a book's password does not cover

- **The voice sign-in profile** in the table above: Codex keeps the thread history of voice calls there.
- **The list of your books**: their titles and file paths, kept beside them in plain text.
- **What the model providers keep.** Codex keeps the threads of helper runs in its own profile, and Claude Code keeps its sessions under `~/.claude`, so a later run can continue them; both keep their own logs. When you set a password on a book, Adam deletes the provider sessions that book had recorded, and a protected book keeps none from then on.
- **What was sent to a model provider**, which is subject to that provider's terms.
- **Files in the project folder**, and anything you exported.

## Moving, resizing and sizing things

A page is a canvas of blocks: text, pictures, tables, formulas and widgets, each standing where it was put, none over another: what is in the way makes way. A plain drag moves a block. Two keys are held for the rest of the layout. **Ctrl** (Cmd on macOS) resizes things by their sides, moves a widget from anywhere on it and, with the wheel, scales what a block holds. **Alt** (Option on macOS) with the wheel changes a panel's padding. Either can be another key, and so can the shortcuts: Settings, *Input*. Nothing below needs a settings dialog; you do it where you are looking.

**Hold Ctrl and the layout shows itself.** After a moment, every block and panel shows as a box that fits around its content. The one under the pointer is outlined, with grips on its two sides and at its bottom-right corner. Release Ctrl and they are gone. A block you clicked to select shows the same grips with no key held; a widget pinned to the view shows them with Ctrl held.

**Drag to move things:**

| Drag | To |
|---|---|
| A block from anywhere on it, a widget by its title bar | Another place on the page, or onto a page number in the footer to send it to that page |
| With Ctrl held: the block being written in, or a widget from anywhere on it | The same |
| With Ctrl held: a page number in the footer | Another position, to reorder the pages |
| With Ctrl held: a chapter in the chapter list | Another position, to reorder the chapters |

While you drag a block or a panel, the place it would land is outlined, and it is drawn to the page's edges and middle and to the edges of the other blocks. Let it go anywhere on the page: the blocks in its way move to the nearest room, on the same page or the next. Press Esc (or release Ctrl, if you held it) to cancel, and the page goes back. Every one of these is a single step for Ctrl+Z.

**Select a block (or hold Ctrl) and drag a side to resize.** Only the width is dragged: a block's height is its content's, so a narrower block of text is taller, and what it grows over makes way. **Drag the corner grip to scale it** with what it holds.

**Hold Ctrl and turn the wheel over a block to scale what it holds:** a paragraph, a table, a picture, a widget. Its place and width stay as they are, and a readout says by how much.

**The page fits the window.** The page has one shape, 16 wide to 10 high. The window shows the whole page, as large as fits, in the middle, and type scales with it, so a page is the same in a window of any size or shape: only larger or smaller. A text block grows downwards as you type, moving what is under it, and typing stops at the foot of the page. A panel pinned to the view stands over every page, and blocks make way for it. Right-click and choose *New ▸ Text* to start a block there (move the pointer to size it, click to write), drag a block to move it, or `+` in the footer for a new page.

## Widgets made on the fly

A widget is not something you pick from a catalogue or fill in a form to get. You say what you want, and the assistant builds it on the page while you talk:

> "Show me the open issues in a table and let me tick the ones to close."
> "Put a progress bar here for the import and update it as it runs."
> "Chart this week's temperatures."

What happens:

1. **The assistant writes a description of the widget**, not a program: a list of parts. The parts are text, input fields, a select, a single choice, a checklist, a table, a list, a progress bar, action buttons, and free markup or SVG.
2. **Adam builds the panel from that description** and places it on the page as a block of its own, where there is room. It looks like the rest of the page because it is drawn with the page's own styles and follows the theme.
3. **It stays live.** The assistant can update values, rows, text and progress without redrawing it. A table or checklist can instead be bound to a source, and then fills and refreshes itself: your files, Git status, running processes, or a utility built from a web app.
4. **What you do in it goes back to the assistant.** Tick a box, choose an option or press a button, and the assistant is told, in the call or the next time it looks. Buttons can also be wired straight to actions ("go to this page", "run this utility") so they work with no model in the loop.
5. **For anything the built-in parts cannot do**, the assistant can give a widget a script. It runs in a sealed frame with no network and no storage, draws freely, and reaches the workspace only through the tools of whoever wrote it. It can use charting or diagram libraries, but only ones you approved once in Settings › Widgets, loaded from the book and checked against their hash.
6. **It is kept in the book.** A widget, its settings and its current state are saved with the page and are there when you open the book again, on any machine.

You can move a widget, resize it, or close it like any panel. To change what it shows or how it works, say so: the assistant rewrites its description in place. Helpers can make widgets too, for example to show the progress of the work you dispatched.

## Connections built from web apps

Many services you use have no feed and no public API you could plug in, only a web app. Adam can turn what that web app does into a connection of your own:

1. **You do the task once, by hand.** Open the embedded browser (*Record a workflow…* in the book menu), sign in and do what you normally do: open your inbox, list your orders, search for something. Adam records the requests the page makes while you work.
2. **Secrets are taken out first.** Passwords, cookies and tokens are removed from the recording before any agent can read it. If you allow it in Settings › Wallet, the login you typed is saved to the Secrets Wallet under a name, tied to that site.
3. **The assistant reads the recording** and works out which calls the web app made and what they mean: "list messages", "open one", "search". It writes this down as a **contract**: the service's address, its calls, and the *name* of the saved login to use. Never the login itself.
4. **You approve the contract** in Settings › Web apps and connections. Nothing can call the service before that.
5. **The assistant builds utilities on it**: small named actions such as "unread mail" or "open orders", which you can run, put on a schedule, or ask for by voice. A utility that only reads is ready once the contract is approved. One that changes anything waits for you to review and enable it.
6. **A utility can publish its result as a source.** It then behaves like any other source: a widget table shows it and stays current, the assistant can be told when it changes, and a trigger can act on it.

The recording, the contract, the utilities and the saved login are all kept in the book, so they are covered by its password and travel with the file. When a utility runs, Adam supplies the login at that moment and only for that site; the model sees the name and the result, with secrets masked.

This works for services that answer the same calls outside the browser. It is your own account doing what you could do by hand, so the service's terms of use still apply to it.

## Security model

Adam is a local application that acts with your user account. Read this before pointing it at anything you care about.

- **Commands.** The assistant and its helpers can run commands on your machine in the project folder. By default **Adam asks**: each command waits in its widget on the page until you click *Run* or *Decline*. One setting covers the sessions that work for a call and the helpers they start, and it is yours to change in Settings › System (*Ask me for each command*, *Allow*, *Off*). Helpers that run on Codex or Claude Code also use those tools' own file access, and with *Allow* their own shell, under those tools' own sandbox and permission rules. **Adam adds no sandbox of its own.**
- **Processes.** Every process Adam starts belongs to the command, helper run, voice call or book that started it and is ended with it, with everything it started, also when Adam crashes. A process an agent started outlives its run only if you click *Keep running* in its widget.
- **What only you can do.** No agent has a tool to open, create, delete, lock or unlock a book, to set or remove a password, to read a secret's value, to approve its own command, a widget library, a theme or an API utility, to change permissions or model settings, or to share the workspace. These are in the menus and in Settings.
- **Secrets.** The Secrets Wallet stores credentials encrypted with the operating system's keyring where there is one. On a system without a keyring (a Linux desktop with neither GNOME Keyring nor KWallet) they are not encrypted, only kept in a file nobody else can read, and the Wallet tab in Settings shows a warning. Agents see names, never values; a secret is supplied at the moment of use, only for the site, connection, utility or shell use you allowed, and is masked in output. Traffic recorded from the embedded browser has credentials, cookies and tokens redacted before an agent can read it. The voice assistant and dispatched helpers can read what an open browser panel shows (its page, console and network traffic); only the voice assistant, at your request, can sign in or record.
- **Protected books.** A password encrypts the whole book file; what it does not cover is listed under [Your data is the book](#your-data-is-the-book).
- **Other programs.** Nothing is shared until you turn it on in Settings › Sharing; each client then gets its own token and its own scope, revocable at once. The local endpoint is a private socket (a named pipe on Windows) and, if you enable it, an HTTP port on `127.0.0.1` only. External MCP servers you add in Settings › Extensions run with your account and can be switched on or off per kind of agent.
- **Widgets.** A scripted widget runs in a sandboxed frame with no network and no storage, and reaches the workspace only through the tools of whoever wrote it. Libraries it loads are ones you approved, checked against their hash.

## Known limits

- The Windows package has passed automated checks but has had little use on real Windows machines. [desktop/WINDOWS-CHECK.md](desktop/WINDOWS-CHECK.md) is the check to run if you want to help.
- No automatic updates. To update, run a newer installer (or unpack a newer release) over the old one; your books are not in the program folder. On Linux there is no installer: Adam is a folder you unpack, and it adds its own entry to the application menu the first time it starts.
- Linux and Windows are x64 only. **macOS is a preview**: a package for Apple Silicon is built from source (`npm run build:mac`) and its contents are checked, and CI starts it on a Mac, where the process guard's tests pass. Its self-check does not pass there yet (it stops at the third step, the page text around the voice card), nobody has used it on a Mac, the app is not notarized, and no release carries it. [desktop/RELEASE.md](desktop/RELEASE.md#macos) says what is done and what is left.
- Voice needs a network connection and a ChatGPT sign-in or an API key, and a provider for its helpers (the `codex` or `claude` tool, or an endpoint). Without them the pages, panels and terminal still work.
- Remote access is not provided. Sharing is local; reaching it from another machine needs a tunnel of your own.
- Keep an open book out of folders that a sync client (OneDrive, Dropbox) is watching; copy it there when it is closed.

## Build and test

You need Node 24 (the version the checks run on), npm, Git, on Linux and macOS a C compiler for the process helper (`node desktop/runtime/posix/build.cjs`) or else Python 3, and for running from source an Electron 43 executable. The scripts call it `electron43`, the name some Linux distributions install it under; with another Electron 43, run `<electron> desktop` instead of `npm start`.

```sh
npm ci --prefix desktop
npm start                # run from source
npm test                 # unit tests
npm run build:linux      # work/dist/adam-<version>-linux-x64.tar.gz
npm run build:win        # work/dist/adam-<version>-win32-x64.zip
npm run build:mac        # work/dist/adam-<version>-darwin-arm64.zip (a preview)
```

The build commands work on Linux and on Windows and need no installed Electron: they download the pinned Electron once and verify its checksum. Each build also writes checksum files, and the package can check itself (`desktop/packaging/self-check.cjs`).

- [Repository map](dev_docs/repository-map.md) and [feature lifecycles](dev_docs/feature-lifecycles.md) trace workflows to their code and checks.
- [desktop/README.md](desktop/README.md): how the application is put together, its command-line options and how to verify a build.
- [desktop/RELEASE.md](desktop/RELEASE.md): packaging, what is pinned, file association, code signing.
- [desktop/guide/](desktop/guide/index.md): the user and agent guide.
- [desktop/sources/SOURCES.md](desktop/sources/SOURCES.md): live sources, signals and subscriptions.
- [desktop/books/LIBRORUM-FORMAT.md](desktop/books/LIBRORUM-FORMAT.md): the book file.
- [desktop/app/electron/PLATFORMS.md](desktop/app/electron/PLATFORMS.md) and [desktop/runtime/PLATFORMS.md](desktop/runtime/PLATFORMS.md): what differs between Linux and Windows.
- [desktop/ui/DESIGN.md](desktop/ui/DESIGN.md): the design system and themes.

## Licence

Adam is released under the MIT licence; see [LICENSE](LICENSE). Copyright (c) 2026 Ogtoad.

The packages contain third-party software under its own licences:

| Component | Licence |
|---|---|
| Electron, with Chromium and Node.js | MIT (Electron); Chromium's and Node's own licences are in the package as `LICENSE` and `LICENSES.chromium.html` |
| KaTeX (maths typesetting, with its fonts) | MIT |
| xterm.js (`@xterm/xterm`, the terminal) | MIT |
| Viz.js (`@viz-js/viz`, Graphviz as WebAssembly, for diagrams) | MIT |
| highlight.js (`@highlightjs/cdn-assets`, code colouring) | BSD 3-Clause |
| Liberation Mono, a subset embedded in the 1930s theme as "Adam Title Mono" | SIL Open Font License 1.1 ([text](desktop/ui/themes/OFL-1930s.txt)) |
| Caladea, embedded in the 1930s theme | SIL Open Font License 1.1 ([text](desktop/ui/themes/OFL-Caladea.txt)) |
| Noto Sans Mono, a subset embedded in the spool theme as "Adam Console Mono" | SIL Open Font License 1.1 ([text](desktop/ui/themes/OFL-NotoSansMono.txt)) |
| D3 and uPlot, used only as test fixtures (`desktop/test/fixtures/widget-libraries/`) | ISC (D3), MIT (uPlot) |
