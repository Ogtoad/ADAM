// Real-app check of a second Git repository as a connection: a folder inside the workspace that
// is a repository of its own becomes a source of its own, beside the workspace's; its changed
// files show in a live panel; disconnected, it is gone and the workspace's goes on.
// (A command connection, run and run again: sources/connectors/connector-run.test.cjs.)
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

async function verifySecondRepository({ call, wait, js }) {
  const root = process.argv.find(arg => arg.startsWith('--workspace='))?.slice(12);
  assert.ok(root && path.isAbsolute(root), 'Pass an isolated workspace with npm run check');
  const contents = await fs.readdir(root);
  assert.ok(!contents.includes('.git'), 'Use a fresh connector check workspace');
  const second = path.join(root, 'subfolder');
  await fs.mkdir(second);
  for (const dir of [root, second]) execFileSync('git', ['init', '--quiet'], { cwd: dir });
  const firstFile = 'first-repository.txt';
  const secondFile = 'second-repository.txt';
  await fs.writeFile(path.join(root, firstFile), 'first workspace change\n', { flag: 'wx' });
  await fs.writeFile(path.join(second, secondFile), 'second workspace change\n', { flag: 'wx' });

  const connection = await call('connections.connect', { kind: 'git', id: 'second', path: 'subfolder' });
  assert.equal(connection.sourceId, 'workspace.second');
  const snapshot = sourceId => call('sources.snapshot', { sourceId });
  const files = async sourceId => (await snapshot(sourceId)).entries
    .filter(entry => entry.kind === 'changedFile').map(entry => entry.path);
  await wait(async () => (await files('workspace.git')).includes(firstFile), 30000)
    .catch(async () => assert.fail('Primary repository file missing: ' + JSON.stringify(await snapshot('workspace.git'))));
  await wait(async () => (await files(connection.sourceId)).includes(secondFile))
    .catch(async () => assert.fail('Second repository file missing: ' + JSON.stringify(await snapshot(connection.sourceId))));
  assert.ok(!(await files('workspace.git')).includes(secondFile));
  assert.deepEqual(await files(connection.sourceId), [secondFile]);

  const { panelId } = await call('panel.open', {
    sourceId: connection.sourceId, title: 'Second repository', fields: ['path'], entryKinds: ['changedFile'],
  });
  const rowSelector = JSON.stringify('.panel[data-panel-id="' + panelId + '"] .source-rows > li');
  const rows = () => js(`Array.from(document.querySelectorAll(${rowSelector}), row => row.textContent)`);
  assert.deepEqual(await wait(async () => {
    const found = await rows();
    return found.length ? found : null;
  }), [secondFile]);

  const disconnected = await call('connections.disconnect', { id: 'second' });
  assert.equal(disconnected.status, 'disconnected');
  const catalog = await call('sources.list', {});
  assert.ok(catalog.some(source => source.id === 'workspace.git'));
  assert.ok(!catalog.some(source => source.id === connection.sourceId));
  const newFirstFile = 'first-repository-after-disconnect.txt';
  await fs.writeFile(path.join(root, newFirstFile), 'first workspace still publishes\n', { flag: 'wx' });
  await wait(async () => (await files('workspace.git')).includes(newFirstFile));
  console.log('PASS independent Git repository source and live panel');
}

module.exports = { verifySecondRepository };
