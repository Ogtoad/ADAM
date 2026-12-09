const test = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: tick } = require('node:timers/promises');
const { Recorder, redactJson, redactUrl, redactBody, scrub } = require('./browser-devtools.cjs');

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';

function recorded() {
  const recorder = new Recorder({ redact: (text) => text.split('wallet-secret-value').join('*******************') });
  const bodies = { r1: { body: JSON.stringify({ user: { id: 7, name: 'Ada', api_key: 'k-123' }, access_token: JWT, items: [{ id: 1, title: 'One' }] }), base64Encoded: false } };
  const send = (method, params) => recorder.onEvent(method, params, async (id) => bodies[id]);
  send('Network.requestWillBeSent', { requestId: 'r1', wallTime: 1700000000, timestamp: 10, type: 'Fetch',
    request: { method: 'POST', url: 'https://api.example.com/v1/items?page=2&token=abc123', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      postData: JSON.stringify({ title: 'One', secret: 'hunter2', note: 'wallet-secret-value' }) } });
  send('Network.requestWillBeSentExtraInfo', { requestId: 'r1', headers: { Authorization: 'Bearer live-token-1', Cookie: 'sid=abc; theme=dark' } });
  send('Network.responseReceived', { requestId: 'r1', timestamp: 10.2, response: { status: 201, statusText: 'Created', mimeType: 'application/json', protocol: 'h2', headers: { 'Set-Cookie': 'sid=new; HttpOnly', 'Content-Type': 'application/json' } } });
  send('Network.loadingFinished', { requestId: 'r1', timestamp: 10.3, encodedDataLength: 120 });
  send('Network.requestWillBeSent', { requestId: 'r2', wallTime: 1700000001, timestamp: 11, type: 'Image', request: { method: 'GET', url: 'https://cdn.example.com/a.png', headers: {} } });
  send('Network.loadingFailed', { requestId: 'r2', errorText: 'net::ERR_ABORTED' });
  send('Runtime.consoleAPICalled', { type: 'warning', args: [{ type: 'string', value: 'slow' }, { type: 'number', value: 3 }, { type: 'object', description: 'Object' }] });
  send('Runtime.exceptionThrown', { exceptionDetails: { text: 'Uncaught', exception: { description: 'TypeError: x is undefined' }, url: 'https://app.example.com/a.js?token=zzz', lineNumber: 4 } });
  send('Log.entryAdded', { entry: { level: 'error', source: 'network', text: 'Failed to load resource ' + JWT, url: 'https://api.example.com/x' } });
  return recorder;
}

test('console output and network requests are recorded for agents, with secrets replaced', async () => {
  const recorder = recorded();
  await tick();
  assert.deepEqual(recorder.console().map((m) => [m.level, m.text]), [['warn', 'slow 3 Object'], ['error', 'TypeError: x is undefined'], ['error', 'Failed to load resource [redacted]']]);
  assert.equal(recorder.console({ after: 2 }).length, 1);
  const listed = recorder.network({ filter: 'api.example' });
  assert.equal(listed.total, 2);
  assert.deepEqual(listed.requests.map((r) => [r.method, r.status, r.state, r.ms]), [['POST', 201, 'done', 300]]);
  assert.match(listed.requests[0].url, /page=2&token=%5Bredacted%5D$/);
  assert.equal(recorder.network({ type: 'image' }).requests[0].state, 'failed: net::ERR_ABORTED');
  const detail = recorder.request('r1');
  const header = (list, name) => list.find((h) => h.name === name).value;
  assert.equal(header(detail.requestHeaders, 'Authorization'), 'Bearer [redacted]', 'the scheme stays, the token goes');
  assert.equal(header(detail.requestHeaders, 'Cookie'), '[redacted]');
  assert.equal(header(detail.responseHeaders, 'Set-Cookie'), '[redacted]');
  assert.deepEqual(JSON.parse(detail.requestBody), { title: 'One', secret: '[redacted]', note: '*******************' });
  assert.deepEqual(JSON.parse(detail.responseBody), { user: { id: 7, name: 'Ada', api_key: '[redacted]' }, access_token: '[redacted]', items: [{ id: 1, title: 'One' }] });
  assert.throws(() => recorder.request('nope'), /Unknown request nope/);
});

test('the HTTP Archive is valid HAR 1.2 and carries no credential, cookie or token', async () => {
  const recorder = recorded();
  await tick();
  const text = recorder.har('1.0');
  for (const secret of ['live-token-1', 'sid=abc', 'sid=new', 'hunter2', 'k-123', 'abc123', 'wallet-secret-value', JWT]) assert(!text.includes(secret), secret + ' leaked');
  const { log } = JSON.parse(text);
  assert.equal(log.version, '1.2');
  assert.equal(log.creator.name, 'Adam');
  assert.equal(log.entries.length, 2);
  const [entry] = log.entries;
  assert.equal(entry.request.method, 'POST');
  assert.deepEqual(entry.request.cookies, []);
  assert.deepEqual(entry.response.cookies, []);
  assert.equal(entry.response.status, 201);
  assert.equal(entry.response.content.mimeType, 'application/json');
  assert.deepEqual(entry.timings, { send: 0, wait: 200, receive: 100 });
  assert.deepEqual(entry.request.queryString, [{ name: 'page', value: '2' }, { name: 'token', value: '[redacted]' }]);
  assert.equal(redactUrl('https://u:p@h.example/x?api_key=1&q=2'), 'https://h.example/x?api_key=%5Bredacted%5D&q=2');
  assert.deepEqual(redactJson({ a: 1, session: { id: 'x' }, enabled_auth: true }), { a: 1, session: { id: 'x' }, enabled_auth: true }, 'containers and flags are kept');
});

test('secrets written inside free text are scrubbed too', () => {
  const html = '<script>fetch("/api/items?page=1&token=querysecret", {headers:{Authorization:"Bearer header-secret-123"}}); const cfg = {apiKey: "k_live_98765", theme: "dark"}</script>';
  const cleaned = redactBody(html, 'text/html');
  for (const secret of ['querysecret', 'header-secret-123', 'k_live_98765']) assert(!cleaned.includes(secret), secret);
  assert.match(cleaned, /page=1&token=\[redacted\]/);
  assert.match(cleaned, /Bearer \[redacted\]/);
  assert.match(cleaned, /theme: "dark"/, 'ordinary values are left alone');
  assert.equal(scrub('Failed: password=hunter2; retry'), 'Failed: password=[redacted]; retry');
  assert.equal(scrub('The token bucket refilled after 3 seconds'), 'The token bucket refilled after 3 seconds');
});

// A made-up value in the shape of a payment provider's secret key. It is put together here so
// the file holds no literal that a secret scanner would take for a real one.
const PAYMENT_KEY = ['sk', 'live', '4eC39HqLyjWDarjtT1zdp7dc'].join('_');
test('a credential is caught by where it is or what it looks like, not only by its field name', () => {
  const recorder = new Recorder();
  recorder.onEvent('Network.requestWillBeSent', { requestId: 'q', wallTime: 1700000000, timestamp: 1, type: 'XHR', request: { method: 'GET',
    url: 'https://api.example.com/v1/me?k=ghp_abcdefghijklmnopqrstuvwxyz0123456789&rev=da39a3ee5e6b4b0d3255bfef95601890afd80709',
    headers: { 'X-Acme-Client': 'aB3dE5fG7hI9jK1lM3nO5pQ7rS9tU1vW3xY5zA7bC9', 'X-Trace': 'plain-value', Accept: 'application/json', 'User-Agent': 'Adam/1.0', Referer: 'https://app.example.com/?sid=zzz' } } });
  recorder.onEvent('Network.responseReceived', { requestId: 'q', timestamp: 1.1, response: { status: 200, statusText: 'OK', mimeType: 'application/json', headers: { 'Content-Type': 'application/json', 'X-Acme-Refresh': 'r-12345' } } });
  recorder.requests.get('q').body = JSON.stringify({ id: '2f1c9b1e-8c4b-4a53-9f0e-1c2d3e4f5a6b', commit: 'da39a3ee5e6b4b0d3255bfef95601890afd80709', blob: 'Zm9vYmFyMTIzNDU2Nzg5MEFCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFla', note: 'Paid with ' + PAYMENT_KEY + ' today', title: 'An ordinary sentence about internationalisation and configuration.' });
  recorder.requests.get('q').done = true;
  const detail = recorder.request('q');
  const header = (list, name) => list.find((h) => h.name === name).value;
  assert.equal(header(detail.requestHeaders, 'X-Acme-Client'), '[redacted]', 'an unknown header is not trusted');
  assert.equal(header(detail.requestHeaders, 'X-Trace'), '[redacted]');
  assert.equal(header(detail.requestHeaders, 'Accept'), 'application/json');
  assert.equal(header(detail.requestHeaders, 'User-Agent'), 'Adam/1.0');
  assert.equal(header(detail.requestHeaders, 'Referer'), 'https://app.example.com/?sid=%5Bredacted%5D');
  assert.equal(header(detail.responseHeaders, 'X-Acme-Refresh'), '[redacted]');
  assert.match(detail.url, /k=%5Bredacted%5D&rev=da39a3ee/, 'a provider key in a query is caught; a commit hash is not');
  const body = JSON.parse(detail.responseBody);
  assert.equal(body.id, '2f1c9b1e-8c4b-4a53-9f0e-1c2d3e4f5a6b');
  assert.equal(body.commit, 'da39a3ee5e6b4b0d3255bfef95601890afd80709');
  assert.equal(body.blob, '[redacted]', 'a long generated-looking value');
  assert.equal(body.note, 'Paid with [redacted] today');
  assert.equal(body.title, 'An ordinary sentence about internationalisation and configuration.');
  const har = recorder.har();
  for (const secret of ['ghp_abcdef', 'aB3dE5fG7hI9', PAYMENT_KEY.slice(0, 13), 'r-12345', 'sid=zzz']) assert(!har.includes(secret), secret);
});

// ----- adversarial cases: what a page or an API could do to slip a secret past the archive
function session(secrets = []) {
  const recorder = new Recorder({ secrets: () => secrets });
  let n = 0;
  const add = ({ method = 'GET', url, type = 'Fetch', headers = {}, postData, status = 200, mimeType = 'application/json', responseHeaders = {}, body }) => {
    const id = 'a' + (++n);
    recorder.onEvent('Network.requestWillBeSent', { requestId: id, wallTime: 1700000000 + n, timestamp: n, type, request: { method, url, headers, postData } });
    recorder.onEvent('Network.responseReceived', { requestId: id, timestamp: n + 0.1, response: { status, statusText: 'OK', mimeType, headers: responseHeaders } });
    recorder.onEvent('Network.loadingFinished', { requestId: id, timestamp: n + 0.2, encodedDataLength: 10 });
    if (body !== undefined) recorder.requests.get(id).body = body;
    return id;
  };
  return { recorder, add };
}
const leaks = (text, secrets) => secrets.filter((secret) => text.includes(secret));

test('sign-in and token endpoints keep their field names and lose every value, both ways', () => {
  const { recorder, add } = session();
  const login = add({ method: 'POST', url: 'https://app.example/api/v1/login?next=%2Fhome&tenant=acme', headers: { 'Content-Type': 'application/json' },
    postData: JSON.stringify({ email: 'ada@example.com', pass: 'Tr0ub4dor', remember: true }), responseHeaders: { 'Set-Cookie': 'sid=abc123' },
    body: JSON.stringify({ user: { id: 7, name: 'Ada Lovelace' }, session: 'opaque-session-value', expires: 3600 }) });
  const token = add({ method: 'POST', url: 'https://idp.example/oauth2/token', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    postData: 'grant_type=authorization_code&code=SplxlOBeZQQYbYS6WxSbIA&redirect_uri=https%3A%2F%2Fapp.example%2Fcb', body: '{"access_token":"2YotnFZFEjr1zCsicMWpAA","token_type":"Bearer"}' });
  // The sign-in page itself, and a form posted without a content type.
  const page = add({ url: 'https://app.example/signin', type: 'Document', mimeType: 'text/html', body: '<form><input name="user" value="prefilled-ada"></form>' });
  const bare = add({ method: 'POST', url: 'https://app.example/do', postData: 'user=ada&pwd=hunter22&x=1' });
  const detail = recorder.request(login);
  assert.equal(detail.signIn, true);
  assert.deepEqual(JSON.parse(detail.requestBody), { email: '[redacted]', pass: '[redacted]', remember: true });
  assert.deepEqual(JSON.parse(detail.responseBody), { user: { id: '[redacted]', name: '[redacted]' }, session: '[redacted]', expires: '[redacted]' });
  assert.match(detail.url, /next=%5Bredacted%5D&tenant=%5Bredacted%5D/);
  assert.equal(recorder.request(token).requestBody, 'grant_type=%5Bredacted%5D&code=%5Bredacted%5D&redirect_uri=%5Bredacted%5D');
  assert.equal(recorder.request(page).responseBody, '[redacted]');
  assert.equal(recorder.request(bare).requestBody, 'user=%5Bredacted%5D&pwd=%5Bredacted%5D&x=%5Bredacted%5D', 'a password field makes it a sign-in call');
  const har = recorder.har();
  assert.deepEqual(leaks(har, ['ada@example.com', 'Tr0ub4dor', 'abc123', 'Ada Lovelace', 'opaque-session-value', 'SplxlOBeZQQYbYS6WxSbIA', '2YotnFZFEjr1zCsicMWpAA', 'prefilled-ada', 'hunter22', 'acme']), []);
  assert.equal(JSON.parse(har).log.entries.filter((entry) => entry._signIn).length, 4);
});

test('a value typed into a sign-in form is redacted in every encoding it travels in', () => {
  const typed = ['p@ss w0rd!&"<x>', 'ada.lovelace'];
  const { recorder, add } = session(typed);
  add({ method: 'POST', url: 'https://app.example/api/items?q=' + encodeURIComponent(typed[0]), headers: { 'Content-Type': 'application/json' },
    postData: JSON.stringify({ note: 'copied ' + typed[0], who: typed[1] }),
    body: JSON.stringify({ echo: Buffer.from(typed[0]).toString('base64'), html: typed[0].replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
      form: encodeURIComponent(typed[0]).replace(/%20/g, '+').replace(/!/g, '%21'), url: Buffer.from(typed[0]).toString('base64url') }) });
  recorder.onEvent('Runtime.consoleAPICalled', { type: 'log', args: [{ type: 'string', value: 'debug user=' + typed[1] + ' pw=' + typed[0] }] });
  const har = recorder.har();
  const everything = har + JSON.stringify(recorder.console()) + JSON.stringify(recorder.network()) + JSON.stringify(recorder.request('a1'));
  const forms = [typed[0], encodeURIComponent(typed[0]), JSON.stringify(typed[0]).slice(1, -1), Buffer.from(typed[0]).toString('base64'), 'p@ss', 'ada.lovelace', 'w0rd!'];
  assert.deepEqual(leaks(everything, forms), []);
  assert.equal(JSON.parse(har).log.entries[0]._signIn, true, 'a request carrying a typed password counts as a sign-in');
});

test('credentials hidden in places an allowlist of fields would miss are caught', () => {
  const { recorder, add } = session();
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiJ9.c2lnbmF0dXJlLXNpZ25hdHVyZQ';
  add({ url: 'https://app.example/cb#access_token=frag-token-value&state=xyz&expires_in=3600', type: 'Document', mimeType: 'text/html',
    body: '<input type="hidden" name="authenticity_token" value="hidden-csrf-value"><meta name="csrf-token" content="meta-csrf-value"><input type="password" value="prefilled-pw"><script>var cfg={"apiToken":"script-token-value","Password" : \'quoted pw value\'}; document.cookie="connect.sid=s%3Acookie-value"</script>' });
  add({ url: 'https://app.example/magic/' + jwt + '/open', type: 'Document', mimeType: 'text/html', body: 'ok' });
  add({ method: 'POST', url: 'https://app.example/graphql', headers: { 'Content-Type': 'application/json' },
    postData: JSON.stringify({ query: 'mutation { connect(apiKey: "gql-inline-key", name: "x") }', variables: { input: { clientSecret: 'variables-secret', title: 'keep me' } } }),
    body: JSON.stringify({ data: { payload: JSON.stringify({ refresh_token: 'nested-json-token', ok: true }) } }) });
  add({ method: 'POST', url: 'https://app.example/upload', headers: { 'Content-Type': 'multipart/form-data; boundary=XyZ' },
    postData: '--XyZ\r\nContent-Disposition: form-data; name="title"\r\n\r\nholiday\r\n--XyZ\r\nContent-Disposition: form-data; name="api_key"\r\n\r\nmultipart-key-value\r\n--XyZ--\r\n' });
  add({ url: 'https://u:basic-pass@app.example/export?X-Amz-Signature=deadbeefcafe&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F2024&format=csv', mimeType: 'text/csv', body: 'id,name\n1,Widget' });
  // A truncated JSON body cannot be parsed; its pairs are still found as text.
  add({ url: 'https://app.example/api/profile', body: '{"name":"Ada","sessionToken":"truncated-session-tok' });
  add({ url: 'https://app.example/api/me', headers: { 'X-Custom-Auth': 'custom-header-secret', 'If-None-Match': 'W/"etag-1"' }, responseHeaders: { 'X-Session': 'response-header-secret' }, body: '{"author":"Ada","passengers":2,"tokenizer":"bpe"}' });
  const har = recorder.har();
  assert.deepEqual(leaks(har, ['frag-token-value', 'xyz', 'hidden-csrf-value', 'meta-csrf-value', 'prefilled-pw', 'script-token-value', 'quoted pw value', 'cookie-value', jwt,
    'gql-inline-key', 'variables-secret', 'nested-json-token', 'multipart-key-value', 'basic-pass', 'deadbeefcafe', 'AKIAIOSFODNN7EXAMPLE', 'truncated-session-tok', 'custom-header-secret', 'response-header-secret']), []);
  // What is not a secret is left for the agent to read.
  const plain = JSON.parse(har).log.entries.map((entry) => [entry.request.url, entry.request.postData?.text, entry.response.content.text,
    ...entry.request.headers.map((h) => h.value)].join('\n')).join('\n');
  for (const kept of ['keep me', 'holiday', 'format=csv', 'expires_in=3600', '"author":"Ada"', '"passengers":2', '"tokenizer":"bpe"', 'W/"etag-1"']) assert(plain.includes(kept), kept + ' was lost');
});
