# Adam desktop workspace

This file is for people who build, run from source or look inside Adam. To install and use it, start with the [README at the repository root](../README.md) and the [guide](guide/index.md).

Adam opens a local Electron window with a paged rich-text document and a voice card. Click a paragraph to edit in place. Right-click the page for its menu: write, add a page, add a terminal, a browser or the Processes panel, dispatch work to a helper, link files to the conversation. The cog in the top bar opens Settings, where the project folder, sources, models, secrets and sharing are set. **Ctrl+Shift+P** opens Processes and **Ctrl+F** searches the book. A panel's controls appear on hover or focus. Pin a panel to keep it visible across pages. Running assignments also follow page turns unless you choose to leave them behind.

## Packages: Linux and Windows

Adam ships as a plain folder: the official Electron 43 distribution, with the app in `resources/app`. There is a `.tar.gz` for Linux and a `.zip` for Windows, both x64, each with a `SHA256SUMS` line. Build them from the repository root:

```sh
npm ci --prefix desktop
npm run build:linux     # work/dist/adam-<version>-linux-x64.tar.gz
npm run build:win       # work/dist/adam-<version>-win32-x64.zip
```

Both commands work on Linux and on Windows. Each downloads the pinned Electron once and checks its checksum. To build around an Electron 43 already installed at `/usr/lib/electron43` instead, run `npm run build:linux-system`. [RELEASE.md](RELEASE.md) covers why it is built this way, what is pinned, native modules, code signing and the CI workflow.

**Running a package.** Unpack it and run `adam` (Linux) or `Adam.exe` (Windows). Pass `--workspace=<absolute path>` to open a particular directory. Without it, the app opens its saved workspace or creates a private empty one. Pass a `.librorum` file to open that book; if Adam is already running, it opens the book there. Run `--register-file-type` once to make double-clicking book files open Adam for your user, and `--unregister-file-type` to undo it.

What each package needs at run time:

- **Linux:** nothing for the terminal bridge and the process guard: a package carries its own helper for them (`runtime/posix/adam-posix`). A checkout where that helper has not been built (`node desktop/runtime/posix/build.cjs`, which needs a C compiler) uses Python 3 instead (standard library only). With neither, terminals do not start and process trees are started without the guard, held only by their process group and, where there is one, a systemd scope. Git, for the Git source. Chromium's sandbox also needs one of two things: unprivileged user namespaces, or `chrome-sandbox` made setuid root.
- **Windows:** Windows 10 version 1809 or later; nothing beyond the package. The package has had little use on real Windows machines; [WINDOWS-CHECK.md](WINDOWS-CHECK.md) is the check to run there. The executable is not code-signed, so SmartScreen will warn on first run.
- **Both, for model features:** live speech, as it is set up at first, needs the `codex` app-server executable on PATH, network access, audio devices and a signed-in ChatGPT account (Settings › Voice, Session offers two ways without Codex: a call Adam opens itself with an API key, and one with separate hearing and speaking; `voice/session.cjs` has the contract). Click the voice card to start or sign in. The sign-in is kept in a Codex profile of Adam's own (`Adam Voice/codex-profile` beside the app's state folder) and reused by later calls. Dispatched helpers need a provider under Settings › Models: the `codex` app-server with a signed-in ChatGPT account (the default), the `claude` CLI signed in, or an OpenAI-compatible endpoint with an API key.

**Development checkout.** Use Node 24 (the version the automated checks run on; the code uses `node:sqlite`, including its backup function), an Electron 43 executable named `electron43` on `PATH`, Python 3 and Git. Run `npm start` from the repository root to launch the source directly; with an Electron 43 under another name, run `<electron> desktop`.

## Ownership and storage

- The renderer edits stable rich-text blocks and submits revisioned changes to the Node host. The host stores canvas, source projections and signal history in SQLite. Measurements and addressed UI effects expire with the view. Process, Git, directory, RSS and Maildir panels bind fields from the source catalog. Optional GitHub Actions history uses the host's authenticated `gh` CLI. Source settings are per workspace.
- Voice accepts microphone audio over WebRTC. For a work request the voice's helper dispatches one run that does the assignment. AHP owns the managed session, chat, pending confirmation and ordered output. A call Codex opens is an AHP session too (role `call`): what was said is its turns, and with the thinking on another provider than Codex the handoffs, the runs working for it and what the helper tells the voice are ordered actions that the voice's side, the helper's side and any allowed client follow. Adam projects those changes into the signal journal. A run has one turn: cancelling the turn or the handoff stops it and the helpers it started. Its declared capabilities omit mid-generation steering.
- A run lives inside Adam's own process, not in a container or a separate worker. It reads the recent-changes evidence, then the provider routed for helpers completes the assignment and calls the run's tools itself: Codex and Claude through an MCP attachment that holds only that run's grants, the endpoint as function calls. Every tool call goes through the run's broker, which checks the run's grants and records the call on the run and in its log (`agent.logs`). Codex and Claude work in the workspace folder with their own file and command tools, under their own sandbox and permission rules; Adam adds no sandbox of its own. Cancelling a run, or its deadline, aborts the provider call through its signal; requests and processes it started are stopped with it (`host/cancel.cjs`). A run that was working when Adam stopped is recorded as failed (`hostRestart`) with its partial output. The interactive terminal runs as the local desktop user.
- The browser panel hosts isolated web contents and opens Chromium's interactive DevTools. Registered observation and navigation tools resolve a scoped browser session. The privileged app preload is available only to the trusted workspace frame.
- The default state directory is the Electron user-data directory for Adam: `~/.config/Adam` on Linux, `%APPDATA%\Adam` on Windows. Set `ADAM_STATE_DIR` for an isolated instance. Each project folder has a library there (`libraries/<folder key>/`, the key being a hash of the folder's path): the list of its book files and the books made in it. The open book's runtime folder (`adam-<state key>/<book id>/` in memory-backed storage, the state key being a hash of the state directory; see Books below) holds a private owner attachment descriptor at `ipc/client.json`. A client with this file can act as the local owner of that book. Supply its path to either stdio bridge. Keep the file private.

```sh
node desktop/mcp-client.cjs "$XDG_RUNTIME_DIR/adam-<state key>/<book id>/ipc/client.json"
node desktop/ahp-client.cjs "$XDG_RUNTIME_DIR/adam-<state key>/<book id>/ipc/client.json"
```

### Books

The book is the workspace. A book is one file (`.librorum`, a SQLite database in Adam's own format; see [host/LIBRORUM-FORMAT.md](host/LIBRORUM-FORMAT.md)) holding everything the workspace has: its document (chapters, pages, widgets), the live journal, the voice transcript and memory, helper runs and their logs, the Secrets Wallet, connections, MCP servers, sharing grants, API contracts and utilities, triggers, schedules, permissions, recordings and HTTP Archives, kept results, widget types and libraries, workspace settings and model routes. Several books may use the same project folder; a new book starts empty with defaults. Copy, back up or move a book as that one file; the book menu (the chapter button in the footer) has **Open book file…** and **Save a copy…**.

Opening another book closes the running workspace completely (the voice call ends; helper runs are cancelled and recorded as such; sources, the scheduler, triggers, MCP servers, browser sessions, terminals and shell processes, the local API socket and the database close) and opens a new one on the other book; the window reloads on it. Only the user changes which book is open: opening, creating, locking and unlocking a book, setting or removing its password, opening a book file, saving a copy and importing are in the book menu and the page menu, and no agent (the voice, helpers, widget scripts, outside clients, triggered or scheduled work) has a tool for any of them. The only book tools that exist for callers other than the user's own window are `book.list` (titles, which is open) and `book.rename` (this book); which callers hold them is in the access report (`access.report`).

A protected book is the whole book file sealed with its password (scrypt, AES-256-GCM). While it is open its plaintext is only in its runtime folder, in memory-backed storage (`$XDG_RUNTIME_DIR`; else `/dev/shm`; else the system temporary folder, which may be on disk, and the access report says so), never in the state folder; it is sealed again a few seconds after changes and on lock, switch and quit. A crash loses at most the last seconds and leaves no plaintext on disk; the next start wipes the leftover runtime folder. A wrong password says only that. Setting, changing and removing a password, locking and unlocking are the user's alone, from the book menu: no agent has a tool that takes a book password. Outside a protected book's encryption: the library's list (its title, that it is protected, its path and times), the sealed file's header (id, title, format, scrypt salt), exports the user saved, process memory while it is open, the user-level app profile (the Codex sign-in profile, which also keeps the voice call's own thread history; the Claude CLI's own logs; voice settings; the app window's Chromium profile), what is sent to model providers or written into the project folder, and disk blocks from before it was protected. The embedded browser keeps its sessions in memory and clears them when they close.

**Import from another book…** (book menu, page menu) copies assets from another book of the folder into this one: chapters and pages with their widgets, single widgets, widget types and libraries, API contracts and utilities, connections, MCP servers, triggers and schedules, saved logins and other secrets (their values are never shown), settings. A protected source is unlocked for the import only, in a runtime folder of its own that goes when the import ends. Ids that collide are renamed and references rewritten; what an asset needs comes along; an asset already here asks: replace, keep both or skip. The journal, voice memory, run logs, results and recordings are not imported. Importing reopens the book (the voice call ends), so it is the user's alone.

The bridges relay newline-framed JSON-RPC to the running app. MCP exposes registered tools such as `sources.list`, `changes.search`, `canvas.read`, `canvas.geometry`, `schedule.add` and `agent.dispatch`. AHP provides authorized snapshots, ordered actions and reconnect. Schedules accept a five-field UTC cron expression, interval in milliseconds, or one UTC due time. Source polling is shared across subscribers. Closing a panel detaches its view. Stopping a terminal or cancelling a handoff is a separate operation.

### No process survives its owner

Every process Adam starts has an owner and dies with it, with everything it started (see the comment at the top of [host/processes.cjs](host/processes.cjs)): a command call that is cancelled, times out or returns leaving a process nobody adopted; a helper run, however it ends; the voice call; the book session (closed, locked, switched, the window closed, the app quit). A shell widget's process that a helper or the voice started ends with that run or call unless the user clicks **Keep running** in its widget; it then ends with the book. On Linux each process tree runs under a guard (`runtime/guard.py`, or `runtime/terminal.py` for terminals) that is a child subreaper and gets `PR_SET_PDEATHSIG`, so double forks and `setsid` stay inside it and the whole tree dies within a moment if Adam crashes or is killed. Where a systemd user manager runs, long-lived trees also get a transient scope (cgroup), killed when the tree's guard is gone and swept at the next start. On Windows a small helper (`runtime/win/adam-win.exe`) holds each tree in a Job Object that the kernel ends with the helper. [runtime/PLATFORMS.md](runtime/PLATFORMS.md) has the reasons and the limits.

### MCP in both directions

- **Servers Adam uses** (Settings › MCP): stdio (command, arguments, environment) or streamable HTTP (URL, bearer token, headers). Environment values, headers and the token are kept in the Secrets Wallet as `MCP <name>`; the book's `mcp-servers` document holds only their names. A connected server's tools are registered as `mcp.<server>.<tool>` with the server's own descriptions and schemas and go through the same registry, permissions and timeouts as built-in tools. Permissions: the owner always; the voice assistant and dispatched helpers by a switch per server, on when the server is added; outside clients only through their sharing scope. The voice reaches them through `mcp.tools` and `mcp.call`; a helper's model sees each one by name and its calls go through the run's broker as `mcp.call`, a single grant however many tools there are. Settings › Access lists them per agent. Live servers reconnect at startup; a dropped one is retried three times. Resources, prompts, sampling, elicitation and roots of external servers are not used.
- **What Adam shares** (Settings › Sharing): nothing until the owner chooses. The workspace's scope (canvas pages, chosen sources, signals, agent sessions, extra tools) is the most any client gets; each named client has its own token (shown once, stored as a SHA-256 hash) and its own scope inside it, revocable at once. A client connects through the socket with `mcp-client.cjs --socket=<path>` and `ADAM_TOKEN`, or, when turned on, the loopback streamable-HTTP endpoint at `http://127.0.0.1:<port>/mcp` with `Authorization: Bearer <token>` (foreign Host and Origin headers are refused). Data is served as tools and as resources (`adam://canvas/pages/<id>`, `adam://sources/<id>`, `adam://sessions[/<runId>]`); signals arrive as `notifications/resources/updated` for subscribed resources and through `signals.poll` for clients that only call tools. A client allowed to see sessions may also attach over AHP, read-only. Anything outside a client's scope answers `Scope denied: …`. Remote access needs a tunnel and is not provided.
- **Sessions**: summaries carry `adam.role`, `adam.state`, `adam.activity`, `adam.parentSession` and `adam.origin` in `_meta`; a parent's session channel gets `session/childAdded` and `session/childUpdated`; root followers get `root/sessionSummaryChanged` whenever a session's status or activity changes. `listSessions` filters by parent or origin. The tool face is `agent.sessions` (the tree) and `agent.follow` (events since a cursor, with a wait); the Processes list shows each session's activity.

## Verification

```sh
npm test
```

The desktop smoke check launches a visible app and edits a test document. Use a disposable state directory and a small Git fixture for this check, and `ADAM_VOICE_PROFILE` pointing into it so the check does not use a real Adam Voice profile. Run it twice on the same state directory: the second run checks that books, chapters and the protected book (locked) come back. Run the following in a desktop session using an absolute path to the packaged executable. For a package, `packaging/self-check.cjs` does this on throwaway state and prints PASS or FAIL (see [RELEASE.md](RELEASE.md), Proving a build).

```sh
fixture=$(mktemp -d)
git init -q "$fixture/repo"
SHELL=/bin/sh ADAM_STATE_DIR="$fixture/state" ADAM_WORKSPACE="$fixture/repo" \
  /absolute/path/to/adam --verify-workspace
```

`--verify-workspace` dispatches helpers on a stand-in provider to check the run path (tool calls through the broker, cancellation, the record). Add `--verify-model` to also dispatch one assignment on the provider routed for helpers.

Add `--verify-hardware` to capture a short microphone level and send a quiet tone to the selected output. To exercise the signed-in service, use a fresh state directory and replace `--verify-model` with `--verify-live-voice`. The check listens for a delegation request. Speak one after connecting, or use `ADAM_FAKE_MEDIA=1` with `ADAM_AUDIO_FIXTURE` pointing to a 48 kHz mono WAV containing a spoken work request with leading and trailing silence. `ADAM_VOICE_PROFILE` can identify an existing authenticated profile. The live check requires a real service response, a completed helper tool call, page carryover, and return audio on WebRTC.

To measure prompt reuse at voice and helper startup on the signed-in route (a cold start, a quick reconnect, a restart after a call was cut off, and a later restart), copy a signed-in profile's `auth.json` into an empty folder and run `ADAM_MEASURE_PROFILE=<that folder> electron43 dev/measure-startup-cache.cjs` from `desktop/` (`--later-minutes N`, default 12, or `--skip-later`). It prints the cache metrics it recorded. The Codex app-server reports cached input tokens for the helper only; the realtime voice reports audio duration and no token counts, so for the voice it measures startup latency.

### Voice, voice helper and dispatched helpers

A call has two models. The **voice model** listens and speaks. It handles small talk and hands every turn that needs knowledge, the workspace or an action to the **voice helper**, the backing Codex model on the same thread. The voice helper holds the workspace tools: it reads the canvas and the selection, writes text, opens panels, shows widgets and answers questions. Each helper turn ends with a short final message, which Adam appends to the call as speakable text so the voice says it. Without that relay a handoff ends in silence.

Long or multi-step work is the voice helper's decision: it calls `dispatch_work`, which starts a *dispatched helper*, a separate run in the background on the provider chosen in Settings › Models. The result is spoken when it lands. Adam sends text for speech as plain text; the voice model phrases it itself.

The transcript router follows the finalized user turns on the ordered WebRTC data channel. It launches nothing while the helper has `dispatch_work`. It recognises a spoken cancellation such as “Never mind” or a correction such as “Actually, instead write about Neptune” and cancels the work dispatched from that call; the helper then handles the revised request. The English matching rules are deliberately bounded. The Processes panel shows actual local work.

Use `desktop/test/voice-fixtures.sh` to synthesize the test utterances (it needs the Piper text-to-speech program: set `ADAM_PIPER` and `ADAM_PIPER_MODEL`, see [test/voice-readback/README.md](test/voice-readback/README.md)), then run `bash desktop/test/voice-paired.sh /absolute/path/to/adam /path/to/fixtures /new/evidence/directory` to verify two assignments, two ordinary questions and an inline cancellation. Each case uses an isolated app state and the real signed-in service.

The realtime service generates the spoken readback. Adam submits the dispatched helper's result as quoted content with read-aloud instructions. The voice can paraphrase or add a follow-up. The exact result remains in the managed chat and run panel. The [remote audio check](test/voice-readback/README.md) records the incoming WebRTC track for a synthetic test call and compares its local transcription with the helper's answer.

## Design in a browser

The renderer can run under Vite with a mocked Electron bridge (`dev/mock-adam.mjs` supplies sample canvas, panel and source data). Nothing here touches the Electron build.

```sh
npm run dev --prefix desktop
```

Open http://localhost:5173/ (it redirects to `renderer/index.html`). Voice is unavailable in this mode.
