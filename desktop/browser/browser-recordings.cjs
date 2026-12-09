// Workflow recordings of the embedded browser. The user (or an agent, on their behalf) starts a
// named recording, carries out one workflow in the browser, and stops it. What the browser sent
// and received in between is kept as a redacted HTTP Archive in the book (a kept file per
// recording, materialised as a real file in the book's runtime folder for agents to read), so agents can list them, study the calls behind each workflow and turn
// them into an API contract and utilities (api.workflows, api.saveContract, program.save).
const path = require('node:path');
const { entriesFromHar } = require('./browser-devtools.cjs');
const { documentOf, folderFiles } = require('../books/librorum-file.cjs');

const LIMITS = { recordings: 200, name: 80, detail: 24000, list: 300 };
const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'workflow';
const API = (entry) => ['XHR', 'Fetch'].includes(entry.type) || /json/i.test(entry.mimeType ?? '');

// files: the kept files of the recordings; doc: their index. With dir instead (tests), a folder.
function createRecordings({ dir, files = folderFiles(path.join(dir, 'recordings')), doc }) {
  const index = documentOf({ doc, file: dir && path.join(dir, 'recordings', 'recordings.json') });
  let items = [];
  try { const stored = index.read(); if (Array.isArray(stored.recordings)) items = stored.recordings; } catch {}
  // A recording that was running when Adam stopped is finished with what was written.
  for (const item of items) if (item.status !== 'stopped') Object.assign(item, { status: 'stopped', note: 'Adam closed while it was recording' });
  const persist = () => index.write({ version: 1, recordings: items });
  const file = (item) => { try { return files.materialise(item.id + '.har'); } catch { return null; } };
  const describe = (item) => ({ recordingId: item.id, name: item.name, status: item.status, ...(item.sessionId && item.status !== 'stopped' ? { sessionId: item.sessionId } : {}),
    ...(item.url ? { url: item.url } : {}), sites: item.sites ?? [], requests: item.requests ?? 0, apiCalls: item.apiCalls ?? 0, signIns: item.signIns ?? 0,
    started: item.started, ...(item.stopped ? { stopped: item.stopped } : {}), temporary: Boolean(item.temporary), ...(item.kept ? { kept: true } : {}),
    har: file(item), ...(item.note ? { note: item.note } : {}) });
  const find = (reference) => items.find((item) => item.id === reference) ?? items.find((item) => item.name.toLowerCase() === String(reference ?? '').trim().toLowerCase());
  function get(reference) {
    const item = find(reference);
    if (!item) throw Error('Unknown recording ' + reference + '. Use browser.recordings to list them.');
    return item;
  }
  return {
    list: () => items.map(describe).reverse(),
    get,
    describe: (reference) => describe(get(reference)),
    active: () => items.filter((item) => item.status !== 'stopped'),
    create({ name, url, sessionId, temporary }) {
      if (typeof name !== 'string' || !name.trim() || name.trim().length > LIMITS.name) throw Error('browser.record: name the workflow (up to ' + LIMITS.name + ' characters), for example "Export invoices"');
      if (find(name.trim())?.status === 'recording') throw Error('browser.record: a recording named ' + name.trim() + ' is already running');
      if (items.length >= LIMITS.recordings) items.shift();
      let id = slug(name);
      for (let n = 2; items.some((item) => item.id === id); n++) id = slug(name) + '-' + n;
      // A new recording of a workflow that was recorded before takes over its name.
      const previous = find(name.trim());
      if (previous) previous.name = previous.name + ' (' + previous.id + ')';
      const item = { id, name: name.trim(), status: sessionId ? 'recording' : 'waiting', ...(url ? { url } : {}), ...(sessionId ? { sessionId } : {}),
        temporary: Boolean(temporary), started: new Date().toISOString() };
      items.push(item);
      persist();
      return item;
    },
    update(item, patch) { Object.assign(item, patch); persist(); return item; },
    // The archive of a recording as it stands; counts come from it.
    write(item, text) {
      files.write(item.id + '.har', text);
      const entries = entriesFromHar(text);
      const sites = [...new Set(entries.map((entry) => { try { return new URL(entry.url).origin; } catch { return null; } }).filter(Boolean))].slice(0, 20);
      Object.assign(item, { requests: entries.length, apiCalls: entries.filter(API).length, signIns: entries.filter((entry) => entry.signIn).length, sites });
      persist();
      return { path: file(item), bytes: Buffer.byteLength(text), entries: entries.length };
    },
    entries(item) { try { return entriesFromHar(files.read(item.id + '.har').toString('utf8')); } catch { return []; } },
    remove(reference) {
      const item = get(reference);
      if (item.status !== 'stopped') throw Error('Stop the recording ' + item.name + ' first');
      items = items.filter((entry) => entry !== item);
      files.remove(item.id + '.har');
      persist();
      return { removed: item.name };
    },
  };
}

// One recording for an agent: what it is, and its requests (all of them, the API calls only, or
// those whose address matches filter); with index, one request in full.
function inspect(recordings, reference, { filter, apiOnly = false, limit = 100, index } = {}) {
  const item = recordings.get(reference);
  const entries = recordings.entries(item);
  if (index !== undefined) {
    const entry = entries.find((candidate) => candidate.index === index);
    if (!entry) throw Error('browser.recording: recording ' + item.name + ' has no request ' + index + ' (it has ' + entries.length + ')');
    const cut = (text) => (typeof text === 'string' && text.length > LIMITS.detail ? text.slice(0, LIMITS.detail) + '…' : text);
    return { recording: item.name, index: entry.index, method: entry.method, url: entry.url, type: entry.type, status: entry.status, mimeType: entry.mimeType,
      ...(entry.signIn ? { signIn: true } : {}), requestHeaders: entry.requestHeaders, ...(entry.postData ? { requestBody: cut(entry.postData) } : {}),
      responseHeaders: entry.responseHeaders, ...(entry.body !== undefined ? { responseBody: cut(entry.body) } : {}) };
  }
  const needle = filter?.toLowerCase();
  const rows = entries.filter((entry) => (!apiOnly || API(entry)) && (!needle || String(entry.url).toLowerCase().includes(needle)));
  return { ...recordings.describe(reference), matched: rows.length,
    entries: rows.slice(0, Math.max(1, Math.min(limit, LIMITS.list))).map((entry) => ({ index: entry.index, method: entry.method, url: entry.url, status: entry.status,
      type: entry.type, ...(entry.mimeType ? { mimeType: entry.mimeType } : {}), ...(entry.signIn ? { signIn: true } : {}) })) };
}

// The tools: recording is open to the workspace's agents (on the user's behalf); keeping a
// recording's browser and removing a recording are the user's.
function registerRecordings({ add, browser }) {
  const str = { type: 'string' }, bool = { type: 'boolean' }, int = { type: 'integer' };
  add('browser.record', { name: str, url: str, sessionId: str }, ['name'], (a, _p, context) => browser.startRecording(a, context?.signal),
    'Start recording a workflow the user will carry out in the embedded browser, under a name such as "Export invoices". With url, a browser is opened for the recording and closes again when it stops (unless the user keeps it); with sessionId, an open browser session is recorded. Every request and response from then on goes into the recording\'s HTTP Archive, with credentials, cookies, tokens and anything typed into a sign-in form redacted. Tell the user to carry out the workflow, then stop it with browser.stopRecording.');
  add('browser.stopRecording', { recording: str, keep: bool }, ['recording'], (a) => browser.stopRecording(a.recording, { keep: a.keep === true }),
    'Stop a workflow recording (by name or recordingId) and finish its archive. A browser opened for the recording is closed unless keep is true or the user kept it. Returns the archive path and how many requests and API calls it holds.');
  add('browser.recordings', {}, [], () => browser.listRecordings(),
    'List the workflow recordings: name, status (waiting, recording, stopped), sites, number of requests, API calls and sign-ins, and the path of each redacted HTTP Archive.');
  add('browser.recording', { recording: str, filter: str, apiOnly: bool, limit: int, index: int }, ['recording'], (a) => browser.inspectRecording(a.recording, a),
    'Inspect one workflow recording: its entries in order (index, method, address, status, type; signIn marks a sign-in or token call, whose values are all redacted), or with index one request in full with headers and bodies. apiOnly keeps the XHR, fetch and JSON calls; filter matches part of the address. Then use api.workflows { recording } to turn it into an API contract and utilities.');
  add('browser.keepBrowser', { recording: str }, ['recording'], (a) => browser.keepRecordingBrowser(a.recording), 'Keep the browser a recording opened, after it stops. For the user only.');
  add('browser.removeRecording', { recording: str }, ['recording'], (a) => browser.recordings.remove(a.recording), 'Remove a stopped recording and its archive. For the user only.');
}

module.exports = { createRecordings, inspect, slug, registerRecordings };
