# Live checks: signals, the eye, pointing, sessions

What the automatic checks cannot see: a real call, a real helper, another host. Each check says
what to do, what to look for, and what it means if it is not so. They are independent; do them in
any order. Set the voice card's log to **Debug** first (right-click the card, Show, Debug), so the lines named here
are visible.

Automatic, for comparison: `npm test`, and in the app
`ADAM_CHECK_ONLY=voice-widget electron desktop --verify-workspace` (the card, the eye, arrivals,
pointing) and `ADAM_REHEARSE=1 ADAM_CHECK_ONLY=sessions electron desktop --verify-workspace`
(Settings' agent hosts and the rehearsal).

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

Tell Claude which of the three you saw; the first needs nothing, the other two change
`renderer/voice-state.mjs`.

## 2. The voice points at what it speaks of (a call, 2 minutes)

1. Have a few paragraphs and a widget on the page.
2. Ask: "What does the second paragraph say?" or "Explain that widget."
3. Look for: a thin frame around the block, drawn in; a tick on the card's rim towards it; the
   log line `Tool · show_target`. The frame stays while it speaks and goes a moment after.
4. Scroll while it speaks: the tick keeps pointing at the block.

If it speaks without pointing, the instruction in `voice/startup.cjs` (TOOL_GUIDE, show_target)
is not strong enough; say so.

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

Start Adam with `ADAM_REHEARSE=1`, open Settings, Connections, and press **Rehearse a session**
(under Agent hosts). A made-up session goes through the real journal, a step every 2.5 s:
started, a tool call, waiting for approval, approved, finished, ended.

- Open the Processes list first: the eye turns to it at each step, and firmly at "waiting".
- In a call: `data-voice-work` follows (`thinking`, `tool`, `waiting`, `thinking`, `idle`), and
  `Note to voice · …` appears for the waiting, the approval and the end (`ADAM_SESSION`).
- Asking the assistant to "search the signals for session." shows the six signals.

**Waking the assistant.** With no call in progress, press **Rehearse, waking the assistant**. The
waiting and the end are flagged (`wake: true`), and the orchestrator's listener starts a real
assistant turn about three seconds after the waiting (this one costs a model turn):

- A short note about the waiting session appears on the page; the end reaches the same turn, or
  starts a second one if the first had finished.
- Reopen Settings, Connections: "Last waking: started…" then "finished…" under Agent hosts.
- The plain rehearsal starts no turn. In a call neither does: the voice is told instead.

## 6. Another host's sessions (Harness2, 5 minutes)

1. Settings, Connections, Agent hosts, **Follow a host**: name `harness`, and the repository's folder.
2. It should say **Following** (or "Not reachable, trying again" until Harness2's host runs for
   that repository; it is retried, at most a minute apart. Reopen Settings to see it change).
3. Start a turn in a Harness2 session. In Adam: a row `harness: <title>` under Processes, running;
   asking the assistant to "search the signals for session." shows `session.started` with
   `host: "harness"`, its tool calls, and `session.ended`.
4. In a call, a tool that waits for approval there is told to you by the voice.
5. **Wake the assistant** on the host's card: from then on a session there that waits for you, or
   ends, starts an assistant turn when no call is in progress (a note on the page). **Stop waking**
   ends that; the host is still followed.
6. **Remove** takes the rows away.

Not proven before this check: real `chat/*` actions from Harness2 reaching Adam's journal.
