const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const http = require('node:http');
const cancel = require('./cancel.cjs');
const { Commands } = require('../access/commands.cjs');

test('a timed-out command is stopped by the backend even though its handler ignores the signal', async (t) => {
  cancel.install();
  const server = http.createServer(() => {});   // never answers
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const commands = new Commands({ timeoutMs: 150 });
  const principal = { id: 'agent', grants: new Set(['slow.fetch', 'slow.process', 'slow.write', 'outer', 'inner', 'quick']) };
  const seen = {};
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // None of these handlers takes or checks a signal.
  commands.add('slow.fetch', {}, [], async () => { try { await fetch('http://127.0.0.1:' + server.address().port); } catch (error) { seen.fetch = error.message; throw error; } });
  commands.add('slow.process', {}, [], () => new Promise((resolve) => {
    const child = childProcess.spawn('sleep', ['30']);
    child.once('exit', (code, signal) => { seen.process = signal ?? (code === 0 ? 'exited by itself' : 'killed'); resolve(); });
  }));
  commands.add('slow.write', {}, [], async () => { await sleep(300); cancel.checkpoint(); seen.wrote = true; });
  commands.add('inner', {}, [], async () => { await sleep(300); cancel.checkpoint(); seen.innerWrote = true; }, 'inner', { timeoutMs: 60_000 });
  commands.add('outer', {}, [], () => commands.call('inner', {}, principal));
  commands.add('quick', {}, [], async () => { await sleep(5); cancel.checkpoint(); return 'done'; });

  await assert.rejects(commands.call('slow.fetch', {}, principal), /did not finish within 0.15 s/);
  await assert.rejects(commands.call('slow.process', {}, principal), /did not finish/);
  await assert.rejects(commands.call('slow.write', {}, principal), /did not finish/);
  await assert.rejects(commands.call('outer', {}, principal), /outer did not finish/);
  await sleep(400);
  assert.match(seen.fetch, /cancelled after 0.15 s/, 'its request was aborted');
  // A signal where there are signals; on Windows a killed process only has an exit code.
  assert.ok(['SIGTERM', 'killed'].includes(seen.process), 'its process was killed: ' + seen.process);
  assert.equal(seen.wrote, undefined, 'its later write was refused');
  assert.equal(seen.innerWrote, undefined, 'a call made inside it was cancelled with it');
  assert.deepEqual([...commands.operations.values()].map((o) => o.state), ['cancelled', 'succeeded', 'cancelled', 'cancelled']);
  // A command that finishes in time is untouched, and nothing leaks outside a command.
  assert.equal(await commands.call('quick', {}, principal), 'done');
  assert.equal(cancel.current(), undefined);
  cancel.checkpoint();
});
