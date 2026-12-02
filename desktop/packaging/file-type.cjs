// Registers (or removes) the .librorum file type for the current user, so a double-click on a book
// file opens it in this Adam: `adam --register-file-type`, `Adam.exe --register-file-type`
// (and --unregister-file-type). Nothing is registered unless the user runs it: the packages are
// plain folders with no installer. Per user only, never system-wide, so it needs no administrator.
//
// Windows: HKCU\Software\Classes\.librorum -> ProgID -> shell\open\command "<exe>" "%1", written with
// reg.exe (part of Windows). Explorer reads these keys on its next lookup; an icon already cached
// for the extension may show until Explorer refreshes it.
// Linux (freedesktop): a shared-mime-info type for *.librorum, a .desktop entry with that MimeType,
// then update-mime-database, update-desktop-database and xdg-mime default, where installed.
//
// The commands are short and run synchronously before the app starts (spawnSync with a timeout),
// outside host/processes.cjs, which guards the long-lived processes of an open book.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const release = require('./release.json');

const DESKTOP_ID = release.packageName + '.desktop';
const run = (file, args) => {
  const result = spawnSync(file, args, { encoding: 'utf8', timeout: 20000, windowsHide: true });
  return { ran: !result.error, status: result.status, error: result.error?.code, stderr: result.stderr?.trim() };
};
const dataHome = (env) => env.XDG_DATA_HOME || path.join(env.HOME || os.homedir(), '.local', 'share');

// Electron's executable and, when it runs an unpackaged app (`electron43 desktop`), the app folder.
function launcher({ execPath = process.execPath, appDir, packaged }) {
  return packaged ? [execPath] : [execPath, appDir];
}

function windowsKeys({ command, icon }) {
  const { extension, progId, description } = release.fileType;
  const root = 'HKCU\\Software\\Classes\\';
  const quoted = command.map((part) => '"' + part + '"').join(' ') + ' "%1"';
  return [
    [root + extension, null, progId],
    [root + extension + '\\OpenWithProgids', progId, ''],
    [root + progId, null, description],
    [root + progId + '\\DefaultIcon', null, '"' + icon + '"'],
    [root + progId + '\\shell\\open\\command', null, quoted],
  ];
}
function linuxFiles({ command, icon }) {
  const { extension, mimeType, description } = release.fileType;
  const exec = command.map((part) => (/[\s"'\\$`]/.test(part) ? '"' + part.replace(/[\\"$`]/g, '\\$&') + '"' : part)).join(' ');
  return {
    mime: `<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="${mimeType}">
    <comment>${description}</comment>
    <glob pattern="*${extension}" weight="80"/>
  </mime-type>
</mime-info>
`,
    desktop: `[Desktop Entry]
Type=Application
Name=${release.productName}
Exec=${exec} %f
Icon=${icon}
Terminal=false
Categories=Office;Utility;
MimeType=${mimeType};
StartupWMClass=${release.productName}
`,
  };
}

// register({ remove, execPath, appDir, packaged, platform, env, exec }) -> lines describing what happened.
function register({ remove = false, execPath = process.execPath, appDir, packaged, platform = process.platform, env = process.env, exec = run, icons }) {
  const command = launcher({ execPath, appDir, packaged });
  const log = [];
  if (platform === 'win32') {
    const keys = windowsKeys({ command, icon: icons?.ico ?? path.join(appDir, 'packaging', 'icons', 'adam.ico') });
    if (remove) {
      for (const key of [keys[0][0], 'HKCU\\Software\\Classes\\' + release.fileType.progId]) {
        const r = exec('reg', ['delete', key, '/f']);
        log.push((r.status === 0 ? 'Removed ' : 'Not present: ') + key);
      }
      return log;
    }
    for (const [key, name, value] of keys) {
      const r = exec('reg', ['add', key, ...(name === null ? ['/ve'] : ['/v', name]), '/t', 'REG_SZ', '/d', value, '/f']);
      if (r.status !== 0) throw Error('reg add ' + key + ' failed: ' + (r.stderr || r.error || r.status));
      log.push('Set ' + key);
    }
    return log;
  }
  // macOS reads the type from the bundle's Info.plist (mac.cjs) when Adam.app is first seen.
  if (platform === 'darwin') return ['macOS takes the file type from Adam.app itself: there is nothing to ' + (remove ? 'remove' : 'register') + '.'];
  if (platform !== 'linux') throw Error('Registering the file type is implemented for Windows and Linux only');
  const share = dataHome(env);
  const mimeFile = path.join(share, 'mime', 'packages', release.packageName + '.xml');
  const desktopFile = path.join(share, 'applications', DESKTOP_ID);
  if (remove) {
    for (const file of [mimeFile, desktopFile]) {
      log.push((fs.existsSync(file) ? 'Removed ' : 'Not present: ') + file);
      fs.rmSync(file, { force: true });
    }
    // The default that xdg-mime set: only the exact line it wrote, from the user's mimeapps.list.
    const defaults = path.join(env.XDG_CONFIG_HOME || path.join(env.HOME || os.homedir(), '.config'), 'mimeapps.list');
    const line = release.fileType.mimeType + '=' + DESKTOP_ID;
    if (fs.existsSync(defaults)) {
      const text = fs.readFileSync(defaults, 'utf8');
      const kept = text.split('\n').filter((l) => l.trim() !== line && l.trim() !== line + ';');
      if (kept.join('\n') !== text) { fs.writeFileSync(defaults, kept.join('\n')); log.push('Removed the default from ' + defaults); }
    }
  } else {
    const files = linuxFiles({ command, icon: icons?.png ?? path.join(appDir, 'packaging', 'icons', 'adam-256.png') });
    fs.mkdirSync(path.dirname(mimeFile), { recursive: true });
    fs.mkdirSync(path.dirname(desktopFile), { recursive: true });
    fs.writeFileSync(mimeFile, files.mime);
    fs.writeFileSync(desktopFile, files.desktop);
    log.push('Wrote ' + mimeFile, 'Wrote ' + desktopFile);
  }
  // The caches; each tool is optional (a desktop without them still reads the files on next login).
  for (const [file, args] of [
    ['update-mime-database', [path.join(share, 'mime')]],
    ['update-desktop-database', [path.join(share, 'applications')]],
    ...(remove ? [] : [['xdg-mime', ['default', DESKTOP_ID, release.fileType.mimeType]]]),
  ]) {
    const r = exec(file, args);
    log.push(r.ran ? file + (r.status === 0 ? ': done' : ': exit ' + r.status + (r.stderr ? ' (' + r.stderr + ')' : '')) : file + ': not installed, skipped');
  }
  return log;
}

// A book file named on the command line: the first argument that is not a switch and ends in the
// extension. `cwd` resolves a relative path (a second instance passes its own working folder).
function bookFileArgument(argv, cwd = process.cwd()) {
  const ext = release.fileType.extension;
  const file = argv.slice(1).find((arg) => !arg.startsWith('-') && arg.toLowerCase().endsWith(ext));
  return file ? path.resolve(cwd, file) : null;
}

module.exports = { register, bookFileArgument, windowsKeys, linuxFiles, launcher };
