# How Adam’s voice helpers share context

Investigation of 8 December 2026, using Codex CLI 0.174.0 with GPT-6.2 Astra and Claude Code 2.1.335 with Sonnet 5.5.

**Choose the parent according to what the next helper should know.** A follow-up such as “shorten the passage you just read” benefits from the previous helper’s tool results. Two independent assignments can start from the same call record and keep their intermediate work private. Adam can support either pattern while using the book’s SQLite database for recall on later calls.

## Starting point of the experiments

The embedded Rust adapter delivers the voice model’s handoff to Adam. Adam selects the helper on the **Helper model** route. The provider adapter controls branching. “Remember across calls” controls the book’s voice memory. A temporary provider session serves a separate purpose during a call. [Rust handoff](../native/adam-realtime/src/client.rs) · [Call routing and record](../agents/voice/codex-backend.cjs) · [Book memory](../agents/memory/voice-memory.cjs)

For an unprotected book, Codex prepares one saved base thread and appends the shared call record with `thread/inject_items`. The first helper works while the base is primed. Once the base is ready, each handoff forks it with `ephemeral: true`. Siblings see the shared record as of their fork. A tool result seen by one sibling reaches another when Adam puts that information into the shared record.

Claude prepares one temporary parent session holding the shared call record. A turn that starts before the parent is ready runs in a session of its own and is given the whole record. Each later independent turn forks the parent and is given the entries newer than it. Siblings do not inherit each other’s private tool history. Only an explicit follow-up forks the session of the task it continues (see Implemented behavior). Protected books take the path that supplies the call record with each request. [Provider implementation](../agents/providers/models.cjs) · [Book-level policy](../app/workspace.cjs)

## What the live tests showed

The history tests used a random marker. A Codex helper recalled a marker introduced in its own thread. Its sibling answered `UNKNOWN`. On Claude, a parent read the marker from a file and replied only `OK`. After the file was removed, both its child and grandchild recovered the exact marker. Fresh sessions given the same shared notebook answered `UNKNOWN`. [Protocol probe](helper-branching-evidence/probe.py) · [Codex results](helper-branching-evidence/codex.jsonl) · [Claude results](helper-branching-evidence/claude.jsonl)

The cache test grew a synthetic call record between handoffs. The Codex comparison ran through Adam’s actual model adapter with synthetic MCP tools. The Claude comparison ran through the signed-in CLI. The numbers below are **uncached input tokens**. For Codex this is reported input minus cached input. For Claude it includes ordinary input and newly written cache tokens. Compare each provider against its own control.

| Provider and strategy | Second handoff | Third handoff |
|---|---:|---:|
| Codex, fork of primed base | 16,089 | 16,100 |
| Codex, fresh ephemeral thread | 15,233 | 17,949 |
| Claude, fork of completed helper | 78 | 40 |
| Claude, fresh session with growing record | 21,391 | 21,405 |

**Codex.** Across three handoffs, the fork strategy used 52,225 uncached input tokens including the base’s 4,811-token priming cost. Fresh threads used 48,407. Every run returned the correct updated shelf number. The earlier project probe recorded 150–320 uncached tokens for some primed forks. This workload did not reproduce that result. In a separate protocol test, a single live ephemeral thread reused 45,568 of 45,647 input tokens on its third sequential turn. [Adam adapter trace](helper-branching-evidence/adam.jsonl) · [Growing-record probe](helper-branching-evidence/growing.py)

**Claude.** A completed parent gave strong reuse as the call record changed. On an exact repeat, a fresh session also reused 24,858 of 24,860 input tokens. A stored parent is therefore one way to get reuse, and it additionally determines which history the helper inherits. [Claude usage and replies](helper-branching-evidence/claude.jsonl)

**Storage.** A separate Claude test kept one parent and created two sibling helpers using `--resume <parent> --fork-session --no-session-persistence`. Each child read 23,389 tokens from cache. They processed 399 and 414 uncached tokens respectively. The second returned the correct shared shelf number and `UNKNOWN` for the first child’s private marker. Only the parent had a transcript file at the paths checked. The Codex disk test found one rollout for the saved parent and zero for the ephemeral root and fork. Deleting the parent removed its rollout. These observations cover session transcripts and rollouts. [Claude sibling test](helper-branching-evidence/leaf.py) · [Codex disk test](helper-branching-evidence/disk.py)

## How to use the results

| What a handoff needs | Design supported by the tests |
|---|---|
| Continue one line of work, including its private tool results | Keep a Codex ephemeral thread alive for sequential turns in the call. On Claude, fork the completed helper that did the work. |
| Run independent helpers in parallel | Give siblings the shared call record. Codex already forks a common base. Claude can use one saved parent and disposable children, with Adam supplying each child the relevant call entries since the parent. Publish findings that other helpers need into the shared record. |
| Keep zero saved provider sessions during the call | Give independent helpers fresh ephemeral or non-persistent sessions and deliver context from Adam. Sequential Codex work can reuse the same live ephemeral thread. |
| Remember work on a later call | Read the book’s notes and recorded conversation according to its memory setting. Earlier provider branches may already have been deleted. |

**Measure the cost of the whole call before selecting a default.** Adam’s current metric classifies completions using the resume flag. In this experiment actual forks appeared as `control`, and the separate priming request appeared only in the RPC trace. Record fresh starts, primes, forks and continuations separately. Compare total uncached input, cache writes, and time to the first useful answer across a whole call. For parallel helpers, also check whether each helper received the facts it needed and whether it inherited unrelated work. [Metric implementation](../agents/providers/models.cjs) · [RPC trace and Adam metrics](helper-branching-evidence/adam.jsonl)

These were short signed-in runs with synthetic assignments, executed in sequence within each strategy. They establish the history and storage behavior exercised here. Cache counts can vary with prefix shape, prior requests and service routing. Voice latency, long-call behavior and concurrent production load still need measurement.

## Implemented behavior

Adam now resolves a displayed turn ID or dispatch ID through the same continuation lookup. An explicit Claude follow-up forks the selected task’s compatible saved session. When the task had a disposable session, the provider has lost it, or the book is protected, Adam supplies bounded evidence from that task’s recorded assignment, log and output. A provider can only recover private details that the run recorded. A new assignment receives no such excerpt. The existing call subscription still supplies shared updates.

On Claude, independent turns of an unprotected call fork one temporary parent containing shared context. A turn does not wait for the setup request: while the parent is not ready it runs as a fresh session given the whole call record, and later turns fork the parent. The children run with session persistence disabled. If setup or resume fails because the parent is unavailable, the helper receives the call record directly. In a signed-in adapter check, the second sibling answered the shared shelf number 317 and returned UNKNOWN for the first sibling’s private marker. The prime and first fork reported zero cached input tokens and the second fork reported 7,011. In a separate signed-in check, Adam completed A and B, explicitly forked A, and recovered A’s private code in a distinct child. Cleanup removed all three test sessions.

Codex retains its temporary parent in Adam’s Codex profile. Call turns fork it ephemerally when available. The book’s cross-call briefing and recall use its SQLite records. The protected-book path sends the shared context with each request.

The book’s `cache.metrics` response now includes `calls`, grouping retained helper measurements by call ID. Prime, fresh, fork and continuation usage are counted separately. Unreported token totals are null. The first-answer time starts at the first nonempty handoff and ends when the voice transport accepts a helper message intended for the user. It excludes silent notes, automatic status updates and passes. It measures delivery to the voice model, ahead of speech synthesis and playback. Counts cover the selected metrics window and bounded retention period.

## Optional voice orchestrator

Under **Settings → Coordination**, choose **Orchestrator** under **Workflow**. The default workflow, **Mitosis**, lets helpers handle requests directly and delegate parallel work. The orchestrator uses the **Helper model** route. It reads finalized transcript entries, handoffs and worker results in order, and delegates workspace actions through the helper tools. Start a worker with `sessions.dispatch({ instruction })`. The tool schema lists the available model names and their reasoning efforts. When Adam lists Haiku, for example, use `sessions.dispatch({ instruction, model: "haiku", effort: "low" })`. Omit both options to use the configured worker route or inherit the parent selection. A worker’s result is spoken to the user when it ends and the coordinator reads it with its next turn; with `speakResult: false` it is not spoken, and the coordinator takes a turn for it and reports.

Both workflows use one ordered helper inbox per call in the book. Mitosis assigns each batch to a free turn and records its sequence range, run ID and outcome. Up to four turns can work at once and finish in any order. Orchestrator advances its cursor after the coordinator records a decision. New speech queues during that decision. A retry reads the same batch, and repeating a dispatch with its stable task key returns the existing worker. Each new call has a separate inbox. With cross-call memory disabled the operational inbox is cleared when the call closes.

For parallel work within a task, `sessions.fork({ from, instruction })` captures the parent worker’s recorded context and log position. The parent continues running. The child receives a bounded excerpt and can page through earlier recorded evidence up to the fork position with `sessions.read`. Provider-private context absent from Adam’s records is unavailable to that fork. Finished workers leave the active list and remain accessible through `sessions.list({ includeFinished: true })`.

Starting or forking a worker automatically subscribes the creating role before the worker runs. An explicit `subscribe: false` mutes progress for that assignment. Its final result still follows the usual delivery path. There is no tool to subscribe to a session afterwards or to read the inbox: a turn is given the whole queue, and whoever starts a session is told of what it does. An update carries the run ID, event type and AHP sequence. Voice subscriptions deliver context notes. Helper subscriptions enter the same inbox as speech, handoffs and worker results: for the orchestrator every update, read with its next turn; in Mitosis only a worker waiting for the user or ending, which starts a session, while its other steps are read with `sessions.read`. Subscriptions end with the session or call.

## Reproducing the probes

Copy the [evidence directory](helper-branching-evidence) to a scratch folder and run the commands below from the copy. The scripts append results to the adjacent JSONL files. Use the same CLI versions and signed-in accounts for a comparable run. Set `ADAM_CHECKOUT` to the absolute path of the main Adam checkout for the Node probe.

```sh
python3 probe.py codex
python3 probe.py claude
python3 growing.py
python3 leaf.py
python3 disk.py
node adam.cjs
```
