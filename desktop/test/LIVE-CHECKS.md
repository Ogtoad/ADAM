# Live checks: signals, the eye, pointing, sessions

Run the field checks in the installed app on the target operating system. For call diagnostics,
set the voice card's log to **Debug** (right-click the card, **Show**, **Debug**). Record the app
build, OS, voice session and thinking routes, input/output devices, and the log markers or errors
for each attempted check. Use a disposable book for tests that edit the canvas or launch a command.

## Automated coverage on a disposable profile

From the repository root, run `npm test`. The provider tests inspect the requests Adam assembles
for mocked Codex, Claude and OpenAI-compatible endpoints. They exercise the stable Codex prefix,
the selected tool schemas, startup memory and context placement, reconnect and fresh-thread
decisions, and preservation of saved prompts. The API-key realtime tests inspect Adam's initial
session payload and direct versus delegated tools. [Codex voice tests](../agents/voice/voice-backend.test.cjs) ·
[Realtime session tests](../agents/voice/voice-session.test.cjs) ·
[Model provider tests](../agents/providers/models.test.cjs) ·
[Startup tests](../agents/voice/voice-startup.test.cjs)

For a focused development check on Linux, open a desktop session and use a fresh state directory
for each group. Choose `voice-widget`, `voice-session`, `sessions`, `action-routing`, or
`structure-migration` as the group:

```sh
adam_check_dir=$(mktemp -d)
mkdir "$adam_check_dir/ws"
ADAM_STATE_DIR="$adam_check_dir" ADAM_VOICE_PROFILE="$adam_check_dir/voice" \
  ADAM_FAKE_MEDIA=1 ADAM_CHECK_ONLY=structure-migration npm start -- \
  --user-data-dir="$adam_check_dir/profile" --workspace="$adam_check_dir/ws" --verify-workspace
```

The connected migration fixture runs in the real renderer and host. It checks all shipped guide
topics, voice using a loopback speech and model fixture, canvas editing, widget interaction,
command approval, chapter navigation, and lock/reopen. The rehearsal is also available
interactively with `ADAM_REHEARSE=1`. For the installed build, use the
[release self-check](../RELEASE.md#proving-a-build).

## Checks that need the target device or signed-in provider

Use physical input and output to verify real-room speech detection, audible playback, interruption,
and behavior with loudspeaker echo. Exercise global talk on the target OS and compositor with
the requested device permissions. Use the intended signed-in Codex or Claude profile, authorized
API credentials or local speech server for provider calls. Use a running, authorized Harness host
for remote session follow. The disposable automated profiles and loopback fixtures verify
assembly and integration through controlled responses. The dated observations below record
earlier field runs and should be retested after provider or device changes.

## 1. Listening is not hearing speech (a call, 2 minutes)

1. Start a call. Stay silent. The eye is open and calm; the card has `data-voice-input="silent"`.
2. Tap the desk or cough once. The lids lift a little and sink back within half a second.
   No `Heard ·` line appears.
3. Say a sentence. Look at the log:
   - `Heard · speech-started` as you begin, `Heard · speech-stopped` when you stop, then
     `Heard · transcribed`: the service reports speech itself. The eye opens wide while you
     speak and blinks once when it has understood. **This is the designed path.**
   - Only `Heard · turn-started` / `Heard · turn-done`: note whether `turn-started` comes when you
     begin or after you finish. If after, the eye runs on the microphone level until then.
   - No `Heard ·` lines at all: the fallback. A cough held for a third of a second then counts as
     speech. It works, but step 2 will not hold.

Report which event sequence occurred, with the session route and input device. The eye consumes
voice input state in [voice-state.mjs](../agents/voice/voice-state.mjs).

## 2. The voice points at what it speaks of (a call, 2 minutes)

1. Have a few paragraphs and a widget on the page.
2. Ask: "What does the second paragraph say?" or "Explain that widget."
3. Look for: a thin frame around the block, drawn in; a tick on the card's rim towards it; the
   log line `Tool · show_target`. The frame stays while it speaks and goes a moment after.
4. Scroll while it speaks: the tick keeps pointing at the block.

If the voice speaks without pointing, record whether it called `show_target` and whether the
tool returned an error. The default instructions describe the operation in
[startup.cjs](../agents/voice/startup.cjs).

## 3. Something new on the page is marked, and the voice knows (a call, 3 minutes)

1. In a call, ask for something that makes a helper write to the page ("write a short summary of
   this folder on the page").
2. When it lands: the new blocks have a rule down their leading edge and a tint, for about four
   seconds; the eye turns to them. Your own typing is never marked.
3. In the log: `Note to voice · …` about a second and a half after the write. That is the
   `ADAM_PAGE` note. The voice should **not** start speaking because of it.
4. Ask "what did you just add?": it should point at the new blocks while it answers.
5. Turn to another page before the helper writes: the page strip marks the page that got
   something, until you turn to it.

## 4. A helper's work shows as the voice's work (a call, 3 minutes)

1. Dispatch something that runs a command needing approval ("run the tests").
2. Ask a helper afterwards to "search the signals for voice.state" (or inspect the card): `work`
   (`data-voice-work`) goes `thinking`, `tool`, then `waiting` when the command waits for you.
3. The eye turns to the shell widget that waits. The voice tells you what is waiting.
4. Approve it: `work` returns to `tool`/`thinking`, then `idle` when the helper ends.

## 5. Without a call or a helper: the rehearsal (1 minute)

Start Adam with `ADAM_REHEARSE=1`, open Settings, Web apps and connections, and press **Rehearse a session**
(under Agent hosts). A made-up session goes through the real journal, a step every 2.5 s:
started, a tool call, waiting for approval, approved, finished, ended.

- Open Activity first: the eye turns to it at each step, and firmly at "waiting".
- In a call: `data-voice-work` follows (`thinking`, `tool`, `waiting`, `thinking`, `idle`), and
  `Note to voice · …` appears for the waiting, the approval and the end (`ADAM_SESSION`).
- Asking the assistant to "search the signals for session." shows the six signals.

**Waking the assistant.** With no call in progress, press **Rehearse, waking the assistant**. The
waiting and the end are flagged (`wake: true`), and the orchestrator's listener starts a real
assistant turn about three seconds after the waiting (this one costs a model turn):

- A short note about the waiting session appears on the page; the end reaches the same turn, or
  starts a second one if the first had finished.
- Reopen Settings, Web apps and connections: "Last waking: started…" then "finished…" under Agent hosts.
- The plain rehearsal starts no turn. In a call neither does: the voice is told instead.

## 6. Another host's sessions (Harness2, 5 minutes)

1. Settings, Web apps and connections, Agent hosts, **Follow a host**: name `harness`, and the repository's folder.
2. It should say **Following** (or "Not reachable, trying again" until Harness2's host runs for
   that repository; it is retried, at most a minute apart. Reopen Settings to see it change).
3. Start a turn in a Harness2 session. In Adam: a row `harness: <title>` under Activity, running;
   asking the assistant to "search the signals for session." shows `session.started` with
   `host: "harness"`, its tool calls, and `session.ended`.
4. In a call, a tool that waits for approval there is told to you by the voice.
5. **Wake the assistant** on the host's card: from then on a session there that waits for you, or
   ends, starts an assistant turn when no call is in progress (a note on the page). **Stop waking**
   ends that; the host is still followed.
6. **Remove** takes the rows away.

Not proven before this check: real `chat/*` actions from Harness2 reaching Adam's journal.

## 7. Hold to talk and the wheel (2 minutes)

Settings, Voice, **Microphone** (steps 1 to 3; they apply at once, no Save) and Settings, Input,
**Behaviour** (step 4).

1. Choose **Only while the talk key is held** and start a call. The card says
   `Muted · hold F9 to talk` and the caption reads Muted.
2. Hold F9 and speak: the caption reads Listening and the eye hears you; let go and it is Muted
   again. Speaking without the key reaches nobody.
3. Switch back to **Open through the call** during the call: the microphone opens at once. Mute it
   from the card's menu, then hold F9: it opens only while held.
4. Untick **The wheel turns the page**: the wheel over the page no longer turns it; the page
   numbers still do.

If F9 does nothing: the key is taken while a browser panel or another program has the keyboard;
click the page first. The key can be changed under Settings, Input, in the Shortcuts list (Talk to
the voice assistant).

## 8. The talk key outside Adam (2 minutes)

Settings, Voice, Microphone, **Where the talk key works**. In a call, with the microphone muted
(hold mode, or muted from the card):

1. **Everywhere, each press turns it on or off**: click into another program and press F9. The
   card's caption goes Listening; press again, Muted.
2. **Everywhere, while held**: in another program hold F9 and speak; let go, and it is Muted
   about a third of a second later.
   - If it goes Muted after about a second while you still hold the key, this desktop does not
     repeat a held global key (Wayland's portal does not): use the other way.
3. The note under the choice names a key the system refused. On Wayland the desktop may ask you
   to allow the shortcut the first time.
4. Back to **Only in Adam's window**: F9 reaches other programs again.

## 9. Settings that pick instead of type (2 minutes)

1. Settings, Voice, **Assistant**: Model is a list of the Codex account's models (Codex default
   first), and Reasoning effort offers only what the chosen model takes. Pick one, Save, start a
   call and ask something that needs the helper: it answers.
2. Settings, Canvas, **Layout**: Page width, Page margin, Column gap and Column padding move
   the page as you drag. Hold Ctrl and turn the wheel over the page area: the Page width slider
   follows.
3. With Settings open on Workspace, ask the assistant (typed, or in a call) to switch to the dark
   theme: the Theme list shows dark without reopening Settings.
4. Settings, Coordination: the Default dispatch model is a list for the chosen provider. Switch the
   provider to Claude and back to Codex: the list follows. With the OpenAI-compatible endpoint
   and no key, the model is typed and a line says why; after a key and a passing Test it becomes
   a list.

## 10. A call Adam opens itself (5 minutes, needs an OpenAI API key)

Settings, Accounts: OpenAI-compatible endpoint, base URL `https://api.openai.com/v1`, the key, Test.
Settings, Voice, Session: **Adam, with an API key**; Save. This is charged per use.

1. Start a call from the card. The log says `Session opened by Adam · gpt-realtime-2.1 · with N
   tools`, then `Voice ready`. Say hello: it answers.
2. Ask it to write a line on the page: the log shows `Tool · write_canvas` and the line appears.
   No "Helper is working" line: nothing sits between the speaking model and the tool.
3. Under Coordination, choose **Helper model** for API-key realtime calls, select Claude for
   that model, save, start a new call and ask for the same. The log shows `Assistant is working`,
   a run appears under Activity, and the voice speaks its answer.
4. Hearing, **A turn ends**: **Only when the microphone closes**, with **Only while the talk key
   is held**. Hold F9, speak, let go: it answers only after you let go. Hold F9 while it speaks:
   it stops.

Not proven before this check: anything against the real endpoint. The adapter is tested against
a made-up one, and the event names are taken from the documentation.

## 11. Separate hearing and speaking (3 minutes, same key or a local speech server)

Settings, Voice, Session: **Adam, with separate hearing and speaking**; Save. Set the route
*Helper model* under Coordination to any provider.

1. Start a call and ask what is on the page, then stop talking. After a moment the answer is
   read aloud, and the run that thought is under Activity.
2. Speak while it reads: it stops. If it stops by itself (it hears its own voice), or a noisy
   room keeps starting turns, record which device and whether speakers were playing. The detector
   thresholds are in [media.mjs](../agents/voice/media.mjs).
3. Hearing, **A turn ends**: **Only when the microphone closes**, with **Only while the talk key
   is held**. Hold F9, speak, let go: the turn is what you said while it was held.
4. With a local speech server (one that serves `/v1/audio/transcriptions` and `/v1/audio/speech`),
   put its address under **Speech server** and type its model and voice names: the same, with
   nothing leaving the machine for hearing and speaking.

The in-app check `ADAM_CHECK_ONLY=voice-session` does steps 1 and 3 against made-up services
and a made-up microphone. With a recording as the microphone it also runs recorded speech through
the detector as it ships (no limits changed): `ADAM_FAKE_MEDIA=1 ADAM_AUDIO_FIXTURE=<file.wav>
ADAM_SPEECH_TURNS=<utterances in it>`, the file being 48 kHz mono with silence before, between
and after. Tried on 2026-12-05 with two recorded human utterances (a two-phrase one with a quarter
second inside it, then a single phrase): two turns, three runs in a row, none from the silence.
What that cannot show is a live room: the machine's own loudspeaker reaching its microphone
while the answer is read (step 2), and background noise.

## 11b. Adam runs the steps on Codex or Claude (2 minutes)

Settings, Coordination, *Default dispatch model*: under the model, choose **Adam runs the steps**; Save.
Dispatch something small ("put today's date on the page"). Under Activity the run's log shows
each tool call as Adam's own; the page changes. Tried for real on 2026-12-03 on both signed-in
tools with made-up tools (about 13 s for two calls each); not yet with the workspace's own tools.

## 12. Does Codex's session take a session.update? (answered: no)

Tried on 2026-12-03 with `ADAM_CHECK_ONLY=codex-session-update` (`test/codex-session-update.cjs`),
which makes one short real call per shape of update on the signed-in account. Every shape ended
the call within seconds: the documented one (answered `Unknown parameter: 'session.type'` before
the call closed), a flat `turn_detection`, `instructions` alone, a tool, and nested `audio`
without a type. So a session Codex opens cannot be configured from our side of its channel, and
trying costs the call. Turn detection, the tools of the speaking model and its instructions are
ours only in a session Adam opens (steps 10 and 11). Run it again after a Codex update if that
is worth knowing.

## 13. Any model thinks for a Codex call (3 minutes)

Settings, Coordination, *Helper model*: choose a Claude model (or the endpoint); Save. Settings,
Voice: the session stays **Codex (your ChatGPT account)**. Start a call and ask for something that needs the workspace ("write a page about
kestrels"). The voice says it is on it, the call log shows `Handed to the helper · claude …`
and `Helper reads the call`, then `Helper tells you · …`, and the voice says that in its own words. Under Activity the run
uses the selected helper model. Speaking while it works does not stop it.

How it works: Codex starts a turn of its own thread for every handoff; Adam interrupts that
turn as it starts (34 ms in the trial) and answers the request on the route instead. Tried for
real on 2026-12-05 with `ADAM_CHECK_ONLY=codex-route-thinking ADAM_THINK=claude:sonnet` and a
recorded spoken request as the microphone (`ADAM_FAKE_MEDIA=1 ADAM_AUDIO_FIXTURE=<wav>`): the
request was handed over, Claude wrote the page, and the voice said so. A request typed to the
call (not spoken) is not handed over: the voice only claims it was done. Not yet tried: the endpoint as the
route.

The helper follows the call as one conversation (since 2026-12-06). Everything said,
by you and by the voice, is given to it: idle, that is a turn of it (`Helper reads the call`);
working, it is handed to the run and taken in at its next step (`Helper told while it works ·
n`), so you can go on speaking without stopping it. On Claude the run is a stream
(`claude -p --input-format stream-json --output-format stream-json --replay-user-messages`);
on another route what was said waits and is its next turn. It speaks only through `call.report`,
which publishes a `call.told` signal flagged to wake, and the call's listener hands that to the
voice (`Helper tells you · …`). Its final message is a record (`Helper ended its turn · …`,
or `Helper had nothing to add`); it is said only when the voice had handed the request over
and the helper told nothing itself. What the voice hands over is an entry in the session the
helper reads, not a separate start.

To check: ask something the voice knows (the helper stays silent), then "write what you just
told me onto my page"; while it works, add "and make it bold". The log should show the second
remark as `Helper told while it works`, no `cut off`, and the voice saying what the helper
tells it. Tried for real on 2026-12-06 with Claude Sonnet and recorded speech, twice: the
capital question got `Helper had nothing to add`; the page request was handed over, the
voice's "Sure, I'll add that" reached the working run mid-step, Claude wrote a status line,
wrote the sentence and told the voice "Done. I added the sentence…" 5.8 s after the handoff,
and the voice said it; in the second call Claude told "Starting now, code word Heron" 4.3 s
after the handoff and the result 2 s later, and the voice said both in one answer. Seen in
the first of them, and changed since: the voice answered a background note about the
helper's reading aloud ("Okay, I'm quiet now"), which woke the helper again; the voice is no
longer told what the helper read when it had nothing to add, and more than one thing from the
voice without anything new from you does not wake the helper. Not tried for real: you
speaking again while the helper works (only the voice's reply landed mid-run; the mechanism is
the same, and a second message mid-run was tried with the Claude command by itself), a long
call, and a route that cannot be told while it works.

Tried further the same day, in longer calls with several recorded things said (`ADAM_RUN_MS`
keeps the experiment listening for a fixed time):

- Two handoffs in one call: both answered on the route, the second continuing the first.
- A handoff that leans on the conversation: asked the capital of Australia, the voice answered
  by itself; "write what you just told me onto my page" was then handed over and Claude wrote
  the Canberra sentence, which it could only know from the transcript.
- A later exchange in the same call is followed again, and the helper's own answer, read aloud
  by the voice, is not fed back to it.

The voice and the helper share the call's session ([call-session.cjs](../agents/voice/call-session.cjs)). Ask for
something with a few steps ("read my page, then add a sentence about where kestrels nest, and
let me know when you start"). The log shows `Helper tells you · …` while it works and the
voice says it; then `Helper ended its turn · …` and `Voice told what the helper did · n`. Afterwards
ask "what exactly did the helper do just now?": the voice answers from what it was told, with
no `Helper is working` line. Tried for real on 2026-12-05 with Claude Sonnet and recorded
speech: Claude told the voice "Starting now. Code word: heron." mid-run and the voice said
it; the steps reached the voice silently; a minute later the voice listed them itself (started,
read the page, added nothing because the page already had a nesting sentence). Also tried:
context given to the voice as "for your knowledge only, do not say anything now" was kept
silent and used 20 seconds later ("what is the door code?" answered "4417" with no handoff).
Seen: when the voice speaks the helper's answer it may repeat what the helper had it say
mid-run. Not tried: `call.report` on a session Adam opens itself or with separate hearing and
speaking (there it falls back to the call's own say and note).

The call is an AHP session ([agent sessions](../agents/helpers/agents.cjs), [call session](../agents/voice/call-session.cjs)): under
Activity a row *Voice call* is there while the call is up, and an AHP client allowed to see
sessions finds it in `listSessions` with role `call` and can subscribe to its chat. The helper
that follows the call now starts on what you say, while the voice answers. Tried for real on
2026-12-06 (`ADAM_CHECK_ONLY=codex-route-thinking` prints the session's stream at the end): in
one call a wrong claim was read in parallel and cut off by the next request, that request was
handed over and answered, and a later wrong claim was corrected by the voice 0.7 s after it
had finished its own answer (it was about 5 s when the helper waited for the voice). The
stream had each user turn, the handoff as a tool call inside it, three helper runs as
children, and closed as complete when the call ended. [The host tests](../agents/helpers/agents.test.cjs) have two clients
following one call over the socket at once. Not tried: a client outside Adam following a real
call, and a book closed or Adam quit during a call.

Seen along the way: the voice does not always answer a remark that asks for nothing; the
remark is then heard as part of the next thing said, and nothing is followed until the voice
has answered. A call started seconds after another can open with the voice repeating its last
answer (Codex resumes the session). Not tried: the endpoint as the route (needs a key). A note
that arrives while the voice is speaking was forced (`ADAM_CONTEXT`, `ADAM_CONTEXT_AT_MS`): ten
seconds into a one-minute story the voice was sent "the door code changed to 5521, tell the
user this now". It finished its sentence, said the door code, said "as I was saying" and went
on with the story, all in one answer. So a note is taken in at the next sentence, not held to
the end of the answer, and nothing is cut off.
