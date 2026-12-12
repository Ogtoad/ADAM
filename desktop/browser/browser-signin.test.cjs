const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pickSignIn } = require('./browser-preload.cjs');
const { createWallet, browserUse } = require('../wallet/wallet.cjs');

const field = (type, name, value, extra = {}) => ({ type, name, id: name, value, visible: true, autocomplete: '', label: '', placeholder: '', ...extra });

test('a sign-in form is recognised by its fields, whatever the site calls them', () => {
  assert.deepEqual(pickSignIn([field('text', 'login_field', 'ada'), field('password', 'pw', 'correct horse'), field('submit', 'commit', 'Sign in')]),
    { kind: 'password', username: 'ada', password: 'correct horse', fields: {} });
  // An email field anywhere wins over an unrelated text field; extra sign-in details are kept.
  assert.deepEqual(pickSignIn([field('text', 'workspace', 'acme'), field('email', 'e', 'ada@example.com'), field('password', 'p', 's3cret!')]),
    { kind: 'password', username: 'ada@example.com', password: 's3cret!', fields: { workspace: 'acme' } });
  // autocomplete says it plainly.
  assert.equal(pickSignIn([field('text', 'a', 'other'), field('text', 'b', 'ada.l', { autocomplete: 'username' }), field('password', 'c', 'pw-1234')]).username, 'ada.l');
  // Labels and placeholders count as much as names.
  assert.equal(pickSignIn([field('text', 'f1', 'zed', { label: 'Member number' }), field('password', 'f2', 'pw-9999')]).username, 'zed');
  // Hidden, invisible and empty fields are not sign-in details.
  assert.deepEqual(pickSignIn([field('hidden', 'csrf', 'tok'), field('text', 'user', 'ada'), field('text', 'decoy', 'x', { visible: false }), field('password', 'pass', 'pw-1')]),
    { kind: 'password', username: 'ada', password: 'pw-1', fields: {} });
});

test('two-step sign-ins, one-time codes and new passwords are told apart', () => {
  assert.deepEqual(pickSignIn([field('email', 'identifier', 'ada@example.com')]), { kind: 'username', username: 'ada@example.com' });
  assert.deepEqual(pickSignIn([field('text', 'code', '123456', { autocomplete: 'one-time-code', inputMode: 'numeric' })]), { kind: 'otp', otp: '123456' });
  assert.equal(pickSignIn([field('text', 'user', 'ada'), field('password', 'p', 'pw-5555'), field('text', 'totp', '654321')]).otp, '654321');
  // Sign-up: the confirmed password; change of password: the new one.
  assert.equal(pickSignIn([field('email', 'email', 'ada@example.com'), field('password', 'p1', 'new-pass-1'), field('password', 'p2', 'new-pass-1')]).password, 'new-pass-1');
  assert.equal(pickSignIn([field('text', 'user', 'ada'), field('password', 'old', 'old-pass', { autocomplete: 'current-password' }),
    field('password', 'n1', 'fresh-pass', { autocomplete: 'new-password' }), field('password', 'n2', 'fresh-pass', { autocomplete: 'new-password' })]).password, 'fresh-pass');
  // Not sign-ins: a search box, a newsletter box, a form with nothing typed.
  assert.equal(pickSignIn([field('search', 'q', 'invoices')]), null);
  assert.equal(pickSignIn([field('text', 'q', 'invoices', { label: 'Search' })]), null);
  assert.equal(pickSignIn([field('text', 'user', ''), field('password', 'p', '')]), null);
  assert.equal(pickSignIn([field('text', 'title', 'Hello'), field('text', 'body', 'World')]), null);
});

function wallet(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-signin-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const file = path.join(dir, 'wallet.json');
  const vault = { protection: 'test', encrypt: (text) => 'enc:' + Buffer.from(text).toString('hex'), decrypt: (data) => Buffer.from(data.slice(4), 'hex').toString() };
  return { file, vault, wallet: createWallet({ file, vault }) };
}

test('a sign-in is saved only when the user turned saving on, and updates the same account instead of duplicating', (t) => {
  const { file, vault, wallet: w } = wallet(t);
  const site = 'http://127.0.0.1:8123';
  assert.equal(w.options().saveLogins, false, 'off by default');
  assert.deepEqual(w.captureLogin({ origin: site, username: 'ada', password: 'first-pass' }), { saved: false, reason: 'saving sign-ins is turned off' });
  assert.deepEqual(w.list(), []);
  w.setOptions({ saveLogins: true });
  assert.equal(createWallet({ file, vault }).options().saveLogins, true, 'the option survives a restart');
  assert.deepEqual(w.captureLogin({ origin: site, username: 'ada', password: 'first-pass', fields: { workspace: 'acme' } }), { saved: true, created: true, name: '127.0.0.1 8123 login', site });
  assert.deepEqual(w.captureLogin({ origin: site, username: 'ADA', password: 'first-pass', fields: { workspace: 'acme' } }), { saved: false, unchanged: true, name: '127.0.0.1 8123 login', site });
  assert.deepEqual(w.captureLogin({ origin: site, username: 'ada', password: 'second-pass', fields: { workspace: 'acme' } }), { saved: true, updated: true, name: '127.0.0.1 8123 login', site });
  assert.equal(w.list().length, 1, 'the same account on the same site is one login');
  assert.equal(w.captureLogin({ origin: site, username: 'bo', password: 'bo-pass' }).name, '127.0.0.1 8123 login 2', 'another account gets its own');
  assert.equal(w.captureLogin({ origin: 'https://other.example', username: 'ada', password: 'x-pass' }).name, 'other.example login');
  assert.deepEqual(w.captureLogin({ origin: site, username: '', password: 'p' }), { saved: false, reason: 'no account name was found on the form' });
  assert(!fs.readFileSync(file, 'utf8').includes('second-pass'), 'stored encrypted');
  // A login a person had saved by hand for that site is updated too, not duplicated.
  const manual = w.save({ name: 'Intranet', kind: 'login', username: 'cy', secret: 'manual-pass', allow: ['browser:https://intra.example'] });
  assert.equal(w.captureLogin({ origin: 'https://intra.example', username: 'cy', password: 'changed-pass' }).name, 'Intranet');
  assert.equal(w.use(manual.id, 'browser:https://intra.example').secret, 'changed-pass');
});

test('a saved login is handed out for its own site only, and agents see names and sites, never values', (t) => {
  const { wallet: w } = wallet(t);
  w.setOptions({ saveLogins: true });
  const site = 'https://app.example';
  w.captureLogin({ origin: site, username: 'ada@example.com', password: 'hunter2-long', fields: { tenant: 'acme' } });
  const names = JSON.stringify(w.names());
  assert.deepEqual(w.names(), [{ name: 'app.example login', kind: 'account', site, allow: ['browser:' + site] }]);
  for (const value of ['ada@example.com', 'hunter2-long', 'acme']) assert(!names.includes(value), value + ' shown to agents');
  // The form on the site itself: yes. Any other site, or a look-alike: refused by name.
  assert.equal(w.use('app.example login', browserUse('https://app.example/login?next=/')).secret, 'hunter2-long');
  assert.deepEqual(w.use('app.example login', browserUse('https://app.example/')).fields, { tenant: 'acme' });
  for (const other of ['https://evil.example', 'http://app.example', 'https://app.example.evil.example', 'https://app.example:8443'])
    assert.throws(() => w.use('app.example login', browserUse(other)), /^Error: Wrong site: login app\.example login belongs to https:\/\/app\.example and is refused for /);
  // An API contract on the same site may use it; one on another site may not; shell may not.
  assert.equal(w.use('app.example login', 'api:app', { origin: site }).username, 'ada@example.com');
  assert.throws(() => w.use('app.example login', 'api:other', { origin: 'https://api.other.example' }), /Wrong site/);
  assert.throws(() => w.use('app.example login', 'shell'), /No permission/);
  // The user editing the allow list cannot widen a site-bound login to another site either.
  const [item] = w.list();
  w.save({ id: item.id, name: item.name, kind: 'login', username: 'ada@example.com', allow: ['browser:' + site, 'browser:https://evil.example'] });
  assert.throws(() => w.use(item.name, 'browser:https://evil.example'), /Wrong site/);
  assert.deepEqual(w.allowedFor('browser:https://evil.example'), []);
  assert.equal(w.allowedFor('browser:' + site).length, 1);
  // Values the recordings must never show include the account name.
  assert(w.knownValues().includes('ada@example.com') && w.knownValues().includes('hunter2-long'));
  assert.equal(w.redact('pw=hunter2-long&u=x'), 'pw=************&u=x');
  assert.equal(w.redact('pw=' + encodeURIComponent('hunter2-long') + ' ' + Buffer.from('hunter2-long').toString('base64')).includes('aHVudGVy'), false);
});
