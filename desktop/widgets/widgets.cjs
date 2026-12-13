// Interactive canvas widgets.
//
// A widget has two parts with different lifetimes:
//   - its definition (title and spec) and placements live in the document and change through
//     revisioned canvas commands;
//   - its live state (values the user entered, progress, rows, text, status, recent responses)
//     lives in the "workspace.widgets" source projection and changes through source batches,
//     so updates reach the view as entry changes without touching the document revision.
// Button presses commit a durable "widget.responded" signal, which the voice relay reads.
const { randomUUID } = require('node:crypto');
const { widgetIdOf } = require('./widget-identity.cjs');

const SOURCE_ID = 'workspace.widgets';
const RESPONDED = 'widget.responded';
const LIMITS = { elements: 40, options: 40, rows: 200, columns: 12, text: 4000, label: 200, responses: 10, perRun: 3, html: 64 * 1024, input: 64 * 1024, data: 16 * 1024 };
const ELEMENT_KINDS = ['text', 'field', 'select', 'choice', 'checklist', 'table', 'progress', 'actions', 'html', 'list'];
const { checkOn, checkMethods, runBinding, EVENTS: WIDGET_EVENTS } = require('./widget-actions.cjs');
const { checkClasses, shared: sharedClasses } = require('../ui/style-classes.cjs');
// A widget on a page is a block of that page (canvas-places.cjs): placed at place { x, y, width }
// (its top-left corner and width, as shares of the page with (0, 0) at its centre), where the
// blocks in its way make way, or where there is room on the page showing, on the next page when
// that one has none.
// Pinned, it floats over every page: { kind: 'workspace', x?, y?, width? }.
const P = require('../canvas/layout/canvas-places.cjs');
const { held } = require('../agents/helpers/tool-feedback.cjs');
function placedOn(tool, doc, panel, a) {
  if (a.place !== undefined && (!a.place || typeof a.place !== 'object')) throw Error(tool + ': place is { x, y, width } (' + P.UNITS + ')');
  if (a.pinned) { panel.placement = P.pinnedPlacement(tool, panel.placement, a.place ?? {}); const madeWay = P.makeWayForPinned(doc); return { pinned: true, ...(madeWay.length ? { madeWay } : {}) }; }
  const node = P.placeWidget(tool, doc, panel, a.place ?? {}, { pageId: P.pageOf(tool, doc, a.place ?? {}) });
  if (node.page !== doc.pageId && a.place?.page === undefined && a.place?.pageId === undefined) doc.pageId = node.page;
  return { page: doc.pages.findIndex((item) => item.id === node.page) + 1, pageId: node.page, rect: P.rectOf(node), ...(node.madeWay?.length ? { madeWay: node.madeWay } : {}) };
}
const RETRY_WINDOW_MS = 60_000;
const FIELD_TYPES = ['text', 'number', 'date', 'multiline'];
const VALUE_KINDS = ['field', 'select', 'choice', 'checklist'];
// What a scripted widget may ask of the page beyond its tools, when its spec declares it.
const PERMISSIONS = ['clipboard'];

const isText = (value, max = LIMITS.label) => typeof value === 'string' && value.length <= max;
const isKey = (value) => isText(value, 64) && /^[A-Za-z][A-Za-z0-9_-]*$/.test(value);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function validateOptions(options, where) {
  if (!Array.isArray(options) || !options.length || options.length > LIMITS.options)
    throw Error(where + ' needs 1 to ' + LIMITS.options + ' options');
  const seen = new Set();
  for (const option of options) {
    if (!option || !isKey(option.id) || !isText(option.label))
      throw Error(where + ' has an invalid option ' + JSON.stringify(option ?? null).slice(0, 80) + ': give each one an id (letters, digits, - or _, starting with a letter) and a label');
    if (seen.has(option.id)) throw Error(where + ' has a duplicate option ' + option.id);
    seen.add(option.id);
  }
}

function validateRows(rows, columns, where) {
  if (!Array.isArray(rows) || rows.length > LIMITS.rows) throw Error(where + ' has too many rows');
  for (const row of rows)
    if (!Array.isArray(row) || row.length !== columns.length || !row.every((cell) => isText(String(cell ?? ''), LIMITS.label)))
      throw Error(where + ' row does not match its columns');
}

// A binding fills a table or checklist from a registered source, with the same config as a
// source panel: fields are checked against the source's field catalog when it is known.
function validateBinding(bind, where, catalog) {
  if (!isRecord(bind) || !isText(bind.sourceId, 120) || !bind.sourceId) throw Error(where + ' binding needs a sourceId');
  if (!Array.isArray(bind.fields) || !bind.fields.length || bind.fields.length > LIMITS.columns || !bind.fields.every((f) => isText(f, 80)))
    throw Error(where + ' binding needs 1 to ' + LIMITS.columns + ' fields');
  if (bind.entryKinds !== undefined && (!Array.isArray(bind.entryKinds) || !bind.entryKinds.every((k) => isText(k, 80))))
    throw Error(where + ' binding entryKinds must be strings');
  if (bind.where !== undefined && (!Array.isArray(bind.where) || !bind.where.every((c) => isRecord(c) && isText(c.field, 80))))
    throw Error(where + ' binding where clauses need a field');
  if (bind.order !== undefined && (!Array.isArray(bind.order) || !bind.order.every((o) => isRecord(o) && isText(o.field, 80) &&
    (o.direction === undefined || ['asc', 'desc'].includes(o.direction))))) throw Error(where + ' binding order is invalid');
  if (bind.limit !== undefined && !(Number.isSafeInteger(bind.limit) && bind.limit > 0 && bind.limit <= LIMITS.rows))
    throw Error(where + ' binding limit must be 1 to ' + LIMITS.rows);
  if (!catalog) return;
  const source = catalog.find((s) => s.id === bind.sourceId);
  if (!source) throw Error(where + ' binds an unknown source ' + bind.sourceId);
  const known = new Set(['id', 'kind']);
  for (const [kind, schema] of Object.entries(source.fields ?? {})) {
    if (!bind.entryKinds || bind.entryKinds.includes(kind)) for (const f of [...(schema.required ?? []), ...(schema.optional ?? [])]) known.add(f);
  }
  if (bind.entryKinds?.some((k) => !Object.hasOwn(source.fields ?? {}, k))) throw Error(where + ' binds an unknown entry kind');
  const used = [...bind.fields, ...(bind.where ?? []).map((c) => c.field), ...(bind.order ?? []).map((o) => o.field)];
  const bad = used.find((f) => !known.has(f.split('.')[0]));
  if (bad) throw Error(where + ' binds an unknown source field ' + bad);
}

function validateElement(element, index, keys, catalog, methods = {}, allowed = null) {
  const where = 'Widget element ' + (index + 1);
  if (!isRecord(element) || !ELEMENT_KINDS.includes(element.kind))
    throw Error(where + ' has an unknown kind ' + JSON.stringify(element?.kind ?? null) + '. Kinds: ' + ELEMENT_KINDS.join(', ') + ' (buttons go in an actions element)');
  const { kind } = element;
  checkClasses(element.class, where);
  checkOn(element.on, methods, where, allowed);
  const needsKey = VALUE_KINDS.includes(kind);
  if (needsKey || element.key !== undefined) {
    if (!isKey(element.key)) throw Error(where + ' needs a key');
    if (keys.has(element.key)) throw Error(where + ' reuses the key ' + element.key);
    keys.set(element.key, element);
  }
  if (kind === 'text') {
    if (!isText(element.text, LIMITS.text)) throw Error(where + ' needs text');
  } else if (kind === 'field') {
    if (!isText(element.label)) throw Error(where + ' needs a label');
    if (element.type !== undefined && !FIELD_TYPES.includes(element.type)) throw Error(where + ' has an unknown field type');
    if (element.value !== undefined && !isText(String(element.value), LIMITS.text)) throw Error(where + ' value is too long');
    if (element.placeholder !== undefined && !isText(element.placeholder)) throw Error(where + ' placeholder is too long');
  } else if (kind === 'select' || kind === 'choice') {
    if (kind === 'select' && !isText(element.label)) throw Error(where + ' needs a label');
    if (element.label !== undefined && !isText(element.label)) throw Error(where + ' label is too long');
    validateOptions(element.options, where);
    if (element.value !== undefined && !element.options.some((o) => o.id === element.value))
      throw Error(where + ' value is not one of its options');
  } else if (kind === 'checklist') {
    if (element.label !== undefined && !isText(element.label)) throw Error(where + ' label is too long');
    if (element.bind) {
      validateBinding(element.bind, where, catalog);
      if (element.bind.fields.length !== 1) throw Error(where + ' checklist binding needs exactly one label field');
      if (element.items !== undefined) throw Error(where + ' bound checklist cannot also list items');
    } else {
      validateOptions(element.items, where);
      for (const item of element.items)
        if (item.done !== undefined && typeof item.done !== 'boolean') throw Error(where + ' item done must be boolean');
    }
  } else if (kind === 'table') {
    const { columns, rows } = element;
    if (!Array.isArray(columns) || !columns.length || columns.length > LIMITS.columns || !columns.every((c) => isText(c)))
      throw Error(where + ' needs 1 to ' + LIMITS.columns + ' column labels');
    if (element.bind) {
      validateBinding(element.bind, where, catalog);
      if (element.bind.fields.length !== columns.length) throw Error(where + ' binding needs one field per column');
      if (element.rows !== undefined) throw Error(where + ' bound table cannot also list rows');
    } else validateRows(rows ?? [], columns, where);
  } else if (kind === 'html') {
    if (typeof element.html !== 'string' || !element.html.trim() || element.html.length > LIMITS.html)
      throw Error(where + ' needs html of at most ' + LIMITS.html + ' characters');
    if (element.height !== undefined && !(Number.isFinite(element.height) && element.height >= 40 && element.height <= 600))
      throw Error(where + ' height must be 40 to 600');
    // A script makes the element a small program of its own: it runs in the element's frame.
    if (element.script !== undefined && (typeof element.script !== 'string' || !element.script.trim() || element.script.length > LIMITS.html))
      throw Error(where + ' script must be JavaScript of at most ' + LIMITS.html + ' characters');
  } else if (kind === 'progress') {
    if (typeof element.value !== 'number' || element.value < 0 || element.value > 1) throw Error(where + ' value must be 0 to 1');
    if (element.label !== undefined && !isText(element.label)) throw Error(where + ' label is too long');
  } else if (kind === 'list') {
    // A navigation list: entries the user can select, each carrying its own data for the method bound to it.
    if (element.label !== undefined && !isText(element.label)) throw Error(where + ' label is too long');
    if (!Array.isArray(element.items) || !element.items.length || element.items.length > LIMITS.rows) throw Error(where + ' needs 1 to ' + LIMITS.rows + ' items');
    const seen = new Set();
    for (const item of element.items) {
      if (!isRecord(item) || !isText(String(item.id ?? ''), 120) || !String(item.id ?? '') || !isText(item.label, LIMITS.text))
        throw Error(where + ' has an invalid item ' + JSON.stringify(item ?? null).slice(0, 80) + ': give each one an id and a label');
      if (seen.has(String(item.id))) throw Error(where + ' has a duplicate item ' + item.id);
      seen.add(String(item.id));
      if (item.indent !== undefined && ![0, 1, 2, 3].includes(item.indent)) throw Error(where + ' item indent must be 0 to 3');
      if (item.data !== undefined && (!isRecord(item.data) || JSON.stringify(item.data).length > 2000)) throw Error(where + ' item data must be a small object');
      checkClasses(item.class, where + ' item ' + item.id);
    }
  } else if (kind === 'actions') {
    validateOptions(element.buttons, where);
    for (const b of element.buttons) {
      if (b.primary !== undefined && typeof b.primary !== 'boolean') throw Error(where + ' primary must be boolean');
      checkOn(b.on, methods, where + ' button ' + b.id, allowed);
    }
  }
}

// Callers write the same thing in a few common ways; these are folded into the one shape the
// widget uses before it is checked: a lone { kind: 'button' } becomes an actions row (buttons in
// a row are gathered), and options given as plain strings or as { value, label } get ids.
const optionId = (text, index) => {
  const slug = String(text ?? '').trim().replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return /^[A-Za-z]/.test(slug) ? slug : 'option-' + (index + 1) + (slug ? '-' + slug : '');
};
function normalizeOptions(options) {
  if (!Array.isArray(options)) return options;
  return options.map((option, index) => {
    if (typeof option === 'string' || typeof option === 'number') return { id: optionId(option, index), label: String(option) };
    if (!isRecord(option)) return option;
    const { value, text, name, title, ...rest } = option;
    const label = rest.label ?? text ?? name ?? title ?? (value !== undefined ? String(value) : undefined);
    const id = rest.id ?? (value !== undefined ? optionId(value, index) : label !== undefined ? optionId(label, index) : undefined);
    return { ...rest, ...(id !== undefined ? { id: String(id) } : {}), ...(label !== undefined ? { label: String(label) } : {}) };
  });
}
function normalizeSpec(spec) {
  if (!isRecord(spec) || !Array.isArray(spec.elements)) return spec;
  const elements = [];
  for (const raw of spec.elements) {
    if (!isRecord(raw)) { elements.push(raw); continue; }
    if (raw.kind === 'button') {
      const { kind, ...button } = raw;
      const [normal] = normalizeOptions([button]);
      const last = elements.at(-1);
      if (last?.kind === 'actions' && last.gathered) last.buttons.push(normal);
      else elements.push({ kind: 'actions', buttons: [normal], gathered: true });
      continue;
    }
    const element = { ...raw };
    if (['select', 'choice'].includes(element.kind)) {
      const given = element.options;
      element.options = normalizeOptions(given);
      // A value given as the option's own text still selects it.
      if (element.value !== undefined && Array.isArray(given) && !element.options.some((o) => o?.id === element.value)) {
        const at = given.findIndex((o) => o === element.value || o?.value === element.value || o?.label === element.value);
        if (at !== -1) element.value = element.options[at].id;
      }
    }
    if (element.kind === 'checklist' && element.items) element.items = normalizeOptions(element.items);
    if (element.kind === 'actions') element.buttons = normalizeOptions(element.buttons);
    elements.push(element);
  }
  return { ...spec, elements: elements.map(({ gathered, ...element }) => element) };
}

// Returns the keyed elements of a valid spec. With a source catalog, bindings are checked too.
function validateWidget(spec, catalog, allowed = null) {
  if (!isRecord(spec) || !Array.isArray(spec.elements)) throw Error('Widget needs an elements array');
  if (!spec.elements.length || spec.elements.length > LIMITS.elements)
    throw Error('Widget needs 1 to ' + LIMITS.elements + ' elements');
  const keys = new Map();
  const methods = checkMethods(spec.methods, allowed);
  // What a widget made from a template is given: its script reads it as adam.input, its steps as $input.
  if (spec.input !== undefined && (!isRecord(spec.input) || JSON.stringify(spec.input).length > LIMITS.input))
    throw Error('Widget input must be an object of at most ' + LIMITS.input + ' characters as JSON');
  if (spec.permissions !== undefined && (!Array.isArray(spec.permissions) || !spec.permissions.every((name) => PERMISSIONS.includes(name))))
    throw Error('Widget permissions must be a list of: ' + PERMISSIONS.join(', '));
  spec.elements.forEach((element, index) => validateElement(element, index, keys, catalog, methods, allowed));
  return keys;
}

// Values a widget can hold, by key, from its spec: unknown or malformed input is dropped.
function cleanValues(spec, values) {
  const state = {};
  if (!isRecord(values)) return state;
  for (const element of spec.elements) {
    if (!VALUE_KINDS.includes(element.kind) || !Object.hasOwn(values, element.key)) continue;
    const value = values[element.key];
    if (element.kind === 'field') {
      if (isText(String(value ?? ''), LIMITS.text)) state[element.key] = String(value ?? '');
    } else if (element.kind === 'select' || element.kind === 'choice') {
      if (value === null || element.options.some((o) => o.id === value)) state[element.key] = value;
    } else if (element.kind === 'checklist') {
      if (!Array.isArray(value)) continue;
      // A bound checklist's items are source entries, so any string ids are kept.
      state[element.key] = element.bind ? value.filter((id) => isText(id, 200)).slice(0, LIMITS.rows)
        : element.items.map((i) => i.id).filter((id) => value.includes(id));
    }
  }
  return state;
}

function defaultValues(spec) {
  return cleanValues(spec, Object.fromEntries(spec.elements.filter((e) => VALUE_KINDS.includes(e.kind)).map((e) =>
    [e.key, e.kind === 'checklist' ? (e.items ?? []).filter((i) => i.done).map((i) => i.id) : e.value ?? (e.kind === 'field' ? '' : null)])));
}

// A live-state patch from an agent, checked against the spec: progress, rows and text by element key.
function cleanPatch(spec, patch) {
  const keyed = validateWidget(spec);
  const out = {};
  if (isRecord(patch.values)) out.values = cleanValues(spec, patch.values);
  for (const [field, kind, check] of [
    ['progress', 'progress', (v) => typeof v === 'number' && v >= 0 && v <= 1],
    ['text', 'text', (v) => isText(v, LIMITS.text)],
  ]) {
    if (!isRecord(patch[field])) continue;
    out[field] = {};
    for (const [key, value] of Object.entries(patch[field])) {
      const element = keyed.get(key);
      if (!element || element.kind !== kind) throw Error('No ' + kind + ' element with key ' + key);
      if (!check(value)) throw Error('Invalid ' + kind + ' value for ' + key);
      out[field][key] = value;
    }
  }
  if (isRecord(patch.rows)) {
    out.rows = {};
    for (const [key, rows] of Object.entries(patch.rows)) {
      const element = keyed.get(key);
      if (!element || element.kind !== 'table') throw Error('No table element with key ' + key);
      if (element.bind) throw Error('Table ' + key + ' is bound to a source');
      validateRows(rows, element.columns, 'Table ' + key);
      out.rows[key] = rows.map((row) => row.map((cell) => String(cell ?? '')));
    }
  }
  if (patch.status !== undefined) {
    if (!isText(patch.status)) throw Error('Status is too long');
    out.status = patch.status;
  }
  // What a script keeps for itself, in any shape: given whole each time, it replaces what was kept.
  if (patch.data !== undefined) {
    if (!isRecord(patch.data) || JSON.stringify(patch.data).length > LIMITS.data) throw Error('Widget data must be an object of at most ' + LIMITS.data + ' characters as JSON');
    out.data = patch.data;
  }
  return out;
}

function mergeEntry(entry, patch) {
  const next = { ...entry, updatedAt: new Date().toISOString() };
  if (patch.replaceValues) next.values = patch.replaceValues;
  else if (patch.values) next.values = { ...entry.values, ...patch.values };
  for (const field of ['progress', 'rows', 'text']) if (patch[field]) next[field] = { ...(entry[field] ?? {}), ...patch[field] };
  if (patch.status !== undefined) next.status = patch.status;
  if (patch.data !== undefined) next.data = patch.data;
  if (patch.title !== undefined) next.title = patch.title;
  if (patch.responses) next.responses = patch.responses;
  return next;
}

function freshEntry(panel) {
  return { id: widgetIdOf(panel), kind: 'widget', title: panel.config.title, values: defaultValues(panel.config.spec),
    status: '', progress: {}, rows: {}, text: {}, responses: [], updatedAt: new Date().toISOString() };
}

// A short, spoken-friendly description of what the user did, for the voice agent.
function describeResponse(panel, action, values) {
  const parts = [];
  for (const element of panel.config.spec.elements) {
    if (!VALUE_KINDS.includes(element.kind) || !Object.hasOwn(values, element.key)) continue;
    const value = values[element.key];
    const name = element.label || element.key;
    if (element.kind === 'checklist') {
      const labels = element.bind ? value : element.items.filter((i) => value.includes(i.id)).map((i) => i.label);
      parts.push(name + ': ' + (labels.length ? labels.join(', ') + ' done' : 'nothing done'));
    } else if (element.kind === 'select' || element.kind === 'choice') {
      const option = element.options.find((o) => o.id === value);
      parts.push(name + ': ' + (option ? option.label : 'no choice'));
    } else if (value !== '') parts.push(name + ': ' + value);
  }
  const actionLabel =
    panel.config.spec.elements.find((e) => e.kind === 'actions')?.buttons.find((b) => b.id === action)?.label ?? action;
  return (
    'ADAM_WIDGET ' +
    JSON.stringify({ panelId: panel.id, title: panel.config.title, action, actionLabel, values }) +
    ' — In the widget "' + panel.config.title + '" the user ' +
    (action === 'change' ? 'changed values' : 'pressed "' + actionLabel + '"') +
    (parts.length ? ' (' + parts.join('; ') + ')' : '') + '.'
  );
}

const widgetSource = (scope) => ({
  id: SOURCE_ID,
  scope,
  schemaId: 'widget/v1',
  fields: { widget: { required: ['title', 'values', 'status', 'updatedAt'], optional: ['progress', 'rows', 'text', 'responses', 'data'] } },
  validateEntry: (entry) => isRecord(entry) && entry.kind === 'widget' && isText(entry.title) && isRecord(entry.values) &&
    isText(entry.status) && typeof entry.updatedAt === 'string' &&
    ['progress', 'rows', 'text', 'data'].every((f) => entry[f] === undefined || isRecord(entry[f])) &&
    (entry.responses === undefined || Array.isArray(entry.responses)),
});

function registerWidgetCommands({ add: register, canvas, save, voice, send, geometry = () => null, sources, scope, host, user = { id: 'local-owner', kind: 'user' },
  runAction = async (name) => { throw Error('No workspace actions are available to widgets here (' + name + ')'); }, grantsFor = () => null, types = null, libraries = null }) {
  // Who made a widget decides what it may call: it acts with its author's tools.
  const authorOf = (principal) => (principal?.kind === 'worker' ? 'worker' : principal?.kind === 'voice' ? 'voice' : principal?.id === user.id ? 'owner' : 'client');
  // Who a widget's spec is from, as kept in its config: an outside client the owner shared with is
  // kept by its id, so its widget acts inside that client's scope and no further.
  const stampOf = (principal) => ({ by: authorOf(principal), ...(principal?.kind === 'worker' ? { runId: principal.runId } : {}),
    ...(principal?.kind === 'client' && principal.clientId ? { clientId: principal.clientId } : {}) });
  const grantsOf = (principal) => grantsFor(authorOf(principal), stampOf(principal));
  // Handlers are kept by name too, so one widget command can use another (a method reporting a press).
  const handlers = new Map();
  const add = (name, fields, required, fn, ...rest) => { handlers.set(name, fn); return register(name, fields, required, fn, ...rest); };
  // Widget types: named sets of methods a widget can take by saying type: 'name'. A method the
  // widget defines itself wins over one of the same name from its type. A type with elements is a
  // template: a spec that gives no elements of its own takes the type's (and its libraries), so
  // a second widget of the kind is { type, input } and no more. The widget keeps its own copy,
  // as it does of the methods: defining the type again changes widgets made afterwards.
  const withType = (spec) => {
    if (!isRecord(spec) || spec.type === undefined) return spec;
    const type = types?.get(spec.type);
    if (!type) throw Error('Unknown widget type ' + JSON.stringify(spec.type) + '. Types: ' + ([...(types?.keys() ?? [])].join(', ') || 'none; define one with widget.define'));
    return { ...spec, methods: { ...(type.methods ?? {}), ...(spec.methods ?? {}) },
      ...(spec.elements === undefined && type.elements ? { elements: structuredClone(type.elements) } : {}),
      ...(spec.libraries === undefined && type.libraries ? { libraries: [...type.libraries] } : {}),
      ...(spec.permissions === undefined && type.permissions ? { permissions: [...type.permissions] } : {}) };
  };
  const catalog = () => { try { return sources.list(user, scope); } catch { return undefined; } };
  const str = { type: 'string' }, obj = { type: 'object' }, int = { type: 'integer' }, num = { type: 'number' };
  sources.registerSource(widgetSource(scope));
  sources.registerSignal(RESPONDED, (f) => f.scope.workspaceId === scope.workspaceId && f.subject.kind === 'panel' &&
    typeof f.subject.id === 'string' && isRecord(f.payload) && isKey(f.payload.action) && isRecord(f.payload.values));
  const entries = () => new Map(sources.entries(SOURCE_ID).map((entry) => [entry.id, entry]));
  const apply = (changes) => sources.apply(SOURCE_ID, { batchId: randomUUID(), changes });
  const widgets = (doc) => doc.panels.filter((p) => p.kind === 'widget');
  const viewsForRun = (panels, runId) => panels.filter((panel) => (panel.mountedByRunId ?? panel.config.runId) === runId);
  const createdAt = new Map();   // panelId -> when this run created it, to recognise a request sent twice
  const sameSpec = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // One live entry per widget resource. Removing one placement keeps the entry while another
  // placement references it. Runs after every document save.
  function reconcile() {
    // Every widget of the open book counts, whatever chapter it is in.
    const doc = canvas.panels ? { panels: canvas.panels() } : canvas.read();
    const known = entries();
    const present = new Map(widgets(doc).map((panel) => [widgetIdOf(panel), panel]));
    const changes = [
      ...[...known.keys()].filter((id) => !present.has(id)).map((entryId) => ({ op: 'remove', entryId })),
      ...[...present].filter(([id]) => !known.has(id)).map(([, panel]) => ({ op: 'add', entry: freshEntry(panel) })),
    ];
    if (changes.length) apply(changes);
    return changes.length;
  }
  if (canvas.widgetStates) require('./widget-rows.cjs').restoreWidgetRows({
    canvas, sources, sourceId: SOURCE_ID, freshEntry,
    placements: new Map(widgets({ panels: canvas.panels() }).map(panel => [widgetIdOf(panel), panel])),
  });
  reconcile();

  // Panel-targeted document edits: retry on a revision conflict since the edit only touches one panel.
  // skip(result): the edit found nothing to change, so nothing is saved.
  async function change(edit, skip = () => false) {
    for (let attempt = 0; ; attempt++) {
      const doc = canvas.read();
      const result = edit(doc);
      if (skip(result)) return result;
      try {
        await save({ baseRevision: doc.revision, canvas: doc });
        return result;
      } catch (error) {
        if (attempt >= 3 || !/conflict|revision/i.test(error.message)) throw error;
      }
    }
  }
  const findPanel = (doc, id) => {
    // A widget in another chapter of the book can still be read and given state.
    const panel = doc.panels.find((p) => p.id === id && p.kind === 'widget') ?? canvas.panels?.().find((p) => p.id === id && p.kind === 'widget');
    if (!panel) throw Error('Unknown widget');
    return panel;
  };
  // For a change to the document: only the open chapter's document is saved, so a widget in another
  // chapter is refused by name rather than changed in a copy that is never written.
  const findHere = (doc, id) => {
    const panel = doc.panels.find((p) => p.id === id && p.kind === 'widget');
    if (panel) return panel;
    findPanel(doc, id);
    throw Object.assign(Error('This widget is in another chapter of the book. Open its chapter first (chapter.open), then change it.'), { code: 'WIDGET_IN_OTHER_CHAPTER' });
  };
  const describe = (panel) => {
    const live = entries().get(widgetIdOf(panel)) ?? freshEntry(panel);
    return { panelId: panel.id, widgetId: widgetIdOf(panel), title: panel.config.title, spec: panel.config.spec, placement: panel.placement,
      values: live.values, progress: live.progress ?? {}, rows: live.rows ?? {}, text: live.text ?? {}, data: live.data ?? {},
      status: live.status, responses: live.responses ?? [], updatedAt: live.updatedAt };
  };
  function setLive(panel, patch) {
    const current = entries().get(widgetIdOf(panel)) ?? freshEntry(panel);
    const next = mergeEntry(current, patch);
    apply([{ op: entries().has(widgetIdOf(panel)) ? 'update' : 'add', entry: next }]);
    return next;
  }

  // Workers may only touch widgets their own run, its parent run or an earlier run of the same
  // task created (principal.owns), and a bounded number.
  const worker = (principal) => principal?.kind === 'worker' ? principal : null;
  function assertOwner(panel, principal) {
    const w = worker(principal);
    if (w && panel.config.runId !== w.runId && panel.config.runId !== w.parentRunId && !w.owns?.(panel.config.runId)) throw Error('Widget belongs to another assignment');
  }
  add(
    'widget.create',
    { title: str, spec: obj, place: obj, panelId: str, pinned: { type: 'boolean' } },
    ['title', 'spec'],
    async (a, principal) => {
      if (!isText(a.title)) throw Error('Widget title is too long');
      const spec = withType(normalizeSpec(a.spec));
      const stamp = stampOf(principal);
      validateWidget(spec, catalog(), grantsOf(principal));
      libraries?.check(spec.libraries);
      const w = worker(principal);
      const same = (panel) => panel.kind === 'widget' && panel.config.title === a.title && sameSpec(panel.config.spec, spec) &&
        (!w || panel.config.runId === w.runId);
      const existing = (panel) => ({ panelId: panel.id, widgetId: widgetIdOf(panel), created: false, existing: true,
        note: 'This widget already exists; nothing was added. Use widget.replace to change it.' });
      // Everything up to here fails without touching anything. From here on the widget either
      // exists and is reported with its id, or it does not and the error says so.
      const result = await change((doc) => {
        const id = a.panelId || 'panel.widget.' + randomUUID();
        const taken = doc.panels.find((p) => p.id === id);
        // Creating the same widget again under the same id is a retry, not an error.
        if (taken && same(taken)) return { panel: taken, already: true, unchanged: true };
        if (taken) throw Error('widget.create: a panel with id ' + id + ' already exists with a different title or spec. Nothing was created. Use widget.replace to change it, or widget.close first.');
        const all = widgets({ panels: canvas.panels?.() ?? doc.panels });
        if (all.some((panel) => widgetIdOf(panel) === id)) throw Error('A widget with ID ' + id + ' still has a placement. Use widget.mount to place another view.');
        // Without an id, an identical widget made a moment ago is the same request sent twice.
        const twin = !a.panelId && widgets(doc).find((p) => same(p) && Date.now() - (createdAt.get(p.id) ?? 0) < RETRY_WINDOW_MS);
        if (twin) return { panel: twin, already: true, unchanged: true };
        if (w && viewsForRun(all, w.runId).length >= LIMITS.perRun)
          throw Error('This assignment already has ' + LIMITS.perRun + ' widgets');
        const panel = { id, widgetId: id, kind: 'widget', config: { title: a.title, spec, ...stamp }, placement: { kind: 'page' } };
        doc.panels.push(panel);
        return { panel, box: placedOn('widget.create', doc, panel, a) };
      }, (result) => result.unchanged);
      if (result.already) return existing(result.panel);
      createdAt.set(result.panel.id, Date.now());
      const created = { panelId: result.panel.id, widgetId: widgetIdOf(result.panel), created: true, createdAt: new Date().toISOString(), ...result.box };
      // The widget is on the canvas. Saving the document already gives it its live-state row;
      // if that row is somehow missing it is added here, and a failure to do so is reported
      // as a warning on a successful create, never as a failed one.
      try {
        if (!entries().has(result.panel.id)) apply([{ op: 'add', entry: freshEntry(result.panel) }]);
      } catch (error) {
        try { reconcile(); } catch {}
        if (!entries().has(result.panel.id)) return { ...created, warning: 'The widget was created, but its live state could not be set up: ' + error.message + '. widget.read ' + result.panel.id + ' shows its current state.' };
      }
      return created;
    },
    'Show an interactive widget on the user\'s canvas (for something live or interactive: values that update, a form, a chart, buttons; a report, a summary or any text for the user to read is not a widget: write it on the page with canvas.write): text, input fields, a select, a single choice, a checklist, a table, a progress bar, action buttons, and html (markup or SVG; with a script, it runs in an isolated frame and calls the workspace with its author\'s tools). Give nothing inside an html element a height limit with its own scrolling (max-height with overflow): the frame is as tall as its content and the panel is what the user resizes and scrolls. Give text, table and progress elements a key to update them later with widget.set. A table or checklist may instead carry bind: { sourceId, fields, entryKinds?, where?, order?, limit? } to fill itself live from a registered source (see sources.list). A list element is a navigation list of items { id, label, indent, data }. For anything beyond the built-in elements, an html element may carry script: JavaScript that runs in that element\'s own frame, draws there freely and calls workspace tools with await adam.call(name, args), using your own tools (see widget.actions). A scripted widget can use external libraries for charts, graphs, diagrams and other visualisations: give the spec libraries: ["name@version", …] naming installed libraries exactly (library.list; ask for a new one with library.request, which the user approves once). They are loaded from Adam before your script runs, with no network: a classic (UMD) script defines its global as usual, an ES module is imported, a stylesheet applies, and the script also receives them as its third argument, libraries[name] (the module namespace, so .default for a default export, or the global the script defined). Draw into root, size to root.clientWidth and follow width changes with a ResizeObserver, since the panel can be resized; call adam.resize() after drawing. Libraries that fetch their own files at run time (fonts, workers, lazy chunks) or use eval cannot load them. To make several widgets of one kind, save the elements once as a template with widget.define { type, elements, methods?, libraries? } and create each with spec { type, input }: the script reads input as adam.input (widget.actions lists the templates that exist). Behaviour without script: spec.methods names lists of steps ({ call: a workspace action, args }, { set: the widget\'s own state }, { report: an action id }), and any element, list or button binds events to them with on: { click: "method" } (or change, for fields), or directly to a step. A step\'s args may use $item.…, $event.…, $state.… and $result.…; widget.actions describes steps, scripts and the tools available, and widget.classes the shared CSS classes an element can carry in class. Returns the panelId and created: true. It is safe to retry: give panelId (your own id, such as panel.widget.index) and a second call with the same title and spec returns the existing widget with created: false; without an id, an identical widget made in the last minute is returned the same way. If a call ever fails, widget.list shows what exists. Where it goes: it is a block of the page. With nothing given, where there is room on the page showing (the next page when it has none), ' + P.DEFAULT_WIDTH.widget + ' wide. Give place { x, y, width } (' + P.UNITS + '; also page or pageId) to put it there: the blocks in its way make way (madeWay says which moved and where to); a place past the page\'s edge or over a pinned widget is refused. pinned true floats it over every page instead (place x, y, width optional), and the blocks under it make way on every page. The answer has its page and rect. canvas.place moves it later. Adam reports what the user does in it (ADAM_WIDGET notes for the voice agent; the widget.responded signal for everyone else).',
  );
  add('widget.mount', { panelId: str, widgetId: str, newPanelId: str, pinned: { type: 'boolean' }, place: obj }, [], async (a, principal) => {
    if (!a.panelId === !a.widgetId) throw Error('widget.mount: give panelId (a view of the widget) or widgetId (any widget of the book, widget.list { book: true }), one of them');
    const id = a.newPanelId ?? 'panel.widget.' + randomUUID();
    const result = await change((doc) => {
      // (A widget whose views were all closed is still the book's: its definition is kept.)
      const kept = a.widgetId ? (canvas.widgetResources?.() ?? []).find((item) => item.widgetId === a.widgetId) : null;
      if (a.widgetId && !kept) throw Error('widget.mount: the book has no widget ' + a.widgetId + ' (widget.list { book: true } lists them)');
      const original = a.panelId ? findPanel(doc, a.panelId) : { kind: 'widget', id: a.widgetId, widgetId: a.widgetId, config: kept.config };
      if (a.panelId) assertOwner(original, principal);
      const widgetId = widgetIdOf(original);
      const all = canvas.panels?.() ?? doc.panels;
      const taken = all.find((panel) => panel.id === id);
      if (taken) {
        if (taken.kind !== 'widget' || widgetIdOf(taken) !== widgetId) throw Error('A different panel already uses ' + id);
        return { panelId: id, widgetId, created: false };
      }
      const w = worker(principal);
      if (w && viewsForRun(widgets({ panels: all }), w.runId).length >= LIMITS.perRun)
        throw Error('This assignment already has ' + LIMITS.perRun + ' widgets');
      const panel = { id, widgetId, ...(w && { mountedByRunId: w.runId }), kind: 'widget', config: structuredClone(original.config), placement: { kind: 'page' } };
      doc.panels.push(panel);
      return { panelId: id, widgetId, created: true, ...placedOn('widget.mount', doc, panel, a) };
    }, (found) => !found.created);
    return result;
  }, 'Place another view of an existing widget on the current page, or pin it to the workspace. panelId identifies an existing view; or give widgetId for any widget of the book, a closed one too (widget.list { book: true }). The new panelId has its own layout and shares the original widgetId, definition and live values. place { x, y, width } puts it at a place on the page, where what is in its way makes way, as widget.create; without, where there is room on the page showing. Give newPanelId to retry safely.');

  // widget.set, widget.read and widget.replace mean "this widget" unless they name another.
  const aboutItself = (name, args, panel) => (['widget.set', 'widget.read', 'widget.replace'].includes(name) && args?.panelId === undefined ? { ...args, panelId: panel.id } : args ?? {});
  // A call made by a widget's own script, from its frame: run with its author's tools.
  add('widget.call', { panelId: str, name: str, args: obj }, ['panelId', 'name'], async (a) => {
    const panel = findPanel(canvas.read(), a.panelId);
    if (!panel.config.spec.elements.some((element) => element.kind === 'html' && element.script)) throw Error('widget.call: widget ' + a.panelId + ' has no script');
    return runAction(a.name, aboutItself(a.name, a.args, panel), panel);
  }, 'A call from a widget\'s script. For the user interface only.');
  // An event fired in a widget: run what it is bound to, as that widget.
  add(
    'widget.invoke',
    { panelId: str, element: int, event: str, itemId: str, value: {} },
    ['panelId', 'element', 'event'],
    async (a) => {
      const panel = findPanel(canvas.read(), a.panelId);
      const { spec } = panel.config;
      const element = spec.elements[a.element];
      if (!element) throw Error('widget.invoke: widget ' + a.panelId + ' has no element ' + a.element);
      if (!WIDGET_EVENTS.includes(a.event)) throw Error('widget.invoke: unknown event ' + a.event);
      // The item that triggered it: a list entry, a button, an option, or the element itself.
      const pool = element.kind === 'list' ? element.items : element.kind === 'actions' ? element.buttons : element.options ?? element.items ?? [];
      const item = a.itemId !== undefined ? pool.find((entry) => String(entry.id) === a.itemId) : undefined;
      if (a.itemId !== undefined && !item) throw Error('widget.invoke: element ' + a.element + ' has no item ' + a.itemId);
      const binding = (element.kind === 'actions' ? item?.on?.[a.event] : undefined) ?? element.on?.[a.event];
      if (binding === undefined) throw Error('widget.invoke: nothing is bound to ' + a.event + ' on element ' + a.element + ' of ' + a.panelId);
      const live = entries().get(widgetIdOf(panel)) ?? freshEntry(panel);
      const scopeFor = { item: item ?? { id: element.key, label: element.label ?? element.text }, event: { type: a.event, value: a.value, element: a.element, key: element.key },
        state: { ...live.values, status: live.status }, widget: { panelId: panel.id, title: panel.config.title }, input: spec.input ?? {} };
      return runBinding({ binding, methods: spec.methods ?? {}, scope: scopeFor, act: {
        // A widget acts on itself only: its own id is put on widget.set and widget.read.
        call: (name, args) => runAction(name, aboutItself(name, args, panel), panel),
        set: (patch) => { setLive(panel, cleanPatch(spec, patch)); return { set: true }; },
        report: (action) => handlers.get('widget.respond')({ panelId: panel.id, action, values: {} }),
      } });
    },
    'Run what a widget event is bound to. For the user interface only.',
  );
  add('widget.actions', {}, [], (_a, principal) => ({ events: WIDGET_EVENTS, calls: [...(grantsOf(principal) ?? [])].sort(),
    callsNote: 'A widget you create can call exactly the tools you can. In a script: await adam.call(name, args).',
    script: 'An html element may carry script: JavaScript run in the element\'s own frame with (adam, root). adam.call(name, args) calls a workspace tool; adam.state and adam.setState(patch) are the widget\'s own state, where data is the script\'s own memory in any shape (adam.setState({ data }), read back as adam.state.data once "state" is followed); adam.on("close", fn) runs as the frame goes (a page turn, a close), in time to keep what matters with adam.setState; adam.display("full") puts the widget over the whole window and adam.display("page") back (full only from a click or key handler; the user leaves with Escape; adam.on("display", fn) tells { mode }); adam.copy(text) puts text on the clipboard, from a click or key handler, when the spec declares permissions: ["clipboard"]; adam.on("source:<sourceId>", fn) follows a source, adam.on("event:<type>", fn) a workspace event such as canvas.updated, adam.on("state", fn) its own state; adam.resize() fits the frame to its content. root is the element holding your html. The script\'s third argument, libraries, holds the libraries the spec declares in libraries: ["name@version"] (see library.list).',
    steps: ['{ call: <one of calls>, args: {…} }', '{ set: { values, status, text, progress, rows } }', '{ report: <action id> }'],
    templates: 'A string that is exactly $item.x, $event.x, $state.x, $result.x, $widget.x or $input.x becomes that value; {{item.x}} inside a string is filled in.',
    types: [...(types?.entries() ?? [])].map(([name, type]) => ({ type: name, methods: Object.keys(type.methods ?? {}),
      ...(type.elements ? { template: true, elements: type.elements.length, ...(type.libraries?.length ? { libraries: type.libraries } : {}) } : {}) })),
    typesNote: 'A type marked template has elements of its own: widget.create { title, spec: { type, input } } makes a widget of it without writing the elements again. Its script reads the input as adam.input.' }),
  'What a widget can do by itself: the events an element can bind, the workspace actions a method may call, the step and template syntax, and the widget types that exist.');
  add('widget.classes', {}, [], () => sharedClasses().classes,
    'The shared CSS classes of Adam, each with its purpose. Put their names in the class of a widget element or list item, or on elements inside an html element (scripted or not), where they render exactly as on the page. They cover text roles, emphasis, state (h-ok, h-warn, h-bad, h-quiet), layout, density (h-compact), surfaces, composites (h-stat, h-kv, h-table, h-toolbar, h-badge, h-progress), controls and navigation; modifiers combine, as in "h-chip h-warn" or "h-badge h-ok". Inside an html element the design tokens are CSS variables as well, for anything the classes do not cover: colours var(--ink), var(--ink-soft), var(--quiet), var(--faint), var(--well), var(--hairline), var(--ok), var(--warn), var(--bad); type var(--serif), var(--sans), var(--mono), var(--size-small) to var(--size-display); space var(--space-1) to var(--space-9); radii var(--radius-s), var(--radius-m).');
  add('widget.define', { type: str, methods: obj, elements: { type: 'array' }, libraries: { type: 'array' }, permissions: { type: 'array' } }, ['type'], (a) => {
    if (!types) throw Error('widget.define: widget types are not available here');
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(a.type)) throw Error('widget.define: type needs a short name');
    if (a.methods === undefined && a.elements === undefined) throw Error('widget.define: give methods, elements, or both');
    if (a.elements === undefined && (a.libraries !== undefined || a.permissions !== undefined)) throw Error('widget.define: libraries and permissions go with elements');
    checkMethods(a.methods);
    const type = { ...(a.methods ? { methods: a.methods } : {}) };
    if (a.elements !== undefined) {
      // A template is checked as the widget it will be, so a mistake shows when it is defined.
      const spec = normalizeSpec({ elements: a.elements, ...(a.methods ? { methods: a.methods } : {}), ...(a.permissions ? { permissions: a.permissions } : {}) });
      validateWidget(spec, catalog());
      libraries?.check(a.libraries);
      type.elements = spec.elements;
      if (a.libraries?.length) type.libraries = a.libraries;
      if (a.permissions?.length) type.permissions = a.permissions;
    }
    types.set(a.type, type);
    return { type: a.type, methods: Object.keys(a.methods ?? {}), ...(type.elements ? { template: true, elements: type.elements.length } : {}) };
  }, 'Define a widget type that any widget can take by giving type in its spec: a named set of methods, or with elements a whole template (elements, their scripts, methods and libraries). A widget of a template is widget.create { title, spec: { type, input } }: it takes the template\'s elements, and its script reads the input object as adam.input (steps as $input.x), so the same quiz, chart or exercise is made again with new data and no new code. Write the script to draw from adam.input. Defining the same type again replaces it for widgets created afterwards.');
  add(
    'widget.set',
    { panelId: str, values: obj, progress: obj, rows: obj, text: obj, status: str, data: obj },
    ['panelId'],
    (a, principal) => {
      const panel = findPanel(canvas.read(), a.panelId);
      assertOwner(panel, principal);
      const patch = cleanPatch(panel.config.spec, a);
      const next = setLive(panel, patch);
      return { panelId: panel.id, updatedAt: next.updatedAt };
    },
    'Update a widget live without changing its layout: preset values by key, progress (0 to 1) by element key, table rows by element key, text by element key, or a status line. data is an object in any shape that the widget keeps as it is (a script\'s own memory: adam.state.data; at most ' + LIMITS.data + ' characters as JSON), replaced whole each time. The view updates in place.',
  );
  add(
    'widget.replace',
    { panelId: str, title: str, spec: obj, state: obj },
    ['panelId'],
    async (a, principal) => {
      if (a.spec) { a = { ...a, spec: withType(normalizeSpec(a.spec)) }; validateWidget(a.spec, catalog(), grantsOf(principal)); libraries?.check(a.spec.libraries); }
      if (a.title !== undefined && !isText(a.title)) throw Error('Widget title is too long');
      assertOwner(findPanel(canvas.read(), a.panelId), principal);
      const panel = await change((doc) => {
        const target = findHere(doc, a.panelId);
        if (a.title !== undefined) target.config.title = a.title;
        // A new spec is its writer's: the widget acts with the tools of whoever wrote what it runs,
        // never with those of an earlier author.
        if (a.spec) {
          const { by: _by, runId: _runId, clientId: _clientId, ...kept } = target.config;
          target.config = { ...kept, spec: a.spec, ...stampOf(principal) };
        }
        for (const other of widgets(doc)) if (widgetIdOf(other) === widgetIdOf(target)) other.config = target.config;
        return structuredClone(target);
      });
      const live = entries().get(widgetIdOf(panel)) ?? freshEntry(panel);
      const values = a.spec ? cleanValues(panel.config.spec, { ...defaultValues(panel.config.spec), ...live.values, ...(a.state ?? {}) })
        : cleanValues(panel.config.spec, { ...live.values, ...(a.state ?? {}) });
      setLive(panel, { [a.spec ? 'replaceValues' : 'values']: values, ...(a.title !== undefined ? { title: a.title } : {}) });
      return describe(panel);
    },
    'Replace a widget\'s title or spec (its structure). For live values, progress, rows or text use widget.set instead.',
  );
  add('widget.read', { panelId: str }, ['panelId'], (a) => describe(findPanel(canvas.read(), a.panelId)),
    'Read a widget: its spec, placement, live values, progress, rows, text, status and the most recent responses.');
  add('widget.list', { book: { type: 'boolean' } }, [], (a = {}) => {
    const live = entries();
    if (a.book) {
      // Every widget the book has, once each: placed in any chapter, or with no view left (closed).
      const views = (canvas.panels?.() ?? canvas.read().panels).filter((panel) => panel.kind === 'widget');
      const kept = canvas.widgetResources?.() ?? views.map((panel) => ({ widgetId: widgetIdOf(panel), config: panel.config }));
      return kept.map((item) => {
        const view = views.find((panel) => widgetIdOf(panel) === item.widgetId);
        return { widgetId: item.widgetId, ...(view ? { panelId: view.id } : { placed: false }), title: item.config?.title, status: live.get(item.widgetId)?.status ?? '' };
      });
    }
    return widgets(canvas.read()).map(panel => ({
      panelId: panel.id, widgetId: widgetIdOf(panel), title: panel.config.title, status: live.get(widgetIdOf(panel))?.status ?? '',
    }));
  }, 'List widget IDs, titles and status: of the chapter showing, or with book true every widget of the book, once each, including those whose views were all closed (placed: false; no panelId). Use widget.read for the spec, placement, live values and responses; widget.mount places another view of one (by widgetId for one with no view).');
  add('widget.close', { panelId: str }, ['panelId'], async (a, principal) => {
    assertOwner(findPanel(canvas.read(), a.panelId), principal);
    await change((doc) => {
      findHere(doc, a.panelId);
      P.removePanel(doc, a.panelId);
    });
    reconcile();
    return { closed: a.panelId };
  }, 'Remove a widget from the canvas.');
  // Wait for the user's next response: anything already recorded since `since` is returned at
  // once; otherwise a live subscription on widget.responded resolves the first matching signal
  // or the call times out. Workers only see responses to widgets their run (or parent) owns.
  const responseOf = (event) => ({ panelId: event.subject.id, action: event.payload.action, values: event.payload.values,
    at: event.utcTime, eventId: event.eventId, ...(event.cursor ? { cursor: event.cursor } : {}) });
  add(
    'widget.await',
    { panelId: str, since: str, timeoutMs: int },
    [],
    (a, principal, context) => {
      const w = worker(principal);
      const doc = canvas.read();
      if (a.panelId) assertOwner(findPanel(doc, a.panelId), principal);
      const mine = (panelId) => {
        if (!w) return true;
        const panel = doc.panels.find((p) => p.id === panelId);
        return Boolean(panel && (panel.config.runId === w.runId || panel.config.runId === w.parentRunId));
      };
      const selector = { scope, types: [RESPONDED], ...(a.panelId ? { subject: { kind: 'panel', id: a.panelId } } : {}) };
      const timeout = Math.min(w ? 25000 : 120000, Math.max(100, a.timeoutMs ?? 20000));
      const waited = held('timeoutMs', a.timeoutMs, a.timeoutMs === undefined ? undefined : timeout, 'a wait is 100 ms to ' + (w ? 25 : 120) + ' s; call again to wait longer');
      if (a.since) {
        if (!Number.isFinite(Date.parse(a.since))) throw Error('Invalid since time');
        const earlier = sources.recent(user, { selector, since: a.since, limit: 50 }).reverse().find((e) => mine(e.subject.id));
        if (earlier) return { response: responseOf(earlier), timedOut: false };
      }
      return new Promise((resolve) => {
        let done = false;
        let timer;
        let unsubscribe = () => {};
        const finish = (result) => { if (done) return; done = true; clearTimeout(timer); unsubscribe(); resolve({ ...result, ...(waited.length ? { changes: waited } : {}) }); };
        unsubscribe = sources.subscribe(user, { selector, start: { mode: 'live' } }, (frame) => {
          if (frame.kind === 'event' && mine(frame.event.subject.id)) finish({ response: responseOf(frame.event), timedOut: false });
          else if (frame.kind === 'revoked') finish({ response: null, timedOut: false, revoked: true });
        });
        timer = setTimeout(() => finish({ response: null, timedOut: true }), timeout);
        context?.signal?.addEventListener('abort', () => finish({ response: null, timedOut: true, cancelled: true }), { once: true });
        timer.unref?.();
      });
    },
    'Wait for the user to act on a widget (optionally one panelId): returns the next button press with its values, or timedOut after timeoutMs (default 20 s). Pass since (the createdAt of widget.create, or the at of the last response) so a response that already happened is returned immediately.',
  );
  add('widget.respond', { panelId: str, action: str, values: obj }, ['panelId', 'action'], (a) => {
    if (!isKey(a.action) && a.action !== 'change') throw Error('Invalid widget action');
    const panel = findPanel(canvas.read(), a.panelId);
    const current = entries().get(widgetIdOf(panel)) ?? freshEntry(panel);
    const values = cleanValues(panel.config.spec, { ...current.values, ...(a.values ?? {}) });
    const patch = { values };
    if (a.action !== 'change') {
      patch.responses = [...(current.responses ?? []), { action: a.action, values, at: new Date().toISOString() }].slice(-LIMITS.responses);
    }
    sources.transaction(() => {
      setLive(panel, patch);
      if (a.action !== 'change')
        sources.publish(host, { type: RESPONDED, scope, subject: { kind: 'panel', id: panel.id }, payload: { action: a.action, values } });
    });
    if (a.action !== 'change') voice?.note(describeResponse(panel, a.action, values));
    return { recorded: true };
  }, 'Record what the user did in a widget.');

  return { reconcile, SOURCE_ID };
}

module.exports = { normalizeSpec, validateWidget, cleanValues, cleanPatch, describeResponse, registerWidgetCommands, SOURCE_ID, RESPONDED };
