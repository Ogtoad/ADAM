# API contracts and utilities
A recorded workflow can become an API contract and reusable utilities that run with a saved credential, once the user approves them.

## The path

1. The user carries out a task in the embedded browser while it is recorded (`browser`).
2. `api.observed { recording | sessionId, host? }` summarises the API calls seen, grouped by method and path (ids become `{id}`): how often, statuses, query parameters, how the request authenticated, whether it is a sign-in or token call, and the shape of JSON bodies. Secrets are already redacted.
3. `api.workflows { recording | sessionId, host? }` proposes the workflows the traffic shows a person doing (list, search, open an item, create, update, delete), each with a ready utility: its inputs, its calls and whether it changes data.
4. `api.saveContract { … }` saves a draft contract. The user reviews and approves it.
5. `program.save { … }` saves utilities over the contract. The user enables them.
6. `program.run { id, params }` runs one.

`api.list {}` shows contracts and utilities with their status (draft, approved, enabled), schedules, last run and the source a utility publishes to.

## A contract

```
api.saveContract {
  "id": "tracker", "name": "Issue tracker", "baseUrl": "https://api.tracker.example",
  "auth": { "type": "bearer", "credential": "TRACKER_TOKEN" },
  "endpoints": [
    { "id": "listIssues", "method": "GET", "path": "/v1/issues", "query": ["state", "page"],
      "description": "List issues" },
    { "id": "getIssue", "method": "GET", "path": "/v1/issues/{id}" }
  ]
}
```

- `auth.type` is `none`, `bearer`, `header`, `basic`, `query` or `session`. `credential` is the **name** of a wallet credential; for `header` and `query`, `name` is the header or parameter.
- `session` signs in first with a saved login: `login { path, method, body, token?, form? }`, where the body may use `$username`, `$password` and `$field.<name>`, `token` is the path of the token in the answer (omit it to use cookies), and `as` is `bearer`, `header` or `cookie`.
- A login saved from the browser works only for a contract on its own site.
- Never put a secret value in a contract.

Saving a contract again replaces it and returns it to draft.

## A utility

```
program.save {
  "id": "open-issues", "name": "Open issues", "api": "tracker",
  "inputs": [ { "name": "label", "type": "string", "required": false } ],
  "steps": [ { "call": "listIssues", "params": { "state": "open", "label": "$input.label" }, "as": "list" } ],
  "result": "$steps.list.items",
  "publish": { "items": "items", "key": "id", "fields": ["title", "state", "updatedAt"] },
  "schedule": { "cron": "*/15 * * * *" }
}
```

- `steps` run in order. `params` fill path parameters, query parameters and the body, and may use `$input.<name>`, `$steps.<as>.<path>` for an earlier answer, or `{{input.name}}` inside a string. For a single call, `call` and `params` can be given instead of `steps`.
- `result` shapes what is returned.
- `publish` turns the result into a live source (`workspace.program-<id>`) whose changes can be shown in panels and widget tables, watched, and used by triggers.
- `schedule { cron }` runs it on a recurring schedule, five fields in UTC.

A utility that only reads is ready once its contract is approved and the user enables it. One that changes data (any call that is not GET) waits for the user to review and approve it. The answer to `program.save` lists its permissions: the API, the credential and whether it changes data.

`program.run { id, params }` runs it now and returns its result, redacted and truncated. A failure names the step and the request that failed.

## What is the user's

Approving a contract, approving and enabling a utility, and removing either are the user's, in Settings › Web apps and connections. Say what you saved and that it is waiting there.

Cover the workflows that are useful, not only the fetches, and give each utility a description that says what it does and what it changes.
