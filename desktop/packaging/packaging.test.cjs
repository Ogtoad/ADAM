const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const archive = require('./archive.cjs');
const fileType = require('./file-type.cjs');
const release = require('./release.json');
const { nativePackages } = require('./build.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'adam-packaging-'));
const sample = () => [
  { name: 'pkg/b.txt', mode: 0o644, data: Buffer.from('second') },
  { name: 'pkg/bin/run', mode: 0o755, data: Buffer.from('#!/bin/sh\necho hi\n') },
  { name: 'pkg/a/' + 'deep/'.repeat(30) + 'file.json', mode: 0o644, data: Buffer.from('{"x":1}') },
  { name: 'pkg/empty', mode: 0o644, data: Buffer.alloc(0) },
];

test('zip: written archives read back, are byte-identical across runs, and keep Unix modes when asked', () => {
  const dir = tmp();
  const one = path.join(dir, 'one.zip'), two = path.join(dir, 'two.zip');
  archive.writeZip(one, sample(), { epoch: 1700000000, unix: true });
  archive.writeZip(two, [...sample()].reverse(), { epoch: 1700000000, unix: true });
  assert.deepEqual(fs.readFileSync(one), fs.readFileSync(two));
  const back = archive.readZip(fs.readFileSync(one));
  assert.deepEqual(back.map((e) => e.name), sample().map((e) => e.name).sort());
  const run = back.find((e) => e.name === 'pkg/bin/run');
  assert.equal(run.mode, 0o755);
  assert.equal(run.data.toString(), '#!/bin/sh\necho hi\n');
  archive.extractZip(one, path.join(dir, 'out'));
  assert.equal(fs.readFileSync(path.join(dir, 'out', 'pkg', 'b.txt'), 'utf8'), 'second');
});

test('zip: an entry that climbs out of the destination is refused', () => {
  const dir = tmp();
  archive.writeZip(path.join(dir, 'bad.zip'), [{ name: '../evil', mode: 0o644, data: Buffer.from('x') }], { epoch: 0 });
  assert.throws(() => archive.readZip(fs.readFileSync(path.join(dir, 'bad.zip'))), /unsafe path/);
});

test('tar.gz: deterministic, long paths split into the ustar prefix, modes and links kept', () => {
  const dir = tmp();
  const entries = [...sample(), { name: 'pkg/bin', mode: 0o755, directory: true }, { name: 'pkg/link', link: 'b.txt', mode: 0o777 }];
  archive.writeTarGz(path.join(dir, 'one.tar.gz'), entries, { epoch: 1700000000 });
  archive.writeTarGz(path.join(dir, 'two.tar.gz'), [...entries].reverse(), { epoch: 1700000000 });
  const bytes = fs.readFileSync(path.join(dir, 'one.tar.gz'));
  assert.deepEqual(bytes, fs.readFileSync(path.join(dir, 'two.tar.gz')));
  const back = archive.readTarGz(bytes);
  assert.equal(back.find((e) => e.name.endsWith('file.json')).data.toString(), '{"x":1}');
  assert.equal(back.find((e) => e.name === 'pkg/bin/run').mode, 0o755);
  assert.equal(back.find((e) => e.name === 'pkg/link').link, 'b.txt');
  assert(back.find((e) => e.name === 'pkg/bin').directory);
});

test('a book file argument is the first non-switch argument with the extension, resolved against the given folder', () => {
  assert.equal(fileType.bookFileArgument(['adam', '--workspace=/w', 'notes/My Book.LIBRORUM'], '/home/u'), path.resolve('/home/u', 'notes/My Book.LIBRORUM'));
  assert.equal(fileType.bookFileArgument(['electron', '.', '--verify-workspace']), null);
  assert.equal(fileType.bookFileArgument(['adam.librorum']), null, 'the executable itself is not an argument');
});

test('Windows registration writes the per-user ProgID with the quoted executable and removes it again', () => {
  const calls = [];
  const exec = (file, args) => { calls.push([file, ...args]); return { ran: true, status: 0 }; };
  const exe = 'C:\\Program Files\\Adam\\Adam.exe';
  fileType.register({ platform: 'win32', execPath: exe, appDir: 'C:\\h\\resources\\app', packaged: true, exec });
  const set = Object.fromEntries(calls.map((c) => [c[2], c[c.indexOf('/d') + 1]]));
  const root = 'HKCU\\Software\\Classes\\';
  assert.equal(set[root + release.fileType.extension], release.fileType.progId);
  assert.equal(set[root + release.fileType.progId + '\\shell\\open\\command'], '"' + exe + '" "%1"');
  assert(calls.every((c) => c[0] === 'reg' && c[1] === 'add' && c.at(-1) === '/f'));
  calls.length = 0;
  fileType.register({ platform: 'win32', remove: true, execPath: exe, appDir: 'C:\\h', packaged: true, exec });
  assert.deepEqual(calls.map((c) => c.slice(0, 3)), [['reg', 'delete', root + '.librorum'], ['reg', 'delete', root + release.fileType.progId]]);
});

test('Linux registration writes a mime type and a desktop entry under XDG_DATA_HOME, and tolerates missing tools', () => {
  const share = tmp();
  const exec = () => ({ ran: false, error: 'ENOENT' });
  const log = fileType.register({ platform: 'linux', execPath: '/opt/My Adam/adam', appDir: '/opt/My Adam/resources/app', packaged: true, env: { XDG_DATA_HOME: share }, exec });
  const desktop = fs.readFileSync(path.join(share, 'applications', release.packageName + '.desktop'), 'utf8');
  assert.match(desktop, /^Exec="\/opt\/My Adam\/adam" %f$/m);
  assert.match(desktop, new RegExp('^MimeType=' + release.fileType.mimeType + ';$', 'm'));
  assert.match(fs.readFileSync(path.join(share, 'mime', 'packages', release.packageName + '.xml'), 'utf8'), /<glob pattern="\*\.librorum"/);
  assert(log.some((line) => /update-mime-database: not installed/.test(line)));
  const dev = fileType.linuxFiles({ command: fileType.launcher({ execPath: '/usr/bin/electron43', appDir: '/src/desktop', packaged: false }), icon: 'x.png' });
  assert.match(dev.desktop, /^Exec=\/usr\/bin\/electron43 \/src\/desktop %f$/m);
  const config = tmp();
  fs.writeFileSync(path.join(config, 'mimeapps.list'), '[Default Applications]\ntext/plain=editor.desktop\n' + release.fileType.mimeType + '=' + release.packageName + '.desktop\n');
  fileType.register({ platform: 'linux', remove: true, appDir: '/x', packaged: true, env: { XDG_DATA_HOME: share, XDG_CONFIG_HOME: config }, exec });
  assert(!fs.existsSync(path.join(share, 'applications', release.packageName + '.desktop')));
  assert.equal(fs.readFileSync(path.join(config, 'mimeapps.list'), 'utf8'), '[Default Applications]\ntext/plain=editor.desktop\n');
});

test('native modules are found by their binding.gyp, also when nested or scoped', () => {
  const modules = tmp();
  for (const dir of ['plain', '@scope/native', 'plain/node_modules/inner'])
    fs.mkdirSync(path.join(modules, dir), { recursive: true });
  fs.writeFileSync(path.join(modules, '@scope/native/binding.gyp'), '{}');
  fs.writeFileSync(path.join(modules, 'plain/node_modules/inner/binding.gyp'), '{}');
  assert.deepEqual(nativePackages(modules).map((p) => p.name).sort(), ['@scope/native', path.join('plain', 'node_modules', 'inner')]);
});

test('the pinned Electron is the major version the app is developed against, with a checksum per target', () => {
  assert.match(release.electron.version, /^43\.\d+\.\d+$/);
  for (const target of ['linux', 'win32'])
    assert.match(release.electron.sha256[`electron-v${release.electron.version}-${target}-x64.zip`], /^[0-9a-f]{64}$/);
});

test('tar.gz: paths of any depth split at a slash that fits; long directories keep their names; short paths are unchanged', () => {
  const dir = tmp();
  const segment = (letter, length) => letter.repeat(length);
  // A directory over 100 bytes, a file whose folder is over 155 bytes (the last slash does not fit),
  // and files after them, which a reader must still reach.
  const longDir = 'pkg/' + segment('d', 40) + '/' + segment('e', 40) + '/' + segment('f', 30);
  const deep = 'pkg/' + Array(9).fill(segment('n', 20)).join('/') + '/file.js';
  const entries = [
    { name: 'pkg', mode: 0o755, directory: true },
    { name: longDir, mode: 0o755, directory: true },
    { name: longDir + '/x.txt', mode: 0o644, data: Buffer.from('in the long directory') },
    { name: deep, mode: 0o644, data: Buffer.from('deep') },
    { name: 'pkg/zz.txt', mode: 0o644, data: Buffer.from('last') },
  ];
  const file = path.join(dir, 'long.tar.gz');
  archive.writeTarGz(file, entries, { epoch: 1700000000 });
  const back = archive.readTarGz(fs.readFileSync(file));
  assert.deepEqual(back.map((e) => e.name), entries.map((e) => e.name).sort());
  assert(back.find((e) => e.name === longDir).directory);
  assert.equal(back.find((e) => e.name === deep).data.toString(), 'deep');
  assert.equal(back.at(-1).data.toString(), 'last');
  // Every header is valid ustar: a name that is never empty, both fields within their sizes.
  const tar = require('node:zlib').gunzipSync(fs.readFileSync(file));
  const field = (at, length) => tar.toString('utf8', at, at + length).replace(/\0.*$/s, '');
  for (let at = 0; tar.subarray(at, at + 512).some((byte) => byte); at += 512 + Math.ceil(parseInt(field(at + 124, 12), 8) / 512) * 512)
    assert(field(at, 100).length > 0 && field(at, 100).length <= 100 && field(at + 345, 155).length <= 155);
  // The system's tar agrees, where there is one.
  const listed = require('node:child_process').spawnSync('tar', ['tzf', file], { encoding: 'utf8' });
  if (listed.status === 0) assert.deepEqual(listed.stdout.trim().split('\n').map((name) => name.replace(/\/$/, '')).sort(), entries.map((e) => e.name).sort());
  // A path under 100 bytes has no prefix, as before.
  archive.writeTarGz(path.join(dir, 'short.tar.gz'), [{ name: 'pkg/a/b.txt', mode: 0o644, data: Buffer.from('x') }], { epoch: 1 });
  const short = require('node:zlib').gunzipSync(fs.readFileSync(path.join(dir, 'short.tar.gz')));
  assert.equal(short.toString('utf8', 0, 11), 'pkg/a/b.txt');
  assert(short.subarray(345, 500).every((byte) => byte === 0));
  // No slash can split this one: refused by name rather than written wrong.
  assert.throws(() => archive.writeTarGz(path.join(dir, 'bad.tar.gz'), [{ name: 'pkg/' + segment('x', 120), mode: 0o644, data: Buffer.alloc(0) }], { epoch: 1 }), /too long for ustar/);
});

test('a package carries of desktop/test only the checks the packaged app runs, with their fixtures and licences', () => {
  const { packagedTestFiles } = require('./build.cjs');
  const files = packagedTestFiles();
  const app = path.join(__dirname, '..');
  // The two checks main.cjs runs, and everything each kept file requires from desktop/test.
  for (const entry of ['test/electron-check.cjs', 'test/voice-correction-check.cjs']) assert(files.includes(entry), entry);
  for (const file of files.filter((name) => /\.(c|m)?js$/.test(name) && !name.includes('/fixtures/'))) {
    const text = fs.readFileSync(path.join(app, file), 'utf8');
    for (const [, , wanted] of text.matchAll(/require\(\s*(['"])(\.\/[^'"]+)\1\s*\)/g)) assert(files.includes('test/' + wanted.slice(2)), file + ' requires ' + wanted);
  }
  // Development-only material stays out.
  assert(!files.some((name) => /\.(sh|py|md)$/.test(name)), 'no shell or Python tooling');
  assert(files.every((name) => fs.statSync(path.join(app, name)).isFile()));
  // Third-party fixtures travel with their licence texts.
  const fixtures = files.filter((name) => name.includes('/fixtures/'));
  for (const library of ['d3', 'uPlot']) {
    assert(fixtures.some((name) => path.basename(name).startsWith(library + '.') && !name.endsWith('.LICENSE.txt')), library + ' fixture');
    assert(fixtures.includes('test/fixtures/widget-libraries/' + library + '.LICENSE.txt'), library + ' licence');
  }
  // On a made-up app folder: what main.cjs refers to is followed, the rest is left.
  const fake = tmp();
  fs.mkdirSync(path.join(fake, 'test', 'data', 'sub'), { recursive: true });
  fs.writeFileSync(path.join(fake, 'main.cjs'), "require('./test/entry.cjs'); require('./host/other.cjs');");
  fs.writeFileSync(path.join(fake, 'test', 'entry.cjs'), "require('./used.cjs'); const d = path.join(__dirname, 'data'); require('../host/x.cjs'); import('./late.mjs');");
  for (const name of ['used.cjs', 'unused.cjs', 'late.mjs', 'notes.sh', 'data/a.txt', 'data/sub/b.txt']) fs.writeFileSync(path.join(fake, 'test', name), '');
  assert.deepEqual(packagedTestFiles(fake), ['test/data/a.txt', 'test/data/sub/b.txt', 'test/entry.cjs', 'test/late.mjs', 'test/used.cjs']);
});
