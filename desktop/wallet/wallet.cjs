// The Secrets Wallet: the user's secrets in one place. Four kinds are offered, and any other
// secret may be kept as it is:
//   variable  an environment variable: its name (GITHUB_TOKEN) and value, given by that name to
//             the commands, programs and extensions it is allowed for
//   oauth     a sign-in to a service: its access and refresh tokens, renewed by Adam (oauth.cjs)
//   cookies   one site's session cookies, taken from a browser panel or pasted
//   account   one site's username and password, with which Adam signs in there again
//   secret    anything else: a value, and if it is to be one, the variable it is given as
// A value is encrypted at rest where the system has a keyring; where it has none it is only
// obscured, in a file nobody else can read, and the wallet says so (protection, warning). It is
// never returned by a command, and is handed out inside the host only for a use the user allowed
// for it: a browser origin, an API connection, a program, or shell commands. Anything on its way
// to an agent, a log or a widget goes through redact().
//
// A login saved from the embedded browser belongs to one site (its origin). It is handed out only
// for that origin: to fill the sign-in form there, or as the credentials of an API contract whose
// base address is on that origin. Any other site is refused with a "Wrong site" error.
const { documentOf } = require('../books/librorum-file.cjs');
const { randomUUID } = require('node:crypto');
const { redactKnown } = require('../browser/browser-devtools.cjs');

const KINDS = ['variable', 'oauth', 'cookies', 'account', 'secret'];
// The kinds of before, still accepted: an API key or a token is a variable, a login an account.
const ALIASES = { 'api-key': 'variable', token: 'variable', login: 'account' };
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
// A variable's name when none is given: the conventional one for the keys Adam knows, else the
// entry's name in capitals.
const KNOWN_VARIABLES = { 'openai-compatible endpoint': 'OPENAI_API_KEY', 'xai api key': 'XAI_API_KEY' };
const variableOf = (name) => KNOWN_VARIABLES[String(name).toLowerCase()] ?? (String(name).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, '_$1') || 'SECRET');
const SITE_KINDS = ['cookies', 'account'];
const LIMITS = { name: 80, username: 200, secret: 65536, allow: 40, credentials: 200, fields: 8, field: 400 };
const ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d+)?$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,79}$/;
const USE = /^(browser:https?:\/\/[a-z0-9.-]+(:\d+)?|api:[a-z0-9][a-z0-9-]{0,40}|program:[a-z0-9][a-z0-9-]{0,40}|shell)$/;
// Without an OS keyring the value is only obscured; the file's permissions are the protection.
// UNENCRYPTED is what the user is told then (Settings, Wallet).
const UNENCRYPTED = 'Secrets are not encrypted on this system. No system keyring was found, so they are only kept in a file nobody else can read: '
  + 'anything that runs as you, or reads your disk or a backup of it, can read them. To have them encrypted, install and unlock a keyring '
  + '(on Linux, GNOME Keyring or KWallet), start Adam again, and save each secret again.';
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

// An OAuth sign-in's service: where it signs in and renews (https, or http on this computer).
function checkService(service) {
  if (!service || typeof service !== 'object') throw Error('An OAuth sign-in needs its service: authorizeUrl, tokenUrl and clientId');
  const url = (value, what) => {
    let parsed;
    try { parsed = new URL(String(value ?? '')); } catch { throw Error('Enter the ' + what + ' address'); }
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname))) throw Error('The ' + what + ' address must start with https://');
    return parsed.href;
  };
  if (typeof service.clientId !== 'string' || !service.clientId.trim() || service.clientId.length > 400) throw Error('Enter the client id the service gave');
  const scopes = Array.isArray(service.scopes) ? service.scopes : String(service.scopes ?? '').split(/[\s,]+/);
  return { authorizeUrl: url(service.authorizeUrl, 'sign-in'), tokenUrl: url(service.tokenUrl, 'token'), clientId: service.clientId.trim(),
    scopes: scopes.map((scope) => String(scope).trim()).filter(Boolean).slice(0, 40),
    ...(Number.isInteger(service.redirectPort) && service.redirectPort > 0 && service.redirectPort < 65536 ? { redirectPort: service.redirectPort } : {}) };
}
// Session cookies as kept: a list of { name, value, domain?, path?, expires? }, or pasted as a
// Cookie header ("a=1; b=2"), which is read into one.
function parseCookies(text) {
  const value = String(text ?? '').trim();
  if (value.startsWith('[')) {
    const list = JSON.parse(value);
    if (!Array.isArray(list)) throw Error('Not a list of cookies');
    return list.filter((cookie) => cookie && typeof cookie.name === 'string' && typeof cookie.value === 'string');
  }
  return value.replace(/^cookie:\s*/i, '').split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const at = part.indexOf('=');
    if (at < 1) throw Error('Write the cookies as name=value; name2=value2');
    return { name: part.slice(0, at).trim(), value: part.slice(at + 1).trim() };
  });
}
const cookieHeader = (cookies) => cookies.map((cookie) => cookie.name + '=' + cookie.value).join('; ');

function createWallet({ file, doc, vault = PLAIN, notify = () => {} }) {
  const store = documentOf({ doc, file });
  let items = [];
  // saveLogins: sign-ins typed into the embedded browser are saved here. Off until the user turns it on.
  let options = { saveLogins: false };
  try {
    const stored = store.read();
    if (Array.isArray(stored.credentials)) items = stored.credentials.map((item) => {
      // An entry of before takes its new kind; a key or token becomes a variable of its name.
      const kind = ALIASES[item.kind] ?? item.kind;
      return kind === item.kind ? item : { ...item, kind, ...(kind === 'variable' && !item.variable ? { variable: variableOf(item.name) } : {}) };
    });
    if (stored.options && typeof stored.options === 'object') options = { ...options, saveLogins: stored.options.saveLogins === true };
  } catch {}
  const persist = () => {
    store.write({ version: 1, options, credentials: items });
    notify({ type: 'wallet.changed', payload: { count: items.length } });
  };
  const describe = (item) => ({ id: item.id, name: item.name, kind: item.kind, ...(item.username ? { username: item.username } : {}),
    ...(item.variable ? { variable: item.variable } : {}), ...(item.origin ? { site: item.origin } : {}), ...(item.captured ? { captured: true } : {}),
    ...(item.service ? { service: { ...item.service } } : {}), ...(item.expiresAt ? { expiresAt: item.expiresAt, expired: Date.parse(item.expiresAt) <= Date.now() } : {}),
    ...(item.note ? { note: item.note } : {}), allow: [...item.allow], hasSecret: Boolean(item.secret), updatedAt: item.updatedAt });
  const find = (reference) => items.find((item) => item.id === reference || item.name.toLowerCase() === String(reference).toLowerCase());
  const open = (item) => { try { return vault.decrypt(item.secret); } catch { throw Error('Credential ' + item.name + ' could not be decrypted; replace it in the wallet'); } };
  const openFields = (item) => { if (!item.fields) return {}; try { return JSON.parse(vault.decrypt(item.fields)); } catch { return {}; } };
  const values = (item) => { try { return item.secret ? [open(item)] : []; } catch { return []; } };
  // Each cookie's own value is a secret too, wherever it shows on its own.
  const cookieValues = (item) => {
    try {
      if (item.kind === 'cookies') return parseCookies(open(item)).map((cookie) => cookie.value).filter((value) => value.length >= 6);
      // An OAuth sign-in's tokens are kept together; each is a secret by itself.
      if (item.kind === 'oauth' && item.secret) { const tokens = JSON.parse(open(item)); return [tokens.access, tokens.refresh].filter((value) => typeof value === 'string' && value.length >= 6); }
    } catch {}
    return [];
  };
  // A site-bound login may be used on its own origin only, whatever else it is allowed for.
  function permitted(item, use, origin) {
    const at = originOfUse(use) ?? origin ?? null;
    if (item.origin) {
      if (at && at !== item.origin) throw Error('Wrong site: login ' + item.name + ' belongs to ' + item.origin + ' and is refused for ' + at + '.');
      if (at === item.origin) return true;
    }
    return item.allow.includes(use);
  }
  const sameLogin = (item, origin, username) => item.kind === 'account' && (item.origin === origin || (!item.origin && item.allow.includes('browser:' + origin)))
    && item.username.toLowerCase() === username.toLowerCase();
  return {
    protection: vault.protection,
    warning: vault.protection === 'file-permissions' ? UNENCRYPTED : null,
    list: () => items.map(describe),
    // What an agent may know: which credentials exist and what each may be used for.
    names: () => items.map(({ name, kind, allow, origin, variable, expiresAt }) => ({ name, kind, ...(variable ? { variable } : {}), ...(origin ? { site: origin } : {}),
      ...(expiresAt ? { expired: Date.parse(expiresAt) <= Date.now() } : {}), allow: [...allow] })),
    allowedFor: (use) => items.filter((item) => { try { return permitted(item, use); } catch { return false; } }).map(describe),
    options: () => ({ ...options }),
    setOptions(next = {}) {
      if (next.saveLogins !== undefined) options.saveLogins = next.saveLogins === true;
      persist();
      return { ...options };
    },
    // variable: the environment variable it is given as (a variable's own name; a secret's, if
    // any). service: an OAuth sign-in's { authorizeUrl, tokenUrl, clientId, scopes }. expiresAt:
    // when session cookies run out. note: a few words of the user's on what it is.
    save({ id, name, kind, username = '', secret, allow = [], site, variable, service, expiresAt, note }) {
      const existing = id ? items.find((item) => item.id === id) : undefined;
      if (id && !existing) throw Error('Unknown credential ' + id);
      kind = ALIASES[kind] ?? kind;
      if (typeof name !== 'string' || !NAME.test(name.trim())) throw Error('Give the credential a name of letters, digits, spaces, dots, dashes or underscores');
      if (!KINDS.includes(kind)) throw Error('kind must be one of: ' + KINDS.join(', '));
      if (typeof username !== 'string' || username.length > LIMITS.username) throw Error('The username is too long');
      if (kind === 'account' && !username.trim()) throw Error('An account needs a username');
      if (variable !== undefined && variable !== '' && (typeof variable !== 'string' || !VARIABLE.test(variable.trim()))) throw Error('A variable name is letters, digits and _, not starting with a digit, such as GITHUB_TOKEN');
      const named = kind === 'variable' ? (variable?.trim() || existing?.variable || variableOf(name)) : kind === 'secret' ? (variable === undefined ? existing?.variable : variable.trim()) || '' : '';
      if (named && items.some((item) => item !== existing && item.variable === named && ['variable', 'secret'].includes(item.kind))) throw Error('Another entry is already given as ' + named);
      const oauth = kind === 'oauth' ? checkService(service ?? existing?.service) : null;
      if (expiresAt !== undefined && expiresAt !== null && expiresAt !== '' && !Number.isFinite(Date.parse(expiresAt))) throw Error('expiresAt must be a date');
      if (note !== undefined && (typeof note !== 'string' || note.length > 200)) throw Error('A note is at most 200 characters');
      if (!Array.isArray(allow) || allow.length > LIMITS.allow) throw Error('Too many allowed uses');
      const uses = [...new Set(allow.map((use) => String(use).trim()).filter(Boolean))];
      const bad = uses.find((use) => !USE.test(use));
      if (bad) throw Error('Unknown use ' + bad + '. Use browser:https://host, api:<connection>, program:<program> or shell');
      if (site !== undefined && site !== null && site !== '' && (typeof site !== 'string' || !ORIGIN.test(site))) throw Error('site must be an origin such as https://example.com');
      if (site && !SITE_KINDS.includes(kind)) throw Error('Only session cookies and an account belong to a site');
      // Session cookies are a site's; an account usually is, but may be kept for the uses it is allowed instead.
      if (kind === 'cookies' && !(site || existing?.origin)) throw Error('Session cookies belong to a site: give its address');
      const clash = find(name.trim());
      if (clash && clash !== existing) throw Error('A credential named ' + name.trim() + ' already exists');
      if (secret !== undefined && secret !== '' && (typeof secret !== 'string' || secret.length > LIMITS.secret)) throw Error('The secret is too long');
      // An OAuth sign-in has no value until it is signed in (oauth.cjs).
      if (!existing && !secret && kind !== 'oauth') throw Error('Enter the secret value');
      if (!existing && items.length >= LIMITS.credentials) throw Error('The wallet is full');
      const now = new Date().toISOString();
      const origin = site === undefined ? existing?.origin : site;
      // A site's cookies and account are used there; what else they are allowed for is added.
      const bound = SITE_KINDS.includes(kind) && origin ? [...new Set(['browser:' + origin, ...uses])] : uses;
      const until = expiresAt === undefined ? existing?.expiresAt : expiresAt || undefined;
      const next = { id: existing?.id ?? randomUUID(), name: name.trim(), kind, username: username.trim(), allow: bound,
        // A blank secret on an existing credential keeps the stored one.
        secret: secret ? vault.encrypt(secret) : existing?.secret ?? '', createdAt: existing?.createdAt ?? now, updatedAt: now,
        ...(origin ? { origin } : {}), ...(named ? { variable: named } : {}), ...(oauth ? { service: oauth } : {}),
        ...(until ? { expiresAt: new Date(until).toISOString() } : {}), ...((note === undefined ? existing?.note : note) ? { note: note === undefined ? existing.note : note } : {}),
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
      const item = { id: randomUUID(), name, kind: 'account', username, allow: ['browser:' + origin], origin, captured: true,
        secret: vault.encrypt(password), ...(Object.keys(extra).length ? { fields: vault.encrypt(JSON.stringify(extra)) } : {}), createdAt: now, updatedAt: now };
      items.push(item);
      persist();
      return { saved: true, created: true, name, site: origin };
    },
    // A site's session cookies, inside the host only: the Cookie header and the cookies, or null
    // when there are none or they have run out.
    cookiesFor(origin) {
      const item = items.find((entry) => entry.kind === 'cookies' && entry.origin === origin);
      if (!item || (item.expiresAt && Date.parse(item.expiresAt) <= Date.now())) return null;
      const cookies = parseCookies(open(item));
      return cookies.length ? { name: item.name, header: cookieHeader(cookies), cookies } : null;
    },
    // Every site's cookies, for a browser panel to open signed in (browser.cjs).
    allCookies() {
      return items.filter((entry) => entry.kind === 'cookies' && entry.origin && !(entry.expiresAt && Date.parse(entry.expiresAt) <= Date.now()))
        .flatMap((entry) => { try { return [{ origin: entry.origin, cookies: parseCookies(open(entry)) }]; } catch { return []; } });
    },
    // A site's session cookies, taken from a browser panel or from signing in again with its
    // account: kept as that site's one cookies entry, replaced when they change.
    keepCookies({ origin, cookies, expiresAt = null }) {
      if (typeof origin !== 'string' || !ORIGIN.test(origin)) throw Error('Not a site origin: ' + origin);
      const list = (Array.isArray(cookies) ? cookies : parseCookies(cookies)).filter((cookie) => cookie?.name && typeof cookie.value === 'string')
        .map(({ name, value, domain, path, expires, secure, httpOnly }) => ({ name, value, ...(domain ? { domain } : {}), ...(path ? { path } : {}),
          ...(Number.isFinite(expires) ? { expires } : {}), ...(secure ? { secure: true } : {}), ...(httpOnly ? { httpOnly: true } : {}) }));
      if (!list.length) return { saved: false, reason: 'the site set no cookies' };
      const ends = list.map((cookie) => cookie.expires).filter(Number.isFinite);
      const until = expiresAt ?? (ends.length ? new Date(Math.min(...ends) * 1000).toISOString() : undefined);
      const existing = items.find((entry) => entry.kind === 'cookies' && entry.origin === origin);
      const now = new Date().toISOString();
      if (existing) {
        existing.secret = vault.encrypt(JSON.stringify(list));
        if (until) existing.expiresAt = until; else delete existing.expiresAt;
        existing.updatedAt = now;
        persist();
        return { saved: true, updated: true, name: existing.name, site: origin };
      }
      if (items.length >= LIMITS.credentials) throw Error('The wallet is full');
      const base = new URL(origin).hostname + ' session';
      let name = base;
      for (let n = 2; find(name); n++) name = base + ' ' + n;
      items.push({ id: randomUUID(), name, kind: 'cookies', username: '', allow: ['browser:' + origin], origin, secret: vault.encrypt(JSON.stringify(list)),
        ...(until ? { expiresAt: until } : {}), createdAt: now, updatedAt: now });
      persist();
      return { saved: true, created: true, name, site: origin };
    },
    // An OAuth sign-in's tokens as kept (oauth.cjs alone reads them, inside the host).
    tokensOf(reference) {
      const item = find(reference);
      if (!item || item.kind !== 'oauth' || !item.secret) return '';
      return open(item);
    },
    // An OAuth sign-in's tokens, as its service answered them (oauth.cjs); '' signs it out.
    setTokens(reference, text) {
      const item = find(reference);
      if (!item || item.kind !== 'oauth') throw Error('No OAuth sign-in named ' + reference + ' in the Secrets Wallet');
      item.secret = text ? vault.encrypt(text) : '';
      item.updatedAt = new Date().toISOString();
      persist();
    },
    // The environment variables a command is given: for each entry named, allowed for that use,
    // its value under its variable's name (and under ADAM_SECRET_<NAME>, as before).
    variables(names = [], use = 'shell') {
      return Object.fromEntries(names.flatMap((reference) => {
        const item = find(reference);
        if (!item) throw Error('Unknown credential ' + reference + '. Use wallet.names to see what is stored.');
        if (!['variable', 'secret'].includes(item.kind)) throw Error(item.name + ' is ' + ({ oauth: 'an OAuth sign-in', cookies: 'a site\'s session cookies', account: 'a site\'s account' }[item.kind] ?? item.kind) + ', which is not given to commands');
        if (!permitted(item, use)) throw Error('No permission: credential ' + item.name + ' is not allowed for ' + use + '. The user can allow it in Settings, Wallet.');
        const value = open(item);
        return [...(item.variable ? [[item.variable, value]] : []), ['ADAM_SECRET_' + item.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), value]];
      }));
    },
    // The only way a value leaves the wallet, and only inside the host. origin: the site the
    // value is about to be sent to, when the use is not a browser origin itself (an API call).
    use(reference, use, { origin } = {}) {
      const item = find(reference);
      if (!item) throw Error('Unknown credential ' + reference + '. Use wallet.names to see what is stored.');
      if (!permitted(item, use, origin)) throw Error('No permission: credential ' + item.name + ' is not allowed for ' + use + '. The user can allow it in Settings, Wallet.');
      return { name: item.name, kind: item.kind, username: item.username, secret: open(item), fields: openFields(item), ...(item.origin ? { site: item.origin } : {}) };
    },
    // Values the browser's recordings must never show: every secret, and the account names of logins.
    knownValues: () => items.flatMap((item) => [...values(item), ...cookieValues(item), ...(item.kind === 'account' && item.username ? [item.username] : []), ...Object.values(openFields(item))]),
    // Replace every stored secret that appears in text, in the encodings it travels in. Same
    // length, so stream offsets hold.
    redact(text) {
      return redactKnown(String(text ?? ''), items.flatMap((item) => [...values(item), ...cookieValues(item)]).filter((value) => value.length >= 6));
    },
  };
}

function registerWallet({ add, wallet, oauth = null }) {
  const str = { type: 'string' };
  if (oauth) {
    add('wallet.signIn', { name: str }, ['name'], async ({ name }) => { const started = await oauth.signIn(name); return { url: started.url }; },
      'Open the sign-in page of an OAuth entry\'s service in the user\'s browser; the tokens are kept when the service sends the browser back. For the user only.');
    add('wallet.signOut', { name: str }, ['name'], ({ name }) => { oauth.signOut(name); return { signedOut: name }; }, 'Forget an OAuth entry\'s tokens. For the user only.');
  }
  add('wallet.keepCookies', { origin: str, cookies: str }, ['origin', 'cookies'], ({ origin, cookies }) => wallet.keepCookies({ origin, cookies }),
    'Keep a site\'s session cookies, given as a Cookie header (name=value; name2=value2). For the user only.');
  add('wallet.list', {}, [], () => ({ protection: wallet.protection, ...(wallet.warning ? { warning: wallet.warning } : {}), credentials: wallet.list() }),
    'List stored credentials without their values, and how they are protected: a warning where they are not encrypted. For the user only.');
  add('wallet.save', { id: str, name: str, kind: { type: 'string', enum: [...KINDS, ...Object.keys(ALIASES)] }, username: str, secret: str, allow: { type: 'array' }, site: str,
    variable: str, service: { type: 'object' }, expiresAt: str, note: str }, ['name', 'kind'],
    (args) => wallet.save(args), 'Add or replace a credential. For the user only.');
  add('wallet.options', {}, [], () => wallet.options(), 'The wallet\'s options, such as whether sign-ins in the embedded browser are saved. For the user only.');
  add('wallet.setOptions', { saveLogins: { type: 'boolean' } }, [], (args) => wallet.setOptions(args), 'Change the wallet\'s options. For the user only.');
  add('wallet.remove', { id: str }, ['id'], ({ id }) => wallet.remove(id), 'Remove a credential. For the user only.');
  add('wallet.names', {}, [], () => wallet.names(),
    'List the entries of the user\'s Secrets Wallet by name and kind, with what each may be used for (browser:<origin>, api:<connection>, program:<program>, shell). Kinds: variable (an environment variable, given to an allowed command as its variable name: shell.run credentials), oauth (a sign-in to a service, for an API\'s bearer token), cookies (a site\'s session, used for that site and renewed with its account), account (a site\'s username and password, used by Adam alone to sign in there), secret (any other value). Values and account names are never shown; refer to an entry by name and Adam supplies it at runtime, for that use only.');
}

module.exports = { KINDS, ALIASES, PLAIN, createWallet, registerWallet, browserUse, parseCookies, cookieHeader, variableOf };
