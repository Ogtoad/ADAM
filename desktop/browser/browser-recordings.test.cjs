const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LiveSources } = require('../sources/store.js');
const { Recorder } = require('./browser-devtools.cjs');
const { createRecordings, inspect } = require('./browser-recordings.cjs');
const { createWallet } = require('../wallet/wallet.cjs');
const { createApis, observed, workflows, trafficOf } = require('../api-programs/api.cjs');

const SITE = 'http://127.0.0.1:8123';
function traffic(recorder, secrets) {
  let n = 0;
  return ({ method = 'GET', url, type = 'Fetch', headers = {}, postData, status = 200, mimeType = 'application/json', body }) => {
    const id = 'r' + (++n);
    recorder.onEvent('Network.requestWillBeSent', { requestId: id, wallTime: 1700000000 + n, timestamp: n, type, request: { method, url: SITE + url, headers, postData } });
    recorder.onEvent('Network.responseReceived', { requestId: id, timestamp: n + 0.1, response: { status, statusText: 'OK', mimeType, headers: {} } });
    recorder.onEvent('Network.loadingFinished', { requestId: id, timestamp: n + 0.2, encodedDataLength: 10 });
    if (body !== undefined) recorder.requests.get(id).body = typeof body === 'string' ? body : JSON.stringify(body);
    return secrets;
  };
}

test('a named recording keeps only the requests made while it ran, redacted, and survives a restart', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-rec-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const typed = ['ada.l', 'pw-for-ada-1'];
  const recorder = new Recorder({ secrets: () => typed });
  const send = traffic(recorder);
  send({ url: '/', type: 'Document', mimeType: 'text/html', body: '<h1>before</h1>' });
  const recordings = createRecordings({ dir });
  assert.throws(() => recordings.create({ name: '  ' }), /name the workflow/);
  const item = recordings.create({ name: 'Check items', sessionId: 's1' });
  recordings.update(item, { from: recorder.sequence });
  send({ method: 'POST', url: '/api/login', headers: { 'Content-Type': 'application/json' }, postData: JSON.stringify({ username: 'ada.l', password: 'pw-for-ada-1' }), body: { token: 'tok-abcdef-123' } });
  send({ url: '/api/items?state=open', headers: { Authorization: 'Bearer tok-abcdef-123' }, body: { items: [{ id: 1, title: 'First' }] } });
  send({ url: '/api/items/1', headers: { Authorization: 'Bearer tok-abcdef-123' }, body: { id: 1, title: 'First', owner: 'ada.l' } });
  const written = recordings.write(item, recorder.har('1', { from: item.from, comment: 'Adam workflow recording: Check items' }));
  assert.equal(written.entries, 3, 'the page loaded before the recording started is not in it');
  const text = fs.readFileSync(written.path, 'utf8');
  for (const secret of ['pw-for-ada-1', 'tok-abcdef-123', 'ada.l']) assert(!text.includes(secret), secret + ' leaked into the archive');
  // POSIX modes mean nothing on Windows, where the user profile's ACL keeps these files private (platform.cjs).
  if (require('../runtime/platform.cjs').current.posixModes) assert.equal((fs.statSync(written.path).mode & 0o777), 0o600);
  const listed = inspect(recordings, 'check items', { apiOnly: true });
  assert.deepEqual([listed.name, listed.status, listed.requests, listed.apiCalls, listed.signIns, listed.sites], ['Check items', 'recording', 3, 3, 1, [SITE]]);
  assert.deepEqual(listed.entries.map((r) => [r.index, r.method, r.signIn ?? false]), [[1, 'POST', true], [2, 'GET', false], [3, 'GET', false]]);
  const one = inspect(recordings, item.id, { index: 3 });
  assert.equal(one.requestHeaders.Authorization, 'Bearer [redacted]');
  assert.equal(JSON.parse(one.responseBody).owner, '*****', 'an account name typed into the sign-in form is redacted as well');
  assert.throws(() => inspect(recordings, 'check items', { index: 9 }), /has no request 9/);
  assert.throws(() => inspect(recordings, 'nope'), /Unknown recording nope/);
  // Adam stopped while it ran: the recording is kept, finished with what was written.
  const again = createRecordings({ dir });
  assert.deepEqual([again.get('Check items').status, again.entries(again.get('Check items')).length], ['stopped', 3]);
  // Recording the same workflow again takes over its name and keeps the earlier one.
  const second = again.create({ name: 'Check items', sessionId: 's2' });
  assert.equal(second.id, 'check-items-2');
  assert.equal(again.get('Check items'), second);
  assert.equal(again.list().length, 2);
});

test('a recording leads to a contract that signs in with the saved login of its site, and to utilities', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-rec-api-'));
  const sources = new LiveSources(path.join(dir, 'live.sqlite'), { authorize: () => true });
  t.after(() => { sources.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const recorder = new Recorder();
  const send = traffic(recorder);
  send({ method: 'POST', url: '/api/login', headers: { 'Content-Type': 'application/json' }, postData: JSON.stringify({ username: 'ada', password: 'pw-for-ada-1' }), body: { token: 'tok-abcdef-123', user: { name: 'Ada' } } });
  send({ url: '/api/items?state=open', headers: { Authorization: 'Bearer tok-abcdef-123' }, body: { items: [{ id: 1, title: 'First' }] } });
  const recordings = createRecordings({ dir });
  const item = recordings.create({ name: 'Items', sessionId: 's1' });
  recordings.write(item, recorder.har('1'));
  const entries = trafficOf({ recording: 'Items' }, { recordingOf: (name) => recordings.entries(recordings.get(name)) });
  assert.throws(() => trafficOf({}, {}), /give either recording/);
  const found = workflows(observed(entries));
  const signIn = found.find((entry) => entry.kind === 'sign-in');
  assert.deepEqual(signIn.auth.login, { path: '/api/login', method: 'POST', body: { username: '$username', password: '$password' }, token: 'token' });
  assert.equal(signIn.auth.as, 'bearer');
  assert(found.some((entry) => entry.kind === 'list' && entry.endpoint.path === '/api/items'), 'the list behind the workflow is found');
  assert(!found.some((entry) => entry.endpoint?.path === '/api/login'), 'the sign-in is not offered as a workflow of its own');

  const wallet = createWallet({ file: path.join(dir, 'wallet.json') });
  wallet.setOptions({ saveLogins: true });
  wallet.captureLogin({ origin: SITE, username: 'ada', password: 'pw-for-ada-1' });
  wallet.captureLogin({ origin: 'https://elsewhere.example', username: 'ada', password: 'other-site-pw' });
  const calls = [];
  let tokens = 0, expire = false;
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), ...init });
    const reply = (status, body, headers = {}) => ({ ok: status < 400, status, headers: { get: (name) => headers[name.toLowerCase()] ?? null, getSetCookie: () => [] }, text: async () => JSON.stringify(body) });
    if (String(url).endsWith('/api/login')) {
      const body = JSON.parse(init.body);
      return body.password === 'pw-for-ada-1' && body.username === 'ada' ? reply(200, { token: 'session-' + (++tokens) }) : reply(401, { error: 'bad' });
    }
    if (init.headers.authorization !== 'Bearer session-' + tokens || expire) { expire = false; return reply(401, { error: 'expired' }); }
    return reply(200, { items: [{ id: 1, title: 'First' }] });
  };
  const apis = createApis({ file: path.join(dir, 'apis.json'), wallet, sources, scope: { workspaceId: 'w' }, fetchImpl });
  const auth = { ...signIn.auth, credential: '127.0.0.1 8123 login' };
  assert.throws(() => apis.saveContract({ id: 'local', name: 'Local', baseUrl: SITE, auth: { ...auth, login: { ...auth.login, body: { username: 'ada', password: 'pw-for-ada-1' } } }, endpoints: [{ id: 'list-items', method: 'GET', path: '/api/items' }] }),
    /must use \$password|contains a value from the Secrets Wallet/);
  apis.saveContract({ id: 'local', name: 'Local', baseUrl: SITE, auth, endpoints: [{ id: 'list-items', method: 'GET', path: '/api/items', query: ['state'] }] });
  apis.approve('local', true);
  apis.saveProgram({ id: 'open-items', name: 'Open items', api: 'local', call: 'list-items', params: { state: 'open' } });
  const run = await apis.run('open-items');
  assert.equal(run.ok, true);
  assert.deepEqual(JSON.parse(calls[0].body), { username: 'ada', password: 'pw-for-ada-1' }, 'Adam filled the sign-in itself');
  assert.equal(calls[1].headers.authorization, 'Bearer session-1');
  // An expired session signs in again, once.
  expire = true;
  assert.equal((await apis.run('open-items')).ok, true);
  assert.equal(tokens, 2);
  // The login of another site is refused for this contract, by name.
  apis.saveContract({ id: 'local', name: 'Local', baseUrl: SITE, auth: { ...auth, credential: 'elsewhere.example login' }, endpoints: [{ id: 'list-items', method: 'GET', path: '/api/items' }] });
  apis.approve('local', true);
  apis.enable('open-items', true);
  await assert.rejects(apis.run('open-items'), /Wrong site: login elsewhere\.example login belongs to https:\/\/elsewhere\.example and is refused for http:\/\/127\.0\.0\.1:8123/);
  apis.close();
});
