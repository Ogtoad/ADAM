const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { LiveSources } = require('../sources/store.js');
const { createWallet } = require('../wallet/wallet.cjs');
const { createApis, observed, workflows } = require('./api.cjs');

const scope = { workspaceId: 'workspace' };
const user = { id: 'local-owner', kind: 'user' };
const contract = { id: 'tracker', name: 'Tracker', baseUrl: 'https://api.tracker.example/v2/', auth: { type: 'bearer', credential: 'Tracker token' },
  endpoints: [{ id: 'issues', method: 'GET', path: '/projects/{project}/issues', query: ['state'], description: 'List issues' },
    { id: 'comment', method: 'POST', path: '/issues/{issue}/comments', query: [] }] };

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-api-'));
  const sources = new LiveSources(path.join(dir, 'live.sqlite'), { authorize: () => true });
  t.after(() => { sources.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const wallet = createWallet({ file: path.join(dir, 'wallet.json') });
  wallet.save({ name: 'Tracker token', kind: 'token', secret: 'trk_live_0123456789', allow: ['api:tracker'] });
  const calls = [];
  let answer = { status: 200, body: { data: [{ id: 11, title: 'Crash on start', state: 'open', owner: { login: 'ada' } }, { id: 12, title: 'Typo', state: 'open', owner: { login: 'bo' } }] } };
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), ...init });
    return { ok: answer.status < 400, status: answer.status, text: async () => (typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)) };
  };
  const scheduled = [];
  const scheduler = { add: (def) => { scheduled.push(def); return () => scheduled.splice(scheduled.indexOf(def), 1); } };
  const file = path.join(dir, 'apis.json');
  const make = () => createApis({ file, wallet, sources, scope, scheduler, fetchImpl });
  return { apis: make(), make, sources, wallet, calls, scheduled, file, setAnswer: (next) => { answer = next; } };
}

test('recorded traffic is grouped into endpoints with shapes and auth hints, without secrets', () => {
  const entry = (method, url, extra = {}) => ({ method, url, type: 'Fetch', status: 200, mimeType: 'application/json', requestHeaders: { Authorization: 'Bearer abc' }, ...extra });
  const seen = observed([
    entry('GET', 'https://api.tracker.example/v2/projects/42/issues?state=open', { body: JSON.stringify({ data: [{ id: 1, title: 'x', token: 'secret' }], next: null }) }),
    entry('GET', 'https://api.tracker.example/v2/projects/7/issues?state=closed&page=2'),
    entry('POST', 'https://api.tracker.example/v2/issues/9f8e7d6c5b4a39281706/comments', { status: 201, postData: JSON.stringify({ text: 'hi', password: 'p' }) }),
    { method: 'GET', url: 'https://cdn.example/app.js', type: 'Script', status: 200, mimeType: 'text/javascript', requestHeaders: {} },
    entry('GET', 'https://other.example/api/me'),
  ], { host: 'api.tracker.example' });
  assert.deepEqual(seen.map((g) => [g.method, g.path, g.calls]), [['GET', '/v2/projects/{id}/issues', 2], ['POST', '/v2/issues/{id}/comments', 1]]);
  assert.deepEqual(seen[0].query, ['state', 'page']);
  assert.deepEqual(seen[0].auth, ['authorization header (Bearer)']);
  assert.deepEqual(seen[0].response, { data: [{ id: 'number', title: 'string', token: 'redacted' }], next: 'null' });
  assert.deepEqual(seen[1].requestBody, { text: 'string', password: 'redacted' });
});

test('a contract and its program are drafts until the user approves; then the program calls the API with the wallet credential and publishes signals', async (t) => {
  const { apis, sources, calls, scheduled, wallet, make, setAnswer } = setup(t);
  const draft = apis.saveContract(contract);
  assert.equal(draft.status, 'draft');
  assert.equal(draft.baseUrl, 'https://api.tracker.example/v2');
  assert(!JSON.stringify(draft).includes('trk_live'), 'a contract names the credential, never holds it');
  const program = apis.saveProgram({ id: 'open-issues', name: 'Open issues', api: 'tracker', call: 'issues', params: { project: 42, state: 'open' },
    publish: { items: 'data', key: 'id', fields: ['title', 'state', 'owner.login'] }, schedule: { cron: '*/15 * * * *' } });
  assert.equal(program.status, 'draft');
  await assert.rejects(apis.run('open-issues'), /No permission for program\.run: the contract of API tracker has not been approved/);
  assert.throws(() => apis.enable('open-issues', true), /Approve the contract of API tracker first/);
  apis.approve('tracker', true);
  // It only reads, so approving its contract is all it needed.
  const enabled = apis.list().programs.find((program) => program.id === 'open-issues');
  assert.equal(enabled.status, 'enabled');
  assert.deepEqual(enabled.permissions, { api: 'tracker', credential: 'Tracker token', methods: ['GET'], changesData: false });
  assert.equal(enabled.sourceId, 'workspace.program-open-issues');
  assert.deepEqual(scheduled.map((s) => [s.id, s.cron, s.command]), [['program:open-issues', '*/15 * * * *', { program: 'open-issues' }]]);

  const events = [];
  const stop = sources.subscribe(user, { selector: { scope, sourceIds: ['workspace.program-open-issues'] }, start: { mode: 'live' } }, (frame) => { if (frame.kind === 'event') events.push(frame.event); });
  const result = await apis.run('open-issues');
  assert.equal(calls[0].url, 'https://api.tracker.example/v2/projects/42/issues?state=open');
  assert.equal(calls[0].headers.authorization, 'Bearer trk_live_0123456789', 'supplied at runtime');
  assert.equal(calls[0].redirect, 'error');
  assert.deepEqual(result.published, { sourceId: 'workspace.program-open-issues', entries: 2 });
  assert(!JSON.stringify(result).includes('trk_live'));
  assert.deepEqual(sources.entries('workspace.program-open-issues'), [
    { id: '11', kind: 'record', title: 'Crash on start', state: 'open', 'owner.login': 'ada' },
    { id: '12', kind: 'record', title: 'Typo', state: 'open', 'owner.login': 'bo' }]);
  await sleep(10);
  assert.equal(events.filter((e) => e.type === 'source.entry.changed').length, 2);

  // The next run publishes only what changed.
  events.length = 0;
  setAnswer({ status: 200, body: { data: [{ id: 11, title: 'Crash on start', state: 'closed', owner: { login: 'ada' } }, { id: 12, title: 'Typo', state: 'open', owner: { login: 'bo' } }] } });
  await apis.run('open-issues', { state: 'all' });
  await sleep(10);
  assert.match(calls[1].url, /state=all$/, 'a run may override stored params');
  const changes = events.filter((e) => e.type === 'source.entry.changed');
  assert.deepEqual(changes.map((e) => [e.payload.op, e.payload.entry.id, e.payload.entry.state]), [['update', '11', 'closed']]);
  stop();

  // Failures name the request, and an echoed secret never comes back.
  setAnswer({ status: 401, body: 'bad token trk_live_0123456789' });
  await assert.rejects(apis.run('open-issues'), (error) => /answered 401/.test(error.message) && !error.message.includes('trk_live'));
  assert.equal(apis.list().programs[0].lastRun.ok, false);
  wallet.save({ id: wallet.list()[0].id, name: 'Tracker token', kind: 'token', allow: [] });
  await assert.rejects(apis.run('open-issues'), /No permission: credential Tracker token is not allowed for program:open-issues/);

  // Editing the contract returns it to draft; a restart keeps what was stored.
  apis.saveContract({ ...contract, name: 'Tracker v2' });
  await assert.rejects(apis.run('open-issues'), /has not been approved/);
  apis.close();
  assert.deepEqual(make().list().apis.map((a) => [a.id, a.name, a.status]), [['tracker', 'Tracker v2', 'draft']]);
});

test('invalid contracts and programs are refused with the reason', (t) => {
  const { apis } = setup(t);
  assert.throws(() => apis.saveContract({ ...contract, baseUrl: 'http://api.tracker.example' }), /must be https/);
  assert.throws(() => apis.saveContract({ ...contract, auth: { type: 'bearer' } }), /must name a credential in the Secrets Wallet/);
  assert.throws(() => apis.saveContract({ ...contract, auth: { type: 'header', credential: 'x' } }), /auth\.name is the header/);
  assert.throws(() => apis.saveContract({ ...contract, endpoints: [{ id: 'a', method: 'GET', path: 'no-slash' }] }), /needs a path starting with/);
  apis.saveContract(contract);
  assert.throws(() => apis.saveProgram({ id: 'p', name: 'P', api: 'nope', call: 'issues' }), /unknown API nope/);
  assert.throws(() => apis.saveProgram({ id: 'p', name: 'P', api: 'tracker', call: 'nope' }), /calls "nope", which API tracker does not define\. Endpoints: issues, comment/);
  assert.throws(() => apis.saveProgram({ id: 'p', name: 'P', api: 'tracker', call: 'issues', schedule: { cron: 'hourly' } }), /schedule\.cron is invalid/);
  assert.throws(() => apis.saveProgram({ id: 'p', name: 'P', api: 'tracker', call: 'issues', publish: { fields: [] } }), /publish needs items/);
  assert.deepEqual(apis.removeApi('tracker'), { removed: 'tracker' });
});

test('a utility takes inputs, combines calls, and one that changes data waits for the user', async (t) => {
  const { apis, calls, setAnswer } = setup(t);
  apis.saveContract({ ...contract, endpoints: [...contract.endpoints, { id: 'issue', method: 'GET', path: '/issues/{id}', query: [] }] });
  apis.approve('tracker', true);
  const find = apis.saveProgram({ id: 'find-issue', name: 'Find an issue and open it', api: 'tracker',
    inputs: [{ name: 'project', type: 'number', description: 'Project number' }, { name: 'state', default: 'open' }],
    steps: [{ call: 'issues', as: 'found', params: { project: '$input.project', state: '$input.state' } }, { call: 'issue', as: 'item', params: { id: '$steps.found.data.0.id' } }],
    result: { issue: '$steps.item', matches: '$steps.found.data' } });
  assert.equal(find.status, 'enabled', 'read-only on an approved contract: ready at once');
  assert.deepEqual(find.permissions, { api: 'tracker', credential: 'Tracker token', methods: ['GET'], changesData: false });
  assert.deepEqual(find.inputs.map((input) => [input.name, input.type, input.required]), [['project', 'number', true], ['state', 'string', false]]);

  await assert.rejects(apis.run('find-issue', {}), /input project is required \(Project number\)/);
  await assert.rejects(apis.run('find-issue', { project: 'abc' }), /input project must be a number/);
  await assert.rejects(apis.run('find-issue', { project: 4, colour: 'red' }), /unknown input colour\. Inputs: project, state/);
  calls.length = 0;
  const result = await apis.run('find-issue', { project: 42 });
  assert.deepEqual(calls.map((call) => call.url), ['https://api.tracker.example/v2/projects/42/issues?state=open', 'https://api.tracker.example/v2/issues/11'], 'the second call used what the first returned');
  assert.equal(result.steps, 2);
  assert.equal(JSON.parse(result.data).matches.length, 2);

  // A workflow that changes data.
  const comment = apis.saveProgram({ id: 'add-comment', name: 'Comment on an issue', api: 'tracker', inputs: [{ name: 'issue' }, { name: 'text' }],
    steps: [{ call: 'comment', params: { issue: '$input.issue', body: { text: '$input.text' } } }] });
  assert.equal(comment.status, 'draft');
  assert.equal(comment.permissions.changesData, true);
  assert.match(comment.note, /changes data, so it waits for the user to review and approve/);
  await assert.rejects(apis.run('add-comment', { issue: 11, text: 'hi' }), /add-comment changes data, so the user has to review and approve it first/);
  apis.enable('add-comment', true);
  setAnswer({ status: 201, body: { id: 5 } });
  calls.length = 0;
  await apis.run('add-comment', { issue: 11, text: 'Looks good' });
  assert.deepEqual([calls[0].method, calls[0].url, calls[0].body], ['POST', 'https://api.tracker.example/v2/issues/11/comments', '{"text":"Looks good"}']);
  setAnswer({ status: 500, body: 'boom' });
  await assert.rejects(apis.run('find-issue', { project: 42 }), /step 1 \(issues\) of find-issue: GET https:\/\/api\.tracker\.example\/v2\/projects\/42\/issues answered 500/);
  assert.throws(() => apis.saveProgram({ id: 'p', name: 'P', api: 'tracker', inputs: [{ name: 'project' }], steps: [{ call: 'issues', params: { project: '$input.project' } }], schedule: { cron: '0 * * * *' } }), /scheduled utility cannot have required inputs/);
  assert.throws(() => apis.saveProgram({ id: 'p', name: 'P', api: 'tracker', steps: [{ call: 'issues' }, { call: 'issues' }] }), /unique short name in "as"/);
});

test('an audit yields the workflows it shows, with a utility for each, including ones that change data', () => {
  const entry = (method, url, extra = {}) => ({ method, url, type: 'Fetch', status: 200, mimeType: 'application/json', requestHeaders: { Authorization: 'Bearer abc' }, ...extra });
  const found = workflows(observed([
    entry('GET', 'https://app.example.com/api/tickets?q=printer&page=1', { body: JSON.stringify({ results: [{ id: 3, title: 'Printer' }], total: 1 }) }),
    entry('GET', 'https://app.example.com/api/tickets/3', { body: JSON.stringify({ id: 3, title: 'Printer', status: 'open' }) }),
    entry('PATCH', 'https://app.example.com/api/tickets/3', { postData: JSON.stringify({ status: 'closed', token: 'x' }) }),
    entry('POST', 'https://app.example.com/api/tickets', { status: 201, postData: JSON.stringify({ title: 'New', priority: 2 }) }),
    entry('DELETE', 'https://app.example.com/api/tickets/3', { status: 204 }),
  ]));
  assert.deepEqual(found.map((w) => [w.kind, w.changesData]), [['search', false], ['open', false], ['update', true], ['create', true], ['delete', true], ['find-and-open', false]]);
  const search = found[0];
  assert.deepEqual(search.endpoint, { id: 'list-tickets', method: 'GET', path: '/api/tickets', query: ['q', 'page'] });
  assert.deepEqual(search.utility.inputs.map((input) => [input.name, input.description]), [['q', 'What to search for'], ['page', 'Query parameter page']]);
  assert.deepEqual(search.utility.publishHint.items, 'results');
  const update = found[2];
  assert.deepEqual(update.utility.inputs.map((input) => input.name), ['id', 'status'], 'redacted fields are not offered as inputs');
  assert.deepEqual(update.utility.steps[0].params, { id: '$input.id', body: { status: '$input.status' } });
  assert.deepEqual(found[3].utility.inputs.map((input) => [input.name, input.type]), [['title', 'string'], ['priority', 'number']]);
  const combined = found.at(-1);
  assert.deepEqual(combined.combines, ['list-tickets', 'get-tickets']);
  assert.deepEqual(combined.utility.steps[1], { call: 'get-tickets', as: 'item', params: { id: '$steps.found.results.0.id' } });
});

test('a session interface uses the site\'s kept cookies; refused, it signs in again with the account and keeps the new cookies', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-api-'));
  const sources = new LiveSources(path.join(dir, 'live.sqlite'), { authorize: () => true });
  t.after(() => { sources.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const wallet = createWallet({ file: path.join(dir, 'wallet.json') });
  const site = 'https://shop.example';
  wallet.save({ kind: 'account', name: 'shop account', site, username: 'ada', secret: 'account-password', allow: ['api:shop'] });
  wallet.keepCookies({ origin: site, cookies: 'sid=kept-from-the-panel' });
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), cookie: init.headers?.cookie ?? null, body: init.body ?? null });
    if (String(url).endsWith('/login')) return { ok: true, status: 200, headers: { getSetCookie: () => ['sid=signed-in-again; Path=/; Max-Age=3600; HttpOnly'] }, text: async () => '{}' };
    const fine = init.headers?.cookie === 'sid=signed-in-again' || (init.headers?.cookie === 'sid=kept-from-the-panel' && calls.length === 1);
    return { ok: fine, status: fine ? 200 : 401, text: async () => JSON.stringify(fine ? { items: [] } : { error: 'signed out' }) };
  };
  const apis = createApis({ file: path.join(dir, 'apis.json'), wallet, sources, scope, fetchImpl });
  apis.saveContract({ id: 'shop', name: 'Shop', baseUrl: site + '/api', auth: { type: 'session', credential: 'shop account', login: { path: '/login', method: 'POST', body: { user: '$username', pass: '$password' } } },
    endpoints: [{ id: 'orders', method: 'GET', path: '/orders', query: [] }] });
  apis.saveProgram({ id: 'orders', name: 'Orders', api: 'shop', call: 'orders' });
  apis.approve('shop', true);
  // The kept session is used: no sign-in.
  await apis.run('orders');
  assert.deepEqual(calls.map((call) => [call.url.replace(site, ''), call.cookie]), [['/api/orders', 'sid=kept-from-the-panel']]);
  // The site refuses it later: the account signs in again, and the new cookies are kept for next time.
  calls.length = 0;
  calls.push({ url: 'seed' });
  await apis.run('orders').catch(() => {});
  calls.shift();
  const order = calls.map((call) => call.url.replace(site, ''));
  assert.ok(order.includes('/api/login'), order.join(', '));
  assert.equal(wallet.cookiesFor(site).header, 'sid=signed-in-again');
  assert.ok(wallet.list().find((item) => item.kind === 'cookies').expiresAt, 'it knows when they run out');
});
