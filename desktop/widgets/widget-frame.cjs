// The document a scripted widget element runs in. It is served to a sandboxed frame of its own
// origin, so the script has the frame's DOM and nothing of the app's page: no bridge, no storage,
// no network. What it can reach is `adam`, which talks to the page by message; the page
// passes each call to the host, where it runs with the tools of the widget's author.
const { shared } = require('../ui/style-classes.cjs');

// Library files come from the host too, under one path of this protocol; nothing else loads.
const LIBRARY_BASE = 'adam-widget://frame/_lib/';
const CSP = "default-src 'none'; script-src 'unsafe-inline' " + LIBRARY_BASE + "; style-src 'unsafe-inline' " + LIBRARY_BASE + "; img-src data: blob:; font-src data:";
const libraryUrl = (spec, number) => LIBRARY_BASE + encodeURIComponent(spec) + '/' + number;
// Runs first in the frame and defines `adam`.
function bridge(panelId, input) {
  const pending = new Map();
  const listeners = new Map();
  let sequence = 0;
  const post = (message) => parent.postMessage({ adamWidget: true, ...message }, '*');
  // How tall the content is. Where it runs past the frame, the document says: its whole height.
  // Where it fits, the document's height reads as the frame's own, so the end of the body is
  // what tells that the content got shorter. The two can differ by a few pixels (a margin that
  // collapses through the body), and following both would make the frame jump between them for
  // ever: so the height the document asked for is kept for as long as the body ends where it
  // did then, and the frame gets shorter only when the body itself has.
  let asked = null;   // { end, height }: what the document needed when the body ended at `end`
  const contentHeight = () => {
    const whole = document.documentElement.scrollHeight;
    if (!document.body) return whole;
    const end = Math.round(document.body.getBoundingClientRect().bottom + scrollY + (Number.parseFloat(getComputedStyle(document.body).marginBottom) || 0));
    if (whole > innerHeight + 1) { asked = { end, height: whole }; return whole; }
    if (asked && Math.abs(asked.end - end) <= 1) return Math.min(whole, asked.height);
    asked = null;
    return Math.min(whole, Math.max(1, end));
  };
  // A request to the page that is answered: a tool call, a change of display, a copy.
  const request = (type, fields) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    post({ type, id, ...fields });
  });
  const adam = {
    panelId,
    // What this widget was given when it was made of a template (spec.input); {} without.
    input,
    state: {},
    // How the widget is shown: "page" (its place on the page, or pinned) or "full" (the whole window).
    shown: 'page',
    // Call a workspace tool. Resolves with its result, rejects with its error.
    call(name, args = {}) { return request('call', { name, args }); },
    // This widget's own live state (values, status, text, rows, progress, data).
    setState(patch) { return adam.call('widget.set', patch); },
    // Take the whole window ("full") or go back to the page ("page"). Full is given only when
    // the user has just clicked or typed; the user leaves it with Escape or the button shown.
    display(mode) { return request('display', { mode: mode === 'full' ? 'full' : 'page' }); },
    // Put text on the clipboard. For a widget whose spec declares permissions: ["clipboard"],
    // and only when the user has just clicked or typed.
    copy(text) { return request('copy', { text: String(text ?? '') }); },
    // Follow something: "state", "source:<sourceId>", "event:<type>", "display" or "close".
    // Returns a function that stops it.
    on(topic, listener) {
      if (!listeners.has(topic)) { listeners.set(topic, new Set()); if (topic !== 'close') post({ type: 'listen', topic }); }
      listeners.get(topic).add(listener);
      return () => listeners.get(topic)?.delete(listener);
    },
    // Fit the frame to the content, or to a given height.
    resize(height) { post({ type: 'resize', height: Math.ceil(height ?? contentHeight()) }); },
    // Show a problem to the user in the app's status line.
    fail(error) { post({ type: 'error', message: String(error?.message ?? error).slice(0, 500) }); },
  };
  addEventListener('message', (event) => {
    const message = event.data;
    if (event.source !== parent || !message || message.adamHost !== true) return;
    if (message.type === 'result') {
      const waiting = pending.get(message.id);
      pending.delete(message.id);
      if (!waiting) return;
      if (message.error !== undefined) waiting.reject(new Error(message.error));
      else waiting.resolve(message.result);
    } else if (message.type === 'theme') {
      // The workspace switched theme or density: the frame follows, as the page does.
      document.getElementById('adam-theme').textContent = String(message.css ?? '');
      document.documentElement.className = String(message.classes ?? '');
    } else if (message.type === 'event') {
      if (message.topic === 'state') Object.assign(adam.state, message.payload);
      if (message.topic === 'display') adam.shown = message.payload.mode;
      for (const listener of listeners.get(message.topic) ?? []) { try { listener(message.payload); } catch (error) { adam.fail(error); } }
    }
  });
  // The frame is about to go (its page was turned, its widget closed or changed): "close"
  // listeners run now, and what they send (adam.setState) still reaches the page.
  addEventListener('pagehide', () => { for (const listener of listeners.get('close') ?? []) { try { listener({}); } catch {} } });
  // Escape leaves the whole window, whatever the script does with keys: this listener is first.
  addEventListener('keydown', (event) => { if (event.key === 'Escape' && adam.shown === 'full') post({ type: 'display', mode: 'page' }); }, true);
  // A drawing that follows its size with a ResizeObserver can make the browser defer a
  // notification to the next frame; it says so as an error event, but nothing failed.
  addEventListener('error', (event) => { if (!/^ResizeObserver loop/.test(String(event.message))) adam.fail(event.error ?? event.message); });
  addEventListener('unhandledrejection', (event) => adam.fail(event.reason));
  const sizes = new ResizeObserver(() => adam.resize());
  sizes.observe(document.documentElement);
  if (document.body) sizes.observe(document.body); else addEventListener('DOMContentLoaded', () => sizes.observe(document.body), { once: true });
  Object.defineProperty(window, 'adam', { value: adam });
  post({ type: 'ready' });
}

// Stylesheet text inside a <style> element: nothing in it can end the element. Every "<" that
// could begin a closing tag becomes its CSS escape, which reads the same inside a string or a
// url() and leaves no "</" in the text at all (the renderer's styleText, theme.mjs, is the same).
const styleText = (css) => String(css ?? '').replace(/<(?=\/)/g, '\\3c ');

// A closing script tag inside the author's text would end the element early.
const inScript = (text) => String(text).replace(/<(\/?)(script)/gi, '<\\$1$2').replace(/<!--/g, '<\\!--');

// libraries: [{ spec, name, files: [{ format, url }] }] in the order the widget declared them.
// Stylesheets go in the head; classic scripts run in order before the author's script, each
// recorded under the globals it defined; ES modules are imported, and the author's script waits
// for them. The script gets libraries: name -> module namespace, or the global(s) a classic
// script defined. failure: why the libraries cannot be loaded; the script does not run then.
// theme: { name, css, palette, density } in effect (themes.cjs); its sheet comes after the frame's
// own, and <html> carries its classes, exactly as on the page (ui/theme.mjs themeClasses).
const themeClasses = (theme) => (theme ? 'theme-' + theme.name + (theme.palette ? ' palette-' + theme.palette : '') + ' density-' + (theme.density ?? 'regular') : '');
function frameDocument({ panelId, html, script, libraries = [], failure = null, theme = null, input = {} }) {
  const quote = (value) => inScript(JSON.stringify(value));
  const styles = libraries.flatMap((library) => library.files.filter((file) => file.format === 'style')
    .map((file) => '<link rel="stylesheet" href="' + file.url + '">')).join('');
  const classic = libraries.flatMap((library) => library.files.filter((file) => file.format === 'script').map((file) =>
    '<script>window.__adamBefore = new Set(Object.getOwnPropertyNames(window));</script>' +
    '<script src="' + file.url + '"></script>' +
    '<script>(function (name) { var added = Object.getOwnPropertyNames(window).filter(function (key) { return !window.__adamBefore.has(key) && key !== "__adamBefore"; });' +
    ' var found = window.__adamGlobals[name] = window.__adamGlobals[name] || {}; added.forEach(function (key) { found[key] = window[key]; });' +
    ' var keys = Object.keys(found); window.__adamLibraries[name] = keys.length === 1 ? found[keys[0]] : found; })(' + quote(library.name) + ');</script>')).join('');
  const modules = libraries.flatMap((library) => library.files.filter((file) => file.format === 'module').map((file) => ({ name: library.name, spec: library.spec, url: file.url })));
  const body = failure
    ? '<script>window.adam.fail(' + quote(failure) + ');</script>'
    : classic +
      // The author's script: an async function of (adam, root, libraries), so it can await from the first line.
      '<script>(async function () { var libraries = window.__adamLibraries;' +
      (modules.length ? ' await Promise.all(' + quote(modules) + '.map(function (m) { return import(m.url).then(function (namespace) { libraries[m.name] = namespace; },' +
        ' function (error) { throw new Error("Widget library " + m.spec + " failed to load: " + (error && error.message || error)); }); }));' : '') +
      ' Object.defineProperty(window.adam, "libraries", { value: libraries });' +
      ' return (async function (adam, root, libraries) {\n' + inScript(script) + '\n})(window.adam, document.getElementById("root"), libraries); })().catch(function (error) { window.adam.fail(error); });</script>';
  return '<!doctype html><html class="' + themeClasses(theme) + '"><head><meta charset="utf-8"><meta name="color-scheme" content="dark">' +
    // The app's tokens, shared classes and frame page (style-classes.cjs FRAME_STYLES), then the theme.
    '<style>' + styleText(shared().frameCss) + '</style><style id="adam-theme">' + styleText(theme?.css) + '</style>' + styles + '</head><body><div id="root">' + html + '</div>' +
    '<script>window.__adamLibraries = {}; window.__adamGlobals = {}; (' + inScript(bridge.toString()) + ')(' + quote(panelId) + ', ' + quote(input ?? {}) + ')</script>' +
    body + '</body></html>';
}

// adam-widget://frame/<panelId>/<element index>: the frame for one scripted element.
// adam-widget://frame/_lib/<name@version>/<file number>: one file of an installed library.
function serve(url, readCanvas, libraries = null, theme = null) {
  const parsed = new URL(url);
  const [panelId, index] = parsed.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (panelId === '_lib') {
    const text = (status, message) => ({ status, body: message, headers: { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' } });
    if (!libraries) return text(404, 'No widget libraries here');
    try {
      const file = libraries.read(index, Number(parsed.pathname.split('/').filter(Boolean)[2]));
      // Frames are sandboxed, so their origin is opaque: modules are fetched with CORS.
      return { status: 200, body: file.body, headers: { 'content-type': file.contentType, 'access-control-allow-origin': '*', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } };
    } catch (error) { return text(404, error.message); }
  }
  const panel = readCanvas().panels.find((item) => item.id === panelId && item.kind === 'widget');
  const element = panel?.config.spec.elements[Number(index)];
  if (!element || element.kind !== 'html' || !element.script) return { status: 404, body: 'No such widget script', headers: { 'content-type': 'text/plain' } };
  let plan = [], failure = null;
  try {
    plan = (libraries?.check(panel.config.spec.libraries) ?? []).map((entry) => {
      const spec = entry.name + '@' + entry.version;
      // Every file is checked against its hash now, so a changed one is reported by name.
      entry.files.forEach((_file, number) => libraries.read(spec, number));
      return { spec, name: entry.name, files: entry.files.map((file, number) => ({ format: file.format, url: libraryUrl(spec, number) })) };
    });
    if (!libraries && panel.config.spec.libraries?.length) failure = 'This host cannot load widget libraries';
  } catch (error) { failure = error.message; }
  return { status: 200, body: frameDocument({ panelId, html: element.html, script: element.script, libraries: plan, failure, theme: theme?.() ?? null, input: panel.config.spec.input }),
    headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store' } };
}

module.exports = { CSP, frameDocument, serve, styleText, themeClasses, SCHEME: 'adam-widget' };
