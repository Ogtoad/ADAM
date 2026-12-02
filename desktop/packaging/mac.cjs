// What makes Electron's macOS distribution Adam.app: the bundle's names, its Info.plist, its
// icon, and its signature. See ../RELEASE.md, macOS.
//
// Electron.app as it is published has no bundle seal (no _CodeSignature folder): each program in
// it carries only the ad hoc signature the linker gave it, which Apple Silicon needs to run it at
// all. So renaming the bundle and rewriting Info.plist breaks no seal. A seal is made here only
// where one can be: by codesign on a Mac, or by the owner's own command.
const fs = require('node:fs');
const path = require('node:path');
const plist = require('./plist.cjs');
const release = require('./release.json');

const HELPERS = ['', ' (GPU)', ' (Plugin)', ' (Renderer)'];
// Apple's names for the sizes of an .icns file, by pixel width (a size can serve two entries: as
// itself and as the double-density form of half its size).
const ICNS_TYPES = { 16: ['icp4'], 32: ['icp5', 'ic11'], 64: ['ic12'], 128: ['ic07'], 256: ['ic08', 'ic13'], 512: ['ic09', 'ic14'], 1024: ['ic10'] };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// An .icns file from square PNG images: a header, then each image under the names for its size.
function icns(pngs) {
  const parts = [];
  for (const png of pngs) {
    if (!png.subarray(0, 8).equals(PNG)) throw Error('icns: not a PNG image');
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
    if (width !== height || !ICNS_TYPES[width]) throw Error(`icns: no icon size is ${width}x${height}`);
    for (const type of ICNS_TYPES[width]) {
      const header = Buffer.alloc(8);
      header.write(type, 0, 'latin1');
      header.writeUInt32BE(png.length + 8, 4);
      parts.push({ type, data: Buffer.concat([header, png]) });
    }
  }
  parts.sort((a, b) => (a.type < b.type ? -1 : 1));
  const header = Buffer.alloc(8);
  header.write('icns', 0, 'latin1');
  header.writeUInt32BE(8 + parts.reduce((sum, part) => sum + part.data.length, 0), 4);
  return Buffer.concat([header, ...parts.map((part) => part.data)]);
}

const bundleVersion = (version) => version.split(/[+-]/)[0];
// The uniform type identifier of a book file, declared by the app that owns it.
const bookType = () => (release.bundleId + '.book').toLowerCase();

// Adam's Info.plist from Electron's. What Electron needs to start (its principal class, its nib,
// its environment) stays as it is.
function appInfo(electron, { version }) {
  const info = { ...electron };
  delete info.ElectronAsarIntegrity; // of default_app.asar, which the package does not carry
  Object.assign(info, {
    CFBundleDisplayName: release.productName,
    CFBundleName: release.productName,           // also what Electron names its helper apps after
    CFBundleExecutable: release.productName,
    CFBundleIdentifier: release.bundleId,
    CFBundleIconFile: 'adam.icns',
    CFBundleShortVersionString: bundleVersion(version),
    CFBundleVersion: bundleVersion(version),
    LSApplicationCategoryType: 'public.app-category.productivity',
    NSMicrophoneUsageDescription: release.productName + ' uses the microphone for voice calls.',
    // A double-clicked book reaches the running app as an open-file event (main.cjs).
    CFBundleDocumentTypes: [{
      CFBundleTypeName: release.fileType.description,
      CFBundleTypeRole: 'Editor',
      LSHandlerRank: 'Owner',
      CFBundleTypeIconFile: 'adam.icns',
      LSItemContentTypes: [bookType()],
    }],
    UTExportedTypeDeclarations: [{
      UTTypeIdentifier: bookType(),
      UTTypeDescription: release.fileType.description,
      UTTypeConformsTo: ['public.data'],
      UTTypeTagSpecification: {
        'public.filename-extension': [release.fileType.extension.replace(/^\./, '')],
        'public.mime-type': [release.fileType.mimeType],
      },
    }],
  });
  if (release.company) info.NSHumanReadableCopyright = 'Copyright ' + release.company;
  return info;
}
const helperInfo = (electron, suffix) => ({ ...electron, CFBundleName: release.productName + ' Helper' + suffix, CFBundleIdentifier: release.bundleId + '.helper' });

const edit = (file, change) => fs.writeFileSync(file, plist.serialize(change(plist.parse(fs.readFileSync(file, 'utf8')))));

// Electron.app in `dir` becomes Adam.app. Answers the bundle's folder.
function brand(dir, { version, icons }) {
  const name = release.productName;
  const app = path.join(dir, name + '.app');
  fs.renameSync(path.join(dir, 'Electron.app'), app);
  const contents = path.join(app, 'Contents');
  fs.renameSync(path.join(contents, 'MacOS', 'Electron'), path.join(contents, 'MacOS', name));
  edit(path.join(contents, 'Info.plist'), (info) => appInfo(info, { version }));
  // The helper apps (the renderer, GPU and plugin processes) are found by the bundle's name:
  // "<CFBundleName> Helper (GPU).app", with a program of the same name inside. Renamed, Activity
  // Monitor shows Adam's processes as Adam's.
  for (const suffix of HELPERS) {
    const from = path.join(contents, 'Frameworks', 'Electron Helper' + suffix + '.app');
    const to = path.join(contents, 'Frameworks', name + ' Helper' + suffix + '.app');
    fs.renameSync(from, to);
    fs.renameSync(path.join(to, 'Contents', 'MacOS', 'Electron Helper' + suffix), path.join(to, 'Contents', 'MacOS', name + ' Helper' + suffix));
    edit(path.join(to, 'Contents', 'Info.plist'), (info) => helperInfo(info, suffix));
  }
  fs.rmSync(path.join(contents, 'Resources', 'electron.icns'), { force: true });
  fs.rmSync(path.join(contents, 'Resources', 'default_app.asar'), { force: true });
  const sizes = Object.keys(ICNS_TYPES).map((size) => path.join(icons, `adam-${size}.png`)).filter((file) => fs.existsSync(file));
  fs.writeFileSync(path.join(contents, 'Resources', 'adam.icns'), icns(sizes.map((file) => fs.readFileSync(file))));
  return app;
}

// How the bundle will be signed, decided before the package's build-info.json is written (the
// signature seals that file too), and `sign(app)` to do it once the bundle is complete.
//   ADAM_MAC_SIGN_COMMAND='["codesign","--force","--deep","--options","runtime","--sign","Developer ID Application: ..."]'
// is run with the bundle's path appended. Without it, a Mac signs ad hoc; any other system cannot.
function signing({ platform = process.platform, env = process.env, run } = {}) {
  if (env.ADAM_MAC_SIGN_COMMAND) {
    const [file, ...args] = JSON.parse(env.ADAM_MAC_SIGN_COMMAND);
    return { signature: 'signed with ' + path.basename(file), sign: (app) => run(file, [...args, app]) };
  }
  if (platform === 'darwin')
    return { signature: 'ad hoc (codesign --sign -): no Developer ID, not notarized', sign: (app) => run('codesign', ['--force', '--deep', '--sign', '-', app]) };
  return { signature: 'not signed after the bundle was changed (built on ' + platform + ', which has no codesign): each program keeps the ad hoc signature Electron shipped it with',
    sign: () => {} };
}

module.exports = { icns, appInfo, helperInfo, brand, signing, bookType, HELPERS, ICNS_TYPES };
