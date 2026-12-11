// Real-app check of a connector (a command connection): proposed, it does nothing; approved, the
// book runs it, what it puts lands in the book's source, and when it ends it is run again under
// the same process.
const assert = require('node:assert/strict');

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

module.exports = { verifyConnector };
