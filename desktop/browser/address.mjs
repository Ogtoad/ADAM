// The address a person types for a browser panel, as the full address the browser opens.
// People leave the scheme out ("example.com", "localhost:3000/login"): it is added here, https
// for the web and http for this computer's own servers, which rarely have a certificate. Only
// http and https addresses are web addresses; anything else is refused by name, here, before a
// panel is made for it.
const LOCAL = /^(localhost|127(\.\d{1,3}){3}|\[::1\]|[^/:]+\.localhost)$/i;

export function webAddress(text) {
  const typed = String(text ?? '').trim();
  const refuse = () => Object.assign(Error(typed ? 'Not a web address: ' + typed : 'Type a web address'), { code: 'NOT_A_WEB_ADDRESS' });
  if (!typed || /\s/.test(typed)) throw refuse();
  let full = typed;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(typed)) {
    const host = typed.split(/[/?#]/)[0].replace(/:\d*$/, '');
    full = (LOCAL.test(host) ? 'http://' : 'https://') + typed;
  }
  let url;
  try { url = new URL(full); } catch { throw refuse(); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw refuse();
  return url.href;
}
