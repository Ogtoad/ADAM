const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DEFAULTS, createWorkspaceConfig, registerWorkspaceConfig } = require('./workspace-config.cjs');
const { Commands } = require('./commands.cjs');

function stateDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

test('a change is validated, stored, announced and survives a restart', (t) => {
  const dir = stateDir(t);
  const events = [];
  const config = createWorkspaceConfig({ stateDir: dir, notify: (event) => events.push(event) });
  assert.deepEqual(config.read(), DEFAULTS);
  assert.deepEqual(config.set({ columns: 2, font: 'sans', fontSize: 18 }), { ...DEFAULTS, columns: 2, font: 'sans', fontSize: 18 });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'workspace.config.changed');
  assert.equal(events[0].payload.config.columns, 2);
  assert.throws(() => config.set({ columns: 9 }), /columns must be/);
  assert.throws(() => config.set({ font: 'comic' }), /font must be one of/);
  assert.throws(() => config.set({ colour: 'red' }), /Unknown workspace setting/);
  assert.equal(events.length, 1, 'a rejected change announces nothing');
  assert.equal(createWorkspaceConfig({ stateDir: dir }).read().columns, 2);
  assert.deepEqual(config.reset(), DEFAULTS);
});

test('a damaged file falls back to defaults key by key', (t) => {
  const dir = stateDir(t);
  fs.writeFileSync(path.join(dir, 'workspace-config.json'), JSON.stringify({ columns: 40, font: 'mono', extra: 1 }));
  assert.deepEqual(createWorkspaceConfig({ stateDir: dir }).read(), { ...DEFAULTS, font: 'mono' });
  fs.writeFileSync(path.join(dir, 'workspace-config.json'), 'not json');
  assert.deepEqual(createWorkspaceConfig({ stateDir: dir }).read(), DEFAULTS);
});

test('the configure command changes only what it is given and can reset', async (t) => {
  const config = createWorkspaceConfig({ stateDir: stateDir(t) });
  const commands = new Commands();
  registerWorkspaceConfig({ add: (...args) => commands.add(...args), config });
  const principal = { id: 'agent', grants: new Set(['workspace.config', 'workspace.configure']) };
  assert.equal((await commands.call('workspace.configure', { columns: 3, justify: true }, principal)).columns, 3);
  assert.equal((await commands.call('workspace.configure', { lineHeight: 1.4 }, principal)).justify, true);
  assert.deepEqual(await commands.call('workspace.configure', { reset: true, columns: 2 }, principal), { ...DEFAULTS, columns: 2 });
  assert.deepEqual(await commands.call('workspace.configure', { reset: true }, principal), DEFAULTS);
  await assert.rejects(commands.call('workspace.configure', { fontSize: 'big' }, principal), /Invalid/);
  assert.deepEqual(await commands.call('workspace.config', {}, principal), DEFAULTS);
});
