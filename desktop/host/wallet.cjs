// The Secrets Wallet: named credentials (API keys, tokens, logins) kept in one place. A secret's
// value is encrypted at rest, is never returned by a command, and is handed out inside the host
// only for a use the user allowed for it: a browser origin, an API connection, a program, or
// shell commands. Anything on its way to an agent, a log or a widget goes through redact().
//
// A login saved from the embedded browser belongs to one site (its origin). It is handed out only
// for that origin: to fill the sign-in form there, or as the credentials of an API contract whose
// base address is on that origin. Any other site is refused with a "Wrong site" error.
const fs = require('node:fs');
const { documentOf } = require('./librorum-file.cjs');
const { randomUUID } = require('node:crypto');
const { redactKnown } = require('./browser-devtools.cjs');

const KINDS = ['api-key', 'token', 'login'];
const LIMITS = { name: 80, username: 200, secret: 8192, allow: 40, credentials: 200, fields: 8, field: 400 };
const ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d+)?$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,79}$/;
const USE = /^(browser:https?:\/\/[a-z0-9.-]+(:\d+)?|api:[a-z0-9][a-z0-9-]{0,40}|program:[a-z0-9][a-z0-9-]{0,40}|shell)$/;
// Without an OS keyring the value is only obscured; the file's permissions are the protection.
const PLAIN = { protection: 'file-permissions', encrypt: (text) => Buffer.from(text, 'utf8').toString('base64'),
  decrypt: (data) => Buffer.from(data, 'base64').toString('utf8') };

function browserUse(url) {
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw Error('Not a web address');
  return 'browser:' + parsed.origin;
}
const originOfUse = (use) => (String(use).startsWith('browser:') ? String(use).slice(8) : null);
// The name a login saved from the browser gets: the site's host (and port), never the account.
const loginName = (origin) => { const url = new URL(origin); return (url.hostname + (url.port ? ' ' + url.port : '')).slice(0, 70) + ' login'; };

function createWallet({ file, doc, vault = PLAIN, notify = () => {} }) {
  const store = documentOf({ doc, file });
  let items = [];
  // saveLogins: sign-ins typed into the embedded browser are saved here. Off until the user turns it on.
  let options = { saveLogins: false };
  try {
    const stored = store.read();
    if (Array.isArray(stored.credentials)) items = stored.credentials;
    if (stored.options && typeof stored.options === 'object') options = { ...options, saveLogins: stored.options.saveLogins === true };
  } catch {}
  const persist = () => {
    store.write({ version: 1, options, credentials: items });
    notify({ type: 'wallet.changed', payload: { count: items.length } });
  };
  const describe = (item) => ({ id: item.id, name: item.name, kind: item.kind, ...(item.username ? { username: item.username } : {}),
    ...(item.origin ? { site: item.origin } : {}), ...(item.captured ? { captured: true } : {}),
    allow: [...item.allow], hasSecret: Boolean(item.secret), updatedAt: item.updatedAt });
  const find = (reference) => items.find((item) => item.id === reference || item.name.toLowerCase() === String(reference).toLowerCase());
  const open = (item) => { try { return vault.decrypt(item.secret); } catch { throw Error('Credential ' + item.name + ' could not be decrypted; replace it in the wallet'); } };
  const openFields = (item) => { if (!item.fields) return {}; try { return JSON.parse(vault.decrypt(item.fields)); } catch { return {}; } };
  const values = (item) => { try { return [open(item)]; } catch { return []; } };
  // A site-bound login may be used on its own origin only, whatever else it is allowed for.
  function permitted(item, use, origin) {
    const at = originOfUse(use) ?? origin ?? null;
    if (item.origin) {
      if (at && at !== item.origin) throw Error('Wrong site: login ' + item.name + ' belongs to ' + item.origin + ' and is refused for ' + at + '.');
      if (at === item.origin) return true;
    }
    return item.allow.includes(use);
  }
  const sameLogin = (item, origin, username) => item.kind === 'login' && (item.origin === origin || (!item.origin && item.allow.includes('browser:' + origin)))
    && item.username.toLowerCase() === username.toLowerCase();
  return {
    protection: vault.protection,
    list: () => items.map(describe),
    // What an agent may know: which credentials exist and what each may be used for.
    names: () => items.map(({ name, kind, allow, origin }) => ({ name, kind, ...(origin ? { site: origin } : {}), allow: [...allow] })),
    allowedFor: (use) => items.filter((item) => { try { return permitted(item, use); } catch { return false; } }).map(describe),
    options: () => ({ ...options }),
    setOptions(next = {}) {
      if (next.saveLogins !== undefined) options.saveLogins = next.saveLogins === true;
      persist();
      return { ...options };
    },
    save({ id, name, kind, username = '', secret, allow = [], site }) {
      const existing = id ? items.find((item) => item.id === id) : undefined;
      if (id && !existing) throw Error('Unknown credential ' + id);
      if (typeof name !== 'string' || !NAME.test(name.trim())) throw Error('Give the credential a name of letters, digits, spaces, dots, dashes or underscores');
      if (!KINDS.includes(kind)) throw Error('kind must be one of: ' + KINDS.join(', '));
      if (typeof username !== 'string' || username.length > LIMITS.username) throw Error('The username is too long');
      if (kind === 'login' && !username.trim()) throw Error('A login needs a username');
      if (!Array.isArray(allow) || allow.length > LIMITS.allow) throw Error('Too many allowed uses');
      const uses = [...new Set(allow.map((use) => String(use).trim()).filter(Boolean))];
      const bad = uses.find((use) => !USE.test(use));
      if (bad) throw Error('Unknown use ' + bad + '. Use browser:https://host, api:<connection>, program:<program> or shell');
      if (site !== undefined && site !== null && site !== '' && (typeof site !== 'string' || !ORIGIN.test(site))) throw Error('site must be an origin such as https://example.com');
      if (site && kind !== 'login') throw Error('Only a login can belong to a site');
      const clash = find(name.trim());
      if (clash && clash !== existing) throw Error('A credential named ' + name.trim() + ' already exists');
      if (secret !== undefined && secret !== '' && (typeof secret !== 'string' || secret.length > LIMITS.secret)) throw Error('The secret is too long');
      if (!existing && !secret) throw Error('Enter the secret value');
      if (!existing && items.length >= LIMITS.credentials) throw Error('The wallet is full');
      const now = new Date().toISOString();
      const next = { id: existing?.id ?? randomUUID(), name: name.trim(), kind, username: username.trim(), allow: uses,
        // A blank secret on an existing credential keeps the stored one.
        secret: secret ? vault.encrypt(secret) : existing.secret, createdAt: existing?.createdAt ?? now, updatedAt: now,
        ...((site === undefined ? existing?.origin : site) ? { origin: site === undefined ? existing.origin : site } : {}),
        ...(existing?.captured ? { captured: true } : {}), ...(existing?.fields ? { fields: existing.fields } : {}) };
      if (existing) items[items.indexOf(existing)] = next;
      else items.push(next);
      persist();
      return describe(next);
    },
    remove(id) {
      const item = items.find((entry) => entry.id === id);
      if (!item) throw Error('Unknown credential ' + id);
      items = items.filter((entry) => entry !== item);
      persist();
      return { removed: item.name };
    },
    // A sign-in seen in the embedded browser on origin. Saved only when the user turned saving
    // on; the same account on the same site is updated, never duplicated. Returns what was done.
    captureLogin({ origin, username = '', password, fields = {} }) {
      if (!options.saveLogins) return { saved: false, reason: 'saving sign-ins is turned off' };
      if (typeof origin !== 'string' || !ORIGIN.test(origin)) throw Error('Not a site origin: ' + origin);
      username = String(username ?? '').trim().slice(0, LIMITS.username);
      if (typeof password !== 'string' || !password || password.length > LIMITS.secret) return { saved: false, reason: 'no password' };
      if (!username) return { saved: false, reason: 'no account name was found on the form' };
      const extra = Object.fromEntries(Object.entries(fields ?? {}).filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && v && v.length <= LIMITS.field).slice(0, LIMITS.fields));
      const existing = items.find((item) => sameLogin(item, origin, username));
      const now = new Date().toISOString();
      if (existing) {
        const unchanged = open(existing) === password && JSON.stringify(openFields(existing)) === JSON.stringify(extra);
        if (unchanged) return { saved: false, unchanged: true, name: existing.name, site: origin };
        existing.secret = vault.encrypt(password);
        if (Object.keys(extra).length) existing.fields = vault.encrypt(JSON.stringify(extra));
        existing.updatedAt = now;
        persist();
        return { saved: true, updated: true, name: existing.name, site: origin };
      }
      if (items.length >= LIMITS.credentials) throw Error('The wallet is full');
      const base = loginName(origin);
      let name = base;
      for (let n = 2; find(name); n++) name = base + ' ' + n;
      const item = { id: randomUUID(), name, kind: 'login', username, allow: ['browser:' + origin], origin, captured: true,
        secret: vault.encrypt(password), ...(Object.keys(extra).length ? { fields: vault.encrypt(JSON.stringify(extra)) } : {}), createdAt: now, updatedAt: now };
      items.push(item);
      persist();
      return { saved: true, created: true, name, site: origin };
    },
    // The only way a value leaves the wallet, and only inside the host. origin: the site the
    // value is about to be sent to, when the use is not a browser origin itself (an API call).
    use(reference, use, { origin } = {}) {
      const item = find(reference);
      if (!item) throw Error('Unknown credential ' + reference + '. Use wallet.names to see what is stored.');
      if (!permitted(item, use, origin)) throw Error('No permission: credential ' + item.name + ' is not allowed for ' + use + '. The user can allow it in Settings, Secrets.');
      return { name: item.name, kind: item.kind, username: item.username, secret: open(item), fields: openFields(item), ...(item.origin ? { site: item.origin } : {}) };
    },
    // Values the browser's recordings must never show: every secret, and the account names of logins.
    knownValues: () => items.flatMap((item) => [...values(item), ...(item.kind === 'login' && item.username ? [item.username] : []), ...Object.values(openFields(item))]),
    // Replace every stored secret that appears in text, in the encodings it travels in. Same
    // length, so stream offsets hold.
    redact(text) {
      return redactKnown(String(text ?? ''), items.flatMap(values).filter((value) => value.length >= 6));
    },
  };
}

function registerWallet({ add, wallet }) {
  const str = { type: 'string' };
  add('wallet.list', {}, [], () => ({ protection: wallet.protection, credentials: wallet.list() }), 'List stored credentials without their values. For the user only.');
  add('wallet.save', { id: str, name: str, kind: { type: 'string', enum: KINDS }, username: str, secret: str, allow: { type: 'array' }, site: str }, ['name', 'kind'],
    (args) => wallet.save(args), 'Add or replace a credential. For the user only.');
  add('wallet.options', {}, [], () => wallet.options(), 'The wallet\'s options, such as whether sign-ins in the embedded browser are saved. For the user only.');
  add('wallet.setOptions', { saveLogins: { type: 'boolean' } }, [], (args) => wallet.setOptions(args), 'Change the wallet\'s options. For the user only.');
  add('wallet.remove', { id: str }, ['id'], ({ id }) => wallet.remove(id), 'Remove a credential. For the user only.');
  add('wallet.names', {}, [], () => wallet.names(),
    'List the credentials in the user\'s Secrets Wallet by name and kind, with what each may be used for (browser:<origin>, api:<connection>, program:<program>, shell) and, for a login saved from the browser, the site it belongs to. Values and account names are never shown; refer to a credential by name and Adam supplies it at runtime, for that site only.');
}

module.exports = { KINDS, PLAIN, createWallet, registerWallet, browserUse, loginName };
