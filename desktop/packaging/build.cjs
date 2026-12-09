#!/usr/bin/env node
// Builds an Adam package: an official Electron distribution with the app in resources/app,
// archived with a checksum file. See ../RELEASE.md for why it is done this way.
//
//   node desktop/packaging/build.cjs linux|win32|darwin [--arch=x64|arm64] [--electron-dir=DIR] [--out=DIR]
//
// linux  -> <out>/adam-<version>-linux-x64.tar.gz
// win32  -> <out>/adam-<version>-win32-x64.zip
// darwin -> <out>/adam-<version>-darwin-arm64.zip, holding Adam.app (--arch=x64 for Intel Macs)
// Each with <archive>.files.sha256 (every file of the package and its hash) and an updated
// <out>/SHA256SUMS. The unpacked package stays in <out>/<name>/ to run or inspect.
//
// Electron is the version pinned in release.json, downloaded once from the Electron project's
// GitHub release into the cache (ADAM_ELECTRON_CACHE, default work/electron-cache) and
// checked against the pinned SHA-256. --electron-dir=DIR (or ADAM_ELECTRON_DIR) uses an
// unpacked Electron folder instead, such as the system's /usr/lib/electron43; its version must
// match the pin.
//
// Production dependencies are installed fresh from desktop/package-lock.json for the target. A
// dependency with native code is built against Electron's headers when the target is this
// platform; for another platform the build stops unless the package ships a prebuilt binary for
// that target, since it cannot be compiled here.
//
// Windows: runtime/win/adam-win.exe is compiled here (LLVM: clang, lld, llvm-dlltool; on Linux
// also Windows headers from Wine or mingw-w64, see runtime/win/build.cjs). The executable gets Adam's icon and version information (stampWindows). Signing is
// the owner's: ADAM_SIGN_COMMAND='["signtool","sign",...]' is run with each executable
// appended (RELEASE.md, Code signing); without it the package is unsigned.
// Linux and macOS: runtime/posix/adam-posix, the process guard and terminal helper, is compiled here
// (cc; for macOS on Linux, zig cc). Where it cannot be, the package runs them with Python instead
// and says so; ADAM_REQUIRE_HELPER=1 makes that an error (a release build).
// The call module (native/adam-realtime, Rust) is not compiled here: it is taken prebuilt for the
// target from native/adam-realtime/prebuilt/<target>-<arch>/ (its own build.cjs writes it there;
// in CI the addon job does), or from the file ADAM_CALL_MODULE names. Without one the package
// has none and makes the Codex call with the Codex program only; ADAM_REQUIRE_CALL_MODULE=1
// makes that an error.
// macOS: Electron.app becomes Adam.app (mac.cjs): names, Info.plist, icon. A Mac signs it ad hoc;
// ADAM_MAC_SIGN_COMMAND is the owner's own signing (RELEASE.md, macOS).
// SOURCE_DATE_EPOCH sets the archive timestamp (default: the last commit's time).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const archive = require('./archive.cjs');
const mac = require('./mac.cjs');
const release = require('./release.json');

const APP = path.resolve(__dirname, '..');
const ROOT = path.resolve(APP, '..');
// The processor each target is built for unless --arch says otherwise. A Mac is Apple Silicon.
const ARCHES = { linux: 'x64', win32: 'x64', darwin: 'arm64' };
// What of desktop/ is not shipped: development tools, unit tests, installed modules (installed
// again for the target), caches, the developers' notes, and the source and build output of the
// call module (its built file is put in place by the build, below).
const SKIP_DIRS = new Set(['node_modules', 'dev', '__pycache__', 'dist', 'docs', 'native']);
const SKIP_FILES = [/\.test\.(c|m)?js$/, /\.pyc$/];

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const fileHash = (file) => sha256(fs.readFileSync(file));
function sh(file, args, options = {}) {
  const result = spawnSync(file, args, { stdio: 'inherit', shell: process.platform === 'win32' && /^(npm|npx)$/.test(file), ...options });
  if (result.error) throw Error(file + ': ' + result.error.message);
  if (result.status !== 0) throw Error(file + ' ' + args.join(' ') + ' exited with ' + result.status);
  return result;
}

function options(argv) {
  const target = argv.find((a) => !a.startsWith('--'));
  if (!Object.hasOwn(ARCHES, target ?? '')) throw Error('Usage: build.cjs linux|win32|darwin [--arch=x64|arm64] [--electron-dir=DIR] [--out=DIR]');
  const flag = (name) => argv.find((a) => a.startsWith('--' + name + '='))?.slice(name.length + 3);
  const electronDir = flag('electron-dir') ?? (target === 'linux' ? process.env.ADAM_ELECTRON_DIR : undefined);
  const arch = flag('arch') ?? ARCHES[target];
  // Only what release.json pins an Electron for can be built; the Windows helper is built for x64.
  if (!release.electron.sha256[electronName(target, arch)] || (target === 'win32' && arch !== 'x64')) throw Error(`No ${target} build for ${arch}`);
  return {
    target,
    arch,
    electronDir: electronDir ? path.resolve(electronDir) : null,
    out: path.resolve(flag('out') ?? process.env.ADAM_BUILD_DIR ?? path.join(ROOT, 'work', 'dist')),
    cache: path.resolve(process.env.ADAM_ELECTRON_CACHE ?? path.join(ROOT, 'work', 'electron-cache')),
  };
}

function sourceEpoch() {
  if (process.env.SOURCE_DATE_EPOCH) return Number(process.env.SOURCE_DATE_EPOCH);
  const git = spawnSync('git', ['log', '-1', '--format=%ct'], { cwd: ROOT, encoding: 'utf8' });
  const epoch = Number(git.stdout?.trim());
  if (!epoch) throw Error('Set SOURCE_DATE_EPOCH (no git history to take the timestamp from)');
  return epoch;
}

const electronName = (target, arch) => `electron-v${release.electron.version}-${target}-${arch}.zip`;
async function electronZip(target, arch, cache) {
  const name = electronName(target, arch);
  const expected = release.electron.sha256[name];
  if (!expected) throw Error('release.json pins no checksum for ' + name);
  const file = path.join(cache, name);
  if (fs.existsSync(file) && fileHash(file) === expected) return file;
  fs.mkdirSync(cache, { recursive: true });
  console.log('Downloading ' + release.electron.release + name);
  const response = await fetch(release.electron.release + name);
  if (!response.ok) throw Error('Download failed: ' + response.status + ' ' + response.statusText);
  const data = Buffer.from(await response.arrayBuffer());
  const actual = sha256(data);
  if (actual !== expected) throw Error(`${name}: SHA-256 ${actual} does not match the pinned ${expected}`);
  fs.writeFileSync(file + '.part', data);
  fs.renameSync(file + '.part', file);
  return file;
}

// What of desktop/test a package carries: the checks the packaged app runs for --verify-workspace
// (the release self-check) and whatever they refer to, nothing else of the development tests.
// Found by following, from main.cjs, each require('./x') and path.join(__dirname, 'x', ...) that
// lands in desktop/test; a folder referred to is taken whole (the fixtures, with their licences).
// Answers paths relative to the app folder, with forward slashes, sorted.
function packagedTestFiles(app = APP) {
  const testDir = path.join(app, 'test');
  const inside = (file) => !path.relative(testDir, file).startsWith('..');
  const found = new Set();
  const queue = [];
  const take = (file) => {
    if (!inside(file) || found.has(file) || !fs.existsSync(file)) return;
    if (fs.statSync(file).isDirectory()) { for (const name of fs.readdirSync(file)) take(path.join(file, name)); return; }
    found.add(file);
    if (/\.(c|m)?js$/.test(file)) queue.push(file);
  };
  const follow = (file) => {
    const text = fs.readFileSync(file, 'utf8');
    const from = path.dirname(file);
    for (const match of text.matchAll(/\b(?:require|import)\(\s*(['"])(\.{1,2}\/[^'"]+)\1\s*\)/g)) take(path.resolve(from, match[2]));
    for (const match of text.matchAll(/path\.join\(\s*__dirname((?:\s*,\s*(['"])[^'"]+\2)+)\s*\)/g))
      take(path.resolve(from, ...[...match[1].matchAll(/(['"])([^'"]+)\1/g)].map((part) => part[2])));
  };
  const manifest = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
  follow(path.resolve(app, manifest.main));
  while (queue.length) follow(queue.pop());
  return [...found].map((file) => path.relative(app, file).split(path.sep).join('/')).sort();
}

function copyApp(dest) {
  const tests = new Set(packagedTestFiles().map((file) => path.join(APP, file)));
  const testDir = path.join(APP, 'test');
  const wanted = (src) => (path.relative(testDir, src).startsWith('..') ? !SKIP_FILES.some((re) => re.test(path.basename(src))) : tests.has(src));
  const walk = (from, to) => {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      const src = path.join(from, entry.name);
      if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) walk(src, path.join(to, entry.name)); }
      else if (entry.isFile() && wanted(src)) {
        fs.mkdirSync(to, { recursive: true });
        fs.copyFileSync(src, path.join(to, entry.name));
      }
    }
  };
  fs.mkdirSync(dest, { recursive: true });
  walk(APP, dest);
}

// Native code in the installed tree: packages with a binding.gyp, or with prebuilt .node files.
function nativePackages(modules) {
  const found = [];
  const visit = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith('.')) continue;
      const pkg = path.join(dir, name);
      if (name.startsWith('@')) { visit(pkg); continue; }
      if (fs.existsSync(path.join(pkg, 'binding.gyp'))) found.push({ name: path.relative(modules, pkg).split(path.sep).join('/'), dir: pkg });
      visit(path.join(pkg, 'node_modules'));
    }
  };
  visit(modules);
  return found;
}

function installDependencies(appDir, target, arch) {
  const cross = target !== process.platform || arch !== process.arch;
  // No .bin links: nothing runs the modules' command-line tools, and a zip holds no symbolic links.
  // Install scripts are held back here and run below for the native modules only, against Electron.
  sh('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts', '--no-bin-links', '--os=' + target, '--cpu=' + arch], { cwd: appDir });
  const native = nativePackages(path.join(appDir, 'node_modules'));
  if (cross) {
    const missing = native.filter((p) => !fs.existsSync(path.join(p.dir, 'prebuilds', target + '-' + arch)));
    if (missing.length)
      throw Error(`Native modules cannot be compiled for ${target} on ${process.platform} and ship no prebuilt binary for ${target}-${arch}: ` +
        missing.map((p) => p.name).join(', ') + '. Build this package on ' + target + '.');
  } else if (native.length) {
    // node-gyp builds them against Electron's headers instead of Node's
    // (https://www.electronjs.org/docs/latest/tutorial/using-native-node-modules, "Using npm").
    sh('npm', ['rebuild', '--no-audit', '--no-fund', ...native.map((p) => p.name)], { cwd: appDir, env: { ...process.env,
      npm_config_runtime: 'electron', npm_config_target: release.electron.version, npm_config_disturl: 'https://electronjs.org/headers',
      npm_config_arch: arch, npm_config_target_arch: arch } });
  }
  return native.map((p) => p.name);
}

// The executable's icon and version information, with resedit (pure JavaScript, so the same on
// Linux and Windows, no Wine; a development dependency, see RELEASE.md). Electron's own strings
// (product "Electron", company "GitHub, Inc.") are replaced; CompanyName and LegalCopyright are
// written only when release.json names a company.
async function stampWindows(dir, exe) {
  const R = await import('resedit').catch(() => { throw Error('resedit is missing: run npm ci --prefix desktop first'); });
  const { version } = require(path.join(APP, 'package.json'));
  const pe = R.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
  const res = R.NtExecutableResource.from(pe);
  const group = res.entries.find((e) => e.type === 14); // RT_GROUP_ICON
  if (!group) throw Error(exe + ' has no icon group to replace');
  const ico = R.Data.IconFile.from(fs.readFileSync(path.join(dir, 'resources', 'app', 'packaging', 'icons', 'adam.ico')));
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, ico.icons.map((icon) => icon.data));
  const info = R.Resource.VersionInfo.fromEntries(res.entries)[0];
  const parts = version.split(/[.+-]/).map(Number).filter(Number.isInteger).concat(0, 0, 0, 0).slice(0, 4);
  info.setFileVersion(...parts);
  info.setProductVersion(...parts);
  for (const lang of info.getAllLanguagesForStringValues()) {
    for (const key of ['CompanyName', 'LegalCopyright', 'SquirrelAwareVersion']) info.removeStringValue(lang, key);
    info.setStringValues(lang, { ProductName: release.productName, FileDescription: release.productName, FileVersion: version, ProductVersion: version,
      OriginalFilename: path.basename(exe), InternalName: path.basename(exe, '.exe'),
      ...(release.company ? { CompanyName: release.company, LegalCopyright: 'Copyright ' + release.company } : {}) });
  }
  info.outputToResourceEntries(res.entries);
  res.outputResource(pe);
  fs.writeFileSync(exe, Buffer.from(pe.generate()));
  return 'icon and version information stamped with resedit';
}
function signWindows(files) {
  if (!process.env.ADAM_SIGN_COMMAND) return 'unsigned (ADAM_SIGN_COMMAND not set)';
  const [file, ...args] = JSON.parse(process.env.ADAM_SIGN_COMMAND);
  for (const target of files) sh(file, [...args, target]);
  return 'signed with ' + path.basename(file);
}

// makensis, from NSIS: on PATH, or where its Windows installer puts it.
function findMakensis() {
  const names = process.platform === 'win32' ? ['makensis.exe'] : ['makensis'];
  const dirs = [...String(process.env.PATH ?? '').split(path.delimiter).filter(Boolean),
    ...(process.platform === 'win32' ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean).map((dir) => path.join(dir, 'NSIS')) : [])];
  for (const dir of dirs) for (const file of names) { const found = path.join(dir, file); if (fs.existsSync(found)) return found; }
  return null;
}

// The installer (packaging/installer.nsi): one setup .exe made from the unpacked package. Without
// NSIS on this machine it is skipped, and the build says so; ADAM_REQUIRE_INSTALLER=1 makes that
// an error (a release build).
function buildInstaller({ dir, out, name, version, exe }) {
  const makensis = process.env.ADAM_MAKENSIS || findMakensis();
  if (!makensis) {
    if (process.env.ADAM_REQUIRE_INSTALLER === '1') throw Error('NSIS (makensis) was not found, and ADAM_REQUIRE_INSTALLER=1 asks for the installer');
    console.error('No installer: NSIS (makensis) is not installed here. The zip package is complete without it.');
    return { skipped: 'NSIS (makensis) not found on the build machine' };
  }
  const file = path.join(out, name + '-setup.exe');
  fs.rmSync(file, { force: true });
  const define = (key, value) => (process.platform === 'win32' ? '/D' : '-D') + key + '=' + value;
  sh(makensis, [process.platform === 'win32' ? '/V2' : '-V2', define('VERSION', version.split(/[+-]/)[0]), define('SOURCE', dir), define('OUTFILE', file),
    define('ICON', path.join(__dirname, 'icons', 'adam.ico')), define('PRODUCT', release.productName), define('EXE', path.basename(exe)),
    define('PUBLISHER', release.company ?? ''), path.join(__dirname, 'installer.nsi')]);
  return { file, signature: signWindows([file]) };
}

function updateSums(out, name, hash) {
  const file = path.join(out, 'SHA256SUMS');
  const lines = (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : [])
    .filter((line) => line && !line.endsWith(' ' + name) && fs.existsSync(path.join(out, line.slice(66))));
  lines.push(hash + '  ' + name);
  fs.writeFileSync(file, lines.sort((a, b) => a.slice(66).localeCompare(b.slice(66))).join('\n') + '\n');
}

async function build(argv) {
  const { target, arch, electronDir, out, cache } = options(argv);
  const pkg = require(path.join(APP, 'package.json'));
  const name = `${release.packageName}-${pkg.version}-${target}-${arch}${electronDir ? '-system-electron' : ''}`;
  const epoch = sourceEpoch();
  const dir = path.join(out, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  try {
    // 1. Electron.
    let electron;
    if (electronDir) {
      const version = fs.readFileSync(path.join(electronDir, 'version'), 'utf8').trim().replace(/^v/, '');
      if (version !== release.electron.version) throw Error(`${electronDir} is Electron ${version}; release.json pins ${release.electron.version}`);
      fs.cpSync(electronDir, dir, { recursive: true, verbatimSymlinks: true });
      electron = { version, source: electronDir };
    } else {
      const zip = await electronZip(target, arch, cache);
      archive.extractZip(zip, dir);
      electron = { version: release.electron.version, source: release.electron.release + path.basename(zip), sha256: fileHash(zip) };
    }
    const exe = path.join(dir, release.executable[target]);
    // macOS: the distribution is a bundle, with the app inside it (mac.cjs).
    const bundle = target === 'darwin' ? mac.brand(dir, { version: pkg.version, icons: path.join(__dirname, 'icons') }) : null;
    const resources = bundle ? path.join(bundle, 'Contents', 'Resources') : path.join(dir, 'resources');
    if (!bundle) {
      fs.rmSync(path.join(resources, 'default_app.asar'), { force: true });
      fs.renameSync(path.join(dir, target === 'win32' ? 'electron.exe' : 'electron'), exe);
    }
    // Windows Error Reporting finds its helper by the executable's name (application-distribution docs).
    const wer = path.join(dir, 'electron_wer.dll');
    if (target === 'win32' && fs.existsSync(wer)) fs.renameSync(wer, path.join(dir, path.basename(exe, '.exe') + '_wer.dll'));
    // 2. The app.
    const appDir = path.join(resources, 'app');
    copyApp(appDir);
    // Adam's own licence beside Electron's (LICENSE, LICENSES.chromium.html), which stay as they are.
    fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(dir, 'LICENSE.adam.txt'));
    // The self-check, where a Windows tester finds it (WINDOWS-CHECK.md).
    if (target === 'win32') fs.copyFileSync(path.join(__dirname, 'check-adam.ps1'), path.join(dir, 'check-adam.ps1'));
    const native = installDependencies(appDir, target, arch);
    fs.rmSync(path.join(appDir, 'node_modules', '.package-lock.json'), { force: true });
    // The Windows process guard and terminal helper (runtime/PLATFORMS.md): built from its source for
    // the Windows package, with clang and lld on either system; no other package carries one.
    const helper = path.join(appDir, 'runtime', 'win', 'adam-win.exe');
    fs.rmSync(helper, { force: true });
    if (target === 'win32') require(path.join(APP, 'runtime', 'win', 'build.cjs')).build(helper);
    // The same for Linux and macOS: one native program in the place of guard.py and terminal.py,
    // which stay in the package as the fallback. Never the one built for this machine's own use.
    const posixHelper = path.join(appDir, 'runtime', 'posix', 'adam-posix');
    fs.rmSync(posixHelper, { force: true });
    let processHelper;
    if (target !== 'win32') {
      try {
        require(path.join(APP, 'runtime', 'posix', 'build.cjs')).build(posixHelper, { target, arch });
        processHelper = { file: path.relative(dir, posixHelper).split(path.sep).join('/'), sha256: fileHash(posixHelper) };
      } catch (error) {
        if (error.code !== 'NO_COMPILER' || process.env.ADAM_REQUIRE_HELPER === '1') throw error;
        console.error('No process helper: ' + error.message + '. The package uses Python 3 for the process guard and terminals.');
        processHelper = { skipped: error.message, fallback: 'python3 (runtime/guard.py, runtime/terminal.py)' };
      }
    }
    // The call module, where one was built for this target.
    const callModuleBuild = require(path.join(APP, 'native', 'adam-realtime', 'build.cjs'));
    const prebuiltModule = process.env.ADAM_CALL_MODULE || callModuleBuild.prebuilt(target, arch);
    const moduleFile = path.join(appDir, 'native', 'adam-realtime', callModuleBuild.NAME);
    let callModule;
    if (fs.existsSync(prebuiltModule)) {
      fs.mkdirSync(path.dirname(moduleFile), { recursive: true });
      fs.copyFileSync(prebuiltModule, moduleFile);
      callModule = { file: path.relative(dir, moduleFile).split(path.sep).join('/'), sha256: fileHash(moduleFile) };
    } else {
      if (process.env.ADAM_REQUIRE_CALL_MODULE === '1') throw Error('No call module for ' + target + '-' + arch + ': ' + prebuiltModule + ' is not there');
      console.error('No call module for ' + target + '-' + arch + ': the package makes the Codex call with the Codex program only.');
      callModule = { skipped: 'not built for ' + target + '-' + arch };
    }
    // 3. Windows metadata and signature.
    const windows = target === 'win32' ? { metadata: await stampWindows(dir, exe), signature: signWindows([exe, helper, ...(callModule.file ? [moduleFile] : [])]),
      processHelper: { file: 'resources/app/runtime/win/adam-win.exe', sha256: fileHash(helper) } } : undefined;
    const signing = bundle ? mac.signing({ run: sh }) : null;
    const macos = bundle ? { bundle: path.basename(bundle), bundleId: release.bundleId, signature: signing.signature } : undefined;
    // 4. What was built, inside the package (the self-check and support can read it).
    const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout?.trim() || null;
    // dirty: the app folder had changes not in that commit (a release is built from a clean checkout).
    const dirty = commit ? spawnSync('git', ['status', '--porcelain', '--', APP], { cwd: ROOT, encoding: 'utf8' }).stdout.trim() !== '' : null;
    const info = { product: release.productName, version: pkg.version, target: target + '-' + arch, commit, dirty, sourceDateEpoch: epoch,
      electron, nativeModules: native, callModule, ...(processHelper ? { processHelper } : {}), ...(windows ? { windows } : {}), ...(macos ? { macos } : {}) };
    fs.writeFileSync(path.join(appDir, 'build-info.json'), JSON.stringify(info, null, 2) + '\n');
    // The bundle's signature seals every file in it, this one included: it comes last.
    if (bundle) signing.sign(bundle);
    // 5. Archive, manifest, checksums.
    const entries = archive.readTree(dir, name + '/');
    // macOS: a zip, which Finder unpacks, with Unix modes for the programs and the frameworks' links.
    const file = name + (target === 'linux' ? '.tar.gz' : '.zip');
    const archivePath = path.join(out, file);
    if (target !== 'linux') archive.writeZip(archivePath, entries, { epoch, unix: target === 'darwin' });
    else archive.writeTarGz(archivePath, entries, { epoch });
    const manifest = entries.filter((e) => e.file).map((e) => fileHash(e.file) + '  ' + e.name).join('\n') + '\n';
    fs.writeFileSync(archivePath + '.files.sha256', manifest);
    const hash = fileHash(archivePath);
    updateSums(out, file, hash);
    // 6. The Windows installer, where NSIS is at hand (RELEASE.md, Installer).
    const setup = target === 'win32' ? buildInstaller({ dir, out, name, version: pkg.version, exe }) : null;
    if (setup?.file) updateSums(out, path.basename(setup.file), fileHash(setup.file));
    if (setup) info.windows.installer = setup.file ? { file: path.basename(setup.file), sha256: fileHash(setup.file), signature: setup.signature } : { skipped: setup.skipped };
    console.log(JSON.stringify({ archive: archivePath, sha256: hash, unpacked: dir, executable: exe, files: entries.filter((e) => e.file).length,
      bytes: fs.statSync(archivePath).size, ...info }, null, 2));
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

if (require.main === module)
  build(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { nativePackages, packagedTestFiles, SKIP_DIRS };
