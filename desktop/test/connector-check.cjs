// Real-app check of a connector (a command connection): proposed, it does nothing; approved, the
// book runs it, what it puts lands in the book's source, and when it ends it is run again under
// the same process.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

async function verifyConnector({ call, wait }) {
  const command = process.platform === 'win32'
    ? String.raw`set "ELECTRON_RUN_AS_NODE=1"&& "%ADAM_NODE%" "%ADAM_CALL%" source.put "{\"source\":\"check-connector\",\"entries\":[{\"id\":\"run-%RANDOM%\",\"at\":\"now\"}]}"`
    : `ELECTRON_RUN_AS_NODE=1 "$ADAM_NODE" "$ADAM_CALL" source.put '{"source":"check-connector","entries":[{"id":"run-'$$'","at":"now"}]}'`;
  const asked = await call('connections.connect', { kind: 'command', id: 'check', command, source: 'check-connector' });
  assert.equal(asked.status, 'unapproved', JSON.stringify(asked));
  const one = async () => (await call('connections.list', {})).find((item) => item.id === 'check');
  assert.equal((await one()).running, false);
  await call('connections.approve', { id: 'check' });
  // It puts one entry and ends; the book starts it again, and the second run puts another.
  const entries = await wait(async () => {
    const listed = (await call('sources.list', {})).some((source) => source.id === 'workspace.check-connector');
    const found = listed ? (await call('sources.snapshot', { sourceId: 'workspace.check-connector' })).entries ?? [] : [];
    return found.length >= 2 ? found : null;
  }, 30000).catch(async () => assert.fail('the connector did not put twice: ' + JSON.stringify({ connection: await one(), shell: await call('shell.read', { processId: 'shell.connection.check' }).catch((error) => error.message) })));
  assert.ok(entries.every((entry) => /^run-\d+$/.test(entry.id)), JSON.stringify(entries));
  const now = await one();
  assert.equal(now.sourceId, 'workspace.check-connector');
  assert.ok(now.lastRun, JSON.stringify(now));
  // (Read once it has ended again: while the book starts it again, it has no error to show.)
  await wait(async () => /meant to keep running/.test((await one()).error ?? ''), 15000).catch(async () => assert.match((await one()).error ?? '', /meant to keep running/));
  const off = await call('connections.disconnect', { id: 'check' });
  assert.equal(off.status, 'disconnected');
  const count = (await call('sources.snapshot', { sourceId: 'workspace.check-connector' })).entries.length;
  await new Promise((resolve) => setTimeout(resolve, 7000));
  assert.equal((await call('sources.snapshot', { sourceId: 'workspace.check-connector' })).entries.length, count, 'a disconnected connector ran again');
  await call('connections.remove', { id: 'check' });
  // One is left running: the book closes with it, and its end then is not an error.
  await call('connections.connect', { kind: 'command', id: 'check-stay', command: require('./shell-text.cjs').tree });
  await call('connections.approve', { id: 'check-stay' });
  await wait(async () => (await call('connections.list', {})).find((item) => item.id === 'check-stay')?.running, 10000);
  console.log('connector check passed');
}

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

module.exports = { verifyConnector, verifySecondRepository };
