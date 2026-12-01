const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { Commands } = require('./commands.cjs');
const { createLibraries, registerLibraries, integrityOf } = require('./widget-libraries.cjs');
const { serve } = require('./widget-frame.cjs');

const fixtures = path.join(__dirname, '..', 'test', 'fixtures', 'widget-libraries');
const UPLOT = [path.join(fixtures, 'uPlot.esm.js'), path.join(fixtures, 'uPlot.min.css')];
const D3 = path.join(fixtures, 'd3.min.js');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-libraries-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return { dir, open: () => createLibraries({ dir: path.join(dir, 'state', 'widget-libraries') }) };
}

test('two real libraries of different shapes are vendored, kept with their hashes and outlast a restart', async (t) => {
  const { dir, open } = setup(t);
  const libraries = open();
  const chart = await libraries.install({ name: 'uplot', version: '1.6.31', sources: UPLOT });
  assert.deepEqual(chart.library.files.map((file) => file.format), ['module', 'style']);
  assert.equal(chart.library.files[0].integrity, integrityOf(fs.readFileSync(UPLOT[0])));
  const diagram = await libraries.install({ name: 'd3', version: '7.9.0', sources: [D3], integrity: [integrityOf(fs.readFileSync(D3))] });
  assert.equal(diagram.library.files[0].format, 'script', 'a UMD build is a classic script');
  // Stored in the state folder, not next to the source.
  const stored = path.join(dir, 'state', 'widget-libraries', encodeURIComponent('d3@7.9.0'), '0-d3.min.js');
  assert.deepEqual(fs.readFileSync(stored), fs.readFileSync(D3));
  const later = open();
  assert.deepEqual(later.list().libraries.map((item) => item.library), ['uplot@1.6.31', 'd3@7.9.0']);
  const served = later.read('uplot@1.6.31', 0);
  assert.equal(served.format, 'module');
  assert.match(served.contentType, /^text\/javascript/);
  assert.equal(later.read('uplot@1.6.31', 1).contentType, 'text/css; charset=utf-8');
  // Adding the same files again is a no-op.
  assert.equal((await later.install({ name: 'd3', version: '7.9.0', sources: [D3] })).unchanged, true);
});

test('a URL is fetched once and checked against the integrity it was given', async (t) => {
  const { open } = setup(t);
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    if (req.url === '/lib.js') { res.setHeader('content-type', 'text/javascript'); res.end('window.tiny = { answer: 42 };'); }
    else { res.statusCode = 404; res.end('no'); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const libraries = open();
  await assert.rejects(libraries.install({ name: 'tiny', version: '1.0.0', sources: [base + '/lib.js'], integrity: ['sha384-AAAA'] }),
    /tiny@1\.0\.0: .*lib\.js does not match its integrity hash\. Expected sha384-AAAA, got sha384-.*Nothing was added/);
  assert.equal(libraries.list().libraries.length, 0);
  await assert.rejects(libraries.install({ name: 'tiny', version: '1.0.0', sources: [base + '/missing.js'] }), /answered 404/);
  const { library } = await libraries.install({ name: 'tiny', version: '1.0.0', sources: [base + '/lib.js'] });
  assert.equal(library.files[0].source, base + '/lib.js');
  const before = requests;
  libraries.read('tiny@1.0.0', 0);
  libraries.check(['tiny@1.0.0']);
  assert.equal(requests, before, 'serving never fetches');
});

test('versions are pinned and a missing library is named', async (t) => {
  const { open } = setup(t);
  const libraries = open();
  for (const version of ['^1.6.0', '1.6', 'latest', '*', '1.x'])
    await assert.rejects(libraries.install({ name: 'uplot', version, sources: UPLOT }), /not an exact version\. Libraries are pinned/);
  await assert.rejects(libraries.install({ name: 'UPlot', version: '1.6.31', sources: UPLOT }), /not a package name/);
  await libraries.install({ name: 'uplot', version: '1.6.31', sources: UPLOT });
  assert.throws(() => libraries.check(['uplot@1.6.30']), /Widget library uplot@1\.6\.30 is not installed\. Installed versions of uplot: 1\.6\.31\. Versions are pinned/);
  assert.throws(() => libraries.check(['chart.js@4.4.1']), /Widget library chart\.js@4\.4\.1 is not installed\. Request it with library\.request/);
  assert.throws(() => libraries.check(['uplot']), /needs an exact version/);
  assert.throws(() => libraries.check(['uplot@^1']), /not an exact version/);
  assert.throws(() => libraries.check('uplot@1.6.31'), /must be a list/);
  assert.equal(libraries.check(['uplot@1.6.31']).length, 1);
  // The same version with other files is refused rather than silently replaced.
  await assert.rejects(libraries.install({ name: 'uplot', version: '1.6.31', sources: [D3] }), /already installed with different files\. Versions are pinned/);
  // Different versions live side by side.
  await libraries.install({ name: 'uplot', version: '1.6.32-beta.1', sources: UPLOT });
  assert.deepEqual(libraries.list().libraries.map((item) => item.version), ['1.6.31', '1.6.32-beta.1']);
});

test('a stored file that changed on disk is not served, and the error names the library', async (t) => {
  const { dir, open } = setup(t);
  const libraries = open();
  await libraries.install({ name: 'd3', version: '7.9.0', sources: [D3] });
  fs.appendFileSync(path.join(dir, 'state', 'widget-libraries', encodeURIComponent('d3@7.9.0'), '0-d3.min.js'), '\nwindow.evil = 1;');
  assert.throws(() => libraries.read('d3@7.9.0', 0), /Widget library d3@7\.9\.0: 0-d3\.min\.js no longer matches its integrity hash/);
  const doc = { panels: [{ id: 'panel.widget.g', kind: 'widget', config: { title: 'G', spec: { libraries: ['d3@7.9.0'], elements: [{ kind: 'html', html: '<svg></svg>', script: 'draw()' }] } } }] };
  const frame = serve('adam-widget://frame/panel.widget.g/0', () => doc, libraries);
  assert.match(frame.body, /window\.adam\.fail\(".*d3@7\.9\.0.*no longer matches/);
  assert.ok(!frame.body.includes('draw()'), 'the widget\'s script does not run without its libraries');
  const file = serve('adam-widget://frame/_lib/' + encodeURIComponent('d3@7.9.0') + '/0', () => doc, libraries);
  assert.equal(file.status, 404);
});

test('an ES module that imports other files is refused with what to use instead', async (t) => {
  const { dir, open } = setup(t);
  const chunked = path.join(dir, 'chunked.mjs');
  fs.writeFileSync(chunked, 'import { a } from "./chunk-1.mjs";\nexport default a;\n');
  const bare = path.join(dir, 'bare.esm.js');
  fs.writeFileSync(bare, 'export * from "d3-array";\n');
  const libraries = open();
  await assert.rejects(libraries.install({ name: 'chunked', version: '1.0.0', sources: [chunked] }), /imports "\.\/chunk-1\.mjs".*single-file bundle/);
  await assert.rejects(libraries.install({ name: 'bare', version: '1.0.0', sources: [bare] }), /imports "d3-array"/);
});

test('the frame loads declared libraries before the script, under a strict policy', async (t) => {
  const { open } = setup(t);
  const libraries = open();
  await libraries.install({ name: 'uplot', version: '1.6.31', sources: UPLOT });
  await libraries.install({ name: 'd3', version: '7.9.0', sources: [D3] });
  const doc = { panels: [{ id: 'panel.widget.c', kind: 'widget', config: { title: 'C', spec: { libraries: ['d3@7.9.0', 'uplot@1.6.31'], elements: [{ kind: 'html', html: '<div></div>', script: 'root.textContent = "drawn";' }] } } }] };
  const frame = serve('adam-widget://frame/panel.widget.c/0', () => doc, libraries);
  assert.match(frame.headers['content-security-policy'], /script-src 'unsafe-inline' adam-widget:\/\/frame\/_lib\/;/);
  assert.match(frame.headers['content-security-policy'], /default-src 'none'/);
  const body = frame.body;
  const at = (text) => { const index = body.indexOf(text); assert.ok(index > 0, text); return index; };
  assert.ok(at('<link rel="stylesheet" href="adam-widget://frame/_lib/uplot%401.6.31/1">') < at('<div id="root">'));
  assert.ok(at('<script src="adam-widget://frame/_lib/d3%407.9.0/0"></script>') < at('root.textContent = "drawn"'));
  assert.ok(at('import(m.url)') < at('root.textContent = "drawn"'));
  assert.ok(body.includes('"url":"adam-widget://frame/_lib/uplot%401.6.31/0"'));
  const file = serve('adam-widget://frame/_lib/uplot%401.6.31/0', () => doc, libraries);
  assert.equal(file.status, 200);
  assert.equal(file.headers['access-control-allow-origin'], '*');
  assert.deepEqual(file.body, fs.readFileSync(UPLOT[0]));
  // A widget naming a library that is not there renders its error instead of running.
  doc.panels[0].config.spec.libraries = ['mermaid@11.4.1'];
  assert.match(serve('adam-widget://frame/panel.widget.c/0', () => doc, libraries).body, /fail\("Widget library mermaid@11\.4\.1 is not installed/);
});

test('an agent asks, the user approves once, and the voice is told', async (t) => {
  const { open } = setup(t);
  const libraries = open();
  const cmds = new Commands();
  const events = [], notes = [];
  registerLibraries({ add: (...args) => cmds.add(...args), libraries, notify: (event) => events.push(event),
    voice: { active: () => true, note: async (text) => { notes.push(text); return true; } } });
  const all = new Set(cmds.handlers.keys());
  const voice = { id: 'voice', kind: 'voice', grants: all };
  const user = { id: 'local-owner', grants: all };
  const asked = await cmds.call('library.request', { name: 'd3', version: '7.9.0', sources: [D3], reason: 'a dependency graph' }, voice);
  assert.equal(asked.state, 'awaiting-approval');
  assert.equal(libraries.list().libraries.length, 0, 'nothing is fetched before approval');
  assert.deepEqual(events.map((event) => [event.type, event.payload.library, event.payload.requestedBy]), [['library.requested', 'd3@7.9.0', 'voice']]);
  assert.equal((await cmds.call('library.request', { name: 'd3', version: '7.9.0', sources: [D3] }, voice)).created, false, 'asking twice is one request');
  assert.equal(events.length, 1);
  assert.throws(() => libraries.check(['d3@7.9.0']), /waiting for the user's approval in Settings, Libraries/);
  const approved = await cmds.call('library.approve', { library: 'd3@7.9.0' }, user);
  assert.equal(approved.library.addedBy, 'voice, approved by the user');
  assert.match(notes[0], /^ADAM_LIBRARY — the user approved widget library d3@7\.9\.0/);
  assert.equal(libraries.list().requests.length, 0);
  // Asking for an installed library needs no approval.
  assert.equal((await cmds.call('library.request', { name: 'd3', version: '7.9.0', sources: [D3] }, voice)).state, 'installed');
  await cmds.call('library.request', { name: 'uplot', version: '1.6.31', sources: UPLOT }, voice);
  await cmds.call('library.decline', { library: 'uplot@1.6.31' }, user);
  assert.match(notes[1], /declined widget library uplot@1\.6\.31/);
  await assert.rejects(cmds.call('library.request', { name: 'x', version: '1.0.0', sources: ['relative/path.js'] }, voice), /neither an http\(s\) URL nor an absolute file path/);
  await cmds.call('library.remove', { library: 'd3@7.9.0' }, user);
  assert.throws(() => libraries.check(['d3@7.9.0']), /not installed/);
});
