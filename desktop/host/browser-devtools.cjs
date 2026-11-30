// Developer tools for an Adam browser session, kept by the host: console output and network
// traffic recorded from the page's debugging protocol, readable by agents, and written out as an
// HTTP Archive (.har). Everything that leaves this module is redacted: credentials, session
// cookies, tokens and passwords are replaced before an agent, a log or the file sees them.
//
// Redaction is strict by default and works in layers, each catching what the others miss:
// - headers: only an allowlist of known-harmless headers keeps its value;
// - names: a value under a credential-like name (JSON key, query or form parameter, multipart
//   part, name=value pair in free text, HTML input or meta tag) is replaced;
// - shapes: JWTs, bearer tokens, documented provider key prefixes and long generated-looking
//   runs are replaced wherever they appear, URL paths and fragments included;
// - places: the request and response bodies of sign-in and token endpoints (by path, by a
//   password-like field in the request, or by carrying a known secret) keep their field names
//   and lose every value;
// - known values: whatever the Secrets Wallet holds and whatever was typed into a sign-in form
//   of the session is replaced in every encoding it is likely to travel in.
const LIMITS = { console: 500, requests: 1500, body: 256 * 1024, post: 64 * 1024, text: 2000 };
const MARK = '[redacted]';
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g;
// Secrets written out inside free text (a page's own script, an error message): bearer tokens,
// and name=value pairs whose name says the value is a credential.
const BEARER = /\b(Bearer|Basic|Token|Digest|Negotiate|NTLM|ApiKey)\s+[A-Za-z0-9._~+\/=-]{6,}/g;
// Secrets recognised by their shape, whatever the field is called: the documented prefixes of
// common providers' keys, and any long run of mixed letters and digits that looks generated.
const KNOWN = /\b(sk-[A-Za-z0-9_-]{16,}|sk_(?:live|test)_[A-Za-z0-9]{10,}|rk_(?:live|test)_[A-Za-z0-9]{10,}|pk_live_[A-Za-z0-9]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|xox[abeprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|ya29\.[A-Za-z0-9._-]{20,}|npm_[A-Za-z0-9]{30,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|hf_[A-Za-z0-9]{30,})/g;
const OPAQUE = /(?<![A-Za-z0-9_\-+/=])[A-Za-z0-9_\-+/]{24,}={0,2}(?![A-Za-z0-9_\-+/=])/g;
// A long run is a secret if it looks generated: hex longer than a commit hash, or a mix of upper
// case, lower case and digits. A 40-character hash and a lower-case UUID stay, they are ids.
const generated = (run) => (/^[0-9a-f-]+$/i.test(run) ? run.replace(/-/g, '').length >= 32 && run.length !== 40 && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(run)
  : /[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run) && !/^https?:/i.test(run));

// ----- names that say a value is a credential
// A name is split into words (camelCase, snake_case, kebab-case, dotted) so that "author",
// "passenger" or "tokenizer" are not mistaken for auth, pass or token.
const SECRET_WORDS = new Set(['password', 'passwd', 'pass', 'pwd', 'passphrase', 'passcode', 'secret', 'secrets', 'token', 'tokens', 'apikey', 'auth',
  'authorization', 'authtoken', 'credential', 'credentials', 'signature', 'sig', 'otp', 'totp', 'hotp', 'mfa', '2fa', 'pin', 'csrf', 'xsrf', 'nonce',
  'cookie', 'cookies', 'jwt', 'bearer', 'session', 'sessionid', 'sessid', 'sid', 'ssid', 'ticket', 'assertion', 'saml', 'samlresponse', 'cvv', 'cvc',
  'ssn', 'iban', 'privatekey', 'secretkey', 'accesskey', 'refresh', 'webauthn', 'passkey']);
const SECRET_JOINED = /apikey|accesskey|secretkey|privatekey|clientsecret|accesstoken|refreshtoken|idtoken|sessionid|sessiontoken|authcode|authenticitytoken|cardnumber|securitycode|onetimecode|verificationcode|recoverycode|backupcode|resetcode|requestverificationtoken/;
// In an address, a few more short names carry credentials (OAuth codes and state, signed URLs).
const URL_WORDS = /^(key|code|sig|signature|ticket|hash|hmac|x-amz-[a-z-]+|x-goog-[a-z-]+|se|sp|sv|sr|skoid)$/i;
const wordsOf = (name) => String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
function secretName(name) {
  const words = wordsOf(name);
  return words.some((word) => SECRET_WORDS.has(word)) || SECRET_JOINED.test(words.join(''));
}
const literal = (value) => /^(true|false|null|undefined|\[redacted\])$/i.test(value) || /^\*+$/.test(value);

// name = value, name: value, "name": "value", name="value" in free text, scripts and markup.
// The key is found first and the value read after it, so a harmless pair ("Failed: …") does not
// swallow a secret one that follows it.
const KEY = /(?<![A-Za-z0-9_.-])(["']?)([A-Za-z_][A-Za-z0-9_.-]{0,63})\1\s*([=:])\s*/g;
// A quoted value cut off by truncation runs to the end of its line.
const VALUE = /"(?:[^"\\\n]|\\.){0,2000}"|'(?:[^'\\\n]|\\.){0,2000}'|["'][^\n]{1,2000}|[^\s&"'<>;,)}\]]+/y;
function scrubPairs(text) {
  let out = '', last = 0, match;
  KEY.lastIndex = 0;
  while ((match = KEY.exec(text))) {
    const name = match[2];
    if (!secretName(name)) continue;
    VALUE.lastIndex = KEY.lastIndex;
    const value = VALUE.exec(text)?.[0];
    if (!value) continue;
    const quote = /^["']/.test(value) ? value[0] : '';
    const closed = quote && value.length > 1 && value.endsWith(quote);
    const inner = quote ? value.slice(1, closed ? -1 : undefined) : value;
    if (!inner || literal(inner) || (/^\d{1,2}$/.test(inner) && !/pin|otp|code/i.test(name))) continue;
    const scheme = SCHEME.exec(inner);
    out += text.slice(last, KEY.lastIndex) + quote + (scheme ? scheme[1] + ' ' : '') + MARK + (closed ? quote : '');
    last = KEY.lastIndex = VALUE.lastIndex;
  }
  return out + text.slice(last);
}
const INPUT_TAG = /<(input|meta)\b[^>]*>/gi;
function scrubMarkup(text) {
  return text.replace(INPUT_TAG, (tag, kind) => {
    const attr = (name) => new RegExp('\\b' + name + '\\s*=\\s*("[^"]*"|\'[^\']*\'|[^\\s>]+)', 'i').exec(tag)?.[1]?.replace(/^["']|["']$/g, '') ?? '';
    const secret = kind.toLowerCase() === 'input'
      ? /^(password|hidden)$/i.test(attr('type')) || secretName(attr('name')) || secretName(attr('id')) || /one-time-code|password/i.test(attr('autocomplete'))
      : secretName(attr('name')) || secretName(attr('property'));
    if (!secret) return tag;
    const which = kind.toLowerCase() === 'input' ? 'value' : 'content';
    return tag.replace(new RegExp('(\\b' + which + '\\s*=\\s*)("[^"]*"|\'[^\']*\'|[^\\s>]+)', 'i'), (_m, lead, value) =>
      lead + (/^["']/.test(value) ? value[0] + MARK + value[0] : MARK));
  });
}
function scrub(text) {
  return scrubPairs(scrubMarkup(String(text)).replace(JWT, MARK).replace(BEARER, '$1 ' + MARK))
    .replace(KNOWN, MARK).replace(OPAQUE, (run) => (generated(run) ? MARK : run));
}

// Headers whose values are known not to carry a credential. Every other header's value is
// replaced, so an API's own authentication header is covered without having to know its name.
const SAFE_HEADER = /^(:method|:scheme|:authority|:status|accept|accept-charset|accept-encoding|accept-language|accept-ranges|access-control-[a-z-]+|age|allow|alt-svc|cache-control|connection|content-disposition|content-encoding|content-language|content-length|content-range|content-type|cross-origin-[a-z-]+|date|dnt|etag|expires|host|if-match|if-modified-since|if-none-match|if-unmodified-since|keep-alive|last-modified|link|origin|pragma|priority|range|retry-after|sec-ch-[a-z-]+|sec-fetch-[a-z-]+|server|strict-transport-security|te|timing-allow-origin|transfer-encoding|upgrade-insecure-requests|user-agent|vary|via|x-content-type-options|x-frame-options|x-ratelimit-[a-z-]+|x-requested-with|x-xss-protection)$/i;
const URL_HEADER = /^(:path|referer|location|content-location)$/i;
const TEXTUAL = /json|text|xml|javascript|x-www-form-urlencoded|graphql|multipart\/form-data/i;
const SCHEME = /^(Bearer|Basic|Token|Digest|Negotiate|NTLM|ApiKey)\s/i;

const redactHeader = (name, value, options) => {
  if (URL_HEADER.test(name)) return /^:path$/i.test(name) ? redactUrl('https://x' + String(value), options).slice(9) : redactUrl(String(value), options);
  if (SAFE_HEADER.test(name)) return scrub(String(value));
  const scheme = SCHEME.exec(String(value));
  return scheme ? scheme[1] + ' ' + MARK : MARK;
};
const redactValue = (name, value) => {
  if (/^(authorization|proxy-authorization|cookie|set-cookie)$/i.test(name) || secretName(name)) {
    // Keep the scheme (Bearer, Basic): it says how the API authenticates without the secret.
    const scheme = SCHEME.exec(String(value));
    return scheme ? scheme[1] + ' ' + MARK : MARK;
  }
  return scrub(String(value));
};
// A string that is itself JSON (a payload inside a payload) is redacted as JSON.
const nestedJson = (text) => {
  if (!/^\s*[[{]/.test(text) || text.length > LIMITS.body) return undefined;
  try { const value = JSON.parse(text); return value && typeof value === 'object' ? value : undefined; } catch { return undefined; }
};
function redactJson(value, key = '') {
  if (Array.isArray(value)) return value.map((item) => redactJson(item, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactJson(v, k)]));
  if (key && secretName(key) && value !== null && value !== '' && typeof value !== 'boolean') return MARK;
  if (typeof value !== 'string') return value;
  const inner = nestedJson(value);
  return inner ? JSON.stringify(redactJson(inner)) : scrub(value);
}
// Field names stay, every value goes: for the bodies of sign-in and token endpoints.
function maskJson(value) {
  if (Array.isArray(value)) return value.map(maskJson);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskJson(v)]));
  return value === null || typeof value === 'boolean' ? value : MARK;
}
const redactParam = (name, value, strict) => strict || secretName(name) || URL_WORDS.test(name) || scrub(value) !== value;
function redactUrl(raw, { strict = false } = {}) {
  try {
    const url = new URL(raw);
    for (const [name, value] of [...url.searchParams]) if (redactParam(name, value, strict)) url.searchParams.set(name, MARK);
    url.username = '';
    url.password = '';
    // A token in the fragment (#access_token=… of an OAuth redirect) or in a path segment
    // (/reset/<token>, /magic/<jwt>) is as much a secret as one in the query.
    if (url.hash.length > 1) {
      const hash = url.hash.slice(1);
      if (/=/.test(hash)) {
        const params = new URLSearchParams(hash);
        // A fragment that carries one credential (an OAuth redirect) loses all its values.
        const all = strict || [...params].some(([name, value]) => redactParam(name, value, false));
        for (const [name, value] of [...params]) if (all && !/^(expires_in|token_type|scope)$/.test(name) || redactParam(name, value, strict)) params.set(name, MARK);
        url.hash = params.toString();
      } else url.hash = strict ? MARK : scrub(decodeURIComponentSafe(hash));
    }
    url.pathname = url.pathname.split('/').map((part) => {
      const decoded = decodeURIComponentSafe(part);
      return scrub(decoded) !== decoded ? MARK : part;
    }).join('/');
    return url.href.replace(JWT, MARK).replace(KNOWN, MARK);
  } catch { return scrub(String(raw)); }
}
function decodeURIComponentSafe(text) { try { return decodeURIComponent(text.replace(/\+/g, ' ')); } catch { return text; } }
const FORM = /^[A-Za-z0-9_.%\[\]-]+=[^&]*(&[A-Za-z0-9_.%\[\]-]+=[^&]*)*$/;
function redactForm(text, strict) {
  const params = new URLSearchParams(text);
  for (const [name, value] of [...params]) {
    if (strict || secretName(name)) params.set(name, MARK);
    else if (scrub(value) !== value) params.set(name, scrub(value));
  }
  return params.toString();
}
// multipart/form-data: each part keeps its headers and loses its value when its name says so.
function redactMultipart(text, strict) {
  const boundary = /^--([^\r\n]+)\r?\n/.exec(text)?.[1];
  if (!boundary) return strict ? MARK : scrub(text);
  return text.split('--' + boundary).map((part) => {
    const split = /\r?\n\r?\n/.exec(part);
    if (!split) return part;
    const head = part.slice(0, split.index), body = part.slice(split.index + split[0].length);
    const name = /\bname="([^"]*)"/i.exec(head)?.[1] ?? '';
    const tail = /\r?\n$/.exec(body)?.[0] ?? '';
    const value = body.slice(0, body.length - tail.length);
    const file = /\bfilename=/i.test(head);
    return head + split[0] + (strict || secretName(name) ? (value ? MARK : '') : file ? value : scrub(value)) + tail;
  }).join('--' + boundary);
}
function redactBody(text, mimeType = '', { strict = false } = {}) {
  if (typeof text !== 'string' || !text) return text;
  if (/json|graphql/i.test(mimeType) || /^\s*[[{]/.test(text)) {
    try { const value = JSON.parse(text); return JSON.stringify(strict ? maskJson(value) : redactJson(value)); } catch {}
  }
  if (/multipart\/form-data/i.test(mimeType) || /^--[^\r\n]+\r?\nContent-Disposition: form-data/i.test(text)) return redactMultipart(text, strict);
  if (/x-www-form-urlencoded/i.test(mimeType) || FORM.test(text.trim())) return redactForm(text.trim(), strict);
  return strict ? MARK : scrub(text);
}
const headerList = (headers, options) => Object.entries(headers ?? {}).map(([name, value]) => ({ name, value: redactHeader(name, value, options) }));

// ----- values known to be secret, in every encoding they are likely to travel in
const MIN_KNOWN = 4;
function variants(value) {
  const text = String(value);
  const base64 = Buffer.from(text, 'utf8').toString('base64');
  const strictly = encodeURIComponent(text).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const forms = [text, encodeURIComponent(text), encodeURIComponent(text).replace(/%20/g, '+'), strictly, strictly.replace(/%20/g, '+'), JSON.stringify(text).slice(1, -1),
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    base64, base64.replace(/=+$/, ''), base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')];
  return [...new Set(forms)].filter((form) => form.length >= MIN_KNOWN);
}
// Replace each known value with stars of the same length, so offsets in a stream still hold.
function redactKnown(text, values) {
  let result = String(text ?? '');
  const all = [...new Set([...values].filter((value) => typeof value === 'string' && value.length >= MIN_KNOWN).flatMap(variants))].sort((a, b) => b.length - a.length);
  for (const form of all) if (result.includes(form)) result = result.split(form).join('*'.repeat(form.length));
  return result;
}

// ----- sign-in and token endpoints
const AUTH_PATH = /(^|[\/._-])(login|logon|log-in|signin|sign-in|sign_in|signon|auth|authn|authenticate|authentication|authorize|oauth2?|openid|oidc|token|tokens|session|sessions|sso|saml2?|password|passwords|passwd|reset|forgot|2fa|mfa|otp|totp|verify|verification|webauthn|passkey|passkeys|register|registration|signup|sign-up|sign_up|credentials|logout|signout)([\/._-]|$)/i;
const PASSWORD_FIELD = /^(pass|password|passwd|passphrase|passcode|pwd|pin|otp|totp)$/i;
function carriesPassword(entry) {
  const body = entry.postData;
  if (!body) return false;
  try {
    let found = false;
    const walk = (value) => { if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { if (wordsOf(k).some((w) => PASSWORD_FIELD.test(w))) found = true; walk(v); } };
    walk(JSON.parse(body));
    if (found) return true;
  } catch {}
  if (FORM.test(body.trim())) return [...new URLSearchParams(body.trim()).keys()].some((name) => wordsOf(name).some((w) => PASSWORD_FIELD.test(w)));
  return /name="[^"]*pass(word)?[^"]*"/i.test(body) || /\bpassword\s*[:=]/i.test(body);
}
function authLike(entry, known = []) {
  let pathText = entry.url;
  // The path decides, not the values in the address (a token's own text may say "token").
  try { const url = new URL(entry.url); pathText = url.pathname; } catch {}
  if (AUTH_PATH.test(pathText) || carriesPassword(entry)) return true;
  return Boolean(entry.postData) && known.length > 0 && redactKnown(entry.postData, known) !== entry.postData;
}

class Recorder {
  // redact: applied last to everything that leaves (the wallet's values). secrets: values typed
  // into sign-in forms of this session, redacted wherever they appear.
  constructor({ redact = (text) => text, secrets = () => [], onChange = () => {} } = {}) {
    this.redact = redact;
    this.secrets = secrets;
    this.onChange = onChange;
    this.messages = [];
    this.sequence = 0;
    this.logged = 0;
    this.requests = new Map();
    this.recording = true;
  }
  out(text) { return this.redact(redactKnown(text, this.secrets())); }
  strict(entry) { return { strict: authLike(entry, this.secrets()) }; }
  log(level, text, extra = {}) {
    this.messages.push({ index: ++this.logged, level, text: String(text).slice(0, LIMITS.text), time: new Date().toISOString(), ...extra });
    if (this.messages.length > LIMITS.console) this.messages.shift();
    this.onChange();
  }
  // One message of the Chrome DevTools Protocol; getBody fetches a finished response's body.
  onEvent(method, params, getBody) {
    if (method === 'Runtime.consoleAPICalled') {
      const text = (params.args ?? []).map((arg) => (arg.value !== undefined ? (typeof arg.value === 'string' ? arg.value : JSON.stringify(arg.value)) : arg.description ?? arg.type)).join(' ');
      this.log({ warning: 'warn', error: 'error', debug: 'debug', info: 'info' }[params.type] ?? 'log', text);
    } else if (method === 'Runtime.exceptionThrown') {
      const d = params.exceptionDetails ?? {};
      this.log('error', d.exception?.description ?? d.text ?? 'Uncaught exception', { ...(d.url ? { url: redactUrl(d.url), line: d.lineNumber } : {}) });
    } else if (method === 'Log.entryAdded') {
      const e = params.entry ?? {};
      this.log({ warning: 'warn', verbose: 'debug' }[e.level] ?? e.level ?? 'log', e.text ?? '', { source: e.source, ...(e.url ? { url: redactUrl(e.url) } : {}) });
    } else if (method === 'Network.requestWillBeSent') {
      const { requestId, request, wallTime, timestamp, type } = params;
      if (this.requests.size >= LIMITS.requests) this.requests.delete(this.requests.keys().next().value);
      this.requests.set(requestId, { id: requestId, index: ++this.sequence, method: request.method, url: request.url, type: type ?? 'Other',
        started: new Date((wallTime ?? Date.now() / 1000) * 1000).toISOString(), startedAt: timestamp, requestHeaders: { ...request.headers },
        postData: typeof request.postData === 'string' ? request.postData.slice(0, LIMITS.post) : undefined });
      this.onChange();
    } else if (method === 'Network.requestWillBeSentExtraInfo') {
      const entry = this.requests.get(params.requestId);
      if (entry) Object.assign(entry.requestHeaders, params.headers);
    } else if (method === 'Network.responseReceived') {
      const entry = this.requests.get(params.requestId);
      if (!entry) return;
      const r = params.response;
      Object.assign(entry, { status: r.status, statusText: r.statusText, mimeType: r.mimeType, protocol: r.protocol,
        responseHeaders: { ...r.headers }, respondedAt: params.timestamp });
    } else if (method === 'Network.loadingFinished') {
      const entry = this.requests.get(params.requestId);
      if (!entry) return;
      entry.finishedAt = params.timestamp;
      entry.size = params.encodedDataLength;
      entry.done = true;
      if (getBody && TEXTUAL.test(entry.mimeType ?? '') && (params.encodedDataLength ?? 0) <= LIMITS.body) {
        Promise.resolve(getBody(params.requestId)).then((result) => {
          if (result && !result.base64Encoded && typeof result.body === 'string') entry.body = result.body.slice(0, LIMITS.body);
          this.onChange();
        }).catch(() => {});
      }
      this.onChange();
    } else if (method === 'Network.loadingFailed') {
      const entry = this.requests.get(params.requestId);
      if (entry) { entry.done = true; entry.failed = params.errorText ?? 'failed'; this.onChange(); }
    }
  }
  console({ after = 0, limit = 100, level } = {}) {
    const rows = this.messages.filter((m) => m.index > after && (!level || m.level === level));
    return rows.slice(-Math.max(1, Math.min(limit, LIMITS.console))).map((m) => ({ ...m, text: this.out(scrub(m.text)) }));
  }
  summary(entry) {
    return { requestId: entry.id, method: entry.method, url: this.out(redactUrl(entry.url, this.strict(entry))), type: entry.type,
      ...(entry.status !== undefined ? { status: entry.status } : {}), ...(entry.mimeType ? { mimeType: entry.mimeType } : {}),
      ...(entry.size !== undefined ? { bytes: entry.size } : {}),
      ...(entry.finishedAt && entry.startedAt ? { ms: Math.round((entry.finishedAt - entry.startedAt) * 1000) } : {}),
      state: entry.failed ? 'failed: ' + scrub(entry.failed) : entry.done ? 'done' : 'pending', ...(this.strict(entry).strict ? { signIn: true } : {}) };
  }
  network({ filter, limit = 60, type, from = 0, to = Infinity } = {}) {
    const needle = filter?.toLowerCase();
    const rows = [...this.requests.values()].filter((entry) => entry.index > from && entry.index <= to && (!needle || entry.url.toLowerCase().includes(needle)) &&
      (!type || entry.type.toLowerCase() === type.toLowerCase()));
    return { total: this.requests.size, matched: rows.length, requests: rows.slice(-Math.max(1, Math.min(limit, 300))).map((entry) => this.summary(entry)) };
  }
  request(requestId) {
    const entry = this.requests.get(requestId);
    if (!entry) throw Error('Unknown request ' + requestId + '. Use browser.network to list requests.');
    const options = this.strict(entry);
    const headers = (list) => headerList(list, options).map((h) => ({ ...h, value: this.out(h.value) }));
    return { ...this.summary(entry), requestHeaders: headers(entry.requestHeaders),
      ...(entry.postData ? { requestBody: this.out(redactBody(entry.postData, entry.requestHeaders['Content-Type'] ?? entry.requestHeaders['content-type'], options)) } : {}),
      ...(entry.responseHeaders ? { responseHeaders: headers(entry.responseHeaders) } : {}),
      ...(entry.body !== undefined ? { responseBody: this.out(redactBody(entry.body, entry.mimeType, options)).slice(0, 24000) } : {}) };
  }
  entries() { return [...this.requests.values()]; }
  // The session's traffic as an HTTP Archive 1.2, already redacted. from and to select the
  // requests of one recording by their sequence numbers.
  har(version = '0', { from = 0, to = Infinity, comment } = {}) {
    const entries = this.entries().filter((entry) => entry.index > from && entry.index <= to && (entry.status !== undefined || entry.failed)).map((entry) => {
      const options = this.strict(entry);
      const url = redactUrl(entry.url, options);
      let query = [];
      try { query = [...new URL(url).searchParams].map(([name, value]) => ({ name, value })); } catch {}
      const contentType = entry.requestHeaders['Content-Type'] ?? entry.requestHeaders['content-type'] ?? '';
      const wait = entry.respondedAt && entry.startedAt ? Math.max(0, (entry.respondedAt - entry.startedAt) * 1000) : 0;
      const receive = entry.finishedAt && entry.respondedAt ? Math.max(0, (entry.finishedAt - entry.respondedAt) * 1000) : 0;
      return {
        startedDateTime: entry.started, time: Math.round(wait + receive),
        request: { method: entry.method, url, httpVersion: entry.protocol ?? '', headers: headerList(entry.requestHeaders, options), queryString: query, cookies: [],
          headersSize: -1, bodySize: entry.postData ? Buffer.byteLength(entry.postData) : 0,
          ...(entry.postData ? { postData: { mimeType: contentType, text: redactBody(entry.postData, contentType, options) } } : {}) },
        response: { status: entry.status ?? 0, statusText: entry.failed ? scrub(entry.failed) : entry.statusText ?? '', httpVersion: entry.protocol ?? '',
          headers: headerList(entry.responseHeaders, options), cookies: [], redirectURL: '', headersSize: -1, bodySize: entry.size ?? -1,
          content: { size: entry.body?.length ?? entry.size ?? 0, mimeType: entry.mimeType ?? '',
            ...(entry.body !== undefined ? { text: redactBody(entry.body, entry.mimeType, options) } : {}) } },
        cache: {}, timings: { send: 0, wait: Math.round(wait), receive: Math.round(receive) }, _resourceType: entry.type,
        ...(options.strict ? { _signIn: true } : {}),
      };
    });
    const archive = { log: { version: '1.2', creator: { name: 'Adam', version }, ...(comment ? { comment } : {}), pages: [], entries } };
    return this.out(JSON.stringify(archive, null, 1));
  }
}

// Entries in the shape the recorder keeps, read back from a (redacted) archive, so a finished
// recording can be studied after its browser is gone.
function entriesFromHar(archive) {
  const log = typeof archive === 'string' ? JSON.parse(archive).log : archive.log;
  return (log?.entries ?? []).map((entry, index) => ({
    id: 'h' + (index + 1), index: index + 1, method: entry.request?.method, url: entry.request?.url, type: entry._resourceType ?? 'Other',
    status: entry.response?.status, statusText: entry.response?.statusText, mimeType: entry.response?.content?.mimeType,
    requestHeaders: Object.fromEntries((entry.request?.headers ?? []).map(({ name, value }) => [name, value])),
    responseHeaders: Object.fromEntries((entry.response?.headers ?? []).map(({ name, value }) => [name, value])),
    postData: entry.request?.postData?.text, body: entry.response?.content?.text, started: entry.startedDateTime, time: entry.time,
    size: entry.response?.bodySize, done: true, ...(entry._signIn ? { signIn: true } : {}),
  }));
}

module.exports = { Recorder, LIMITS, MARK, redactJson, redactUrl, redactBody, redactValue, redactKnown, scrub, secretName, authLike, entriesFromHar, variants };
