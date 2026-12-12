const test = require('node:test');
const assert = require('node:assert/strict');
const { Commands } = require('./commands.cjs');
const cancel = require('../runtime/cancel.cjs');
const { registerMountedTools } = require('./mounted-tools.cjs');
const { MountRegistry } = require('../extensions/registry.cjs');
const { extension: guide } = require('../extensions/guide/index.cjs');

test('mounted guide tools use ordinary command discovery, grants and validation', async () => {
  const registry = new MountRegistry();
  const cmds = new Commands();
  const stop = registerMountedTools({ registry, cmds });
  const allowed = { id: 'guide-reader', grants: new Set(['guide.list', 'guide.read']) };
  const denied = { id: 'other', grants: new Set() };

  assert.equal(cmds.handlers.has('guide.read'), false);
  const mount = registry.mount('guide', guide);
  const { descriptor } = cmds.handlers.get('guide.read');
  assert.equal(descriptor.name, 'guide.read');
  assert.deepEqual(descriptor.inputSchema.required, ['topic']);
  await assert.rejects(cmds.call('guide.read', { topic: 'index' }, denied), /No permission/);
  await assert.rejects(cmds.call('guide.read', {}, allowed), /Missing topic/);
  const { topics } = await cmds.call('guide.list', {}, allowed);
  assert.ok(topics.some(item => item.topic === 'index'));
  assert.match((await cmds.call('guide.read', { topic: 'index' }, allowed)).markdown, /^# /);

  mount.dispose();
  assert.equal(cmds.handlers.has('guide.list'), false);
  await assert.rejects(cmds.call('guide.read', { topic: 'index' }, allowed), /Unknown operation/);

  const remount = registry.mount('guide', guide);
  assert.equal(cmds.handlers.has('guide.read'), true);
  stop();
  assert.equal(cmds.handlers.has('guide.read'), false);
  remount.dispose();
});

test('a command collision does not overwrite the owner or leave partially mounted tools', () => {
  const registry = new MountRegistry();
  const cmds = new Commands();
  cmds.add('guide.read', {}, [], () => 'original');
  const original = cmds.handlers.get('guide.read');
  const stop = registerMountedTools({ registry, cmds });

  assert.throws(() => registry.mount('guide', guide), /Command already registered: guide.read/);
  assert.equal(cmds.handlers.get('guide.read'), original);
  assert.equal(cmds.handlers.has('guide.list'), false);
  stop();
});

test('mounting a package twice gives each instance its own command name and grant', async () => {
  const registry = new MountRegistry();
  const cmds = new Commands();
  const stop = registerMountedTools({ registry, cmds });
  const original = registry.mount('guide', guide);
  const other = registry.mount('workspace.docs', guide);
  const guideReader = { id: 'guide-reader', grants: new Set(['guide.read']) };
  const docsReader = { id: 'docs-reader', grants: new Set(['workspace.docs.read']) };
  const args = { topic: 'index' };

  assert.equal((await cmds.call('guide.read', args, guideReader)).topic, 'index');
  await assert.rejects(cmds.call('workspace.docs.read', args, guideReader), /No permission/);
  assert.equal((await cmds.call('workspace.docs.read', args, docsReader)).topic, 'index');
  await assert.rejects(cmds.call('guide.read', args, docsReader), /No permission/);

  other.dispose();
  assert.equal(cmds.handlers.has('workspace.docs.read'), false);
  assert.equal(cmds.handlers.has('guide.read'), true);
  original.dispose();
  stop();
});

test('removing a mounted command cancels active calls and fences their writes', async () => {
  const registry = new MountRegistry();
  const cmds = new Commands();
  const stop = registerMountedTools({ registry, cmds });
  const started = Promise.withResolvers();
  const proceed = Promise.withResolvers();
  let written = false;
  const mount = registry.mount('probe', {
    id: 'probe',
    activate(ctx) {
      ctx.provide('write', {
        kind: 'request',
        type: 'adam.command/v1',
        value: {
          fields: {}, required: [], description: 'Probe cancellation',
          async run(_args, _principal, { signal }) {
            started.resolve(signal);
            await proceed.promise;
            cancel.checkpoint();
            written = true;
          },
        },
      });
    },
  });
  const principal = { id: 'probe-writer', grants: new Set(['probe.write']) };
  const call = cmds.call('probe.write', {}, principal);
  const signal = await started.promise;
  assert.equal(signal.aborted, false);
  mount.dispose();
  assert.equal(signal.aborted, true);
  proceed.resolve();
  await assert.rejects(call, /Extension port detached: probe\/write/);
  assert.equal(written, false);
  stop();
});
