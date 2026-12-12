# Triggers and schedules
Work can start by itself: when a connected source changes (a trigger) or at a time (a schedule).

## Triggers

A trigger watches one connected source and, when a change matches, starts an assistant turn with an instruction.

`trigger.list {}` returns the triggers (what each watches, its conditions, whether the user has it switched on), the sources a trigger may watch, and what fired recently. A trigger may watch only sources the user connected or enabled: a feed, a mailbox, the Git source once CI is connected, or the source of an enabled utility. `trigger.list` names them; any other source is refused.

`trigger.save { id, name, sourceId, instruction, on?, where?, entryKinds? }` proposes one:

- `on`: which changes fire it: `add`, `update`, `remove` (default `add`).
- `where`: conditions that must all hold, each `{ field, equals }` or `{ field, contains }`.
- `entryKinds`: only entries of these kinds.
- `instruction`: what the assistant should do with the event.

With CI connected:

```
trigger.save { "id": "failed-ci", "name": "CI failed", "sourceId": "workspace.git",
  "entryKinds": ["workflow"], "on": ["update"],
  "where": [{ "field": "status", "equals": "failed" }],
  "instruction": "Read the failed run and write a short summary on the page titled Build log." }
```

A trigger is **saved switched off**. The user switches it on in Settings › Web apps and connections, and can switch it off or remove it there. Say that it is waiting.

When a trigger fires while the workspace is idle, Adam starts a new assistant turn with the instruction and the event. During a voice call or a running turn the event is delivered there instead, as a note beginning `ADAM_TRIGGER`. A turn that a trigger started should call `trigger.inbox {}` before it finishes: it returns further events delivered to this turn since it last looked.

Replaying a journal occurrence fires each enabled trigger once. If CI recovers and fails again with the same status, the later failure can fire it again. When a book reopens, Adam resumes pending deliveries and checks for an existing run before starting work. A voice handoff whose acknowledgement was interrupted appears as **unconfirmed** in Settings. Adam leaves it for inspection and suppresses automatic redelivery.

## Schedules

`schedule.add { id, cron | everyMs | dueAt, prompt? }` adds a schedule with exactly one rule:

- `cron`: five fields in UTC: minute, hour, day of month, month, day of week. `*`, lists (`1,15`), ranges (`1-5`) and steps (`*/15`) work.
- `everyMs`: an interval in milliseconds.
- `dueAt`: one time, as an ISO date in UTC.

With `prompt`, each occurrence dispatches a helper with that assignment (`dispatch`). Without it, the occurrence is only recorded, and a trigger or a widget can react to it.

```
schedule.add { "id": "morning-summary", "cron": "0 7 * * 1-5",
               "prompt": "Summarise yesterday's changes in the project folder on a new page." }
```

`schedule.list {}` returns the schedules. Schedules are kept in the book and run only while that book is open in a running Adam. Times are UTC: convert from the user's local time and say which time you set.

Each occurrence is recorded as due, started and finished with an outcome (`succeeded`, `failed`, `cancelled`, `timed-out`, `missed`). An occurrence that could not start within a minute of its time is `missed`; one that was due while Adam was closed is not run later.

A utility can carry its own schedule (`apis`).

Whether you hold `schedule.add` depends on who you are: check `access.report`.
