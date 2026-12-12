// Undo and redo of the user's own changes to the document (main.mjs hooks it into queueOperation).
//
// A step is not a list of operation kinds: it is what an operation did to the model, found by
// comparing the model before and after it (capture, diff). Every block, node and panel the
// operation touched is kept as { before, after }: where it was (the block before it; for a node
// or a panel its index) and what it was (its JSON), or null where it did not exist; and the
// chapter's pages, their order, when that changed. So a kind of change this file has never heard of (a list level, a table) is
// undone the same way as typing.
//
// Rules:
//   grouping   typing in one block is one step until a pause (PAUSE), another block, a switch
//              between writing and deleting, a click or a caret key (seal), or any other change.
//              Everything one user action does in one go (the same batch: a colour over three
//              blocks, a paste over a selection) is one step. A consequence of a change joins
//              the step that caused it.
//   outside    a step is applied only to blocks and panels that are still as the step left
//              them. If any of them was changed since by someone else (an agent, another window),
//              the whole step is refused and dropped from the stack, with a notice; changes
//              elsewhere in the document are left as they are and do not stop it. A block that was
//              only moved by the step goes back to its place with whatever it holds now.
//   the app    what the app changes by itself in a panel that stays (absorb) is neither a step nor an
//              outside change: the steps that touched the panel take it along.
//   bound      LIMIT steps; the oldest go first. The stack lives in memory: a reload, another book,
//              another chapter or a locked book clears it (scope).
export const LIMIT = 100;
const PAUSE = 1200;

// JSON with keys sorted, so the same value always reads the same whatever order its keys were
// written in (the host round-trips the document).
export function canon(value) {
  if (Array.isArray(value)) return '[' + value.map(item => canon(item === undefined ? null : item)).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).filter(key => value[key] !== undefined).sort()
      .map(key => JSON.stringify(key) + ':' + canon(value[key])).join(',') + '}';
  }
  return JSON.stringify(value) ?? 'null';
}

// What the document is now, as far as undo cares: every block with its place (the block before
// it) and JSON, every node (nodes.mjs) and every panel with its index and JSON, and the pages in
// their order. The page showing (pageId) is where the user is looking, not a change of theirs.
const pagesOf = state => canon((state.pages ?? []).map(({ id, settings }) => ({ id, ...(settings ? { settings } : {}) })));
export function capture(state) {
  const blocks = new Map();
  const panels = new Map();
  const nodes = new Map();
  state.blocks.forEach((block, at) => blocks.set(block.id, {
    prev: state.blocks[at - 1]?.id ?? null, next: state.blocks[at + 1]?.id ?? null, json: canon(block),
  }));
  (state.nodes ?? []).forEach((node, index) => nodes.set(node.id, { index, json: canon(node) }));
  state.panels.forEach((panel, index) => panels.set(panel.id, { index, json: canon(panel) }));
  return { blocks, panels, nodes, pages: new Map([['order', { json: pagesOf(state) }]]) };
}

const placed = (a, b, keys) => keys.every(key => a[key] === b[key]);
function compare(before, after, keys) {
  const out = new Map();
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(id) ?? null;
    const a = after.get(id) ?? null;
    if (b && a && b.json === a.json && placed(b, a, keys)) continue;
    out.set(id, { before: b, after: a });
  }
  return out;
}

// The change between two captures. Blocks count as moved when the one before them changed, so
// putting each back after its own predecessor restores the order.
export function diff(before, after) {
  return {
    blocks: compare(before.blocks, after.blocks, ['prev']),
    panels: compare(before.panels, after.panels, []),
    nodes: compare(before.nodes ?? new Map(), after.nodes ?? new Map(), []),
    pages: compare(before.pages ?? new Map(), after.pages ?? new Map(), []),
  };
}
const isEmpty = change => !change.blocks.size && !change.panels.size && !change.nodes?.size && !change.pages?.size;

// A then B as one change: each thing from where A found it to where B left it.
export function merge(first, second) {
  const join = (a, b, keys) => {
    const out = new Map(a);
    for (const [id, entry] of b) {
      const earlier = out.get(id);
      const joined = earlier ? { before: earlier.before, after: entry.after } : entry;
      const same = joined.before && joined.after ? joined.before.json === joined.after.json && placed(joined.before, joined.after, keys) : !joined.before && !joined.after;
      if (same) out.delete(id);
      else out.set(id, joined);
    }
    return out;
  };
  return {
    blocks: join(first.blocks, second.blocks, ['prev']),
    panels: join(first.panels, second.panels, []),
    nodes: join(first.nodes ?? new Map(), second.nodes ?? new Map(), []),
    pages: join(first.pages ?? new Map(), second.pages ?? new Map(), []),
  };
}

// What a change is called in the menu ("Undo text colour"), read from what it did.
export function describe(change) {
  const entries = map => [...map.values()];
  const panels = entries(change.panels);
  const blocks = entries(change.blocks);
  const nodes = entries(change.nodes ?? new Map());
  if (change.pages?.size && !panels.length && !blocks.length && !nodes.length) return 'page order';
  // Only where blocks stand on the page: moved, sized, turned (what they hold is as it was).
  if (nodes.length && !panels.length && !blocks.length) {
    if (nodes.some(entry => !entry.before)) return 'insert';
    if (nodes.some(entry => !entry.after)) return 'delete';
    const keys = nodes.map(({ before, after }) => { const b = JSON.parse(before.json), a = JSON.parse(after.json); return Object.keys({ ...b, ...a }).filter(key => canon(b[key]) !== canon(a[key])); }).flat();
    if (keys.every(key => ['width', 'height'].includes(key))) return 'resize';
    if (keys.every(key => ['turn', 'flip'].includes(key))) return 'turn';
    return 'move';
  }
  if (panels.length && !blocks.length && !nodes.some(entry => !entry.before || !entry.after)) {
    if (panels.some(entry => !entry.before)) return 'add panel';
    if (panels.some(entry => !entry.after)) return 'close panel';
    // Only its placement changed: resized when only its size did, otherwise moved.
    const placements = panels.map(({ before, after }) => {
      const { placement: pb = {}, ...restB } = JSON.parse(before.json);
      const { placement: pa = {}, ...restA } = JSON.parse(after.json);
      return canon(restB) === canon(restA) ? Object.keys({ ...pb, ...pa }).filter(key => canon(pb[key]) !== canon(pa[key])) : null;
    });
    if (placements.some(keys => !keys)) return 'panel change';
    return placements.flat().every(key => ['width', 'height', 'padding', 'scale'].includes(key)) ? 'panel resize' : 'panel move';
  }
  const added = blocks.filter(entry => !entry.before).length;
  const removed = blocks.filter(entry => !entry.after).length;
  const edited = blocks.filter(entry => entry.before && entry.after && entry.before.json !== entry.after.json);
  if (!added && !removed && !edited.length && blocks.length) return 'move';
  if (!blocks.length && nodes.some(entry => !entry.before)) return 'add panel';
  if (!blocks.length && nodes.some(entry => !entry.after)) return 'close panel';
  if (added === 1 && !removed && edited.length === 1) return 'split';
  if (removed && !added && edited.length === 1) return removed === 1 ? 'join' : 'delete';
  if (removed && !edited.length) return 'delete';
  if (added && !removed && !edited.length) return 'insert';
  if (edited.length && !added && !removed) {
    const pairs = edited.map(({ before, after }) => [JSON.parse(before.json), JSON.parse(after.json)]);
    const text = block => (block.runs ?? []).map(run => run.text).join('');
    const differs = (pick) => pairs.some(([b, a]) => canon(pick(b)) !== canon(pick(a)));
    if (differs(text)) return 'typing';
    // What each stretch of the text carries, however it is cut into runs.
    const runsBy = key => block => {
      const out = [];
      for (const run of block.runs ?? []) {
        const value = canon(run[key] ?? null);
        if (out.length && out.at(-1)[0] === value) out.at(-1)[1] += run.text.length;
        else out.push([value, run.text.length]);
      }
      return out;
    };
    const rest = block => { const { runs: _runs, kind: _kind, align: _align, ...other } = block; return other; };
    const parts = [];
    if (differs(block => block.kind)) parts.push('block style');
    if (differs(block => block.align)) parts.push('alignment');
    if (differs(runsBy('color'))) parts.push('text colour');
    if (differs(runsBy('marks'))) parts.push('formatting');
    if (differs(runsBy('link'))) parts.push('link');
    if (differs(rest)) parts.push('change');
    return parts.length === 1 ? parts[0] : 'formatting';
  }
  return 'change';
}

// Put the document to one side of a change: 'before' undoes it, 'after' redoes it. The state must
// still be as the other side left it, for everything the change touched; otherwise nothing is
// done and { ok: false, reason } says what stood in the way. A block that was only moved is put
// back with what it holds now.
export function apply(state, change, side) {
  const from = side === 'before' ? 'after' : 'before';
  const blockAt = new Map(state.blocks.map((block) => [block.id, block]));
  const refuse = reason => ({ ok: false, reason });
  for (const [id, entry] of change.blocks) {
    const now = blockAt.get(id);
    if (!entry[from]) { if (now) return refuse('text'); continue; }
    if (!now) return refuse('text');
    if (entry[from].json !== entry[side]?.json && canon(now) !== entry[from].json) return refuse('text');
  }
  for (const [id, entry] of change.panels) {
    const panel = state.panels.find(item => item.id === id);
    if (!entry[from]) { if (panel) return refuse('panel'); continue; }
    if (!panel || canon(panel) !== entry[from].json) return refuse('panel');
  }
  for (const [id, entry] of change.nodes ?? []) {
    const node = (state.nodes ?? []).find(item => item.id === id);
    if (!entry[from]) { if (node) return refuse('layout'); continue; }
    if (!node || canon(node) !== entry[from].json) return refuse('layout');
  }
  for (const entry of (change.pages ?? new Map()).values()) {
    if (entry[from] && pagesOf(state) !== entry[from].json) return refuse('pages');
  }

  // Take out everything the change touched, then put back what the other side has, each after
  // the one before it (in as many passes as that takes; a neighbour that is gone falls back on the
  // one after it, then the end).
  const kept = new Map();
  for (const id of change.blocks.keys()) {
    const now = blockAt.get(id);
    if (!now) continue;
    kept.set(id, now);
    state.blocks.splice(state.blocks.indexOf(now), 1);
  }
  const items = [];
  for (const [id, entry] of change.blocks) {
    if (!entry[side]) continue;
    const moved = entry[side].json === entry[from]?.json && kept.has(id);
    items.push({ target: entry[side], value: moved ? kept.get(id) : JSON.parse(entry[side].json) });
  }
  let pending = items;
  for (let progress = true; pending.length && progress;) {
    progress = false;
    pending = pending.filter(({ target, value }) => {
      if (target.prev === null) { state.blocks.splice(0, 0, value); progress = true; return false; }
      const at = state.blocks.findIndex(item => item.id === target.prev);
      if (at === -1) return true;
      state.blocks.splice(at + 1, 0, value);
      progress = true;
      return false;
    });
  }
  for (const { target, value } of pending) {
    const at = state.blocks.findIndex(item => item.id === target.next);
    state.blocks.splice(at === -1 ? state.blocks.length : at, 0, value);
  }
  for (const [kind, map] of [['panels', change.panels], ['nodes', change.nodes ?? new Map()]]) {
    const list = state[kind] ??= [];
    for (const [id, entry] of map) {
      const index = list.findIndex(item => item.id === id);
      if (index !== -1) list.splice(index, 1);
      if (entry[side]) list.splice(Math.min(entry[side].index, list.length), 0, JSON.parse(entry[side].json));
    }
  }
  for (const entry of (change.pages ?? new Map()).values()) if (entry[side]) state.pages = JSON.parse(entry[side].json);
  return { ok: true };
}

// Where a change shows, on its given side: the page of its first node, else of the node its first
// block is in. null when it has none there.
export function placeOf(change, side) {
  for (const entry of (change.nodes ?? new Map()).values()) if (entry[side]) return { page: JSON.parse(entry[side].json).page };
  for (const [id, entry] of change.blocks) if (entry[side]) return { block: id, node: JSON.parse(entry[side].json).node ?? null };
  return null;
}

// Carry what changed between two values into a third: every key that differs is set (or removed)
// as in `to`, going into objects that all three have, so the rest of `target` stays as it is.
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
function carry(from, to, target) {
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (canon(from[key] ?? null) === canon(to[key] ?? null)) continue;
    if (isObject(from[key]) && isObject(to[key]) && isObject(target[key])) carry(from[key], to[key], target[key]);
    else if (to[key] === undefined) delete target[key];
    else target[key] = structuredClone(to[key]);
  }
  return target;
}

// The two stacks. record() takes a change the user made; undo() and redo() hand out the step to
// apply and done() / refused() say how that went.
export class History {
  constructor({ limit = LIMIT, pause = PAUSE } = {}) {
    this.limit = limit;
    this.pause = pause;
    this.clear();
  }
  clear() { this.done = []; this.undone = []; this.last = null; }
  // The book and chapter the stack belongs to; another one (or none, locked) starts it again.
  scope(key) { if (key !== this.key) { this.key = key; this.clear(); } }
  // Typing stops being one step here (a click, a caret key).
  seal() { this.last = null; }
  // { group, batch, label, consequence, at, selection }. Returns the step the change went into,
  // or null when it was not kept.
  record(change, { group = null, batch = null, label = null, consequence = false, at = Date.now(), selection = null } = {}) {
    if (isEmpty(change)) return null;
    const top = this.done.at(-1);
    const open = top && top === this.last;
    if (consequence) {
      if (!open) return null;
      top.change = merge(top.change, change);
      top.group = null;   // what follows a consequence is a step of its own
      return top;
    }
    if (open && ((batch !== null && top.batch === batch) || (group && top.group === group && at - top.at <= this.pause))) {
      top.change = merge(top.change, change);
      top.at = at;
      if (isEmpty(top.change)) { this.done.pop(); this.last = null; return null; }
      return top;
    }
    const step = { change, group, batch, label, at, before: selection, after: selection };
    this.done.push(step);
    if (this.done.length > this.limit) this.done.shift();
    this.undone = [];
    this.last = step;
    return step;
  }
  // A change the app made by itself to something that stays (a browser panel noting its session,
  // the voice card its log): it is nobody's step, and it is not an outside change either. What it
  // changed is carried into every state the steps remember of that block or panel, so a step still
  // finds things as it left them and puts them back with the app's change kept.
  absorb(change) {
    for (const kind of ['blocks', 'panels', 'nodes']) {
      for (const [id, { before, after }] of change[kind] ?? []) {
        if (!before || !after || before.json === after.json) continue;
        const from = JSON.parse(before.json);
        const to = JSON.parse(after.json);
        for (const step of [...this.done, ...this.undone]) {
          const entry = step.change[kind]?.get(id);
          if (!entry) continue;
          for (const side of ['before', 'after']) {
            if (entry[side]) entry[side] = { ...entry[side], json: canon(carry(from, to, JSON.parse(entry[side].json))) };
          }
        }
      }
    }
  }
  label(step) { return step ? step.label ?? describe(step.change) : null; }
  undoLabel() { return this.label(this.done.at(-1)); }
  redoLabel() { return this.label(this.undone.at(-1)); }
  // The step the next undo (or redo) would apply, without taking it yet.
  peek(redo = false) { return (redo ? this.undone : this.done).at(-1) ?? null; }
  // It was applied: it moves to the other stack.
  applied(step, redo = false) {
    const [from, to] = redo ? [this.undone, this.done] : [this.done, this.undone];
    if (from.at(-1) !== step) return;
    from.pop();
    to.push(step);
    this.last = null;
  }
  // It could not be applied (refused by the outside-change rule): it is dropped.
  refused(step, redo = false) {
    const from = redo ? this.undone : this.done;
    if (from.at(-1) === step) from.pop();
    this.last = null;
  }
}
