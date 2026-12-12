# Plan: embed Codex realtime + auth as a Rust module in Adam

Goal: stop spawning the stock `codex` binary for the voice call. Instead vendor a
trimmed fork of `codex-rs` and build it as a napi-rs native addon that Adam
`require()`s — genuine Codex login code, Codex's own `client_id`, compiled into
Adam rather than shelled out to.
(Superseded: there is no fork; see “Architecture” and step 2, “No fork”.)

Why this is the legit path (settled this session):
- The only axis that matters to OpenAI's auth server is **which registered
  `client_id` performs the OAuth and holds the token** — not the language, not
  the process boundary. Because we compile the *real* Codex `login` crate, the
  running client genuinely *is* Codex doing Codex's own flow. No impersonation,
  no token replay. Apache-2.0 covers fork/trim/redistribute.
- Headers / attestation were expected to come out **identical by construction**
  from Codex's own `build_realtime_session_config`. That holds only in part
  (see answer 3 below): the wire types and websocket client are Codex's own
  (`codex-api`), but the config builder and headers live in `codex-core` and
  must be ported, so they are identical only as long as the port is kept so.

## Decision that sizes the whole thing — resolve FIRST

Adam drives the Codex child for two jobs (confirmed from app-server method usage):

| Job | Methods | Codex subsystem | Weight |
|---|---|---|---|
| Voice realtime call | `thread/realtime/*`, `turn/interrupt` | realtime ws + OAuth | Rust, light |
| Codex as a text LLM  | `turn/start`, `thread/start` (via `models.cjs`) | agent/exec core | Rust + `rusty_v8`, heavy |
| Auth | `account/login/start`, `account/read` | `login` crate | light |

(`tools/call` / `dispatchAction` are Adam's own `local-api`/`mcp`, not Codex.)

- **Case A — voice only (drop `completeCodex` text turns; helper is Claude
  everywhere):** module = `login` + realtime pieces only. Small addon; does NOT
  pull `rusty_v8` or the agent core. Sheds almost all of the 309 MB. This is the
  clean embed and the assumed target.
- **Case B — keep Codex as a text model:** embedding `turn/start` drags in the
  agent core + code-mode V8. "Embed as a module" ≈ "vendor the whole binary" —
  then spawning stock `codex` is the better deal. If we land here, abandon the
  embed for the text path and only embed realtime.

**Action:** decide whether `completeCodex` (Codex text turns) is still needed, or
the helper/Claude covers all text. If yes-drop → Case A, proceed. Grep
`models.cjs` for where `completeCodex` / `turn/start` is actually reached at
runtime.

## Open questions — answered 2026-12-06 (read from the source at `27fcd7c`)

Read from the Cargo manifests and source, not from a resolved `cargo tree`
(no `cargo` on the machine); nothing was built.

1. **TLS stack: mixed, not pure rustls.**
   - The websocket path (`codex-api`, `codex-websocket-client`) is rustls with
     `aws_lc_rs` — needs a C toolchain per target.
   - `codex-http-client`, which both `codex-login` and `codex-api` depend on,
     has an unconditional `native-tls = "0.2"` → OpenSSL on Linux, so vendored
     OpenSSL for arm64 / musl. On Windows it also pulls static `curl`.
   - `Cargo.lock` holds `keyring`, `secret-service`, `libdbus-sys`, and `login`
     depends on `codex-keyring-store` → Linux probably needs libdbus. Not
     confirmed from that crate's own manifest.
2. **Case A vs B: Codex text turns are still live.**
   - `completeCodex` runs whenever the text provider is `codex`
     (`host/models.cjs:560`, and the own-tool loop at `:290`).
   - The voice backend uses the agent side too: it starts or resumes a Codex
     thread (`voice/codex-backend.cjs:543`) and interrupts the turns Codex
     starts on a handoff (`:346`). A realtime-only module has no thread; that
     fits the Claude-helper design, but the persisted "Codex thread" sessions
     (`host/provider-sessions.cjs`) would go.
   - **Decided 2026-12-06: Case A.** Codex is dropped as a text provider
     (`completeCodex`, its settings entry, the kept "Codex thread" sessions);
     the helper is Claude everywhere. Only worth carrying out if the embed
     goes ahead: while the stock `codex` binary is still spawned for voice,
     the text path costs nothing extra.
     (Superseded: see step 5, “Codex text is not dropped after all”.)
3. **Self-contained: no.** This changes the architecture below.
   - `core/src/realtime_conversation.rs` is 3,020 lines inside `codex-core`,
     bound to `Session` and `ModelClient` (61 references).
     `build_realtime_session_config` takes `&Arc<Session>` and is `pub(crate)`;
     `realtime_request_headers` is private.
   - Depending on `codex-core` at all compiles in `codex-code-mode` (whether
     `v8` itself follows was not traced: it is declared in
     `code-mode-runtime`). "Just don't depend on the other crates" is not
     available for anything that lives in core.
   - Cleanly reusable as dependencies: `codex-login` (OAuth, `auth.json`) and
     `codex-api` (call POST, v3 websocket, protocol messages).
   - To be copied out of core and rewritten without `Session`: the
     session-config builder, the request headers, handoff routing, the WebRTC
     sideband task.

Not settled by any of this: whether OpenAI's terms accept Codex's `client_id`
and originator shipped inside another product. Compiling the real `login` crate
does not answer that.

## What this is for (stated 2026-12-06)

All three, from one piece of code:

1. **Adam ships without a Codex install** — no 309 MB binary, no prerequisite.
2. **The voice call stays on the user's ChatGPT subscription** — Codex's own
   login and `auth.json`.
3. **Adam owns the socket** — the v3 path can be pointed at any model/endpoint.

## Architecture: one client Adam owns, auth as a plug-in

- No fork (found in step 2): one thin crate `desktop/native/adam-realtime`
  with git dependencies on openai/codex at `27fcd7c` — `codex-login`,
  `codex-model-provider`, `codex-api` (and `codex-prompts`), exposing a
  **napi-rs** interface. It must NOT depend on `codex-core`. Don't delete other
  crates — just don't depend on them, so they never compile into the addon.
- The client is built on `codex-api`'s own pieces (`RealtimeCallClient`,
  `RealtimeWebsocketClient`, the protocol types). What is ported from
  `core/src/realtime_conversation.rs`, without `Session`: session config,
  request headers, the call POST with the SDP, the sideband websocket,
  text/speech append, the event stream.
- What is NOT ported: Codex's handoff machinery (`handoff_out`, handoff stream
  items, BEM routing into a `Session`). Adam never used it — it interrupts the
  turns Codex starts and gives the `delegation.created` text to its own helper.
  That is most of the 3,020 lines (an estimate from the function list).
- **Auth and endpoint behind a trait, two implementations:**
  - Codex login (`codex-login`: loopback `127.0.0.1:1455` + browser, the same
    `auth.json`, compatible with stock Codex both ways) — goals 1 and 2.
  - API key / any endpoint — goal 3; carries no terms question.
- napi API surface (1:1 with the `thread/realtime/*` methods Adam already calls,
  so `codex-backend.cjs` barely changes above the transport):
  - `login()`, `account()`.
  - `openCall()`, `appendText()`, `appendSpeech()`, `stop()`.
  - event stream: `delegation.created`, input/output transcripts,
    `session.usage.updated`, `sdp`, `error`, `closed`.
- **A transport seam in `voice/codex-backend.cjs`:** the addon and the spawned
  `codex` are two implementations of one interface. The spawn path is kept, not
  deleted: if OpenAI objects to its `client_id` inside Adam, or rotates the
  contract before the port has caught up, the Codex voice goes back to the stock
  binary by a setting.
  (Superseded: see step 3, “It is gone”, and step 5, 2026-12-08: it is not a setting.)

## Steps

1. **Spike** (Linux only, throwaway, in `/work/adam-realtime-spike`, which git
   ignores): one crate on `codex-login` + `codex-api`. Answers: does it compile
   without core, how big is it, can it open one call with the existing sign-in.
   If it fails: stop, and bundle the stock binary instead.
   - **Done 2026-12-06: it works.** Source in
     `work/adam-realtime-spike/codex/codex-rs/adam-realtime-spike/` (a full
     clone of `openai/codex` at `27fcd7c`; the harness2 checkout is sparse, 45 of
     168 crates, and cannot build). Rust 1.95.0 installed with rustup under
     `~/.cargo`.
     - Compiles without `codex-core`, code-mode or `v8` (`cargo tree`): 200
       lines of `main.rs` on `codex-login` + `codex-model-provider` +
       `codex-api`, 1m52s for a first debug build.
     - Read the existing `~/.codex/auth.json` (ChatGPT sign-in) and opened a
       real v3 call: `POST https://chatgpt.com/backend-api/codex/realtime/calls`
       with an offer made by Electron 43 returned an answer SDP and a call id;
       the sideband websocket connected and sent `SessionUpdated`.
     - Not covered: no media was connected (the offer's peer was already gone),
       so no audio, transcripts or `delegation.created` were seen; `login()`
       itself was not run (the sign-in was already there); text/speech append
       not tried.
     - The tree is not small: 722 crates, 49 of them Codex's, with `sqlx`/SQLite,
       OpenTelemetry, `tonic`, `keyring` + `secret-service` + `zbus`
       (pure-Rust D-Bus, no libdbus), `aws-lc-sys`, and OpenSSL through
       `native-tls`.
     - **OpenSSL must be vendored on Linux.** `openssl-sys 0.9.111` refuses
       OpenSSL 4 (this machine has 4.1.1); the spike builds it from source
       (`openssl-sys` feature `vendored`, needs perl + make). CI should do the
       same on every Linux target.
     - Size: 40 MB stripped release (thin LTO, 3m05s), against 309 MB for the
       stock binary; it links only glibc (`libc`, `libm`, `libgcc_s`). Debug
       build 326 MB.
   - Found while reading for it: the port is thinner than feared.
     `codex-model-provider` is its own crate, not part of core, and its
     `resolve_request` + `ResolvedProviderRequest::http_transport` already
     produce the provider, auth and HTTP transport core uses for
     `/realtime/calls` (`core/src/client.rs`, `create_realtime_call_with_headers`).
     So the spike depends on `codex-login` + `codex-model-provider` +
     `codex-api`, and the sequence is: `AuthManager` → `ProviderAuthContext` →
     `resolve_request` → `RealtimeCallClient::create_with_session_and_headers`
     (SDP in, SDP + call id out) → `RealtimeWebsocketClient::connect_webrtc_sideband`.
   - `x-oai-attestation` is supplied by the host program through an
     `AttestationProvider`, and only when the app-server client asked for it at
     initialize. Adam never asks, so the spawned Codex sends none today and the
     addon sending none is the same request.
   - The spike takes the SDP offer from a file (made by Adam's renderer or a
     browser page): the workspace's own `realtime-webrtc` crate was not looked at.
2. **`adam-realtime`** with the napi interface and the two auth implementations.
   - **Built and tried on real calls 2026-12-06**, in
     `desktop/native/adam-realtime/` (in Adam's repo, not in a fork).
     - **No fork.** The crate takes `codex-login`, `codex-model-provider`,
       `codex-api` (and three small ones) as git dependencies on
       `openai/codex` at `27fcd7c`. Codex's two `tungstenite` patches are
       repeated in its `Cargo.toml`, and `Cargo.lock` starts from Codex's own.
       A contract bump is: change the `rev`, fix what no longer compiles.
     - `src/auth.rs`: the two sources (`{kind:"codex"}`, `{kind:"apiKey", key,
       baseUrl}`), `account()`, Codex's own login server.
       `src/client.rs`: the call (about 300 lines; this is the whole "port").
       `src/lib.rs`: N-API (napi 2). Values cross as JSON strings; events are
       pulled with `await call.nextEvent()` (null when the call has closed).
     - Build: `cargo build`, then copy `target/debug/libadam_realtime.so` to
       `adam-realtime.node`. No `@napi-rs/cli` yet (that is step 4).
     - Tried with `electron43 dev/live-call.cjs` (Electron 43, the existing
       ChatGPT sign-in, a hidden window as the WebRTC peer with a silent tone
       for a microphone), three calls: the addon loads in Electron's main
       process; `account()` reads the sign-in; `openCall` returns the answer
       and the peer reaches `connected` with one audio track; `appendText`
       as developer ("Please greet the user briefly.") made the voice greet
       (`transcript.done`, assistant); `appendSpeech` was spoken, paraphrased
       ("The page about owls is written. It has forty-two lines." came out as
       "How many lines are on this page about owls? Forty-two lines.");
       `stop()` ends the events.
     - Not tried: `delegation.created` (needs a spoken user turn), user
       transcripts, `startLogin` (compiles, never run), the `apiKey` source
       (compiles; no key was used, and whether any other endpoint accepts this
       v3 call is unknown), reconnecting the sideband after a transport loss
       (core does it, `sideband.rs`; the addon does not yet), `listVoices`,
       a release build of the `.node`, any platform but Linux x64.
3. **The transport seam** in `codex-backend.cjs`; addon behind a setting, spawn
   still the default. **Built and tried 2026-12-06.**
   - The seam is the app-server client the backend already took as `connect`:
     `voice/codex-embedded.cjs` (`EmbeddedCodex`) answers the same requests and
     emits the same notifications as `voice/codex.cjs`, from the addon. The
     backend above it is unchanged but for three things: who is opened
     (`wantsEmbedded`), who thinks, and no helper-thread decision.
   - **No Codex thread on this path, so the Models route "Thinking in a call"
     always thinks** — also when it names a Codex model (that run is then the
     workspace's own Codex run, still the spawned program until step 5). With no
     model on the route the call does not start and says where to choose one. A
     helper thread kept from a call the Codex program made is left untouched.
     (Superseded: see step 5, “With nobody to think”: the call starts with its voice alone.)
   - A delegation is reported as the app-server reports it (`handoff_request`
     item, then `turn/started`), so `handedOver` runs as before. v3 sends no
     acknowledgement on the sideband for a delegation (read in core), and the
     addon sends none.
   - The setting (`codexEmbedded`, a checkbox under Settings, Voice) was how
     the addon was chosen until 2026-12-08. **It is gone: see step 5.**
     `ADAM_CODEX_EMBEDDED=0` still asks for the Codex program for one run.
   - Addon changes for it: the profile folder is passed in (`account(home)`,
     `startLogin(open, home)`, `auth.home`) — Adam's profile is not `~/.codex`;
     `voices()`; `initialItems`, `delegationAckFiller`; and **without
     `instructions` the voice gets Codex's own realtime prompt**
     (`codex_prompts::BACKEND_PROMPT`, as `prepare_realtime_backend_prompt`),
     which is what stock Codex gives when Adam's settings hold no prompt. The
     user's first name is passed from JS instead of the `whoami` crate.
   - Not carried over: `ADAM_CODEX_TRACE`. The startup note
     (`realtimeStartInstructions`: the recap of earlier calls, the workspace
     now, the linked files) follows the prompt in `instructions`.
   - Tests: `voice/codex-embedded.test.cjs` (7, a stand-in addon), with the
     existing voice tests: 28 pass.
   - Live (`electron43 dev/live-backend.cjs 30`, Adam's own profile): the
     backend opened the call through the addon; a second call's voice was fed
     in as the microphone and so was a **spoken user turn**: user transcript,
     `handoff_request`, the stand-in helper asked with the request, its answer
     given to the voice and said ("It's written and it's forty-two lines
     long."). This is the first time `delegation.created` and user transcripts
     were seen on the addon.
   - **In the app, 2026-12-06** (`ADAM_CODEX_EMBEDDED=1
     ADAM_CHECK_ONLY=codex-route-thinking ADAM_THINK=claude:sonnet`, a
     recorded spoken request as the microphone): voice ready 1.6 s after
     start; the request was heard and handed over (7.2 s), Claude Sonnet wrote
     the page (`canvas.write`) and told the voice (`call.report`, 16 s), and the
     voice said so. The call's AHP session read as on the spawned path. The
     recording itself was made by a call on the addon (`ADAM_RECORD`).
   - The setting, in the app: `ADAM_CHECK_ONLY=codex-embedded`
     (`test/codex-embedded-check.cjs`): offered for a session Codex opens,
     hidden for the others, saved, shown as chosen on reopening, unsaved; the
     module answers for the account from the same profile.
   - **Found: a book with no model under "Thinking in a call" cannot start a
     call on the addon** (it refuses and says where to choose one). On the
     spawned path such a book works, with Codex's own default model. Step 5
     needs a default route before the addon can be the default.
     (Superseded: see step 5, “With nobody to think”.)
   - Not tried: a call with a person at a real microphone; `startLogin` for
     real (tests only, signed in already); sideband reconnect (still not in
     the addon); the `apiKey` source.
4. **CI prebuilds**, Linux first. **Written 2026-12-06; Linux tried locally,
   CI itself not run yet (nothing is pushed).**
   - **Three targets, not six:** the ones Adam packages (linux-x64, win32-x64,
     darwin-arm64). The other three have no package to carry them;
     `build.cjs` knows their triples for when they do.
   - No `@napi-rs/cli`: the project packages with its own scripts, and one
     `cargo build --release --target <triple>` is all that is needed.
     `native/adam-realtime/build.cjs` does it and writes
     `prebuilt/<target>-<arch>/adam-realtime.node`. No cross builds: each
     system builds its own.
   - `packaging/build.cjs` takes that file into
     `resources/app/native/adam-realtime/`, records it in `build-info.json`
     (`callModule`), and no longer walks `native/` or `docs/` (before this it
     would have shipped the crate's 8 GB `target/`). No module: the package
     goes without, unless `ADAM_REQUIRE_CALL_MODULE=1`.
   - `.github/workflows/build.yml`: a new `addon` job per target, its output
     kept in the Actions cache until the crate's sources change, handed to
     the `build` job as an artifact. Linux on `ubuntu-22.04` (the local build
     needs glibc 2.39; 22.04 gives 2.35) and required; Windows and macOS are
     `continue-on-error` until they have built once.
   - `available()` now loads the module rather than only finding the file, so
     a build for a newer C library than the system's is not offered.
   - Locally: release build 4 min 16 s after the debug one, **43 MB**, links
     only glibc; the Linux package built with it, and the packaged Electron
     loaded it (`ELECTRON_RUN_AS_NODE`). All tests pass (531).
   - Not known until CI runs: whether Windows (MSVC, `aws-lc-sys` with
     `AWS_LC_SYS_PREBUILT_NASM`) and macOS build at all, the cold build time on
     a runner, and whether the ad hoc signed Mac bundle loads the module.
5. **Addon becomes the default.** Last, after real calls have run on the
   addon. **Codex text is not dropped after all (decided 2026-12-06):** Codex
   stays a thinker where it is installed, and is never required.
   - **Done first, 2026-12-06: who thinks when nothing is chosen**
     (`host/models.cjs`, `thinking`). A route somebody chose is taken at its
     word. Codex with its default model — also what a book that never chose
     says — is checked at call start: Codex program there and signed in, it
     thinks; else Claude Code if signed in; else the endpoint if it has a key
     and some route names a model for it; else nobody. The stand-in is kept in
     memory for the route's readers and never saved to the book; the answer is
     kept 60 s. Being signed in with ChatGPT is not enough for Codex to think:
     thinking is the `codex` program, which the addon does not replace.
   - With nobody to think, a call on the addon starts with its voice alone
     (it no longer refuses); when the voice hands something over it is told
     to say that nothing can do work yet and where to choose a model.
   - Settings, Voice shows the stand-in and why ("Runs on Claude · its default
     model, chosen by Adam: …"), or that nothing can think.
   - Tried in the app with `ADAM_THINK=auto` (the route left as a new book has
     it), on the addon, the recorded spoken request: with Codex installed, the
     Codex program thought with its default model and the voice said the page
     was written; **with `codex` taken off PATH, Claude stood in and the whole
     call ran with no Codex program on the machine's PATH** — goal 1, seen.
   - Not tried: the endpoint standing in; nobody (tests only); the Settings
     line by eye.
   - **2026-12-08: the addon carries the call wherever the build has it**
     (`wantsEmbedded` in `voice/codex-backend.cjs`). It is not a setting:
     who carries the voice connection and who thinks are two things. Where the
     build has no addon the Codex program carries it, and the activity log and
     Settings, Voice say so. The Models route thinks for every call on either,
     a Codex model included, as a run like any other; the Codex program's own
     thread answers only where no route can think at all. Settings, Voice no
     longer offers a Codex helper; the session is "Your ChatGPT sign-in".
   - The voice of the addon's call is told it is Adam's voice
     (`VOICE` in `voice/codex-backend.cjs`), in the service's own words
     "backend" and "delegate": told of a "helper" it "hands over" to, it
     delegated nothing.
   - What thinks for a call is no longer one helper conversation. The sessions
     of a call are of one kind, each started by a turn of the user, a handoff
     or a session ending, and given the call's record and what is new
     (`turnContext`). On Codex each is an ephemeral fork of one primed base
     thread, on Claude a fork of the newest ended session, both served from the
     provider's cache (`host/models.cjs` `forkOfBase`, `completeClaude`). The
     comments there say how and what was measured.
   - Still to do, and now more pressing since the addon is the default where
     it is built: sideband reconnect, a real sign-in through the addon, Windows
     and macOS builds in CI.

## Relevant source (in harness2 `extracted/codex-source/codex-rs/`)

- `login/src/auth/manager.rs` — `CLIENT_ID = app_EMoamEEZ73f0CkXaXp7hrann`, PKCE,
  token/refresh.
- `login/src/server.rs` — authorize URL, loopback callback.
- `codex-api/src/endpoint/realtime_call.rs` — POST to create the call.
- `codex-api/src/endpoint/realtime_websocket/methods_frameless_bidi.rs` — v3
  session_json.
- `codex-api/.../protocol.rs` — outbound msgs: `session.context.append`,
  `delegation.context.append`, `session.update`, `session.close`. On v3 over WebRTC
  `session.update` is never sent: the session is configured by the request that opens
  the call, and the sideband skips the update for an existing call
  (`methods.rs` `connect_webrtc_sideband_once`). Only the websocket-only transport
  sends it, once, as its opening. The v3 session has no `tools`; v2 lists the
  delegation there as an ordinary function tool (`methods_v2.rs`).
- `core/src/realtime_conversation.rs` — headers, `build_realtime_session_config`,
  `DEFAULT_FRAMELESS_REALTIME_MODEL = gpt-live-1-codex`.

## GitHub CI (cross-platform prebuilds)

(Superseded: see step 4, “Three targets, not six” and “No `@napi-rs/cli`”.)

Standard `@napi-rs/cli` Actions template — matrix produces per-platform `.node`
prebuilds, uploaded as release artifacts (or optionalDependencies packages):

| OS | targets | runner |
|---|---|---|
| macOS | darwin-x64, darwin-arm64 | macos-latest (arm) + cross for x64 |
| Windows | win32-x64, win32-arm64 | windows-latest |
| Linux | linux-x64-gnu, linux-arm64-gnu (+ -musl if needed) | ubuntu-latest + cargo-zigbuild/cross |

- **Electron ABI is a non-issue:** napi-rs uses N-API (ABI-stable across Node and
  Electron). Build the `.node` once per platform; it loads in Electron without
  per-version rebuilds. Bundle the right-platform `.node` into each Electron pkg.
- The real CI variable is the TLS backend (answer 1): vendored OpenSSL on
  Linux, a C toolchain for `aws-lc-sys` everywhere, static `curl` on Windows,
  probably libdbus on Linux.

## What stays unchanged in Adam

- Helper / handoff / wake (`call.told`) architecture — it's Adam's, wired to the
  `delegation.created` text, not to any Codex tool. Untouched.
- `codex-backend.cjs` above the transport layer; `call-session.cjs`; the voice
  session model.

## Costs / tradeoffs (state plainly to future self)

- Rust toolchain + napi-rs enters Adam's build.
- (Superseded: see “Architecture” and step 2, “No fork”: git dependencies at a pinned commit.)
  We own a fork pinned to a commit. OpenAI rotates the realtime contract
  (v1→v2→v3 seen). On a bump: rebase the fork, re-port whatever changed in
  `core/src/realtime_conversation.rs` (a diff to read by hand, not a rebase),
  rebuild. Spawning stock `codex`
  avoids this because OpenAI carries it. Embedding trades that maintenance for
  direct control of the socket — which is also the on-ramp to the later
  "point the v3 path at any model/endpoint" sovereignty goal.

## Not in scope / explicitly rejected

- Token replay from a non-Codex program (classifier-stopped; detaches credential
  from client — don't).
- Registering our own `client_id` (OpenAI OAuth rejects it: `400
  invalid_authorize_client`).
- Reimplementing the realtime client from scratch in Node while presenting
  Codex's id (grey identity axis; the vendored-Rust route avoids it entirely).
