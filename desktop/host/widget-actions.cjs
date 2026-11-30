// Behaviour for widgets: methods and event bindings. A widget's author defines named methods
// and binds UI events (a click on a list entry, a button, a line of text; a change of a field)
// to a method or directly to a built-in workspace action. When the event fires the method runs
// with the event, the item that triggered it, and the widget's own state, and may call the
// workspace. A widget may call whatever its author could: there is no separate list of
// "widget actions". A widget the voice assistant made has the assistant's tools, one a
// dispatched helper made has that helper's, and none of them has the user's own controls
// (approving a command, changing permissions), because no agent has those.
//
// A method is a list of steps, not program text: Adam runs the steps itself, so a method
// is never program text. (An html element's script is another matter: it runs in the widget's
// isolated frame and reaches the workspace only through widget.call, with its author's tools.) A step is one of
//   { call: 'canvas.goto', args: { blockId: '$item.data.blockId' } }   a workspace action
//   { set: { values: { page: '$item.id' }, status: 'Opened {{item.label}}' } }   the widget's own state
//   { report: 'opened' }                                                tell the agent, like a button press
// In args and set, a string that is exactly "$path" becomes that value; "{{path}}" inside a
// string is filled in. Paths start at item, event, state, result (the previous step's) or widget.
const EVENTS = ['click', 'change'];
const LIMITS = { methods: 16, steps: 8, depth: 4 };
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

// allowed: the operations the widget's author may call, when known (a Set); null skips that check.
function checkStep(step, where, allowed) {
  if (!isRecord(step)) throw Error(where + ' must be an object with call, set or report');
  const kinds = ['call', 'set', 'report'].filter((key) => step[key] !== undefined);
  if (kinds.length !== 1) throw Error(where + ' needs exactly one of call, set or report');
  if (step.call !== undefined) {
    if (typeof step.call !== 'string' || !step.call) throw Error(where + ' call needs the name of a workspace operation');
    if (allowed && !allowed.has(step.call)) throw Error(where + ' calls ' + JSON.stringify(step.call) + ', which is not among the tools of this widget\'s author. Available: ' + [...allowed].sort().join(', '));
    if (step.args !== undefined && !isRecord(step.args)) throw Error(where + ' args must be an object');
  } else if (step.set !== undefined) {
    if (!isRecord(step.set) || !Object.keys(step.set).every((key) => ['values', 'status', 'text', 'progress', 'rows'].includes(key)))
      throw Error(where + ' set takes values, status, text, progress or rows');
  } else if (typeof step.report !== 'string' || !NAME.test(step.report)) throw Error(where + ' report needs an action id');
  if (JSON.stringify(step).length > 4000) throw Error(where + ' is too large');
}
function checkSteps(steps, where, allowed) {
  if (!Array.isArray(steps) || !steps.length || steps.length > LIMITS.steps) throw Error(where + ' needs 1 to ' + LIMITS.steps + ' steps');
  steps.forEach((step, index) => checkStep(step, where + ' step ' + (index + 1), allowed));
}
// A binding is a method's name, one step, or a list of steps.
function checkBinding(binding, methods, where, allowed) {
  if (typeof binding === 'string') {
    if (!Object.hasOwn(methods, binding)) throw Error(where + ' is bound to the method ' + binding + ', which the widget does not define. Methods: ' + (Object.keys(methods).join(', ') || 'none'));
    return;
  }
  checkSteps(Array.isArray(binding) ? binding : [binding], where, allowed);
}
function checkOn(on, methods, where, allowed) {
  if (on === undefined) return;
  if (!isRecord(on)) throw Error(where + ' on must map an event to a method or steps');
  for (const [event, binding] of Object.entries(on)) {
    if (!EVENTS.includes(event)) throw Error(where + ' binds an unknown event ' + event + '. Events: ' + EVENTS.join(', '));
    checkBinding(binding, methods, where + ' ' + event, allowed);
  }
}
function checkMethods(methods, allowed) {
  if (methods === undefined) return {};
  if (!isRecord(methods) || Object.keys(methods).length > LIMITS.methods) throw Error('Widget methods must be an object of at most ' + LIMITS.methods + ' methods');
  for (const [name, steps] of Object.entries(methods)) {
    if (!NAME.test(name)) throw Error('Widget method name ' + JSON.stringify(name) + ' is invalid');
    checkSteps(Array.isArray(steps) ? steps : [steps], 'Widget method ' + name, allowed);
  }
  return methods;
}

const lookup = (scope, pathText) => String(pathText).split('.').reduce((at, key) => (at == null ? undefined : at[key]), scope);
function fill(value, scope, depth = 0) {
  if (typeof value === 'string') {
    const whole = /^\$([A-Za-z][\w.]*)$/.exec(value);
    if (whole) return lookup(scope, whole[1]);
    return value.replace(/\{\{\s*([A-Za-z][\w.]*)\s*\}\}/g, (_match, pathText) => { const found = lookup(scope, pathText); return found == null ? '' : String(found); });
  }
  if (depth >= LIMITS.depth) return value;
  if (Array.isArray(value)) return value.map((item) => fill(item, scope, depth + 1));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item, scope, depth + 1)]));
  return value;
}
// Leave out arguments that resolved to nothing, so an optional one can be bound to a field an item may lack.
const present = (args) => Object.fromEntries(Object.entries(args ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== ''));

// Run what an event is bound to. act: { call(name, args), set(patch), report(action) }.
async function runBinding({ binding, methods = {}, scope, act }) {
  const steps = typeof binding === 'string' ? methods[binding] : binding;
  const list = Array.isArray(steps) ? steps : [steps];
  const context = { ...scope, result: undefined };
  const done = [];
  for (const [index, step] of list.entries()) {
    const label = typeof binding === 'string' ? 'method ' + binding + ' step ' + (index + 1) : 'step ' + (index + 1);
    try {
      if (step.call !== undefined) context.result = await act.call(step.call, present(fill(step.args ?? {}, context)));
      else if (step.set !== undefined) context.result = await act.set(fill(step.set, context));
      else context.result = await act.report(step.report);
      done.push({ step: index + 1, ...(step.call ? { call: step.call } : step.set ? { set: true } : { report: step.report }) });
    } catch (error) {
      throw Error('Widget ' + label + (step.call ? ' (' + step.call + ')' : '') + ' failed: ' + error.message);
    }
  }
  return { ran: done.length, steps: done };
}

module.exports = { EVENTS, LIMITS, checkOn, checkMethods, checkBinding, runBinding, fill };
