const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createWallet, registerWallet, browserUse } = require('./wallet.cjs');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-wallet-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const file = path.join(dir, 'wallet.json');
  const vault = { protection: 'test', encrypt: (text) => 'enc:' + Buffer.from(text).toString('hex'), decrypt: (data) => Buffer.from(data.slice(4), 'hex').toString() };
  return { file, vault, wallet: createWallet({ file, vault }) };
}

test('a secret is stored encrypted, never listed, and handed out only for an allowed use', (t) => {
  const { file, vault, wallet } = setup(t);
  const saved = wallet.save({ name: 'GitHub token', kind: 'token', secret: 'ghp_supersecretvalue', allow: ['api:github', 'browser:https://github.com'] });
  assert.deepEqual(Object.keys(saved).sort(), ['allow', 'hasSecret', 'id', 'kind', 'name', 'updatedAt', 'variable']);
  assert.deepEqual([saved.kind, saved.variable], ['variable', 'GITHUB_TOKEN'], 'a token of before is an environment variable of its name');
  assert(!fs.readFileSync(file, 'utf8').includes('ghp_supersecretvalue'), 'not in the file as plain text');
  // POSIX modes mean nothing on Windows, where the user profile's ACL keeps these files private (platform.cjs).
  if (require('../runtime/platform.cjs').current.posixModes) assert.equal((fs.statSync(file).mode & 0o777), 0o600);
  assert(!JSON.stringify([wallet.list(), wallet.names()]).includes('ghp_'));
  assert.equal(wallet.use('github token', 'api:github').secret, 'ghp_supersecretvalue');
  assert.equal(wallet.use(saved.id, browserUse('https://github.com/login?x=1')).secret, 'ghp_supersecretvalue');
  assert.throws(() => wallet.use('GitHub token', 'browser:https://evil.example'), /No permission: credential GitHub token is not allowed for browser:https:\/\/evil\.example/);
  assert.throws(() => wallet.use('GitHub token', 'shell'), /not allowed for shell/);
  assert.throws(() => wallet.use('Nope', 'shell'), /Unknown credential Nope/);
  assert.equal(wallet.redact('Authorization: Bearer ghp_supersecretvalue!'), 'Authorization: Bearer ********************!');
  assert.equal(createWallet({ file, vault }).use('GitHub token', 'api:github').secret, 'ghp_supersecretvalue', 'survives a restart');
});

test('without a keyring a secret is only obscured, and the wallet warns that it is not encrypted and what gives encryption', (t) => {
  const { file, vault } = setup(t);
  const commands = (wallet) => { const added = {}; registerWallet({ add: (name, _schema, _required, run) => { added[name] = run; }, wallet }); return added; };
  const plain = createWallet({ file });
  plain.save({ name: 'Token', kind: 'variable', secret: 'plain-secret-value', allow: ['shell'] });
  assert(fs.readFileSync(file, 'utf8').includes(Buffer.from('plain-secret-value').toString('base64')), 'the value is in the file as base64, which anyone who reads the file can undo');
  const listed = commands(plain)['wallet.list']();
  assert.equal(listed.protection, 'file-permissions');
  assert.match(listed.warning, /not encrypted/);
  assert.match(listed.warning, /GNOME Keyring or KWallet/);
  assert(!JSON.stringify(listed).includes('plain-secret-value'));
  // With a keyring there is nothing to warn of.
  const kept = commands(createWallet({ file: file + '.keyring', vault: { ...vault, protection: 'os-keyring' } }))['wallet.list']();
  assert.deepEqual([kept.protection, 'warning' in kept], ['os-keyring', false]);
});

test('credentials are replaced and removed in one place, and bad input is refused', (t) => {
  const { wallet } = setup(t);
  const login = wallet.save({ name: 'Intranet', kind: 'login', username: 'ada', secret: 'first-password', allow: ['browser:https://intra.example'] });
  const renamed = wallet.save({ id: login.id, name: 'Intranet', kind: 'login', username: 'ada.l', allow: ['browser:https://intra.example', 'shell'] });
  assert.equal(renamed.username, 'ada.l');
  assert.equal(wallet.use('Intranet', 'shell').secret, 'first-password', 'a blank secret keeps the stored one');
  wallet.save({ id: login.id, name: 'Intranet', kind: 'login', username: 'ada.l', secret: 'second-password', allow: ['shell'] });
  assert.equal(wallet.use('Intranet', 'shell').secret, 'second-password');
  assert.throws(() => wallet.save({ name: 'intranet', kind: 'token', secret: 'x' }), /already exists/);
  assert.throws(() => wallet.save({ name: 'No user', kind: 'login', secret: 'x' }), /needs a username/);
  assert.throws(() => wallet.save({ name: 'Empty', kind: 'token' }), /Enter the secret value/);
  assert.throws(() => wallet.save({ name: 'Bad use', kind: 'token', secret: 'x', allow: ['everything'] }), /Unknown use everything/);
  assert.throws(() => wallet.save({ name: 'Bad kind', kind: 'cert', secret: 'x' }), /kind must be/);
  assert.deepEqual(wallet.allowedFor('shell').map((c) => c.name), ['Intranet']);
  assert.deepEqual(wallet.remove(login.id), { removed: 'Intranet' });
  assert.deepEqual(wallet.list(), []);
  assert.throws(() => wallet.remove(login.id), /Unknown credential/);
});

test('the wallet keeps environment variables, OAuth sign-ins, site sessions, accounts and any other secret', (t) => {
  const { file, wallet } = setup(t);
  // A variable is given to an allowed command under its own name (and the name of before).
  wallet.save({ name: 'GitHub', kind: 'variable', variable: 'GH_TOKEN', secret: 'ghp_value_of_the_variable', allow: ['shell'] });
  assert.deepEqual(wallet.variables(['GitHub']), { GH_TOKEN: 'ghp_value_of_the_variable', ADAM_SECRET_GITHUB: 'ghp_value_of_the_variable' });
  assert.throws(() => wallet.variables(['GitHub'], 'program:other'), /not allowed for program:other/);
  assert.throws(() => wallet.save({ name: 'Again', kind: 'variable', variable: 'GH_TOKEN', secret: 'x', allow: [] }), /already given as GH_TOKEN/);
  assert.throws(() => wallet.save({ name: 'Bad', kind: 'variable', variable: '9LIVES', secret: 'x' }), /A variable name is letters/);
  // Any other secret, with or without a variable.
  const other = wallet.save({ name: 'Signing key', kind: 'secret', secret: 'a-signing-key-value', note: 'For releases', allow: ['shell'] });
  assert.equal(other.variable, undefined);
  assert.deepEqual(wallet.variables(['Signing key']), { ADAM_SECRET_SIGNING_KEY: 'a-signing-key-value' });
  // An OAuth sign-in starts signed out, and is not given to commands.
  const oauth = wallet.save({ name: 'Calendar', kind: 'oauth', service: { authorizeUrl: 'https://auth.example/authorize', tokenUrl: 'https://auth.example/token', clientId: 'adam', scopes: 'read write' }, allow: ['api:calendar'] });
  assert.deepEqual([oauth.hasSecret, oauth.service.scopes], [false, ['read', 'write']]);
  assert.throws(() => wallet.save({ name: 'Loose', kind: 'oauth', service: { authorizeUrl: 'http://auth.example/a', tokenUrl: 'https://auth.example/t', clientId: 'x' } }), /must start with https/);
  wallet.setTokens('Calendar', JSON.stringify({ access: 'access-token-value', refresh: 'r', expires: 0 }));
  assert.equal(JSON.parse(wallet.tokensOf('Calendar')).access, 'access-token-value');
  assert.throws(() => wallet.variables(['Calendar']), /an OAuth sign-in, which is not given to commands/);
  // A site's session: pasted or kept, read for that site, and run out after its date.
  wallet.save({ kind: 'cookies', name: 'shop session', site: 'https://shop.example', secret: 'sid=abc123456; theme=dark' });
  assert.equal(wallet.cookiesFor('https://shop.example').header, 'sid=abc123456; theme=dark');
  assert.deepEqual(wallet.list().find((item) => item.kind === 'cookies').allow, ['browser:https://shop.example']);
  wallet.keepCookies({ origin: 'https://shop.example', cookies: [{ name: 'sid', value: 'renewed-session-id', expires: Math.floor(Date.now() / 1000) - 10 }] });
  assert.equal(wallet.cookiesFor('https://shop.example'), null, 'run out');
  assert.equal(wallet.list().filter((item) => item.kind === 'cookies').length, 1, 'one entry per site, replaced');
  assert.equal(wallet.list().find((item) => item.kind === 'cookies').expired, true);
  wallet.keepCookies({ origin: 'https://mail.example', cookies: 'session=fresh-session-value' });
  assert.equal(wallet.cookiesFor('https://mail.example').name, 'mail.example session');
  assert.throws(() => wallet.save({ kind: 'cookies', name: 'Nowhere', secret: 'a=b' }), /belong to a site/);
  // An account is its site's; agents see names only.
  wallet.save({ kind: 'account', name: 'shop account', site: 'https://shop.example', username: 'ada', secret: 'account-password' });
  assert.throws(() => wallet.use('shop account', 'browser:https://evil.example'), /Wrong site/);
  assert.equal(wallet.use('shop account', 'browser:https://shop.example').secret, 'account-password');
  assert.equal(JSON.stringify(wallet.names()).includes('account-password'), false);
  for (const value of ['ghp_value_of_the_variable', 'access-token-value', 'fresh-session-value', 'account-password']) {
    assert.equal(fs.readFileSync(file, 'utf8').includes(value), false, value + ' is not kept in the clear');
    assert.equal(wallet.redact('x ' + value + ' y').includes(value), false, value + ' is redacted');
  }
});
