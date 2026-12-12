# Adam on Linux and Windows: the host's platform questions

Adam is developed on Linux. This is the list of everything in the host, the voice and the
renderer that depends on the platform, other than the process and terminal layer (that is
`desktop/runtime/PLATFORMS.md`). Each item has a decision, and says where its answer lives.

The rule: one platform layer, `desktop/runtime/platform.cjs`, with a posix and a win32
implementation behind one interface. Code asks it (`require('../../runtime/platform.cjs').current`) instead of
testing `process.platform` or writing `/tmp`, `/bin/sh`, a socket path or a file mode. Tests build
a fake platform with `platformFor({ platform: 'win32', env, fs })`.

`process.platform` is tested only in that layer (`desktop/runtime/platform.cjs`,
`desktop/runtime/platform/`). Exempt are the build, packaging and check scripts, which run outside
the app and may test the platform directly: `desktop/packaging/**`, any `build.cjs`,
`desktop/dev/**` and `desktop/test/**`. A unit test (`desktop/runtime/platform.test.cjs`) fails on
any other use under `desktop/`.

How sure each item is:

- **Linux, verified**: `npm test` and the real-app check (`--verify-workspace`), fresh and again
  on the same state.
- **Fakes**: unit-tested here with a fake Windows platform (file map, environment); the logic is
  checked, but Windows itself is not.
- **Unverified**: not yet confirmed by a person on a Windows machine. The workflow
  (`.github/workflows/build.yml`) runs the unit tests and the packaged self-check on Windows, which
  exercises many of these items; the status column records what was checked by hand, and by that
  measure the Windows entries are still open.

## 1. Local API transport

| Question | Decision | Where | Status |
|---|---|---|---|
| Endpoint | Linux: a unix socket `local.sock` in the book's runtime folder. Windows: a named pipe `\\.\pipe\adam-<32 hex>`, where the hex is a hash of the runtime folder path, lowercased. Node's `net` speaks named pipes for a `\\.\pipe\` path, on both the server and `net.connect`, so `local-api.cjs` and `stdio-client.cjs` need no other change. The name is the same for a book across restarts, as outside clients are given it (`--socket=`), and is far under the 256-character limit. | `platform.ipcEndpoint` | Linux verified; name logic fakes; pipe unverified |
| Stale endpoint | Linux: a socket file left by a crash is removed before listening. Windows: a pipe has no file and goes when its server process ends, so there is nothing to remove. | `ipcPrepare` | Linux verified |
| Who can connect | Linux: the socket is mode 0600 in a 0700 folder. Windows: Node cannot set a pipe's security descriptor. libuv creates it with the default DACL (full control for the creator, SYSTEM and Administrators; read for Everyone and Anonymous), so another local user can open it read-only, and can create a pipe of the same name while Adam is not running ("pipe squatting"). **Decision: the token is never sent.** The attachment handshake is `adam/hello {nonce}` → `{nonce}`, then `adam/attach {proof}` → `{proof}`. Each proof is an HMAC-SHA256 keyed by SHA-256(token) over both nonces. The client checks the server's proof before it passes anything through. A stand-in endpoint gets only a proof bound to its own nonce, which the real server never accepts, and it cannot answer with a valid proof. A read-only client cannot send anything, so it cannot attach. One code path on both platforms: the bridge uses it on Linux too. A plain `{token}` attach is still accepted (tests, AHP clients that speak it). If another program holds the pipe name, `listen` fails with a named `EADDRINUSE` error instead of sharing it (libuv uses `FILE_FLAG_FIRST_PIPE_INSTANCE`). | `local-api.cjs`, `stdio-client.cjs`, `sharing.cjs authenticateBy` | Handshake verified on Linux (test with a stand-in socket); pipe DACL unverified |
| Descriptor (`client.json`, `run-*.json`) | Linux: mode 0600. Windows: modes do nothing. The descriptor is private because it is written inside `%TEMP%` in the user profile, whose ACL grants the user, SYSTEM and Administrators only. No `icacls` call: that would mean spawning a process to do what the inherited ACL already does. | `platform.privacy` | Unverified on Windows |
| Bridge launch | `process.execPath` with `ELECTRON_RUN_AS_NODE=1` and `mcp-client.cjs` works the same on Windows (`Adam.exe`). In a package the script is a plain file under `resources/app` (the packages use no asar archive). | `workspace.cjs` | Linux verified; packaged Windows unverified |
| Loopback HTTP | `127.0.0.1` with bearer tokens, the same on both. Windows Firewall does not prompt for loopback-only listeners. | `local-api.cjs` | Unverified on Windows |

## 2. Runtime folder and protected books

| Question | Decision | Where | Status |
|---|---|---|---|
| Runtime folder location | Linux: `$XDG_RUNTIME_DIR`, else `/dev/shm`, else the temporary folder (`memoryBacked: false`). Windows: `%TEMP%` (`%LOCALAPPDATA%\Temp`), which is on disk and private to the user by the profile ACL; `memoryBacked: false`. Windows has no memory-backed folder an application can count on: there is no tmpfs, and a RAM disk is a third-party driver. The folder name hashes the state folder through `pathKey`, so it is case-insensitive on Windows. | `platform.runtimeBases`, `book-session.cjs runtimeRoot` | Linux verified; Windows choice fakes |
| A protected book while open | **Where the runtime folder is not memory-backed, the decrypted database is held in process memory**: an in-memory SQLite database via `deserialize`, sealed from `serialize`. This applies on Windows and on a Linux without tmpfs. Nothing decrypted is written to the runtime folder. Save a copy of a protected book and the import dry run are made in memory on every platform (no plaintext scratch file). Temporary tables and sorts of a protected book stay in memory on every platform (`temp_store=MEMORY`): SQLite would otherwise put them in the system temporary folder, which is on disk even on Linux. Guarantees: on Linux the decrypted database is in tmpfs; on Windows it is in Adam's own memory. On neither is it a file on disk, but swap (Linux), the page file and the hibernation file (Windows) may hold pages of it; BitLocker or encrypted swap cover those. The access report (`books-host.cjs scope`, `OUTSIDE`) and `LIBRORUM-FORMAT.md` say which case applies. Cost: a seal serializes the whole database synchronously, about as long as the encryption that already was one synchronous call. | `book-session.cjs` (`inMemory`, `openDatabase`, `closeDatabase`, `snapshot`), `library.cjs`, `books-host.cjs`, `book-import.cjs`, `librorum-file.cjs openImage` | Memory mode verified on Linux (tests, and the real-app check with `ADAM_RUNTIME_MEMORY=0`); Windows unverified |
| Linux seals opening in memory | A book sealed on Linux is a snapshot of a WAL-mode database, so its header says WAL (bytes 18/19 = 2). SQLite accepts it in `deserialize` and then refuses every read ("unable to open database file"). `openImage` marks a copy as rollback-journal (bytes = 1), which is what SQLite itself does when it leaves WAL. | `librorum-file.cjs openImage` | Verified on Linux (test) |
| Kept files written out for agents | Linux: the path as it is. Windows: each path segment is made a valid file name (`:*?"<>|\`, control characters and `%` become `%XX`; trailing dots and spaces are escaped, and so are device names such as `CON`). Two names that differ only in case get files of their own (a `~hash` suffix). The path inside the book stays as it is. A protected book held in memory writes no kept files out: `file`/`har` is `null`, and agents read the content with `result.read` / `result.search` / the browser tools. Paths over 260 characters work in Node (it adds `\\?\`) but may not in every tool an agent runs. | `platform.keptFileTarget`, `librorum-file.cjs materialise`, `session.filesDir` | Linux verified; naming fakes |
| Crash leftovers | Same sweep on both: a runtime folder whose owner pid is gone is wiped. `process.kill(pid, 0)` works on Windows. On Windows a leftover holds no plaintext, only descriptors and copies of plain books' kept files. | `book-session.cjs Runtime.sweep` | Linux verified |
| Claude's scratch folder | `claude-workspace` in the runtime folder, on both. It is a working directory only; Claude Code keeps its sessions in its own config folder (below). | `models.cjs` | — |

## 3. Paths and state

| Question | Decision | Where | Status |
|---|---|---|---|
| App state | `app.getPath('userData')` on both (`%APPDATA%\Adam`; `ADAM_STATE_DIR` overrides). No XDG assumptions in the host. The shared voice profile is `app.getPath('appData')\Adam Voice\codex-profile`. | `main.cjs` | — |
| Claude Code's folder | `CLAUDE_CONFIG_DIR`, else `~/.claude` (`%USERPROFILE%\.claude` on Windows), for deleting a protected book's provider sessions. It scans every project folder, so how Claude Code names a project folder after a Windows path does not matter. On Windows a session file held open by a running `claude` fails to delete, and the deletion is reported as failed, by name. | `platform.claudeHome`, `provider-sessions.cjs` | Linux verified; Windows unverified |
| Library key | Hash of the project folder through `pathKey`: the path itself on Linux; on Windows the native realpath's spelling, lowercased, so `C:\Proj` and `c:\proj\` share one library. Library entries compare book files with `samePath`. | `settings.cjs realFolder`, `main.cjs`, `library.cjs` | Linux verified; fakes |
| Paths inside a book | Kept-file paths are forward-slash relative paths. `clean()` turns `\` into `/` and refuses absolute paths and `..`. Ids are UUIDs. Nothing in a book names a platform path except what the user chose to store as text. **A `.librorum` made on Linux opens on Windows and back**: `book-portability.test.cjs` checks it. | `librorum-file.cjs` | Verified with fakes |
| Titles as file names | One portable rule on all platforms: no `<>:"/\|?*` or control characters, no trailing dots or spaces, no device names (a `-` is appended to them), at most 120 characters. Used for Save a copy and exports. On Linux this changes only titles such as `CON` or `notes.`. | `platform.portableFileName` | Fakes |
| `~` in context paths | `~`, `~/x` on both; `~\x` too on Windows. | `platform.expandHome` | Fakes |
| Line endings | Adam writes and parses JSON, JSONL, HAR and SQLite only; the mail reader already splits on `\r?\n`. Nothing it writes depends on the platform. Terminal output is the process layer's. | — | — |

## 4. File permissions

`mode: 0o600` / `0o700` and `chmodSync` are harmless no-ops on Windows (chmod only toggles the
read-only bit), so they stay where they are. They are not routed through the layer, which would only
churn files. What protects files on Windows:

- the wallet, settings, models and sharing documents: they are documents in the book file. A book
  made in Adam, the input settings (`input-settings.json`) and the descriptors live inside the user
  profile (`%APPDATA%`, `%TEMP%`), whose ACL grants the user, SYSTEM and Administrators only;
- the wallet's secrets: `safeStorage`, which on Windows is DPAPI (bound to the user's login), so
  `protection` reports `os-keyring`. On a Linux system without a keyring they are not encrypted:
  `protection` reports `file-permissions`, and the Wallet tab in Settings shows the wallet's warning;
- sealed books: AES-256-GCM, whatever the folder's ACL. A book file saved outside the profile gets
  that folder's ACL.

The one call that would fail is `chmod` on the endpoint: a pipe is not a file. It goes through
`ipcProtect`, which does nothing on Windows. The tests that assert a mode run only where POSIX
modes mean something (`platform.posixModes`); a test of the Windows answer is skipped on Linux,
stated in the test. Status: Linux verified; Windows ACL inheritance unverified.

## 5. Locking

A book is opened with `locking_mode=EXCLUSIVE` and WAL. On Windows SQLite uses `LockFileEx`, a
mandatory lock, so a second Adam gets `BUSY` as on Linux, and no `-shm` file is made. A book in
a synced folder (OneDrive, Dropbox) or on a network share works while one machine has it open. But
a sync client may copy the file mid-write, or upload a `-wal` file left by a crash without its book.
`LIBRORUM-FORMAT.md` advises keeping open books outside synced folders. On Windows, renames over a
file that a virus scanner or the indexer holds open fail with `EPERM`/`EBUSY`; seals, library saves
and kept-file writes retry for up to a second (`platform.replaceRename`). Status: retry logic fakes;
locking unverified on Windows.

## 6. Shells and CLIs

| Question | Decision | Where | Status |
|---|---|---|---|
| Default shell | `ADAM_SHELL` wins on both. Linux: `$SHELL`, else `/bin/sh`. Windows: PowerShell 7 (`pwsh.exe`) if it is on PATH, else Windows PowerShell (in every Windows 10/11), else `%ComSpec%`. The real-app checks get `/bin/sh` and `cmd.exe` respectively. How command strings are quoted for that shell belongs to the process layer. | `platform.shell`, `main.cjs` | Linux verified; fakes |
| Finding `codex`, `claude`, `git`, `gh` | One place: `resolveCommand`, called by the Windows process layer (`runtime/platform/windows.cjs`) for every launch there. Linux: PATH. Windows: PATH × PATHEXT, with environment names matched case-insensitively (a copy of the Windows environment spells it `Path`). An `.exe` is run as it is. An **npm `.cmd` shim is parsed to the program it runs**: `node.exe` (beside the shim, else on PATH) plus its script, or the native `.exe` it points to. Node cannot spawn a `.cmd` without a shell (CVE-2024-27980), and cmd.exe quoting of agents' arguments is not something to rely on. Any other batch file comes back marked `batch: true` for the process layer to refuse or quote. | `platform.resolveCommand`, `runtime/platform/windows.cjs` | Linux verified; fakes with real shim text |
| A missing CLI | Models and Voice settings report `The Codex CLI was not found: no codex.com, codex.exe, codex.bat, codex.cmd on PATH. Install it, or start Adam from a terminal where 'codex' runs.` (on Linux: `no codex on PATH`). | `platform.missingProgram`, `models.cjs` | Linux verified |
| Codex app-server environment | It gets a cut-down environment, per platform: on Windows it also gets `SystemRoot`, `ComSpec`, `PATHEXT`, `TEMP`/`TMP`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA` and the like, without which Windows programs cannot start networking or crypto. | `platform.baseEnv`, `agents/voice/codex.cjs` | Linux verified; Windows unverified |

## 7. Everything else found

| Item | Decision | Status |
|---|---|---|
| `process.kill` outside the process layer | Only `kill(pid, 0)` as an "is it alive" probe in the runtime sweep, which works on Windows. Signals are the process layer's. | — |
| `/tmp` literals, `fc-list`, other Linux commands | None in the host, voice or renderer. `dev/` and `test/` scripts use `os.tmpdir()`, except `dev/measure-startup-cache.cjs`, which reads `$HOME/.config` (a Linux developer tool). | — |
| Tray | Adam has no tray icon. | — |
| Frameless window bar | `frame: false` with `-webkit-app-region: drag` on `#bar` and `no-drag` on its buttons. On Windows a drag region is non-client (HTCAPTION): dragging, Aero Snap and the system menu work, and double-click maximises natively. Mouse events in a drag region do not reach the page on Windows, so the bar's own `dblclick` handler (needed on Linux) does not run there, and the window does not toggle twice. Close and maximise are Adam's own buttons (`window:close`, `window:toggleMaximize`). A frameless window on Windows still resizes from its edges. | Unverified on Windows |
| Keyboard shortcuts | Written as `ctrlKey \|\| metaKey`: Ctrl on Linux and Windows, Cmd on macOS. No change. | — |
| Microphone | Electron's permission handler grants `media`/audio to the app page on both. On Windows the OS privacy setting ("Let desktop apps access your microphone") can still refuse; then `getUserMedia` fails with `NotAllowedError`/`NotReadableError`, which the voice reports as an error. A plain message pointing to the Windows setting would be a follow-up. | Unverified on Windows |
| Open-file dialog | `openFile` and `openDirectory` together only on macOS; Windows asks for one kind, like Linux. Already right. | — |
| Codex sandbox | The voice helper's file and command access is Codex's own sandbox, which on Windows is Codex's experimental Windows sandbox. What it allows there is Codex's to say; the access report quotes the Linux behaviour. | Unverified on Windows |

## Tests

- `runtime/platform.test.cjs`: every platform answer with a fake Windows and the real Linux. One test
  only means something on Windows (the POSIX-modes answer) and is skipped on Linux, with the reason
  stated.
- `books/book-portability.test.cjs`: a protected book sealed under Linux conventions opens held in
  memory under Windows conventions. Its kept-file paths stay forward-slash, its names are valid on
  Windows, no plaintext reaches the runtime folder, and it opens on Linux again. Also a plain book,
  and the WAL-header image.
- `test/electron-check.cjs` (real app): with `ADAM_RUNTIME_DIR=… ADAM_RUNTIME_MEMORY=0` the
  password checks take the in-memory path and assert that no decrypted file and no book text are in
  the runtime folders while the book is open and after a seal (passed on Linux).
- `integrations/local-api.test.cjs`: the handshake against a stand-in endpoint (the token never leaves the
  bridge) and against the real server (a wrong proof is refused; the server proves itself).
