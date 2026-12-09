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
  assert.deepEqual(nativePackages(modules).map((p) => p.name).sort(), ['@scope/native', 'plain/node_modules/inner']);
});

test('the pinned Electron is the major version the app is developed against, with a checksum per target', () => {
  assert.match(release.electron.version, /^43\.\d+\.\d+$/);
  for (const target of ['linux-x64', 'win32-x64', 'darwin-arm64', 'darwin-x64'])
    assert.match(release.electron.sha256[`electron-v${release.electron.version}-${target}.zip`], /^[0-9a-f]{64}$/);
});

test('zip: with Unix modes, symbolic links and empty directories are kept; without them a link is refused', () => {
  const dir = tmp();
  const entries = [...sample(), { name: 'pkg/Versions', mode: 0o755, directory: true }, { name: 'pkg/empty.lproj', mode: 0o755, directory: true },
    { name: 'pkg/Current', link: 'Versions/A', mode: 0o777 }];
  const file = path.join(dir, 'mac.zip');
  archive.writeZip(file, entries, { epoch: 1700000000, unix: true });
  const back = archive.readZip(fs.readFileSync(file));
  assert.equal(back.find((e) => e.name === 'pkg/Current').link, 'Versions/A');
  assert(back.find((e) => e.name === 'pkg/empty.lproj').directory);
  assert.equal(back.find((e) => e.name === 'pkg/bin/run').mode, 0o755);
  archive.extractZip(file, path.join(dir, 'out'));
  // Windows reads a link back with its own separators.
  assert.equal(fs.readlinkSync(path.join(dir, 'out', 'pkg', 'Current')).split(path.sep).join('/'), 'Versions/A');
  assert(fs.statSync(path.join(dir, 'out', 'pkg', 'empty.lproj')).isDirectory());
  // The system's unzip agrees, where there is one (not Windows's, which makes no links).
  const system = process.platform === 'win32' ? { status: null } : require('node:child_process').spawnSync('unzip', ['-q', file, '-d', path.join(dir, 'system')]);
  if (system.status === 0) {
    assert.equal(fs.readlinkSync(path.join(dir, 'system', 'pkg', 'Current')), 'Versions/A');
    assert(fs.statSync(path.join(dir, 'system', 'pkg', 'empty.lproj')).isDirectory());
    assert(fs.statSync(path.join(dir, 'system', 'pkg', 'bin', 'run')).mode & 0o100);
  }
  assert.throws(() => archive.writeZip(path.join(dir, 'win.zip'), entries, { epoch: 1 }), /symbolic link needs Unix modes/);
});

test('plist: Electron-style property lists read and write back, with escapes, and other kinds are refused by name', () => {
  const plist = require('./plist.cjs');
  const value = { CFBundleName: 'A & <B>', Flag: true, Off: false, Count: 3, Ratio: 1.5, List: ['x', { deep: '' }], Empty: {}, None: [] };
  const xml = plist.serialize(value);
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<!DOCTYPE plist /);
  assert.match(xml, /<string>A &amp; &lt;B&gt;<\/string>/);
  assert.deepEqual(plist.parse(xml), value);
  assert.deepEqual(Object.keys(plist.parse(xml)), Object.keys(value), 'keys keep their order');
  assert.deepEqual(plist.parse('<plist version="1.0"><dict><key>a</key><string/><key>b</key><array/><key>c</key><string>&#65;&quot;</string></dict></plist>'), { a: '', b: [], c: 'A"' });
  assert.throws(() => plist.parse('bplist00'), /binary/);
  assert.throws(() => plist.parse('<plist><dict><key>d</key><date>2026-01-01T00:00:00Z</date></dict></plist>'), /<date> is not supported/);
  assert.throws(() => plist.serialize({ a: null }), /cannot be written/);
});

test('macOS: the bundle is renamed throughout, its Info.plist names Adam and the book type, and the icon is an icns of the committed sizes', () => {
  const mac = require('./mac.cjs');
  const plist = require('./plist.cjs');
  const dir = tmp();
  const contents = path.join(dir, 'Electron.app', 'Contents');
  const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  write(path.join(contents, 'MacOS', 'Electron'), 'main');
  write(path.join(contents, 'Resources', 'electron.icns'), 'icon');
  write(path.join(contents, 'Resources', 'default_app.asar'), 'asar');
  write(path.join(contents, 'Info.plist'), plist.serialize({ CFBundleName: 'Electron', CFBundleExecutable: 'Electron', CFBundleIdentifier: 'com.github.Electron',
    CFBundleIconFile: 'electron.icns', CFBundleVersion: '43.8.9', ElectronAsarIntegrity: { 'Resources/default_app.asar': { hash: 'x' } },
    NSPrincipalClass: 'AtomApplication', NSMainNibFile: 'MainMenu', NSCameraUsageDescription: 'camera' }));
  for (const suffix of mac.HELPERS) {
    const helper = path.join(contents, 'Frameworks', 'Electron Helper' + suffix + '.app', 'Contents');
    write(path.join(helper, 'MacOS', 'Electron Helper' + suffix), 'helper');
    write(path.join(helper, 'Info.plist'), plist.serialize({ CFBundleIdentifier: 'com.github.Electron.helper', CFBundleName: 'Electron Helper' + suffix, LSUIElement: true }));
  }
  const app = mac.brand(dir, { version: '1.2.3-beta.1', icons: path.join(__dirname, 'icons') });
  assert.equal(app, path.join(dir, 'Adam.app'));
  assert(!fs.existsSync(path.join(dir, 'Electron.app')));
  assert.equal(fs.readFileSync(path.join(dir, release.executable.darwin), 'utf8'), 'main');
  const info = plist.parse(fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8'));
  assert.equal(info.CFBundleName, 'Adam');
  assert.equal(info.CFBundleExecutable, 'Adam');
  assert.equal(info.CFBundleIdentifier, release.bundleId);
  assert.equal(info.CFBundleShortVersionString, '1.2.3');
  assert.equal(info.CFBundleVersion, '1.2.3');
  assert.match(info.NSMicrophoneUsageDescription, /microphone/);
  assert(!('ElectronAsarIntegrity' in info));
  // What Electron needs to start, and what it declared, stays.
  assert.equal(info.NSPrincipalClass, 'AtomApplication');
  assert.equal(info.NSMainNibFile, 'MainMenu');
  assert.equal(info.NSCameraUsageDescription, 'camera');
  // The book type is declared once and claimed by the same name.
  const type = info.UTExportedTypeDeclarations[0];
  assert.deepEqual(info.CFBundleDocumentTypes[0].LSItemContentTypes, [type.UTTypeIdentifier]);
  assert.deepEqual(type.UTTypeTagSpecification['public.filename-extension'], ['librorum']);
  assert.match(type.UTTypeIdentifier, /^[a-z0-9.-]+$/);
  for (const suffix of mac.HELPERS) {
    const helper = path.join(app, 'Contents', 'Frameworks', 'Adam Helper' + suffix + '.app', 'Contents');
    assert.equal(fs.readFileSync(path.join(helper, 'MacOS', 'Adam Helper' + suffix), 'utf8'), 'helper');
    const helperInfo = plist.parse(fs.readFileSync(path.join(helper, 'Info.plist'), 'utf8'));
    assert.equal(helperInfo.CFBundleName, 'Adam Helper' + suffix);
    assert.equal(helperInfo.CFBundleIdentifier, release.bundleId + '.helper');
    assert.equal(helperInfo.LSUIElement, true);
  }
  assert.deepEqual(fs.readdirSync(path.join(app, 'Contents', 'Resources')), ['adam.icns']);
  // The icns: its length in the header, then one entry per name, each a PNG of the size the name means.
  const icns = fs.readFileSync(path.join(app, 'Contents', 'Resources', 'adam.icns'));
  assert.equal(icns.toString('latin1', 0, 4), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  const found = {};
  for (let at = 8; at < icns.length; at += icns.readUInt32BE(at + 4)) found[icns.toString('latin1', at, at + 4)] = icns.readUInt32BE(at + 8 + 16);
  assert.deepEqual(found, { ic07: 128, ic08: 256, ic09: 512, ic10: 1024, ic11: 32, ic12: 64, ic13: 256, ic14: 512, icp4: 16, icp5: 32 });
  assert.throws(() => mac.icns([Buffer.from('not an image')]), /not a PNG/);
});

test('macOS: the owner\'s command signs when given, a Mac signs ad hoc, and any other system says it did not sign', () => {
  const mac = require('./mac.cjs');
  const calls = [];
  const run = (file, args) => calls.push([file, ...args]);
  const owner = mac.signing({ platform: 'linux', env: { ADAM_MAC_SIGN_COMMAND: '["rcodesign","sign","--code-signature-flags","runtime"]' }, run });
  owner.sign('/out/Adam.app');
  assert.match(owner.signature, /^signed with rcodesign$/);
  const adHoc = mac.signing({ platform: 'darwin', env: {}, run });
  adHoc.sign('/out/Adam.app');
  assert.match(adHoc.signature, /^ad hoc/);
  const none = mac.signing({ platform: 'linux', env: {}, run });
  none.sign('/out/Adam.app');
  assert.match(none.signature, /^not signed/);
  assert.deepEqual(calls, [['rcodesign', 'sign', '--code-signature-flags', 'runtime', '/out/Adam.app'], ['codesign', '--force', '--deep', '--sign', '-', '/out/Adam.app']]);
});

test('macOS takes the book type from the bundle: registering it by command changes nothing and says so', () => {
  const exec = () => { throw Error('nothing is run'); };
  assert.match(fileType.register({ platform: 'darwin', appDir: '/Applications/Adam.app/Contents/Resources/app', packaged: true, exec })[0], /Adam\.app itself/);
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
  if (listed.status === 0) assert.deepEqual(listed.stdout.trim().split(/\r?\n/).map((name) => name.replace(/\/$/, '')).sort(), entries.map((e) => e.name).sort());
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
  // The check main.cjs runs, and everything each kept file requires from desktop/test.
  assert(files.includes('test/electron-check.cjs'));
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
  fs.writeFileSync(path.join(fake, 'package.json'), JSON.stringify({ main: 'main.cjs' }));
  fs.writeFileSync(path.join(fake, 'main.cjs'), "require('./test/entry.cjs'); require('./host/other.cjs');");
  fs.writeFileSync(path.join(fake, 'test', 'entry.cjs'), "require('./used.cjs'); const d = path.join(__dirname, 'data'); require('../host/x.cjs'); import('./late.mjs');");
  for (const name of ['used.cjs', 'unused.cjs', 'late.mjs', 'notes.sh', 'data/a.txt', 'data/sub/b.txt']) fs.writeFileSync(path.join(fake, 'test', name), '');
  assert.deepEqual(packagedTestFiles(fake), ['test/data/a.txt', 'test/data/sub/b.txt', 'test/entry.cjs', 'test/late.mjs', 'test/used.cjs']);
});

// Its paths are Linux paths, which Windows' path functions would rewrite.
test('Linux: Adam registers itself at its first start, again when its folder moved, and not once the user removed it', { skip: process.platform === 'win32' }, () => {
  const share = tmp(), state = tmp();
  const calls = [];
  const exec = (file) => { calls.push(file); return { ran: true, status: 0 }; };
  const declined = path.join(state, 'launcher-removed');
  const at = (dir) => ({ platform: 'linux', execPath: dir + '/adam', appDir: dir + '/resources/app', packaged: true, env: { XDG_DATA_HOME: share, XDG_CONFIG_HOME: state }, exec, declined });
  const desktop = () => fs.readFileSync(path.join(share, 'applications', release.packageName + '.desktop'), 'utf8');
  assert(fileType.ensure(at('/opt/adam')).some((line) => /Wrote .*adam\.desktop/.test(line)));
  assert.match(desktop(), /^Exec=\/opt\/adam\/adam %f$/m);
  assert.match(desktop(), /^Icon=\/opt\/adam\/resources\/app\/packaging\/icons\/adam-256\.png$/m);
  const ran = calls.length;
  assert.equal(fileType.ensure(at('/opt/adam')), null, 'as it should be: nothing is written and no tool is run');
  assert.equal(calls.length, ran);
  assert(fileType.ensure(at('/home/u/adam-2')));
  assert.match(desktop(), /^Exec=\/home\/u\/adam-2\/adam %f$/m);
  // The user took it away: it stays away until they register it themselves.
  fileType.register({ ...at('/home/u/adam-2'), remove: true });
  assert.equal(fileType.ensure(at('/home/u/adam-2')), null);
  assert(!fs.existsSync(path.join(share, 'applications', release.packageName + '.desktop')));
  fileType.register(at('/home/u/adam-2'));
  assert(!fs.existsSync(declined));
  assert.equal(fileType.ensure(at('/home/u/adam-2')), null);
  assert.equal(fileType.ensure({ ...at('/x'), platform: 'win32' }), null, 'only on Linux');
  // The app is the executable's own when its folder is inside the executable's resources: a
  // system Electron given a folder is not, whatever it says of itself.
  assert.equal(fileType.isPackaged({ appDir: '/opt/adam/resources/app', resourcesPath: '/opt/adam/resources' }), true);
  assert.equal(fileType.isPackaged({ appDir: '/src/desktop', resourcesPath: '/usr/lib/electron43/resources' }), false);
});

test('the call module is built with cargo for its own system, kept where the package build takes it, and its sources are not shipped', () => {
  const callModule = require('../native/adam-realtime/build.cjs');
  const { SKIP_DIRS } = require('./build.cjs');
  assert(SKIP_DIRS.has('native') && SKIP_DIRS.has('docs'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-module-'));
  try {
    const ran = [];
    const triple = callModule.TRIPLES['linux-x64'];
    const run = (file, args, options) => {
      ran.push([file, ...args]);
      const out = path.join(options.env.CARGO_TARGET_DIR, triple, 'release');
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(path.join(out, callModule.library('linux')), 'built');
      return { status: 0 };
    };
    const output = path.join(dir, 'out', 'adam-realtime.node');
    const options = { target: 'linux', arch: 'x64', host: 'linux', hostArch: 'x64', env: { CARGO_TARGET_DIR: path.join(dir, 'target') }, run };
    assert.equal(callModule.build(output, options), output);
    assert.equal(fs.readFileSync(output, 'utf8'), 'built');
    assert.deepEqual(ran, [['cargo', 'build', '--release', '--locked', '--target', 'x86_64-unknown-linux-gnu']]);
    assert.throws(() => callModule.build(output, { ...options, target: 'win32' }), (error) => error.code === 'NO_COMPILER' && /build it on win32/.test(error.message));
    assert.throws(() => callModule.build(output, { ...options, arch: 'arm64' }), (error) => error.code === 'NO_COMPILER');
    assert.throws(() => callModule.build(output, { ...options, run: () => ({ error: { code: 'ENOENT' } }) }), (error) => error.code === 'NO_COMPILER' && /cargo could not be run/.test(error.message));
    assert.throws(() => callModule.build(output, { ...options, run: () => ({ status: 101 }) }), /cargo build failed/);
    assert.equal(callModule.library('win32'), 'adam_realtime.dll');
    assert.equal(callModule.library('darwin'), 'libadam_realtime.dylib');
    assert(callModule.prebuilt('darwin', 'arm64').endsWith(path.join('prebuilt', 'darwin-arm64', 'adam-realtime.node')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
