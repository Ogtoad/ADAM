# Models
Which model does what, and what the user needs for each to work.

## What a voice call is made of

A call has parts, and Settings › Voice is laid out by them:

| Part | What it is |
|---|---|
| **Session** | Who opens the call's audio connection and writes its configuration. |
| **Hearing** | The microphone (open, or only while the talk key is held) and when a turn ends. |
| **Thinking** | The model that decides and acts for the call. |
| **Speaking** | The voice, and the model that hears and speaks. |
| **Memory** | What a call starts from. |

Who opens the session is the user's choice, and it decides what else can be chosen:

- **Codex (the ChatGPT account).** The default. Codex opens the call on the user's ChatGPT sign-in through the `codex` command-line tool: no key, no charge per use. Codex writes the session, so it decides when a turn ends. The thinking is the route *Thinking in a call*: a Codex model there is paired with the call by Codex; a model of any other provider answers each request the voice hands over, as a run with the helpers' tools, and the voice speaks what it answers. The call is a session of Adam's AHP host (role `call`, listed with the helpers' sessions; a client allowed to see sessions can follow it): its chat has a turn for everything said to the voice, the voice's words, and each request handed over as a tool call, with the run that works for it told as a child. That model and the voice both follow it: each request comes with what was said on both sides since the model last heard of it; the voice is told, as context it keeps to itself, which steps the model took, so it can answer what was done without asking again; and while it works the model can tell the voice something with the tool `call.tell`, either to keep or to say to you now. With *The helper follows the call and speaks up* (Settings, Voice, Thinking) it also reads everything you say that is not handed over, while the voice answers it: it may look things up, changes nothing, and what it has to add the voice tells you unless it has said it already; that is one run of the route each time. Needs `codex` on `PATH`.
- **Adam, with an API key.** Adam opens the call itself against the endpoint of Settings › Models and writes the session: how a turn ends (a pause, a finished sentence, or only the talk key), the voice, and the tools. The speaking model can use the workspace tools itself, or hand each request to the route *Thinking in a call* on any provider. Charged per use by the endpoint.
- **Adam, with separate hearing and speaking.** No realtime service. What the user says is transcribed (a turn ends when Adam hears a pause, or only when the talk key comes up), the route *Thinking in a call* thinks (any provider), and the answer is read aloud. Hearing and speaking use the endpoint under Models or a speech server the user names, a local one included. Slower to answer than a realtime session.

All three need a network connection (or the local services), a microphone and speakers.

## The routes

Settings › Models has one route per job, each a provider and a model picked from that provider's list:

- **Thinking in a call**: the model that decides and acts for a voice call (see above for when it applies).
- **Dispatched helpers**: each helper run that does an assignment in the background.
- **Triggers and waking**: the turns a trigger or a waking signal starts, with nobody talking.

The providers:

- **Codex**: the signed-in ChatGPT account through the `codex` tool. The default.
- **Claude**: the signed-in Claude Code command-line tool (`claude`).
- **OpenAI-compatible endpoint**: a base address and an API key, for OpenAI, Anthropic's compatible endpoint, or a server of the user's own.

On Codex and Claude a run works in the project folder with that tool's own file and command access, under that tool's own rules, and that tool runs the steps between tool calls. On an endpoint a run has the workspace tools only, and Adam runs every step itself.

Each Codex or Claude route can instead be set to **Adam runs the steps**. The provider then only writes text: Adam shows it the assignment and what was done so far, runs the one tool call it asks for, and asks again. Every step is Adam's own and in the run's log, the run has the workspace tools only (no file or command tools of the provider's), nothing of the conversation is kept with the provider, and each step is a separate request, so a run takes longer.

## Signed in

Adam does not hold the ChatGPT or Claude sign-in: the two command-line tools do. Settings › Models shows for each provider whether it is ready (the tool was found, the account is signed in, a key is set) and can test it with one small request.

- For the voice, click the voice card: it offers *Sign in* when needed. Adam keeps this sign-in in a profile of its own, so signing out of `codex` elsewhere does not affect it. In a session Adam opens there is no sign-in: the card needs the endpoint's key (or the speech server) to be set.
- For Claude, the user signs in by running `claude` in a terminal.
- An API key for an endpoint is kept in the Secrets Wallet.

If a tool is missing, the message names it: "The Codex CLI was not found…". Install it, or start Adam from a terminal where the command works.

## What is the user's

Choosing providers and models, signing in and setting a key are the user's alone, in Settings › Models. An agent can say which provider a run used: `agent.diagnose { runId }` reports it.

## What leaves the machine

What the user says, what the assistant reads to answer, and what a helper reads to do its work are sent to the chosen provider. The providers' tools also keep their own session files and logs outside the book. A protected book keeps no provider sessions (`books`).
