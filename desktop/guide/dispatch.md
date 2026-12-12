# Dispatching work to helpers
Longer work is handed to a helper: a background run with its own tools that reports back when it ends.

## When to dispatch

Answer questions and make small changes yourself. Dispatch when the work takes many steps, needs to read or change files in the project folder, or should continue while the conversation goes on.

## From a voice call

`voice.dispatch { assignment, speakResult?, continues? }` returns at once with a `dispatchId`. It is `dispatch_work` to a voice model that has workspace tools of its own, which is only a call the Codex program's own thread answers. On a call Adam opens with an API key or on xAI's voice API the voice has one tool, `handover`. The voice of the ChatGPT sign-in takes no tools: it hands over by the service's own delegation. A call with separate hearing and speaking has no voice model. On each of these the helper that works for the call starts further work with `sessions.dispatch`.

- `assignment` is the whole instruction. The helper does not hear the conversation: say what is wanted, where, and what "done" looks like. Files linked to the conversation are passed along (`memory-and-context`).
- `speakResult: true` has Adam read the finished result aloud. With `false` the result arrives as a note beginning `ADAM_RESULT`.
- `continues` is the `dispatchId` of an earlier assignment that this one follows up: its next step, a correction, a retry. The helper then continues that conversation. Leave it out for a new task.

A failure or cancellation always arrives as an `ADAM_RESULT` note with an error. A result that finished while no call was active arrives at the start of the next call, marked late.

`voice.dispatches {}` lists the assignments of this call with their state and what each helper is doing now.

Tell the assistant what you need. Open Activity to follow the run.

## What a helper is

- One run per assignment, with a deadline of at most ten minutes.
- It runs on the provider chosen in Settings › Coordination. On Codex or Claude Code it works in the project folder with that tool's own file and command access; on an OpenAI-compatible endpoint it has the workspace tools only.
- It has its own set of workspace tools; one started in a scope has the tools of that kind of work only. Do not assume: a helper should call `access.report` first when unsure.
- By default each of its commands waits in its shell widget until the user approves it, and the helper waits with it (`commands`). If the user set commands to *Allow*, they run without asking.
- Every tool call it makes is checked and written to its log.

## Follow a run

- `agent.sessions { runId?, origin?, running?, limit? }`: the sessions you can see as a tree, each with its state, what it is doing now (thinking, calling a tool, writing, waiting for approval), its tool calls and the end of its output. A voice dispatch's `origin` is its `dispatchId`.
- `agent.follow { runId, after?, waitSeconds?, limit? }`: what happened since the cursor of your previous call, with a new cursor. `waitSeconds` (at most 25) waits for something new. Call again until `done` is true.
- `agent.status { runId? }`: the run's record.
- `agent.show { runId }`: open the run's panel on the page, when the user asks to see it.

## When a run ends badly

- `agent.diagnose { runId }`: the stage it stopped at, the specific error, the provider it ran on, the tools it called and their outcome, the end of its output, what changed in the workspace while it ran, and whether a retry makes sense.
- `agent.logs { runId, stream?, after?, limit? }`: the full log. `stream` is `all`, `events` or `output`; page with `after` and `next`.

Read these before dispatching the same assignment again: the same assignment often fails the same way. A helper that called no workspace tools read and changed nothing; treat its answer as an answer from its own knowledge, not as work done.

## Stopping

The user stops a run from its panel. In a voice call nothing matches words such as "never mind" or "actually, instead …": the model that works for the call judges that the user took a request back and stops its work itself, a helper of the call with `sessions.stop { id? }`, a voice model that has `dispatch_work` with `cancel_dispatch` (`voice.cancel { dispatchId? }`); each stops everything the call has running when no id is given. When the workspace closes, whatever a call dispatched is cancelled. A run that was working when Adam closed is recorded as failed, with what it had written so far.

## Long results

A result too long to return at once comes back as a `resultId`. Read it with `result.read { resultId, fromLine?, lines?, offset? }` (200 lines by default; continue from `nextLine`) or search it with `result.search { resultId, pattern, regex?, ignoreCase?, context?, limit? }`.
