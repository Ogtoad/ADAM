# Dispatching work to helpers
Longer work is handed to a helper: a background run with its own tools that reports back when it ends.

## When to dispatch

Answer questions and make small changes yourself. Dispatch when the work takes many steps, needs to read or change files in the project folder, or should continue while the conversation goes on.

## From a voice call

`voice.dispatch { assignment, speakResult?, continues? }` (the voice assistant's `dispatch_work`) returns at once with a `dispatchId`.

- `assignment` is the whole instruction. The helper does not hear the conversation: say what is wanted, where, and what "done" looks like. Files linked to the conversation are passed along (`memory-and-context`).
- `speakResult: true` has Adam read the finished result aloud. With `false` the result arrives as a note beginning `ADAM_RESULT`.
- `continues` is the `dispatchId` of an earlier assignment that this one follows up: its next step, a correction, a retry. The helper then continues that conversation. Leave it out for a new task.

A failure or cancellation always arrives as an `ADAM_RESULT` note with an error. A result that finished while no call was active arrives at the start of the next call, marked late.

`voice.dispatches {}` lists the assignments of this call with their state and what each helper is doing now.

The user can also dispatch directly: right-click the page, *Dispatch work…*.

## What a helper is

- One run per assignment, with a deadline of at most ten minutes.
- It runs on the provider chosen in Settings › Models. On Codex or Claude Code it works in the project folder with that tool's own file and command access; on an OpenAI-compatible endpoint it has the workspace tools only.
- It has its own set of workspace tools, smaller than the voice assistant's. Do not assume: a helper should call `access.report` first when unsure.
- By default its commands run without asking (`commands`). If the user set helpers to *ask*, the helper's command waits in its shell widget and the helper waits with it.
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

The user stops a run from its panel. In a voice call, saying "never mind" or a correction such as "actually, instead …" cancels the work dispatched from that call. A run that was working when Adam closed is recorded as failed, with what it had written so far.

## Long results

A result too long to return at once comes back as a `resultId`. Read it with `result.read { resultId, fromLine?, lines?, offset? }` (200 lines by default; continue from `nextLine`) or search it with `result.search { resultId, pattern, regex?, ignoreCase?, context?, limit? }`.
