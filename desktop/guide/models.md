# Models
Which model does what, and what the user needs for each to work.

## What a voice call is made of

A call has parts, and Settings › Voice and Settings › Coordination are laid out by them:

| Part | What it is |
|---|---|
| **Session** | Who opens the call's audio connection and writes its configuration. |
| **Hearing** | The microphone (open, or only while the talk key is held) and when a turn ends. |
| **Thinking** | The model that decides and acts for the call: the route *Helper model*, under Coordination. |
| **Speaking** | The voice, and the model that hears and speaks. |
| **Memory** | What a call starts from. |

Who opens the session is the user's choice, and it decides what else can be chosen:

- **Your ChatGPT sign-in (Codex).** The default. The call is opened on the user's ChatGPT sign-in: no key, no charge per use. Adam's own call module carries the voice connection where the build has it, and then no `codex` is needed for the voice. Where the build has none, the `codex` command-line tool carries it and must be on `PATH` (`ADAM_CODEX_EMBEDDED=0` asks for the tool for one run). The service decides when a turn ends. The voice only talks and hands over. The thinking is the route *Helper model*, on any provider, a Codex model included: helpers with the helpers' tools. The call is a session of Adam's AHP host (role `call`, listed with the helpers' sessions; a client allowed to see sessions can follow it): its chat has a turn for everything said to the voice, the voice's words, and each request the voice hands over as a tool call, with the runs that work for it told as children. How the helpers follow the call is the workflow (see *How the helpers follow a call*).
- **Adam, with an API key.** Adam opens the call itself against the OpenAI-compatible endpoint of Settings › Accounts and writes the session: how a turn ends (a pause, a finished sentence, or only the talk key) and the voice. The speaking model has one tool, `handover`: it talks and hands each request to the helpers on the route *Helper model*, which work as on the ChatGPT sign-in. Charged per use by the endpoint.
- **Adam, on xAI's voice API.** Adam opens the call itself on xAI's realtime voice API, with the agent named in Settings › Voice and an xAI API key. The key is read from `XAI_API_KEY` in the environment Adam starts in, or from the Secrets Wallet. The speaking model has the one tool `handover`, and the helpers work as above. Charged per use by xAI.
- **Adam, with separate hearing and speaking.** No realtime service. What the user says is transcribed (a turn ends when Adam hears a pause, or only when the talk key comes up), the route *Helper model* thinks (any provider), and the answer is read aloud. Hearing and speaking use the endpoint under Accounts or a speech server the user names, a local one included. Slower to answer than a realtime session.

All four need a network connection (or the local services), a microphone and speakers.

## How the helpers follow a call

On the first three kinds of call the voice talks and hands over, and helpers on the route *Helper model* do the work. Settings › Coordination has two choices for how:

- **Workflow.** *Mitosis*, the default: each thing that happens on the call (something said by you or by the voice, a request the voice hands over, a note from Adam, a helper that was handed work ending or waiting for you) starts a helper session on the route, given the call's record. Up to four work at once; what happens meanwhile waits for a free one. A session does the work itself or hands a part on to another. *Orchestrator*: one coordinator reads the call's events in order, one turn at a time, and does none of the work: it hands each task to a worker and reports what the workers return.
- **Request filter.** Off by default. When it is on, a small, fast model of the helper model's provider says whether what was said asks for something, and only then does a helper start. Where that provider cannot answer, the call runs as with the filter off.

A helper speaks by reporting: what it wants said it hands to the voice with the tool `call.report`, a signal that wakes the voice, either to say to you now or to keep as context. In Mitosis, if a turn you are waiting on ends without a report, the helper's last message is said instead, so that you are not left without an answer; the voice is also told, as context it keeps to itself, which steps the helper took. In Orchestrator a worker's answer is said when it ends, and the coordinator's own last message is never said: it speaks only by reporting.

What happens in the workspace during a call (a trigger firing, a source changing, a command waiting for approval) goes to the helpers as a note, not to the voice (`triggers-and-schedules`, *Notes during a call*).

Neither the workflow nor the request filter applies to a call with separate hearing and speaking: it has one helper, which is given each thing you say and whose answer is read aloud.

## The routes

Settings › Coordination has one route per job, each a provider and a model picked from that provider's list:

- **Helper model**: the model that decides and acts for a voice call (see above).
- **Default dispatch model**: each helper run that does an assignment in the background.
- **Turns nobody started by talking**: the turns a trigger or a waking signal starts, with nobody talking.

The providers:

- **Codex**: the signed-in ChatGPT account through the `codex` tool. The default.
- **Claude**: the signed-in Claude Code command-line tool (`claude`).
- **OpenAI-compatible endpoint**: a base address and an API key, for OpenAI, Anthropic's compatible endpoint, or a server of the user's own.

On Codex and Claude a run works in the project folder with that tool's own file and command access, under that tool's own rules, and that tool runs the steps between tool calls. On an endpoint a run has the workspace tools only, and Adam runs every step itself.

Each Codex or Claude route can instead be set to **Adam runs the steps**. The provider then only writes text: Adam shows it the assignment and what was done so far, runs the one tool call it asks for, and asks again. Every step is Adam's own and in the run's log, the run has the workspace tools only (no file or command tools of the provider's), nothing of the conversation is kept with the provider, and each step is a separate request, so a run takes longer.

## Signed in

Adam does not hold the ChatGPT or Claude sign-in: the two command-line tools do. Settings › Accounts shows for each provider whether it is ready (the tool was found, the account is signed in, a key is set) and can test it with one small request.

- For the voice, click the voice card: it offers *Sign in* when needed. Adam keeps this sign-in in a profile of its own, so signing out of `codex` elsewhere does not affect it. In a session Adam opens there is no sign-in: the card needs the endpoint's key (or the speech server) to be set.
- For Claude, the user signs in by running `claude` in a terminal.
- An API key for an endpoint is kept in the Secrets Wallet.

If a tool is missing, the message names it: "The Codex CLI was not found…". Install it, or start Adam from a terminal where the command works.

## What is the user's

Choosing providers and models, signing in and setting a key are the user's alone: which model does what in Settings › Coordination, signing in and keys in Settings › Accounts. An agent can say which provider a run used: `agent.diagnose { runId }` reports it.

## What leaves the machine

What the user says, what the assistant reads to answer, and what a helper reads to do its work are sent to the chosen provider. The providers' tools also keep their own session files and logs outside the book. A protected book keeps no provider sessions (`books`).
