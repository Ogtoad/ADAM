const fs = require('node:fs');
const path = require('node:path');
const { current: defaultPlatform } = require('../runtime/platform.cjs');
// The workspace folder, from the argument, the environment or the state directory's settings file.
// Outside feeds are connections each book keeps (connections.cjs).
function configuration(stateDir, { workspace, platform = defaultPlatform } = {}) {
  const configFile = path.join(stateDir, 'workspace-settings.json');
  const config = fs.existsSync(configFile) ? JSON.parse(fs.readFileSync(configFile, 'utf8')) : {};
  const root = path.resolve(
    workspace ||
      process.env.ADAM_WORKSPACE ||
      config.workspace ||
      path.join(stateDir, 'workspace'),
  );
  if (platform.samePath(root, path.join(stateDir, 'workspace')))
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  let found = false;
  try { found = fs.statSync(root).isDirectory(); } catch {}
  if (!found) throw Error('The project folder ' + root + ' does not exist (it was moved, renamed or removed). Start Adam with --workspace=<folder>, or set ADAM_WORKSPACE.');
  // The folder's canonical spelling (on Windows the case the file system stores), so its library
  // key is the same however the path was typed.
  return { root: platform.realFolder(root) };
}
module.exports = { configuration };
