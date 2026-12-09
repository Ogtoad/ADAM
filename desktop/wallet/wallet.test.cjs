const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createWallet, browserUse } = require('./wallet.cjs');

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
  assert.deepEqual(Object.keys(saved).sort(), ['allow', 'hasSecret', 'id', 'kind', 'name', 'updatedAt']);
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
