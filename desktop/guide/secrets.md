# The Secrets Wallet
Credentials are kept in the book's wallet; agents refer to them by name and never see a value.

## What it holds

Named credentials of five kinds:

- `variable`: an environment variable, its name (`GITHUB_TOKEN`) and value, given by that name to what it is allowed for;
- `oauth`: a sign-in to a service, its access and refresh tokens, renewed by Adam;
- `cookies`: one site's session cookies, taken from a browser panel or pasted;
- `account`: one site's username and password, with which Adam signs in there again;
- `secret`: anything else, a value and, if it is to be one, the variable it is given as.

The earlier kinds are still accepted: `api-key` and `token` are a `variable`, `login` is an `account`. Each has a list of what it **may be used for**, set by the user:

- `browser:https://host`: signing in on that site in the embedded browser;
- `api:<connection>`: authenticating an API contract;
- `program:<program>`: a particular utility;
- `shell`: commands.

A secret's value is encrypted at rest only where the operating system has a keyring (Windows and macOS always do; Linux does with GNOME Keyring or KWallet). Where there is none, the value is not encrypted, only obscured: the book file's permissions are then the only protection, and the Wallet tab in Settings shows a warning that says so and what to install. It is never returned by any tool, shown in the interface after saving, or written to a log.

## What an agent can do

`wallet.names {}` lists the credentials by name and kind, what each may be used for and, for a login saved from the browser, the site it belongs to. No values, no account names.

To use one, name it:

| Use | How |
|---|---|
| A command | `shell.run { command, credentials: ["NAME"] }`: the value is in `ADAM_SECRET_<NAME>` (and `ADAM_SECRET_<NAME>_USERNAME` for a login), and is masked in the output. `<NAME>` is the credential's name in capitals with other characters as `_`. |
| A sign-in page | `browser.signIn { sessionId, credential, submit? }`: Adam fills the form itself. |
| An API contract | `auth: { type, credential: "NAME" }` in `api.saveContract`. |

Adam supplies the value at the moment of use and only for a use the user allowed. A login saved from the browser works only on its own site; anywhere else the answer is a "Wrong site" error. A name that is unknown or not allowed for that use is refused by name.

Never ask the user to say or paste a secret into the conversation, and never write one onto a page, into a widget, a command line or an assignment. If a secret is needed and missing, tell the user the name to save it under and where.

## What is the user's

In Settings › Wallet the user adds, replaces and removes credentials, sets what each may be used for, and turns on or off whether sign-ins made in the embedded browser are saved automatically. When saving is on, a login the user types into a site in the embedded browser is saved for that site.

## Redaction

Anything on its way to an agent, a log or a widget is searched for the wallet's values and they are masked. Traffic recorded from the browser has credentials, cookies and tokens redacted before it can be read (`browser`).

The wallet is part of the book. A protected book's password covers it; so does a copy of the book file.
