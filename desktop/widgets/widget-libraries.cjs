// Libraries scripted widgets may load: code the user chose to trust, fetched once by the host
// from a URL or a local file, kept with its integrity hash in the book (its kept files) and
// served to widget frames from the adam-widget: protocol. Nothing is fetched when a widget
// renders, so a frame needs no network and its content security policy stays strict.
//
// A library is a name and an exact version with one or more files: classic scripts (which
// define globals, as UMD builds do), ES modules (single-file bundles; their imports are not
// resolved) and stylesheets. Agents ask for a library and the user approves it once; the user
// adds one directly in Settings.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { documentOf, folderFiles } = require('../books/librorum-file.cjs');

const LIMITS = { files: 8, fileBytes: 20 * 1024 * 1024, perWidget: 12, requests: 20, fetchMs: 60_000 };
const NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]{0,63}$/;
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const FORMATS = ['script', 'module', 'style'];
const TYPES = { script: 'text/javascript; charset=utf-8', module: 'text/javascript; charset=utf-8', style: 'text/css; charset=utf-8' };

const integrityOf = (body) => 'sha384-' + createHash('sha384').update(body).digest('base64');
const key = (name, version) => name + '@' + version;

// "name@version" -> { name, version }, with an error that says what pinning means.
function parse(spec, where = 'library') {
  if (typeof spec !== 'string') throw Error(where + ' must be a string "name@version"');
  const at = spec.lastIndexOf('@');
  if (at <= 0) throw Error(where + ' ' + JSON.stringify(spec) + ' needs an exact version: "name@1.2.3"');
  return checkName(spec.slice(0, at), spec.slice(at + 1), where);
}
function checkName(name, version, where = 'library') {
  if (!NAME.test(String(name))) throw Error(where + ' name ' + JSON.stringify(name) + ' is not a package name (lowercase letters, digits, . _ -, optionally @scope/)');
  if (!VERSION.test(String(version)))
    throw Error(where + ' ' + name + ' version ' + JSON.stringify(version) + ' is not an exact version. Libraries are pinned: give one version such as 1.6.31, not a range, a tag or latest.');
  return { name, version };
}

// Which kind of file this is: told, from its name, or from its text.
function detectFormat(source, body, given) {
  if (given !== undefined) {
    if (!FORMATS.includes(given)) throw Error('format must be one of ' + FORMATS.join(', '));
    return given;
  }
  const base = source.split(/[?#]/)[0].toLowerCase();
  if (base.endsWith('.css')) return 'style';
  if (base.endsWith('.mjs') || /[.-]esm?(\.min)?\.js$/.test(base)) return 'module';
  const text = body.toString('utf8');
  const exports = /(^|[;}\n])\s*export\s*(\{|default\b|const\b|let\b|var\b|function\b|class\b|\*)/m.test(text);
  return exports ? 'module' : 'script';
}

// A module is loaded on its own, so anything it imports would be fetched at render time from a
// path that does not exist. Such a build is refused with what to use instead.
function checkModule(text, label) {
  const found = /(?:^|[;\s}])(?:import\s*(?:[\w*{][^'"]*?from\s*)?|export\s*[^'";]*?from\s*|import\s*\(\s*)(['"])([^'"]+)\1/m.exec(text);
  if (found) throw Error(label + ' is an ES module that imports ' + JSON.stringify(found[2]) + '. Widget libraries are loaded file by file and imports are not resolved: use a single-file bundle (an ESM bundle with no imports, or a UMD/IIFE build that defines a global).');
}

// files: where the library files are kept (the book's kept files, under widget-libraries/), and
// doc: the index (the book's "widget-libraries" document); without them, the folder dir. Files are
// served to widget frames straight from the book, checked against their hash each time.
function createLibraries({ dir, files: kept = dir && folderFiles(dir), doc, fetch = globalThis.fetch, now = () => new Date() }) {
  const index = documentOf({ doc, file: dir && path.join(dir, 'libraries.json') });
  const load = () => {
    try { return index.read(); }
    catch (error) { if (error.code === 'ENOENT') return { libraries: [], requests: [] }; throw Error('The widget library index could not be read: ' + error.message); }
  };
  const store = (value) => index.write(value);
  const folder = (name, version) => encodeURIComponent(key(name, version));
  const find = (index, name, version) => index.libraries.find((item) => item.name === name && item.version === version);

  // Read one source: an http(s) URL, a file: URL or an absolute local path.
  async function fetchSource(source, signal) {
    if (typeof source !== 'string' || !source.trim()) throw Error('a library source is empty');
    const given = source.trim();
    let body;
    if (/^https?:\/\//i.test(given)) {
      const response = await fetch(given, { redirect: 'follow', signal: AbortSignal.any([AbortSignal.timeout(LIMITS.fetchMs), ...(signal ? [signal] : [])]) });
      if (!response.ok) throw Error('fetching ' + given + ' answered ' + response.status + ' ' + (response.statusText || ''));
      body = Buffer.from(await response.arrayBuffer());
    } else {
      const file = given.startsWith('file:') ? require('node:url').fileURLToPath(given) : given;
      if (!path.isAbsolute(file)) throw Error('library source ' + JSON.stringify(given) + ' is neither an http(s) URL nor an absolute file path');
      try { body = fs.readFileSync(file); } catch (error) { throw Error('reading ' + file + ': ' + (error.code === 'ENOENT' ? 'no such file' : error.message)); }
    }
    if (!body.length) throw Error(given + ' is empty');
    if (body.length > LIMITS.fileBytes) throw Error(given + ' is ' + body.length + ' bytes; a library file may be at most ' + LIMITS.fileBytes);
    return body;
  }

  function checkSources(sources, integrity, formats) {
    if (!Array.isArray(sources) || !sources.length || sources.length > LIMITS.files) throw Error('give 1 to ' + LIMITS.files + ' sources (URLs or absolute file paths)');
    if (integrity !== undefined && (!Array.isArray(integrity) || integrity.length !== sources.length))
      throw Error('integrity, when given, has one hash per source (' + sources.length + ')');
    if (formats !== undefined && (!Array.isArray(formats) || formats.length !== sources.length))
      throw Error('formats, when given, has one format per source (' + sources.length + ')');
  }

  const libraries = {
    parse,
    // Fetch, check and keep a library. Adding the same name@version again with the same files
    // changes nothing; with different files it is refused, because versions are pinned.
    async install({ name, version, sources, integrity, formats, by = 'user', signal }) {
      checkName(name, version);
      checkSources(sources, integrity, formats);
      const label = key(name, version);
      const files = [];
      for (const [i, source] of sources.entries()) {
        const body = await fetchSource(source, signal);
        const hash = integrityOf(body);
        if (integrity?.[i] && integrity[i] !== hash)
          throw Error(label + ': ' + source + ' does not match its integrity hash. Expected ' + integrity[i] + ', got ' + hash + '. Nothing was added.');
        const format = detectFormat(source, body, formats?.[i]);
        if (format === 'module') checkModule(body.toString('utf8'), label + ' (' + source + ')');
        const base = (source.split(/[?#]/)[0].split(/[\\/]/).pop() || 'file').replace(/[^\w.-]/g, '_').slice(0, 80);
        files.push({ file: i + '-' + base, source, format, integrity: hash, size: body.length, body });
      }
      const index = load();
      const existing = find(index, name, version);
      if (existing) {
        const same = existing.files.length === files.length && existing.files.every((file, i) => file.integrity === files[i].integrity);
        if (same) return { library: view(existing), unchanged: true };
        throw Error(label + ' is already installed with different files. Versions are pinned: remove it first, or add the new files under their own version.');
      }
      const target = folder(name, version);
      for (const file of files) kept.write(target + '/' + file.file, file.body);
      const entry = { name, version, files: files.map(({ body, ...file }) => file), addedAt: now().toISOString(), addedBy: by };
      index.libraries.push(entry);
      index.requests = index.requests.filter((item) => !(item.name === name && item.version === version));
      store(index);
      return { library: view(entry), unchanged: false };
    },
    // An agent's request: kept until the user approves or declines it in Settings.
    request({ name, version, sources, integrity, formats, reason = '', by }) {
      checkName(name, version);
      checkSources(sources, integrity, formats);
      for (const source of sources) if (!/^https?:\/\//i.test(source) && !path.isAbsolute(source.startsWith('file:') ? require('node:url').fileURLToPath(source) : source))
        throw Error('library source ' + JSON.stringify(source) + ' is neither an http(s) URL nor an absolute file path');
      const index = load();
      const installed = find(index, name, version);
      if (installed) return { state: 'installed', library: view(installed), note: 'Already installed; declare it in a widget spec as libraries: ["' + key(name, version) + '"].' };
      const pending = index.requests.find((item) => item.name === name && item.version === version);
      if (!pending) {
        if (index.requests.length >= LIMITS.requests) throw Error('There are already ' + LIMITS.requests + ' library requests waiting for the user');
        index.requests.push({ name, version, sources, ...(integrity ? { integrity } : {}), ...(formats ? { formats } : {}), reason: String(reason).slice(0, 300), requestedBy: by, requestedAt: now().toISOString() });
        store(index);
      }
      return { state: 'awaiting-approval', library: key(name, version), created: !pending,
        note: 'A library is code that runs in widgets, so the user approves it once, in Settings, Libraries. Nothing is fetched until then. library.list shows when it is installed; tell the user it is waiting for them.' };
    },
    async approve(spec, { signal } = {}) {
      const { name, version } = parse(spec);
      const request = load().requests.find((item) => item.name === name && item.version === version);
      if (!request) throw Error('No request for ' + spec + ' is waiting. library.list shows the requests.');
      try {
        return { ...(await libraries.install({ ...request, by: request.requestedBy + ', approved by the user', signal })), requestedBy: request.requestedBy };
      } catch (error) {
        const index = load();
        const kept = index.requests.find((item) => item.name === name && item.version === version);
        if (kept) { kept.lastError = error.message; store(index); }
        throw error;
      }
    },
    decline(spec) {
      const { name, version } = parse(spec);
      const index = load();
      const request = index.requests.find((item) => item.name === name && item.version === version);
      if (!request) throw Error('No request for ' + spec + ' is waiting.');
      index.requests = index.requests.filter((item) => item !== request);
      store(index);
      return { declined: spec, requestedBy: request.requestedBy };
    },
    remove(spec) {
      const { name, version } = parse(spec);
      const index = load();
      if (!find(index, name, version)) {
        if (index.requests.some((item) => item.name === name && item.version === version)) return libraries.decline(spec);
        throw Error('Widget library ' + spec + ' is not installed.');
      }
      index.libraries = index.libraries.filter((item) => !(item.name === name && item.version === version));
      store(index);
      kept.removePrefix(folder(name, version) + '/');
      return { removed: spec };
    },
    list() {
      const index = load();
      return { libraries: index.libraries.map(view), requests: index.requests.map((item) => ({ library: key(item.name, item.version), ...item })) };
    },
    // A widget's libraries, checked when it is created or changed. The error names the library.
    check(specs) {
      if (specs === undefined) return [];
      if (!Array.isArray(specs) || specs.length > LIMITS.perWidget) throw Error('spec.libraries must be a list of at most ' + LIMITS.perWidget + ' "name@version" strings');
      const index = load();
      return specs.map((spec, i) => {
        const { name, version } = parse(spec, 'spec.libraries[' + i + ']');
        const entry = find(index, name, version);
        if (entry) return entry;
        const others = index.libraries.filter((item) => item.name === name).map((item) => item.version);
        const waiting = index.requests.some((item) => item.name === name && item.version === version);
        throw Error('Widget library ' + key(name, version) + ' is not installed' +
          (waiting ? '; it is waiting for the user\'s approval in Settings, Libraries.' :
            others.length ? '. Installed versions of ' + name + ': ' + others.join(', ') + '. Versions are pinned: declare one of those or request this one with library.request.' :
              '. Request it with library.request (the user approves it once).'));
      });
    },
    // One stored file, checked against its hash every time it is served.
    read(spec, number) {
      const [entry] = libraries.check([spec]);
      const file = entry.files[number];
      if (!file) throw Error('Widget library ' + spec + ' has no file ' + number);
      let body;
      try { body = kept.read(folder(entry.name, entry.version) + '/' + file.file); }
      catch { throw Error('Widget library ' + spec + ': its file ' + file.file + ' is gone from the book. Remove the library and add it again.'); }
      if (integrityOf(body) !== file.integrity) throw Error('Widget library ' + spec + ': ' + file.file + ' no longer matches its integrity hash ' + file.integrity + '. It was changed on disk; it is not served. Remove the library and add it again.');
      return { body, format: file.format, contentType: TYPES[file.format] };
    },
  };
  const view = (entry) => ({ library: key(entry.name, entry.version), name: entry.name, version: entry.version, addedAt: entry.addedAt, addedBy: entry.addedBy,
    files: entry.files.map(({ file, source, format, integrity, size }) => ({ file, source, format, integrity, size })) });
  return libraries;
}

function registerLibraries({ add, libraries, notify = () => {}, voice = null }) {
  const arr = { type: 'array' }, str = { type: 'string' };
  const by = (principal) => principal?.kind === 'voice' ? 'voice' : principal?.kind === 'worker' ? 'worker ' + principal.runId : principal?.id === 'local-owner' ? 'user' : 'client ' + principal?.id;
  // The voice hears how its request ended, if a call is running.
  const tellVoice = (requestedBy, text) => { if (requestedBy?.startsWith('voice') && voice?.active()) voice.note('ADAM_LIBRARY — ' + text).catch?.(() => {}); };
  const sourceFields = { name: str, version: str, sources: arr, integrity: arr, formats: arr };
  add('library.list', {}, [], () => libraries.list(),
    'The libraries widgets can load: each name@version with its files (format script, module or style, source, sha384 integrity, size), and the requests waiting for the user\'s approval.');
  add('library.request', { ...sourceFields, reason: str }, ['name', 'version', 'sources'], (a, principal) => {
    const result = libraries.request({ ...a, by: by(principal) });
    if (result.state === 'awaiting-approval' && result.created) notify({ type: 'library.requested', payload: { library: result.library, requestedBy: by(principal), reason: a.reason ?? '' } });
    return result;
  }, 'Ask for an external library widgets can load, such as a charting or diagram library: name, an exact version (pinned, no ranges), and sources: one or more http(s) URLs or absolute file paths of single-file builds, for example the UMD or ESM bundle and its CSS. integrity may give the expected sha384 per source and formats (script, module or style) per source when a name does not tell. The user approves a new library once in Settings; until then it answers state: awaiting-approval and nothing is fetched. Once installed it answers state: installed.');
  add('library.install', sourceFields, ['name', 'version', 'sources'], async (a, principal, context) =>
    libraries.install({ ...a, by: by(principal), signal: context?.signal }),
  'Fetch and add a widget library now. For the user only.');
  add('library.approve', { library: str }, ['library'], async (a, _p, context) => {
    const result = await libraries.approve(a.library, { signal: context?.signal });
    tellVoice(result.requestedBy, 'the user approved widget library ' + a.library + '. Widgets can declare it now: spec.libraries: ["' + a.library + '"].');
    return result;
  }, 'Approve a requested widget library: fetch it and add it. For the user only.');
  add('library.decline', { library: str }, ['library'], (a) => {
    const result = libraries.decline(a.library);
    tellVoice(result.requestedBy, 'the user declined widget library ' + a.library + '. Do not ask for it again unless they say so.');
    return result;
  }, 'Decline a requested widget library. For the user only.');
  add('library.remove', { library: str }, ['library'], (a) => libraries.remove(a.library),
    'Remove a widget library. Widgets that declare it stop rendering until it is added again. For the user only.');
}

module.exports = { createLibraries, registerLibraries, parse, integrityOf, LIMITS };
