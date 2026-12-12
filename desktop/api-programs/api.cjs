// API connections learned from the browser. From a session's recorded traffic an agent drafts a
// contract (base URL, how it authenticates, its endpoints); the user reviews and approves it.
// A program is a declared call through that contract: no code is generated or executed, Adam
// makes the request itself, takes the credential from the Secrets Wallet at that moment, and
// publishes what comes back as entries of a source, so changes arrive as signals.
const { documentOf } = require('../books/librorum-file.cjs');
const { randomUUID } = require('node:crypto');
const { compileCron } = require('../schedules.js');
const { MARK, redactJson, authLike } = require('../browser/browser-devtools.cjs');
const { fill } = require('../value-template.cjs');

const ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const AUTH = ['none', 'bearer', 'header', 'basic', 'query', 'session'];
const SESSION_AS = ['bearer', 'header', 'cookie'];
const SESSION_TTL = 30 * 60 * 1000;
// One Set-Cookie line as a cookie to keep: { name, value, path?, domain?, expires? (seconds), secure?, httpOnly? }.
function setCookie(line) {
  const [pair, ...attributes] = String(line).split(';').map((part) => part.trim());
  const at = pair.indexOf('=');
  if (at < 1) return null;
  const cookie = { name: pair.slice(0, at), value: pair.slice(at + 1) };
  for (const attribute of attributes) {
    const [key, ...rest] = attribute.split('=');
    const value = rest.join('=');
    const name = key.toLowerCase();
    if (name === 'path') cookie.path = value;
    else if (name === 'domain') cookie.domain = value;
    else if (name === 'secure') cookie.secure = true;
    else if (name === 'httponly') cookie.httpOnly = true;
    else if (name === 'max-age' && Number.isFinite(Number(value))) cookie.expires = Math.floor(Date.now() / 1000) + Number(value);
    else if (name === 'expires' && cookie.expires === undefined && Number.isFinite(Date.parse(value))) cookie.expires = Math.floor(Date.parse(value) / 1000);
  }
  return cookie;
}
const LIMITS = { apis: 40, endpoints: 60, programs: 60, fields: 12, entries: 500, response: 2 * 1024 * 1024, preview: 12000, timeoutMs: 20000 };
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const get = (value, pathText) => (pathText ? String(pathText).split('.').reduce((at, key) => (at == null ? undefined : at[key]), value) : value);

// ----- reading recorded traffic
const VARIABLE = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}|(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,})$/i;
const template = (pathname) => pathname.split('/').map((part) => (VARIABLE.test(part) ? '{id}' : part)).join('/');
function shape(value, depth = 0) {
  if (value === MARK) return 'redacted';
  if (Array.isArray(value)) return value.length ? [shape(value[0], depth + 1)] : [];
  if (value && typeof value === 'object') {
    if (depth >= 4) return 'object';
    return Object.fromEntries(Object.entries(value).slice(0, 30).map(([key, item]) => [key, shape(item, depth + 1)]));
  }
  return value === null ? 'null' : typeof value;
}
const parse = (body) => { try { return redactJson(JSON.parse(body)); } catch { return undefined; } };
// Group a session's API calls by method and path template, with the shapes that were seen.
function observed(entries, { host } = {}) {
  const groups = new Map();
  for (const entry of entries) {
    let url;
    try { url = new URL(entry.url); } catch { continue; }
    const api = ['XHR', 'Fetch'].includes(entry.type) || /json/i.test(entry.mimeType ?? '');
    if (!api || (host && url.host !== host)) continue;
    const key = entry.method + ' ' + url.origin + template(url.pathname);
    const group = groups.get(key) ?? { method: entry.method, origin: url.origin, path: template(url.pathname), calls: 0, statuses: new Set(), query: new Set(), auth: new Set() };
    groups.set(key, group);
    group.calls++;
    if (entry.signIn || authLike(entry)) group.signIn = true;
    if (entry.status !== undefined) group.statuses.add(entry.status);
    for (const name of url.searchParams.keys()) group.query.add(name);
    for (const [name, value] of Object.entries(entry.requestHeaders ?? {})) {
      if (/^authorization$/i.test(name)) group.auth.add('authorization header (' + (/^(\w+)\s/.exec(value)?.[1] ?? 'value') + ')');
      else if (/^(x-api-key|x-auth-token)$/i.test(name)) group.auth.add('header ' + name.toLowerCase());
      else if (/^cookie$/i.test(name)) group.auth.add('session cookie');
    }
    if (entry.postData && !group.requestBody) { const body = parse(entry.postData); if (body !== undefined) group.requestBody = shape(body); }
    if (entry.body && !group.response) { const body = parse(entry.body); if (body !== undefined) group.response = shape(body); }
  }
  return [...groups.values()].sort((a, b) => b.calls - a.calls).slice(0, 80).map((group) => ({
    method: group.method, origin: group.origin, path: group.path, calls: group.calls, statuses: [...group.statuses].sort(),
    query: [...group.query], auth: [...group.auth], ...(group.signIn ? { signIn: true } : {}), ...(group.requestBody !== undefined ? { requestBody: group.requestBody } : {}),
    ...(group.response !== undefined ? { response: group.response } : {}),
  }));
}

// ----- contracts and programs
function checkContract(input) {
  if (!ID.test(input.id ?? '')) throw Error('api.saveContract: id must be a short lowercase name such as github or billing-api');
  if (!text(input.name, 120)) throw Error('api.saveContract: give the API a name');
  let base;
  try { base = new URL(input.baseUrl); } catch { throw Error('api.saveContract: baseUrl is not a valid address'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && local)) throw Error('api.saveContract: baseUrl must be https (http only for localhost)');
  if (base.username || base.password || base.search || base.hash) throw Error('api.saveContract: baseUrl must not carry credentials, a query or a fragment');
  const auth = input.auth ?? { type: 'none' };
  if (!AUTH.includes(auth.type)) throw Error('api.saveContract: auth.type must be one of: ' + AUTH.join(', '));
  if (auth.type !== 'none' && !text(auth.credential, 80)) throw Error('api.saveContract: auth.credential must name a credential in the Secrets Wallet (see wallet.names); never put a secret here');
  if (['header', 'query'].includes(auth.type) && !/^[A-Za-z0-9_-]{1,64}$/.test(auth.name ?? '')) throw Error('api.saveContract: auth.name is the header or query parameter that carries the credential');
  let session;
  if (auth.type === 'session') session = checkSession(auth);
  if (!Array.isArray(input.endpoints) || !input.endpoints.length || input.endpoints.length > LIMITS.endpoints) throw Error('api.saveContract: give 1 to ' + LIMITS.endpoints + ' endpoints');
  const seen = new Set();
  const endpoints = input.endpoints.map((endpoint) => {
    if (!ID.test(endpoint?.id ?? '') || seen.has(endpoint.id)) throw Error('api.saveContract: each endpoint needs a unique short lowercase id');
    seen.add(endpoint.id);
    const method = String(endpoint.method ?? '').toUpperCase();
    if (!METHODS.includes(method)) throw Error('api.saveContract: endpoint ' + endpoint.id + ' has an unknown method');
    if (typeof endpoint.path !== 'string' || !/^\/[^\s?#]*$/.test(endpoint.path) || endpoint.path.length > 300) throw Error('api.saveContract: endpoint ' + endpoint.id + ' needs a path starting with /, without a query');
    const query = endpoint.query ?? [];
    if (!Array.isArray(query) || query.length > 30 || !query.every((name) => /^[A-Za-z0-9_.\[\]-]{1,64}$/.test(name))) throw Error('api.saveContract: endpoint ' + endpoint.id + ' has invalid query parameter names');
    return { id: endpoint.id, method, path: endpoint.path, query, ...(text(endpoint.description, 400) ? { description: endpoint.description.trim() } : {}),
      ...(endpoint.body !== undefined ? { body: endpoint.body } : {}), ...(endpoint.response !== undefined ? { response: endpoint.response } : {}) };
  });
  return { id: input.id, name: input.name.trim(), baseUrl: base.origin + base.pathname.replace(/\/+$/, ''),
    auth: auth.type === 'none' ? { type: 'none' } : { type: auth.type, credential: auth.credential.trim(), ...(auth.name ? { name: auth.name } : {}), ...(session ?? {}) }, endpoints };
}
// Signing in with a saved login: Adam posts the login's account name and password to the
// API's sign-in endpoint and uses what comes back (a token in the answer, or its cookies).
function checkSession(auth) {
  const login = auth.login;
  if (!login || typeof login !== 'object') throw Error('api.saveContract: a session auth needs login { path, method, body, token, form }');
  if (typeof login.path !== 'string' || !/^\/[^\s?#]*$/.test(login.path) || login.path.length > 300) throw Error('api.saveContract: auth.login.path is the sign-in endpoint, a path starting with /');
  const method = String(login.method ?? 'POST').toUpperCase();
  if (!['POST', 'PUT'].includes(method)) throw Error('api.saveContract: auth.login.method must be POST or PUT');
  if (!login.body || typeof login.body !== 'object' || Array.isArray(login.body) || JSON.stringify(login.body).length > 4000) throw Error('api.saveContract: auth.login.body is the sign-in request, with $username and $password (and $field.<name>) where the login\'s values go');
  if (!JSON.stringify(login.body).includes('$password')) throw Error('api.saveContract: auth.login.body must use $password; never write a password into a contract');
  if (login.token !== undefined && (typeof login.token !== 'string' || !/^[A-Za-z0-9_.-]{1,120}$/.test(login.token))) throw Error('api.saveContract: auth.login.token is the path of the token in the sign-in answer, such as token or data.access_token');
  const as = auth.as ?? (login.token ? 'bearer' : 'cookie');
  if (!SESSION_AS.includes(as)) throw Error('api.saveContract: auth.as must be one of: ' + SESSION_AS.join(', '));
  if (as === 'header' && !/^[A-Za-z0-9_-]{1,64}$/.test(auth.name ?? '')) throw Error('api.saveContract: auth.name is the header that carries the token');
  if (as !== 'cookie' && !login.token) throw Error('api.saveContract: auth.login.token is needed to send the token as ' + as);
  return { login: { path: login.path, method, body: login.body, ...(login.token ? { token: login.token } : {}), ...(login.form ? { form: true } : {}) }, as };
}
// $username, $password and $field.<name> in a sign-in body, replaced by the login's values.
function fillLogin(value, credential) {
  const one = (text) => (text === '$username' ? credential.username : text === '$password' ? credential.secret
    : text.startsWith('$field.') ? credential.fields?.[text.slice(7)] ?? '' : text.replace(/\{\{(username|password)\}\}/g, (_m, name) => (name === 'username' ? credential.username : credential.secret)));
  if (typeof value === 'string') return one(value);
  if (Array.isArray(value)) return value.map((item) => fillLogin(item, credential));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillLogin(item, credential)]));
  return value;
}
// A utility (stored as a program) is a named, reusable workflow over one API contract: declared
// inputs, one or more calls where a later call can use what an earlier one returned, and a
// result. What it needs is derived from what it does: the API, the wallet credential the
// contract authenticates with, and whether any call changes data.
const INPUT_TYPES = ['string', 'number', 'boolean'];
function checkProgram(input, apis) {
  if (!ID.test(input.id ?? '')) throw Error('program.save: id must be a short lowercase name such as open-issues');
  if (!text(input.name, 120)) throw Error('program.save: give the utility a name');
  const api = apis.find((item) => item.id === input.api);
  if (!api) throw Error('program.save: unknown API ' + input.api + '. Use api.list.');
  // One call may be given directly (call, params); a workflow lists steps.
  const given = input.steps ?? (input.call !== undefined ? [{ call: input.call, params: input.params ?? {} }] : undefined);
  if (!Array.isArray(given) || !given.length || given.length > 8) throw Error('program.save: give call and params for one call, or 1 to 8 steps');
  const names = new Set();
  const steps = given.map((step, index) => {
    const endpoint = api.endpoints.find((item) => item.id === step?.call);
    if (!endpoint) throw Error('program.save: step ' + (index + 1) + ' calls ' + JSON.stringify(step?.call) + ', which API ' + api.id + ' does not define. Endpoints: ' + api.endpoints.map((item) => item.id).join(', '));
    const params = step.params ?? {};
    if (!params || typeof params !== 'object' || Array.isArray(params) || JSON.stringify(params).length > 16000) throw Error('program.save: step ' + (index + 1) + ' params must be an object');
    const as = step.as ?? endpoint.id;
    if (!ID.test(as) || names.has(as)) throw Error('program.save: step ' + (index + 1) + ' needs a unique short name in "as" (its result is $steps.<as>)');
    names.add(as);
    return { call: endpoint.id, params, as };
  });
  const inputs = (input.inputs ?? []).map((entry) => {
    if (!entry || !/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(entry.name ?? '')) throw Error('program.save: each input needs a name of letters, digits and underscores');
    if (entry.type !== undefined && !INPUT_TYPES.includes(entry.type)) throw Error('program.save: input ' + entry.name + ' type must be one of: ' + INPUT_TYPES.join(', '));
    return { name: entry.name, type: entry.type ?? 'string', required: entry.required !== false && entry.default === undefined,
      ...(text(entry.description, 300) ? { description: entry.description.trim() } : {}), ...(entry.default !== undefined ? { default: entry.default } : {}) };
  });
  if (!Array.isArray(input.inputs ?? []) || inputs.length > 12) throw Error('program.save: give at most 12 inputs');
  if (new Set(inputs.map((entry) => entry.name)).size !== inputs.length) throw Error('program.save: input names must be unique');
  let publish;
  if (input.publish !== undefined) {
    const { items = '', key = 'id', fields } = input.publish ?? {};
    if (typeof items !== 'string' || typeof key !== 'string' || !Array.isArray(fields) || !fields.length || fields.length > LIMITS.fields ||
      !fields.every((field) => /^[A-Za-z0-9_.-]{1,64}$/.test(field))) throw Error('program.save: publish needs items (path to the list, empty for the whole response), key (the field that identifies an item) and 1 to ' + LIMITS.fields + ' fields');
    publish = { items, key, fields };
  }
  let schedule;
  if (input.schedule !== undefined && input.schedule !== null) {
    if (typeof input.schedule.cron !== 'string') throw Error('program.save: schedule needs cron, five UTC fields such as "*/15 * * * *"');
    try { compileCron(input.schedule.cron); } catch (error) { throw Error('program.save: schedule.cron is invalid: ' + error.message); }
    if (inputs.some((entry) => entry.required)) throw Error('program.save: a scheduled utility cannot have required inputs; give them defaults');
    schedule = { cron: input.schedule.cron.trim() };
  }
  if (input.result !== undefined && JSON.stringify(input.result).length > 4000) throw Error('program.save: result is too large');
  return { id: input.id, name: input.name.trim(), ...(text(input.description, 400) ? { description: input.description.trim() } : {}), api: api.id, steps, inputs,
    ...(input.result !== undefined ? { result: input.result } : {}), ...(publish ? { publish } : {}), ...(schedule ? { schedule } : {}) };
}
// What a utility needs and does, worked out from its steps.
function permissionsOf(program, api) {
  const methods = program.steps.map((step) => api?.endpoints.find((item) => item.id === step.call)?.method ?? '?');
  return { api: program.api, ...(api && api.auth.type !== 'none' ? { credential: api.auth.credential } : {}), methods: [...new Set(methods)], changesData: methods.some((method) => method !== 'GET') };
}
// Stored programs from before utilities had steps.

// ----- workflows an audit supports
const SEARCH = /^(q|query|search|term|filter|keyword|text)$/i;
const slug = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'items';
const listPath = (response) => (Array.isArray(response) ? '' : response && typeof response === 'object' ? Object.keys(response).find((key) => Array.isArray(response[key])) : undefined);
// From the endpoints seen in a session, the things a person evidently did there, each with the
// utility that would do it again: its inputs, calls and whether it changes data.
function workflows(groups) {
  const found = [];
  const resourceOf = (pathText) => pathText.split('/').filter((part) => part && part !== '{id}').at(-1) ?? 'items';
  const idInputs = (pathText) => [...pathText.matchAll(/\{id\}/g)].map((_m, index) => ({ name: index ? 'id' + (index + 1) : 'id', type: 'string', description: 'Identifier in the address' }));
  const templated = (pathText) => { let n = 0; return pathText.replace(/\{id\}/g, () => '{' + (n++ ? 'id' + n : 'id') + '}'); };
  for (const group of groups) {
    // A sign-in or token call is not a workflow of its own: it is how the others authenticate.
    if (group.signIn && group.method !== 'GET') {
      const body = group.requestBody && typeof group.requestBody === 'object' && !Array.isArray(group.requestBody) ? group.requestBody : {};
      const fill = Object.fromEntries(Object.keys(body).map((key) => [key, /pass|pwd/i.test(key) ? '$password' : /user|email|login|account|name|phone/i.test(key) ? '$username' : '$field.' + key]));
      const token = group.response && typeof group.response === 'object' ? Object.keys(group.response).find((key) => /token|jwt|session/i.test(key)) : undefined;
      found.push({ kind: 'sign-in', title: 'Sign in to ' + group.origin, origin: group.origin, seen: group.calls, changesData: false,
        auth: { type: 'session', credential: 'the name of the login saved for ' + group.origin + ' (wallet.names, site ' + group.origin + ')',
          login: { path: group.path, method: group.method, body: fill, ...(token ? { token } : {}) }, as: token ? 'bearer' : 'cookie' },
        note: 'Use this as the contract\'s auth so utilities sign in with the saved login; Adam supplies its values for this site only.' });
      continue;
    }
    const resource = resourceOf(group.path);
    const item = group.path.endsWith('/{id}');
    const endpointId = slug((group.method === 'GET' ? (item ? 'get-' : 'list-') : group.method.toLowerCase() + '-') + resource);
    const endpoint = { id: endpointId, method: group.method, path: templated(group.path), query: group.query };
    const base = { endpoint, seen: group.calls, origin: group.origin, auth: group.auth };
    const pathInputs = idInputs(group.path);
    const pathParams = Object.fromEntries(pathInputs.map((entry) => [entry.name, '$input.' + entry.name]));
    if (group.method === 'GET' && !item) {
      const term = group.query.find((name) => SEARCH.test(name));
      const list = listPath(group.response);
      const inputs = [...pathInputs, ...group.query.map((name) => ({ name: name.replace(/[^A-Za-z0-9_]/g, '_'), type: 'string', required: false, description: name === term ? 'What to search for' : 'Query parameter ' + name }))];
      found.push({ ...base, kind: term ? 'search' : 'list', title: (term ? 'Search ' : 'List ') + resource, changesData: false,
        utility: { id: slug((term ? 'search-' : 'list-') + resource), name: (term ? 'Search ' : 'List ') + resource, inputs,
          steps: [{ call: endpointId, params: { ...pathParams, ...Object.fromEntries(group.query.map((name) => [name, '$input.' + name.replace(/[^A-Za-z0-9_]/g, '_')])) } }],
          ...(list !== undefined ? { publishHint: { items: list, key: 'id', note: 'Add fields to publish this as a live source of signals.' } } : {}) } });
    } else if (group.method === 'GET') {
      found.push({ ...base, kind: 'open', title: 'Open one of ' + resource, changesData: false,
        utility: { id: slug('open-' + resource), name: 'Open ' + resource, inputs: pathInputs.map((entry) => ({ ...entry, required: true })), steps: [{ call: endpointId, params: pathParams }] } });
    } else {
      const kind = { POST: item ? 'act' : 'create', PUT: 'update', PATCH: 'update', DELETE: 'delete' }[group.method] ?? 'act';
      const fields = group.requestBody && typeof group.requestBody === 'object' && !Array.isArray(group.requestBody) ? Object.entries(group.requestBody).filter(([, type]) => type !== 'redacted') : [];
      const inputs = [...pathInputs.map((entry) => ({ ...entry, required: true })),
        ...fields.slice(0, 10).map(([name, type]) => ({ name: name.replace(/[^A-Za-z0-9_]/g, '_'), type: INPUT_TYPES.includes(type) ? type : 'string', required: false, description: 'Field ' + name + ' of the request' }))];
      found.push({ ...base, kind, title: kind[0].toUpperCase() + kind.slice(1) + ' ' + resource, changesData: true,
        utility: { id: slug(kind + '-' + resource), name: kind[0].toUpperCase() + kind.slice(1) + ' ' + resource, inputs,
          steps: [{ call: endpointId, params: { ...pathParams, ...(fields.length ? { body: Object.fromEntries(fields.slice(0, 10).map(([name]) => [name, '$input.' + name.replace(/[^A-Za-z0-9_]/g, '_')])) } : {}) } }] } });
    }
  }
  // Calls that belong together: finding something in a list and then opening it.
  for (const lister of found.filter((entry) => ['search', 'list'].includes(entry.kind))) {
    const opener = found.find((entry) => entry.kind === 'open' && entry.endpoint.path === lister.endpoint.path + '/{id}');
    const list = listPath(groups.find((group) => group.method === 'GET' && lister.endpoint.path === group.path.replace(/\{id\}/g, '{id}'))?.response);
    if (!opener || list === undefined) continue;
    const resource = resourceOf(lister.endpoint.path);
    found.push({ kind: 'find-and-open', title: 'Find one of ' + resource + ' and open it', changesData: false, combines: [lister.endpoint.id, opener.endpoint.id],
      utility: { id: slug('find-' + resource), name: 'Find and open ' + resource, inputs: lister.utility.inputs,
        steps: [{ ...lister.utility.steps[0], as: 'found' }, { call: opener.endpoint.id, as: 'item', params: { id: '$steps.found.' + (list ? list + '.' : '') + '0.id' } }], result: '$steps.item' } });
  }
  return found;
}

const RETRIED = Symbol('retried');
const scalar = (value) => (value === null || ['string', 'number', 'boolean'].includes(typeof value) ? value : JSON.stringify(value).slice(0, 2000));

// oauth: the wallet's OAuth sign-ins (wallet/oauth.cjs), for an API whose credential is one.
function createApis({ file, doc, wallet, oauth = null, sources, scope, scheduler = null, fetchImpl = fetch, notify = () => {} }) {
  const store = documentOf({ doc, file });
  let state = { apis: [], programs: [] };
  try {
    const stored = store.read();
    if (Array.isArray(stored.apis) && Array.isArray(stored.programs)) state = stored;
  } catch {}
  const persist = () => {
    store.write(state);
    notify({ type: 'apis.changed', payload: {} });
  };
  const sourceId = (programId) => scope.workspaceId + '.program-' + programId;
  const live = new Map();   // programId -> { unregister, sink: Promise, unschedule }
  const sessions = new Map();   // apiId -> { at, headers } of a session signed in with a saved login
  const stale = new Set();       // apiIds whose kept cookies the site refused: their account signs in again
  // An enabled program that publishes is a source; one with a schedule runs on it.
  function activate(program) {
    deactivate(program.id);
    if (program.status !== 'enabled') return;
    const entry = {};
    if (program.publish) {
      entry.sink = new Promise((resolve) => {
        entry.unregister = sources.registerSource({ id: sourceId(program.id), scope, schemaId: 'program-' + program.id + '/v1',
          fields: { record: { required: [], optional: program.publish.fields } },
          validateEntry: (item) => item && typeof item.id === 'string' && item.kind === 'record', start: (sink) => resolve(sink) });
      });
    }
    if (program.schedule && scheduler) {
      try { entry.unschedule = scheduler.add({ id: 'program:' + program.id, scope, cron: program.schedule.cron, command: { program: program.id } }); }
      catch (error) { program.lastRun = { at: new Date().toISOString(), ok: false, error: 'The schedule could not be set: ' + error.message }; }
    }
    live.set(program.id, entry);
  }
  function deactivate(programId) {
    const entry = live.get(programId);
    entry?.unregister?.();
    entry?.unschedule?.();
    live.delete(programId);
  }
  for (const program of state.programs) { try { activate(program); } catch {} }

  const apiOf = (id) => { const api = state.apis.find((item) => item.id === id); if (!api) throw Error('Unknown API ' + id + '. Use api.list.'); return api; };
  const programOf = (id) => { const program = state.programs.find((item) => item.id === id); if (!program) throw Error('Unknown program ' + id + '. Use program.list.'); return program; };
  const describeProgram = (program) => ({ ...program, permissions: permissionsOf(program, state.apis.find((item) => item.id === program.api)),
    ...(program.publish && program.status === 'enabled' ? { sourceId: sourceId(program.id) } : {}) });
  // A utility that only reads is ready as soon as its contract is approved. One that changes
  // data waits for the user to review and approve it.
  const readyOnItsOwn = (program) => { const api = state.apis.find((item) => item.id === program.api); return api?.status === 'approved' && !permissionsOf(program, api).changesData; };

  // One request through the contract: the endpoint, its parameters, the wallet credential.
  async function request(api, program, endpoint, params, signal) {
    const pathText = endpoint.path.replace(/\{([A-Za-z0-9_]+)\}/g, (_match, name) => {
      if (params[name] === undefined || params[name] === null || params[name] === '') throw Error('path parameter ' + name + ' of endpoint ' + endpoint.id + ' has no value');
      return encodeURIComponent(String(params[name]));
    });
    const url = new URL(api.baseUrl + pathText);
    for (const name of endpoint.query) if (params[name] !== undefined && params[name] !== null && params[name] !== '') url.searchParams.set(name, String(params[name]));
    const headers = { accept: 'application/json' };
    if (api.auth.type === 'session') Object.assign(headers, await sessionHeaders(api, program, signal));
    else if (api.auth.type !== 'none') {
      // The credential is read here, for this request, and goes nowhere else. An OAuth sign-in
      // gives its access token, renewed when it is about to run out.
      const credential = credentialFor(api, program);
      if (credential.kind === 'oauth') {
        credential.secret = await oauthAccess(api, program, credential);
        if (!credential.secret) throw Error(credential.name + ' is not signed in: the user signs in under Settings, Wallet');
      }
      if (api.auth.type === 'bearer') headers.authorization = 'Bearer ' + credential.secret;
      else if (api.auth.type === 'basic') headers.authorization = 'Basic ' + Buffer.from(credential.username + ':' + credential.secret).toString('base64');
      else if (api.auth.type === 'header') headers[api.auth.name] = credential.secret;
      else url.searchParams.set(api.auth.name, credential.secret);
    }
    if (url.origin !== new URL(api.baseUrl).origin) throw Error('the request would leave ' + api.baseUrl);
    const sendsBody = endpoint.method !== 'GET' && params.body !== undefined;
    if (sendsBody) headers['content-type'] = 'application/json';
    const where = endpoint.method + ' ' + api.baseUrl + pathText;
    let response;
    try {
      // The request stops on its own time limit or when the call that started it is cancelled.
      const limit = AbortSignal.timeout(LIMITS.timeoutMs);
      response = await fetchImpl(url, { method: endpoint.method, headers, redirect: 'error', signal: signal ? AbortSignal.any([limit, signal]) : limit,
        ...(sendsBody ? { body: JSON.stringify(params.body) } : {}) });
    } catch (error) { throw Error(where + ' failed: ' + wallet.redact(error.cause?.message ?? error.message)); }
    const raw = (await response.text()).slice(0, LIMITS.response);
    let data = raw;
    try { data = JSON.parse(raw); } catch {}
    if (!response.ok) {
      // A session that expired is signed in again, once.
      if (api.auth.type === 'session' && [401, 403].includes(response.status) && !params[RETRIED]) {
        sessions.delete(api.id);
        stale.add(api.id);
        return request(api, program, endpoint, { ...params, [RETRIED]: true }, signal);
      }
      throw Error(where + ' answered ' + response.status + ': ' + wallet.redact(raw).slice(0, 300));
    }
    return { status: response.status, data };
  }
  // The wallet hands a credential out for this API's own site; a login saved for another site is refused.
  function credentialFor(api, program) {
    const origin = new URL(api.baseUrl).origin;
    try { return wallet.use(api.auth.credential, 'api:' + api.id, { origin }); }
    catch (error) {
      if (!/not allowed for/.test(error.message)) throw error;
      return wallet.use(api.auth.credential, 'program:' + program.id, { origin });
    }
  }
  async function oauthAccess(api, program, credential) {
    const origin = new URL(api.baseUrl).origin;
    if (!oauth) throw Error('OAuth sign-ins are unavailable here');
    try { return await oauth.access(credential.name, 'api:' + api.id, { origin }); }
    catch (error) {
      if (!/not allowed for/.test(error.message)) throw error;
      return oauth.access(credential.name, 'program:' + program.id, { origin });
    }
  }
  // A session: the site's cookies kept in the wallet while they last; when they have run out or
  // the site refused them, its account signs in again and the new cookies are kept.
  async function sessionHeaders(api, program, signal) {
    const cached = sessions.get(api.id);
    if (cached && Date.now() - cached.at < SESSION_TTL) return cached.headers;
    const credential = credentialFor(api, program);
    const origin = new URL(api.baseUrl).origin;
    const kept = stale.has(api.id) ? null : wallet.cookiesFor?.(origin);
    if (credential.kind === 'cookies' || (kept && api.auth.as !== 'bearer' && api.auth.as !== 'header')) {
      if (kept) { const headersOut = { cookie: kept.header }; sessions.set(api.id, { at: Date.now(), headers: headersOut }); return headersOut; }
      if (credential.kind === 'cookies') throw Error('The session for ' + origin + ' has run out or was refused: sign in there again in a browser panel and save its session (Settings, Wallet), or add the site\'s account so Adam can sign in again');
    }
    const { login, as } = api.auth;
    const url = new URL(api.baseUrl + login.path);
    if (url.origin !== new URL(api.baseUrl).origin) throw Error('the sign-in would leave ' + api.baseUrl);
    const body = fillLogin(login.body, credential);
    const limit = AbortSignal.timeout(LIMITS.timeoutMs);
    let response;
    try {
      response = await fetchImpl(url, { method: login.method, redirect: 'manual', signal: signal ? AbortSignal.any([limit, signal]) : limit,
        headers: { accept: 'application/json', 'content-type': login.form ? 'application/x-www-form-urlencoded' : 'application/json' },
        body: login.form ? new URLSearchParams(Object.entries(body).map(([key, value]) => [key, String(value)])).toString() : JSON.stringify(body) });
    } catch (error) { throw Error('signing in to ' + api.baseUrl + ' with ' + credential.name + ' failed: ' + wallet.redact(error.cause?.message ?? error.message)); }
    const raw = (await response.text()).slice(0, LIMITS.response);
    if (!response.ok && !(response.status >= 300 && response.status < 400)) throw Error('signing in to ' + api.baseUrl + ' with ' + credential.name + ' was refused (' + response.status + ')');
    let headersOut;
    if (as === 'cookie') {
      const cookies = (response.headers.getSetCookie?.() ?? [response.headers.get('set-cookie')].filter(Boolean)).map((line) => line.split(';')[0]).filter(Boolean);
      if (!cookies.length) throw Error('signing in to ' + api.baseUrl + ' set no cookie; give auth.login.token if the answer carries a token');
      headersOut = { cookie: cookies.join('; ') };
      // Kept for the next time, and for a browser panel on that site.
      try { wallet.keepCookies?.({ origin, cookies: (response.headers.getSetCookie?.() ?? [response.headers.get('set-cookie')].filter(Boolean)).map(setCookie).filter(Boolean) }); stale.delete(api.id); } catch {}
    } else {
      let data;
      try { data = JSON.parse(raw); } catch { throw Error('the sign-in answer of ' + api.baseUrl + ' is not JSON, so no token could be read'); }
      const token = get(data, login.token);
      if (typeof token !== 'string' || !token) throw Error('the sign-in answer of ' + api.baseUrl + ' has no token at ' + login.token);
      headersOut = as === 'bearer' ? { authorization: 'Bearer ' + token } : { [api.auth.name]: token };
    }
    sessions.set(api.id, { at: Date.now(), headers: headersOut });
    return headersOut;
  }

  async function run(programId, given = {}, { trigger = 'tool', signal } = {}) {
    const program = programOf(programId);
    const api = apiOf(program.api);
    if (api.status !== 'approved') throw Error('No permission for program.run: the contract of API ' + api.id + ' has not been approved by the user (Settings, Web apps and connections)');
    if (program.status !== 'enabled') throw Error('No permission for program.run: ' + program.id + (permissionsOf(program, api).changesData
      ? ' changes data, so the user has to review and approve it first (Settings, Web apps and connections)' : ' has not been enabled by the user (Settings, Web apps and connections)'));
    const finish = (lastRun) => { program.lastRun = { at: new Date().toISOString(), trigger, ...lastRun }; persist(); };
    try {
      // Inputs: what the caller gave, the defaults, and a check of what is required.
      const input = {};
      for (const entry of program.inputs) {
        const value = given[entry.name] ?? entry.default;
        if (value === undefined || value === null || value === '') {
          if (entry.required) throw Error('program.run: input ' + entry.name + ' is required' + (entry.description ? ' (' + entry.description + ')' : ''));
          continue;
        }
        if (entry.type === 'number' && !Number.isFinite(Number(value))) throw Error('program.run: input ' + entry.name + ' must be a number');
        input[entry.name] = entry.type === 'number' ? Number(value) : entry.type === 'boolean' ? value === true || value === 'true' : String(value);
      }
      const unknown = Object.keys(given).filter((name) => !program.inputs.some((entry) => entry.name === name));
      // A utility without declared inputs takes overrides of its stored parameters.
      const overrides = program.inputs.length ? {} : given;
      if (program.inputs.length && unknown.length) throw Error('program.run: unknown input ' + unknown[0] + '. Inputs: ' + program.inputs.map((entry) => entry.name).join(', '));
      const steps = {};
      let last;
      for (const [index, step] of program.steps.entries()) {
        const endpoint = api.endpoints.find((item) => item.id === step.call);
        if (!endpoint) throw Error('program.run: API ' + api.id + ' no longer has endpoint ' + step.call);
        const params = { ...fill(step.params, { input, steps, result: last?.data }), ...overrides };
        try { last = await request(api, program, endpoint, params, signal); }
        catch (error) { throw Error('program.run: step ' + (index + 1) + ' (' + step.call + ') of ' + program.id + ': ' + error.message); }
        steps[step.as] = last.data;
      }
      const data = program.result !== undefined ? fill(program.result, { input, steps, result: last.data }) : last.data;
      let published;
      if (program.publish) {
        const found = get(data, program.publish.items);
        const list = Array.isArray(found) ? found : found && typeof found === 'object' ? [found] : null;
        if (!list) throw Error('program.run: nothing to publish: ' + (program.publish.items || 'the result') + ' is not a list or an object');
        const ids = new Set();
        const entries = [];
        for (const [index, item] of list.slice(0, LIMITS.entries).entries()) {
          const id = String(get(item, program.publish.key) ?? index);
          if (ids.has(id)) continue;
          ids.add(id);
          entries.push({ id, kind: 'record', ...Object.fromEntries(program.publish.fields.map((field) => [field, scalar(get(item, field) ?? null)])) });
        }
        const sink = await live.get(program.id)?.sink;
        if (!sink) throw Error('program.run: the source of program ' + program.id + ' is not registered');
        sink.replace({ batchId: randomUUID(), entries: JSON.parse(wallet.redact(JSON.stringify(entries))) });
        published = { sourceId: sourceId(program.id), entries: entries.length };
      }
      finish({ ok: true, status: last.status, ...(published ? { entries: published.entries } : {}) });
      const preview = wallet.redact(JSON.stringify(redactJson(data ?? null)));
      return { program: program.id, ok: true, status: last.status, steps: program.steps.length, ...(published ? { published } : {}),
        data: preview.length > LIMITS.preview ? preview.slice(0, LIMITS.preview) + '…' : preview, truncated: preview.length > LIMITS.preview };
    } catch (error) {
      finish({ ok: false, error: wallet.redact(error.message).slice(0, 400) });
      throw error;
    }
  }

  return {
    observed,
    workflows,
    sourceId,
    run,
    list: () => ({ apis: structuredClone(state.apis), programs: state.programs.map(describeProgram) }),
    saveContract(input, by = 'agent') {
      const contract = checkContract(input);
      if (wallet.redact(JSON.stringify(contract)) !== JSON.stringify(contract)) throw Error('api.saveContract: the contract contains a value from the Secrets Wallet; refer to the credential by name instead');
      sessions.delete(contract.id);
      const existing = state.apis.find((item) => item.id === contract.id);
      if (!existing && state.apis.length >= LIMITS.apis) throw Error('api.saveContract: too many APIs');
      // Any change goes back to the user for review.
      const next = { ...contract, status: 'draft', draftedBy: by, updatedAt: new Date().toISOString() };
      if (existing) state.apis[state.apis.indexOf(existing)] = next; else state.apis.push(next);
      persist();
      return { ...next, note: 'Saved as a draft. The user reviews and approves it in Settings, Web apps and connections before any program can call it.' };
    },
    approve(id, approved) {
      const api = apiOf(id);
      api.status = approved ? 'approved' : 'draft';
      // Approving the contract makes its read-only utilities usable; unapproving stops them all.
      for (const program of state.programs.filter((item) => item.api === id)) {
        if (approved && program.status === 'draft' && readyOnItsOwn(program)) program.status = 'enabled';
        // Programs that were enabled before the contract was unapproved run again with it.
        if (approved && program.status === 'enabled') activate(program);
        if (!approved) deactivate(program.id);
      }
      persist();
      return structuredClone(api);
    },
    removeApi(id) {
      apiOf(id);
      for (const program of state.programs.filter((item) => item.api === id)) deactivate(program.id);
      state.programs = state.programs.filter((item) => item.api !== id);
      state.apis = state.apis.filter((item) => item.id !== id);
      persist();
      return { removed: id };
    },
    saveProgram(input, by = 'agent') {
      const program = checkProgram(input, state.apis);
      const existing = state.programs.find((item) => item.id === program.id);
      if (!existing && state.programs.length >= LIMITS.programs) throw Error('program.save: too many programs');
      const next = { ...program, status: 'draft', draftedBy: by, updatedAt: new Date().toISOString() };
      deactivate(program.id);
      if (existing) state.programs[state.programs.indexOf(existing)] = next; else state.programs.push(next);
      if (readyOnItsOwn(next)) { next.status = 'enabled'; activate(next); }
      persist();
      const needs = permissionsOf(next, state.apis.find((item) => item.id === next.api));
      return { ...describeProgram(next), note: next.status === 'enabled' ? 'It only reads, and its contract is approved, so it is ready to run.'
        : needs.changesData ? 'It changes data, so it waits for the user to review and approve it in Settings, Web apps and connections.'
          : 'It will be ready once the user approves the contract of API ' + next.api + ' in Settings, Web apps and connections.' };
    },
    enable(id, enabled) {
      const program = programOf(id);
      if (enabled && apiOf(program.api).status !== 'approved') throw Error('Approve the contract of API ' + program.api + ' first');
      program.status = enabled ? 'enabled' : 'draft';
      activate(program);
      persist();
      return describeProgram(program);
    },
    removeProgram(id) {
      programOf(id);
      deactivate(id);
      state.programs = state.programs.filter((item) => item.id !== id);
      persist();
      return { removed: id };
    },
    close() { for (const id of [...live.keys()]) deactivate(id); },
  };
}

// The traffic an API tool reads: a workflow recording (by name), or a browser session that is open.
function trafficOf({ sessionId, recording }, { recorderOf, recordingOf }) {
  if (Boolean(sessionId) === Boolean(recording)) throw Error('give either recording (a workflow recording\'s name, see browser.recordings) or sessionId (an open browser session)');
  if (recording) {
    if (!recordingOf) throw Error('workflow recordings are unavailable in this workspace');
    return recordingOf(recording);
  }
  return recorderOf(sessionId).entries();
}
function registerApis({ add, apis, recorderOf, recordingOf }) {
  const str = { type: 'string' }, obj = { type: 'object' }, arr = { type: 'array' }, bool = { type: 'boolean' };
  const traffic = (args) => trafficOf(args, { recorderOf, recordingOf });
  add('api.observed', { recording: str, sessionId: str, host: str }, [], ({ host, ...args }) => apis.observed(traffic(args), { host }),
    'Summarise the API calls of a workflow recording (recording: its name) or of an open browser session (sessionId), grouped by method and path (ids become {id}): how often each was called, statuses, query parameters, how the request authenticated, whether it is a sign-in or token call, and the shape of JSON request and response bodies. Secrets are already redacted. Use it to draft a contract.');
  add('api.saveContract', { id: str, name: str, baseUrl: str, auth: obj, endpoints: arr }, ['id', 'name', 'baseUrl', 'endpoints'], (args) => apis.saveContract(args),
    'Save a draft API contract for the user to review: id, name, baseUrl, auth { type: none | bearer | header | basic | query | session, credential: the NAME of a wallet credential, name: header or query parameter for header/query; for session, where a saved login signs in first: login { path, method, body with $username, $password and $field.<name>, token: path of the token in the answer (omit to use its cookies), form: true to send it as a form } and as: bearer | header | cookie }. A login saved from the browser works only for a contract on its own site, and endpoints [{ id, method, path with {params}, query: [names], description, body, response }]. Never include a secret value. Saving again replaces it and returns it to draft.');
  add('api.list', {}, [], () => apis.list(), 'List API contracts and programs with their status (draft, approved, enabled), schedules, last run and the sourceId a program publishes to.');
  add('api.workflows', { recording: str, sessionId: str, host: str }, [], ({ host, ...args }) => apis.workflows(apis.observed(traffic(args), { host })),
    'From a workflow recording (recording: its name) or an open browser session\'s traffic (sessionId), the workflows it shows a person doing (list, search, open an item, create, update, delete, find-and-open), each with a ready utility: its inputs, its calls and whether it changes data. Put the endpoints into the contract with api.saveContract, then save the utilities you want with program.save. Cover as many of the workflows as are useful, not only the fetches.');
  add('program.save', { id: str, name: str, description: str, api: str, call: str, params: obj, steps: arr, inputs: arr, result: {}, publish: obj, schedule: obj }, ['id', 'name', 'api'], (args) => apis.saveProgram(args),
    'Save a utility: a reusable workflow over an API contract. inputs: [{ name, type: string | number | boolean, required, description, default }]. steps: [{ call: an endpoint id, params, as: a name }], run in order; params fill path parameters, query parameters and body, and may use $input.<name>, $steps.<as>.<path> for an earlier call\'s answer, or {{input.name}} inside a string. result (optional) shapes what is returned, for example $steps.item. For a single call, call and params can be given instead of steps. A utility that only reads is ready as soon as its contract is approved; one that changes data (any call that is not GET) waits for the user to review and approve it. The answer lists its permissions: the API, the wallet credential and whether it changes data. publish { items: path to the list in the response, key: field identifying an item, fields: [fields to keep] } turns the result into a live source whose changes are signals (watch_source, panels, widget tables). schedule { cron: five UTC fields } runs it on a recurring schedule. The user enables it before it can run.');
  add('program.run', { id: str, params: obj }, ['id'], ({ id, params }, _principal, context) => apis.run(id, params ?? {}, { signal: context?.signal }),
    'Run a utility now with its inputs in params, and return its result (redacted, truncated). Authentication comes from the Secrets Wallet at runtime. A failure names the step and the request that failed.');
  add('api.approve', { id: str, approved: bool }, ['id', 'approved'], ({ id, approved }) => apis.approve(id, approved), 'Approve or unapprove a contract. For the user only.');
  add('api.remove', { id: str }, ['id'], ({ id }) => apis.removeApi(id), 'Remove an API contract and its programs. For the user only.');
  add('program.enable', { id: str, enabled: bool }, ['id', 'enabled'], ({ id, enabled }) => apis.enable(id, enabled), 'Enable or disable a program. For the user only.');
  add('program.remove', { id: str }, ['id'], ({ id }) => apis.removeProgram(id), 'Remove a program. For the user only.');
}

module.exports = { createApis, registerApis, observed, workflows, shape, template, trafficOf, LIMITS };
