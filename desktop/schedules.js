const { createHash } = require('node:crypto');
const minute = 60_000;
const host = { kind: 'host', id: 'scheduler' };
const kinds = ['schedule.due', 'schedule.started', 'schedule.finished'];
const bounds = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]];

function cronField(text, min, max) {
  const values = new Set();
  for (const part of text.split(',')) {
    const match = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(part);
    if (!match || (match[1] === '*' && match[2])) throw new Error('Invalid cron field');
    const low = match[1] === '*' ? min : Number(match[1]);
    const high = match[1] === '*' || (match[3] && !match[2]) ? max : Number(match[2] ?? match[1]);
    const step = Number(match[3] ?? 1);
    if (low < min || high > max || low > high || step < 1 || step > max - min + 1) {
      throw new Error('Cron field out of range');
    }
    for (let next = low; next <= high; next += step) values.add(next);
  }
  return { values, wildcard: text.startsWith('*') };
}

function compileCron(rule) {
  const fields = rule.trim().split(/\s+/);
  if (fields.length !== 5) throw new Error('Expected five UTC cron fields');
  const [minutes, hours, days, months, weekdays] = fields.map((field, index) => cronField(field, ...bounds[index]));
  return (ms) => {
    const date = new Date(ms);
    const matchesDate = days.values.has(date.getUTCDate());
    const matchesWeekday = weekdays.values.has(date.getUTCDay());
    const onDay = days.wildcard || weekdays.wildcard ? matchesDate && matchesWeekday : matchesDate || matchesWeekday;
    return onDay && minutes.values.has(date.getUTCMinutes()) && hours.values.has(date.getUTCHours()) &&
      months.values.has(date.getUTCMonth() + 1);
  };
}

class Scheduler {
  constructor(sources, { dispatch, maxConcurrent = 4, checkMs = 1000, now = Date.now } = {}) {
    if (!Number.isSafeInteger(maxConcurrent) || maxConcurrent < 1 ||
      !Number.isSafeInteger(checkMs) || checkMs < 1 || checkMs > 2 ** 31 - 1) throw new Error('Invalid scheduler bounds');
    this.sources = sources;
    this.dispatch = dispatch;
    this.maxConcurrent = maxConcurrent;
    this.now = now;
    this.schedules = new Map();
    this.running = new Map();
    sources.db.exec(`CREATE TABLE IF NOT EXISTS live_occurrences (
      id TEXT PRIMARY KEY, schedule TEXT NOT NULL, due INTEGER NOT NULL, scope TEXT NOT NULL, state TEXT NOT NULL
    )`);
    for (const type of kinds) {
      sources.registerSignal(type, ({ subject, payload }) => subject.kind === 'schedule' &&
        typeof payload.dueTime === 'string' && typeof payload.scheduleId === 'string');
    }
    sources.transaction(() => {
      for (const row of sources.db.prepare("SELECT * FROM live_occurrences WHERE state IN ('queued','started')").all()) {
        this.emit(row, 'schedule.finished', { outcome: row.state === 'started' ? 'uncertain' : 'missed' });
        sources.db.prepare("UPDATE live_occurrences SET state='finished' WHERE id=?").run(row.id);
      }
    });
    this.timer = setInterval(() => this.tick(), checkMs);
    this.timer.unref();
  }

  add({ id, scope, cron, everyMs, dueAt, command, deadlineMs = 60_000 }) {
    const rules = [cron, everyMs, dueAt].filter((value) => value !== undefined);
    const absoluteDue = typeof dueAt === 'string' ? Date.parse(dueAt) : dueAt;
    if (!this.timer || typeof id !== 'string' || !id || this.schedules.has(id) ||
      typeof scope?.workspaceId !== 'string' || !scope.workspaceId ||
      Object.entries(scope).some(([key, value]) => !['workspaceId', 'projectId', 'taskId'].includes(key) ||
        typeof value !== 'string' || !value) || rules.length !== 1 ||
      (everyMs !== undefined && (!Number.isSafeInteger(everyMs) || everyMs < 1)) ||
      (dueAt !== undefined && (!Number.isSafeInteger(absoluteDue) || Math.abs(absoluteDue) > 8.64e15)) ||
      !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 2 ** 31 - 1 ||
      (command !== undefined && typeof this.dispatch !== 'function')) throw new Error('Invalid schedule');
    const now = this.now();
    const matches = cron === undefined ? undefined : compileCron(cron);
    const schedule = { id, scope: structuredClone(scope), command: structuredClone(command), deadlineMs, matches,
      everyMs, next: everyMs ? Math.floor(now / everyMs) * everyMs + everyMs : absoluteDue, cursor: Math.floor(now / minute) * minute - minute };
    this.schedules.set(id, schedule);
    return () => {
      if (this.schedules.get(id) !== schedule) return;
      this.schedules.delete(id);
      for (const { row, controller } of this.running.values()) if (row.schedule === id) controller.abort();
      for (const row of this.sources.db.prepare("SELECT * FROM live_occurrences WHERE schedule=? AND state='queued'").all(id)) {
        this.finish(row, 'cancelled');
      }
    };
  }

  emit(row, type, detail = {}) {
    this.sources.append({ type, scope: JSON.parse(row.scope), subject: { kind: 'schedule', id: row.id },
      payload: { scheduleId: row.schedule, dueTime: new Date(row.due).toISOString(), ...detail } }, host);
  }

  enqueue(schedule, due) {
    const scheduleScope = JSON.stringify(Object.fromEntries(Object.entries(schedule.scope).sort()));
    const id = createHash('sha256').update(JSON.stringify([scheduleScope, schedule.id, due])).digest('hex');
    this.sources.transaction(() => {
      const result = this.sources.db.prepare('INSERT OR IGNORE INTO live_occurrences VALUES (?,?,?,?,?)')
        .run(id, schedule.id, due, scheduleScope, 'queued');
      if (result.changes) this.emit({ id, schedule: schedule.id, due, scope: scheduleScope }, 'schedule.due');
    });
  }

  tick() {
    if (!this.timer || this.sources.closed || this.ticking) return;
    this.ticking = true;
    try {
      this.runTick();
    } finally {
      this.ticking = false;
    }
  }

  runTick() {
    const now = this.now();
    for (const schedule of this.schedules.values()) {
      if (schedule.matches) {
        const current = Math.floor(now / minute) * minute;
        if (current > schedule.cursor && schedule.matches(current)) this.enqueue(schedule, current);
        schedule.cursor = Math.max(current, schedule.cursor);
      } else if (schedule.next <= now) {
        const due = schedule.everyMs ? Math.floor(now / schedule.everyMs) * schedule.everyMs : schedule.next;
        this.enqueue(schedule, due);
        schedule.next = schedule.everyMs ? due + schedule.everyMs : undefined;
      }
    }
    for (const row of this.sources.db.prepare("SELECT * FROM live_occurrences WHERE state='queued' ORDER BY due").all()) {
      const schedule = this.schedules.get(row.schedule);
      if (!schedule) continue;
      if (row.due + schedule.deadlineMs <= now) {
        this.finish(row, 'missed');
        continue;
      }
      if (this.running.size === this.maxConcurrent || [...this.running.values()].some(({ row: active }) => active.schedule === row.schedule)) continue;
      const controller = new AbortController();
      const pending = { row, controller };
      this.running.set(row.id, pending);
      this.sources.transaction(() => {
        this.sources.db.prepare("UPDATE live_occurrences SET state='started' WHERE id=?").run(row.id);
        this.emit(row, 'schedule.started');
      });
      const deadline = row.due + schedule.deadlineMs;
      const timeout = setTimeout(() => controller.abort(), Math.max(0, deadline - now));
      pending.timeout = timeout;
      timeout.unref();
      const context = { occurrenceId: row.id, scheduleId: schedule.id, dueTime: new Date(row.due).toISOString(),
        deadline: new Date(deadline).toISOString(), scope: structuredClone(schedule.scope), signal: controller.signal };
      Promise.resolve().then(async () => {
        controller.signal.throwIfAborted();
        if (schedule.command !== undefined) await this.dispatch(structuredClone(schedule.command), context);
        return 'succeeded';
      }).catch(() => 'failed').then((outcome) => {
        clearTimeout(timeout);
        this.running.delete(row.id);
        if (this.sources.closed || !this.timer) return;
        this.finish(row, controller.signal.aborted ? (this.now() >= deadline ? 'timed-out' : 'cancelled') : outcome);
        this.tick();
      });
    }
  }

  finish(row, outcome) {
    this.sources.transaction(() => {
      const update = this.sources.db.prepare("UPDATE live_occurrences SET state='finished' WHERE id=? AND state!='finished'").run(row.id);
      if (update.changes) this.emit(row, 'schedule.finished', { outcome });
    });
  }

  close() {
    clearInterval(this.timer);
    this.timer = null;
    for (const { controller, timeout } of this.running.values()) {
      clearTimeout(timeout);
      controller.abort();
    }
  }
}

function registerSchedules({ add, docs, scope, scheduler }) {
  const str = { type: 'string' }, int = { type: 'integer' };
  const schedules = docs.read('schedules') ?? [];
  const unschedule = new Map(schedules.map((def) => [def.id, scheduler.add(def)]));
  // A schedule dispatches work each time it is due: nothing repeats more often than once a minute.

  add(
    'schedule.add',
    { id: str, cron: str, everyMs: int, dueAt: str, prompt: str },
    ['id'],
    (args) => {
      const { prompt, ...rule } = args,
        def = { ...rule, scope, ...(prompt ? { command: { prompt } } : {}) };
      if (schedules.some((item) => item.id === def.id)) throw Error('schedule.add: a schedule with id ' + def.id + ' already exists; remove it first (schedule.remove) or use another id');
      if (def.everyMs !== undefined && def.everyMs < minute) throw Error('schedule.add: everyMs is at least ' + minute + ' (one minute); got ' + def.everyMs);
      const undo = scheduler.add(def);
      try {
        docs.write('schedules', [...schedules, def]);
        schedules.push(def);
        unschedule.set(def.id, undo);
      } catch (e) {
        undo();
        throw e;
      }
      return def;
    },
    'Add a schedule that dispatches a prompt when it is due: one of cron (five fields, UTC), everyMs (at least one minute) or dueAt (one time). It is kept with the book until removed with schedule.remove.',
  );
  add('schedule.list', {}, [], () => schedules, 'List the book\'s schedules.');
  add('schedule.remove', { id: str }, ['id'], ({ id }) => {
    const at = schedules.findIndex((item) => item.id === id);
    if (at < 0) throw Error('schedule.remove: there is no schedule with id ' + id);
    docs.write('schedules', schedules.filter((item) => item.id !== id));
    schedules.splice(at, 1);
    unschedule.get(id)?.();
    unschedule.delete(id);
    return { removed: id };
  }, 'Remove a schedule by id; it stops at once.');
}

module.exports = { Scheduler, compileCron, registerSchedules };
