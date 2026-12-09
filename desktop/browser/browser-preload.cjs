// Preload of every embedded browser page (sandboxed, in its own isolated world). It notices a
// sign-in being submitted and hands what was typed to the host, which feeds it to the recording's
// redaction and, when the user turned saving on, to the Secrets Wallet. Nothing here knows any
// particular site: a sign-in is a password or one-time-code field with values, and the account
// name is the user name, email or phone field that comes with it.

const WORD = (text) => String(text ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
const USERISH = /\b(user ?name|user|login|e-?mail|email address|account|identifier|phone|mobile|member|customer|handle|nick ?name|id)\b/;
const OTPISH = /\b(otp|totp|mfa|2fa|one ?time|verification|security code|authenticator|auth code|passcode|code)\b/;
const SKIP = /\b(search|query|captcha|coupon|promo|newsletter|comment|message)\b/;
const TEXTLIKE = new Set(['', 'text', 'email', 'tel', 'number', 'url']);

// fields: the inputs of one form (or of the part of the page that holds the sign-in), in document
// order: { type, name, id, autocomplete, inputMode, maxLength, value, label, placeholder, visible }.
// Returns what was signed in with, or null when this is not a sign-in.
function pickSignIn(fields) {
  const filled = fields.filter((field) => field && field.visible !== false && typeof field.value === 'string' && field.value.trim() !== ''
    && !['hidden', 'checkbox', 'radio', 'submit', 'button', 'file', 'image', 'reset', 'range', 'color'].includes(String(field.type ?? '').toLowerCase()));
  const words = (field) => WORD([field.name, field.id, field.label, field.placeholder, field.ariaLabel].filter(Boolean).join(' '));
  const auto = (field) => String(field.autocomplete ?? '').toLowerCase();
  const type = (field) => String(field.type ?? '').toLowerCase();
  const passwords = filled.filter((field) => type(field) === 'password');
  const isOtp = (field) => type(field) !== 'password' && (auto(field).includes('one-time-code')
    || (OTPISH.test(words(field)) && /^\s*[0-9A-Za-z-]{4,10}\s*$/.test(field.value) && !USERISH.test(words(field).replace(/\bcode\b/, ''))));
  const otp = filled.find(isOtp);
  const textual = filled.filter((field) => TEXTLIKE.has(type(field)) && field !== otp && !SKIP.test(words(field)));
  const firstPassword = passwords.length ? fields.indexOf(passwords[0]) : Infinity;
  const username = textual.find((field) => /username|email|tel/.test(auto(field)))
    ?? textual.find((field) => type(field) === 'email')
    ?? textual.find((field) => USERISH.test(words(field)) && fields.indexOf(field) < firstPassword)
    ?? (passwords.length ? textual.filter((field) => fields.indexOf(field) < firstPassword).at(-1) : undefined);
  let password;
  const fresh = passwords.filter((field) => auto(field).includes('new-password'));
  if (fresh.length) password = fresh.at(-1).value;                      // sign-up or change of password: the new one
  else if (passwords.length >= 2 && passwords.at(-1).value === passwords.at(-2).value) password = passwords.at(-1).value;
  else if (passwords.length) password = passwords[0].value;
  const rest = textual.filter((field) => field !== username).slice(0, 8);
  const fieldsOut = Object.fromEntries(rest.map((field) => [String(field.name || field.id || field.label || 'field').slice(0, 60), field.value.slice(0, 400)]));
  if (password) return { kind: 'password', username: username?.value.trim() ?? '', password, ...(otp ? { otp: otp.value.trim() } : {}), fields: fieldsOut };
  if (otp) return { kind: 'otp', otp: otp.value.trim(), ...(username ? { username: username.value.trim() } : {}) };
  // The first step of a sign-in in two steps: only the account name is asked for.
  if (username && textual.length === 1 && (/username|email/.test(auto(username)) || USERISH.test(words(username)) || type(username) === 'email'))
    return { kind: 'username', username: username.value.trim() };
  return null;
}

// ----- in the page
function install(send) {
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const describe = (el) => ({ type: el.type, name: el.name, id: el.id, autocomplete: el.getAttribute('autocomplete') ?? '', inputMode: el.inputMode,
    maxLength: el.maxLength, value: el.value, visible: visible(el), placeholder: el.placeholder ?? '', ariaLabel: el.getAttribute('aria-label') ?? '',
    label: el.labels?.[0]?.textContent?.trim().slice(0, 80) ?? '' });
  const inputsOf = (scope) => [...scope.querySelectorAll('input, select, textarea')].filter((el) => el.tagName === 'INPUT').map(describe);
  // The form an element belongs to, or the nearest part of the page holding a sign-in field.
  const scopeOf = (el) => {
    if (el?.form) return el.form;
    let at = el?.parentElement;
    for (let depth = 0; at && depth < 8; depth++, at = at.parentElement) if (at.querySelector('input[type=password], input[autocomplete~="one-time-code"]')) return at;
    return el?.closest?.('form') ?? null;
  };
  let last = { key: '', at: 0 };
  const report = (scope) => {
    if (!scope) return;
    const found = pickSignIn(inputsOf(scope));
    if (!found) return;
    const key = JSON.stringify(found);
    if (key === last.key && Date.now() - last.at < 2000) return;
    last = { key, at: Date.now() };
    send(found);
  };
  addEventListener('submit', (event) => report(event.target), true);
  addEventListener('click', (event) => {
    const control = event.target?.closest?.('button, input[type=submit], input[type=button], input[type=image], [role=button], a');
    if (control) report(scopeOf(control));
  }, true);
  addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.target?.tagName === 'INPUT') report(scopeOf(event.target)); }, true);
  // A password typed but sent by the page's own script, with no form or button: redact it anyway.
  addEventListener('change', (event) => {
    const el = event.target;
    if (el?.tagName === 'INPUT' && el.type === 'password' && el.value) send({ kind: 'typed', password: el.value });
  }, true);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  try {
    const { ipcRenderer } = require('electron');
    install((found) => ipcRenderer.send('adam-browser:sign-in', found));
  } catch {}
}
if (typeof module !== 'undefined') module.exports = { pickSignIn };
