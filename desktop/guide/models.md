# Models
Which model does what, and what the user needs for each to work.

## Two kinds of model work

- **The voice call.** The voice the user hears, and the assistant behind it that holds the tools, run through the `codex` command-line tool with the user's ChatGPT sign-in. Voice needs that tool on `PATH`, a network connection, a microphone and speakers.
- **Dispatched helpers.** Each helper run is completed by the provider chosen in Settings › Models:
  - **Codex**: the signed-in ChatGPT account through the `codex` tool. The default.
  - **Claude**: the signed-in Claude Code command-line tool (`claude`).
  - **OpenAI-compatible endpoint**: a base address and an API key, for OpenAI, Anthropic's compatible endpoint, or a server of the user's own.

On Codex and Claude a helper works in the project folder with that tool's own file and command access, under that tool's own rules. On an endpoint a helper has the workspace tools only.

## Signed in

Adam does not hold the ChatGPT or Claude sign-in: the two command-line tools do. Settings › Models shows for each provider whether it is ready (the tool was found, the account is signed in, a key is set) and can test it with one small request.

- For the voice, click the voice card: it offers *Sign in* when needed. Adam keeps this sign-in in a profile of its own, so signing out of `codex` elsewhere does not affect it.
- For Claude, the user signs in by running `claude` in a terminal.
- An API key for an endpoint is kept in the Secrets Wallet.

If a tool is missing, the message names it: "The Codex CLI was not found…". Install it, or start Adam from a terminal where the command works.

## What is the user's

Choosing providers and models, signing in and setting a key are the user's alone, in Settings › Models. An agent can say which provider a run used: `agent.diagnose { runId }` reports it.

## What leaves the machine

What the user says, what the assistant reads to answer, and what a helper reads to do its work are sent to the chosen provider. The providers' tools also keep their own session files and logs outside the book. A protected book keeps no provider sessions (`books`).
