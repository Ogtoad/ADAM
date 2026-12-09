# The embedded browser
A browser panel shows a web page inside Adam; agents can read the page and its traffic, sign in with a saved login, and record a workflow the user carries out.

## Open

`panel.open { url }` opens a browser panel and returns its `panelId`. The user opens one with right-click, *Browser…*. The user may type an address without `http://` there and in the panel's address bar (`example.com` opens over https, `localhost:3000` over http); a tool's `url` is a full http or https address. Each browser has a session; `browser.sessions {}` lists the open ones with their address and title, whether traffic is being recorded, how many requests and console messages were captured, and where the session's HTTP Archive is.

Browser sessions are isolated from the app and from each other, and are kept in memory: closing one clears its cookies and storage.

## Read

The reading tools below are held by the voice assistant and by dispatched helpers alike. Opening, navigating, signing in and recording are not a helper's: `access.report` says what you hold.

- `browser.page { sessionId }`: address, title, headings and visible text.
- `browser.console { sessionId, after?, limit?, level? }`: logs, warnings, errors and uncaught exceptions. `after` takes the index of the last message you saw.
- `browser.network { sessionId, filter?, type?, limit? }`: the requests recorded (method, address, status, type, size, time). `filter` matches part of the address; `type` is a resource type such as `Fetch`, `XHR` or `Document`.
- `browser.request { sessionId, requestId }`: one request in full, with headers and JSON or text bodies.
- `browser.har { sessionId }`: write the session's traffic to its HTTP Archive now and return where it is.

Credentials, cookies and tokens are redacted in everything these return.

The user can also open Chromium's own developer tools on a browser panel.

## Sign in

`browser.signIn { sessionId, credential, submit? }` signs in on the page the session is showing, with a saved login or token named by `credential`. Adam fills the form; you never see the value. It works only where the user allowed that credential for the page's site. `submit: true` also submits the form. For a sign-in in two steps, call it again on the next page.

If the user signs in by hand and saving of sign-ins is on, the login is saved to the wallet for that site (`secrets`).

## Record a workflow

To learn how a site's own interface talks to its server, have the user do the task once while Adam records.

1. `browser.record { name, url? | sessionId? }` starts a recording in a window overlay under a name such as "Export invoices". With `url` Adam opens a temporary browser. With `sessionId` the overlay uses the open session, including its current page and sign-in state.
2. Tell the user to carry out the workflow and choose **Stop** in the overlay.
3. `browser.stopRecording { recording, keep? }` can also finish the archive and report its request and API counts. The overlay closes and a placed browser returns to its frame. To place a temporary browser on the page after recording, select **Keep browser on the page** or use `keep: true`.

Then inspect it:

- `browser.recordings {}`: the recordings, with status (`waiting`, `recording`, `stopped`), sites, and counts of requests, API calls and sign-ins.
- `browser.recording { recording, filter?, apiOnly?, limit?, index? }`: its entries in order, or with `index` one request in full. `apiOnly` keeps the XHR, fetch and JSON calls. Sign-in and token calls are marked and all their values redacted.

From there, `api.workflows { recording }` turns it into an API contract and utilities (`apis`).

Choose **Record a workflow…** from the book menu to start at an address, or **Record** in an open browser to use its current session.

## What an agent does not do

There are no tools for clicking or typing in a page: the user carries out the workflow, and repeatable work is then done through an approved API contract rather than by replaying clicks. Check `access.report` for the browser tools you hold.
