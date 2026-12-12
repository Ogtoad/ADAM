const { randomUUID } = require('node:crypto');
const cancel = require('../runtime/cancel.cjs');
const { AsyncLocalStorage } = require('node:async_hooks');
// Who a piece of work is for. A command often does its work by calling other commands as the
// workspace's owner (canvas.write saves through canvas.save); the caller that asked first, the
// one that came in as somebody (the voice, a helper run, a client, a widget), is kept
// through those inner calls, so a change can say whose it is. None: the host's own doing.
const asked = new AsyncLocalStorage();
const originator = () => asked.getStore();
// Each entry is both the IPC/MCP validation contract and the executable handler.
function validate(schema, value, key) {
  const matches = {
    string: typeof value === 'string',
    boolean: typeof value === 'boolean',
    number: Number.isFinite(value),
    integer: Number.isSafeInteger(value),
    array: Array.isArray(value),
    object: value !== null && typeof value === 'object' && !Array.isArray(value),
  };
  if (!matches[schema.type] || (schema.enum && !schema.enum.includes(value)))
    throw Error('Invalid ' + key);
  // Say which argument and by how much: "too long" alone cannot be acted on.
  if (schema.maxLength && value.length > schema.maxLength)
    throw Error(key + ' is ' + value.length.toLocaleString('en-US') + ' characters; at most ' + schema.maxLength.toLocaleString('en-US') + ' are accepted');
  if (schema.properties) {
    for (const k of schema.required || [])
      if (!Object.hasOwn(value, k)) throw Error('Missing ' + k);
    for (const [k, v] of Object.entries(value)) {
      if (Object.hasOwn(schema.properties, k)) validate(schema.properties[k], v, key + '.' + k);
      else if (schema.additionalProperties === false) throw Error('Unknown argument ' + k);
    }
  }
}
// Argument names models give in place of a command's own, taken as meant: each such slip cost a
// whole model step of a call's helper to be refused and tried again (measured in calls of
// 2026-12-08 and -09: sessions.history and canvas.search with query, call.report with its text as
// speak, the pass with text). Only where the command has no argument of that name itself.
const SAME_AS = {
  'sessions.history': { query: 'text' },
  'canvas.search': { query: 'text' },
  'call.pass': { text: 'reason' },
};
function usual(name, args) {
  let out = args;
  for (const [given, own] of Object.entries(SAME_AS[name] ?? {})) {
    if (out[given] !== undefined && out[own] === undefined) { const { [given]: value, ...rest } = out; out = { ...rest, [own]: value }; }
  }
  // call.report { speak: "…" }: the text to say, spoken.
  if (name === 'call.report' && typeof out.speak === 'string' && out.text === undefined) out = { ...out, text: out.speak, speak: true };
  return out;
}
class Commands {
  // timeoutMs: how long any command may take before its caller is answered regardless.
  constructor({ timeoutMs = 150_000 } = {}) {
    this.handlers = new Map();
    this.timeoutMs = timeoutMs;
    this.operations = new Map();   // calls that timed out, by operation id, with how they ended
    this.running = new Set();      // the abort controllers of calls under way
    this.closed = null;            // why calls are refused: the workspace has closed
  }
  // The workspace is closing (its book closes): calls under way are cancelled, and every later call
  // is answered with this reason rather than reaching a closed book.
  close(reason) {
    this.closed = reason;
    for (const controller of this.running) controller.abort(Error(reason));
  }
  // recovery(args): what a caller whose call timed out can do instead of retrying it blindly,
  // added to the timeout's error (shell.read: the process is unaffected; read it again).
  add(name, fields, required, fn, description = name, { timeoutMs, recovery, lifetimeSignal } = {}) {
    this.handlers.set(name, {
      fn,
      timeoutMs,
      recovery,
      lifetimeSignal,
      descriptor: {
        name,
        description,
        inputSchema: { type: 'object', properties: fields, required, additionalProperties: false },
      },
    });
  }
  // A tool another program describes (an external MCP server's): its own description and input
  // schema are kept as given, and that program checks the arguments, since its schemas may use
  // more of JSON Schema than validate() knows. Calls go through call() like any other command.
  addExternal(name, descriptor, fn, { timeoutMs } = {}) {
    this.handlers.set(name, { fn, timeoutMs, external: true, descriptor: { ...descriptor, name } });
  }
  remove(name) {
    return this.handlers.delete(name);
  }
  async call(name, args, principal) {
    // A failure names the operation and says which it is: no such tool, or no permission for it.
    if (this.closed) throw Error(name + ': ' + this.closed);
    const command = this.handlers.get(name);
    if (!command) throw Error('Unknown operation ' + name);
    if (!principal.grants.has(name)) throw Error('No permission for ' + name + ' (caller ' + principal.id + ')');
    if (!args || typeof args !== 'object' || Array.isArray(args))
      throw Error(name + ': expected an object of arguments');
    const schema = command.descriptor.inputSchema;
    if (!command.external) args = usual(name, args);
    if (!command.external) {
      try { validate(schema, args, name); }
      catch (error) { throw Error(error.message.includes(name) ? error.message : name + ': ' + error.message); }
    }
    // Every call is answered: with its result, with its error, or, if it does not settle in
    // time, with a timeout. A timeout does two things. It cancels the call: the handler runs in
    // a scope (cancel.cjs) in which the backend aborts its requests, kills its processes and
    // refuses its writes from then on, whether or not the handler looks at its signal; a call
    // made from inside another is cancelled with it. And it gives the call an operation id under which its real outcome is kept, so the caller can
    // find out what happened before deciding to retry.
    const limit = command.timeoutMs ?? this.timeoutMs;
    const controller = new AbortController();
    this.running.add(controller);
    const outer = cancel.current();
    const inherit = () => controller.abort(outer.reason);
    if (outer?.aborted) inherit();
    else outer?.addEventListener('abort', inherit, { once: true });
    const lifetime = command.lifetimeSignal;
    const expire = () => controller.abort(lifetime.reason);
    if (lifetime?.aborted) expire();
    else lifetime?.addEventListener('abort', expire, { once: true });
    const origin = principal.kind ? principal : asked.getStore();
    const work = asked.run(origin, () => cancel.within(controller.signal, name, () => Promise.resolve().then(() => {
      cancel.checkpoint();
      return command.fn(args, principal, { signal: controller.signal });
    })));
    let timer;
    const late = new Promise((_resolve, reject) => {
      timer = setTimeout(() => {
        const operationId = this.track(name, principal, work);
        controller.abort(Error(name + ' was cancelled after ' + limit / 1000 + ' s'));
        let advice = '';
        try { advice = command.recovery ? ' ' + command.recovery(args) : ''; } catch {}
        reject(Error(name + ' did not finish within ' + limit / 1000 + ' s and was asked to stop (operation ' + operationId +
          '). Use operation.status with that id to learn whether it completed before retrying.' + advice));
      }, limit);
      timer.unref?.();
    });
    try { return await Promise.race([work, late]); }
    finally {
      clearTimeout(timer);
      outer?.removeEventListener('abort', inherit);
      lifetime?.removeEventListener('abort', expire);
      this.running.delete(controller);
    }
  }
  // Follow a call that outlived its caller's wait, and remember how it ended.
  track(name, principal, work) {
    const id = 'op-' + randomUUID().slice(0, 8);
    const entry = { id, name, caller: principal.id, state: 'running', startedAt: new Date().toISOString() };
    this.operations.set(id, entry);
    const settle = (state, detail) => Object.assign(entry, { state, endedAt: new Date().toISOString(), ...detail });
    work.then(
      (result) => { const text = JSON.stringify(result ?? null); settle('succeeded', { result: text.length > 8000 ? text.slice(0, 8000) + '…' : text }); },
      (error) => settle(/cancel|abort/i.test(error?.name + ' ' + error?.message) ? 'cancelled' : 'failed', { error: String(error?.message ?? error).slice(0, 600) }),
    );
    for (const [key, old] of this.operations) {
      if (this.operations.size <= 100 && Date.now() - Date.parse(old.startedAt) < 3_600_000) break;
      this.operations.delete(key);
    }
    return id;
  }
  // What became of a timed-out call. Only its own caller may ask.
  status(operationId, principal) {
    const entry = this.operations.get(operationId);
    if (!entry || entry.caller !== principal.id) throw Error('Unknown operation ' + operationId + '. Operations are kept for an hour and can be read only by the caller that started them.');
    const { caller, ...view } = entry;
    return { ...view, note: { running: 'Still running. Do not retry yet; ask again shortly.', succeeded: 'It completed; do not run it again.',
      failed: 'It failed without completing.', cancelled: 'It stopped when it was cancelled and did not complete; retrying is safe.' }[entry.state] };
  }
}
function registerOperationStatus({ add, cmds }) {
  const str = { type: 'string' };
  add('operation.status', { operationId: str }, ['operationId'], (a, p) => cmds.status(a.operationId, p),
    'What became of a call that timed out: running, succeeded (with its result), failed or cancelled. A timeout error carries the operation id. Check before retrying, so nothing is done twice.');
}

module.exports = { Commands, originator, registerOperationStatus };
