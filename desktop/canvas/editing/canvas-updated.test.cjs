// The `canvas.updated` signal as the workspace publishes it: what a save changed, and whose change
// it is. The window's own save is the user's; a tool's save is by whoever called the tool.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function workspaceFor(t, type = 'canvas.updated') {
  const { TerminalSessions } = await import('../../runtime/terminal.mjs');
  const { createWorkspace } = require('../../app/workspace.cjs');
  const bookFile = require('../../books/librorum-file.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-canvas-updated-'));
  const root = path.join(dir, 'project'), runtimeDir = path.join(dir, 'run');
  fs.mkdirSync(root);
  fs.mkdirSync(runtimeDir);
  const db = bookFile.openBook(path.join(dir, 'book.librorum'), { create: true, title: 'Test' });
  const terminal = new TerminalSessions({ shell: require('../../runtime/platform.cjs').shell?.({ checking: true }) ?? '/bin/sh' });
  const workspace = await createWorkspace({ book: { db, entry: () => ({ id: 'book', title: 'Test' }) }, runtimeDir, settings: { root }, browser: null,
    send: () => {}, terminal, codexClient: () => { throw Error('no provider in this test'); } });
  const frames = [];
  const close = workspace.subscribe({ selector: { scope: { workspaceId: 'workspace' }, types: [type] }, start: { mode: 'live' } }, (frame) => { if (frame.kind === 'event') frames.push(frame.event.payload); });
  // In this order: Windows refuses to remove a folder whose book is still open, and a workspace
  // left open keeps the test file from ending.
  t.after(async () => {
    close();
    try { await workspace.close(); } finally {
      try { db.close(); } catch {}
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
  return { workspace, last: () => frames.at(-1), count: () => frames.length };
}

test('canvas.updated names what a save added and changed, and who made it', async (t) => {
  const { workspace, last, count } = await workspaceFor(t);
  // A tool's save, with nobody behind the call but the host, is the host's doing.
  const written = await workspace.call('canvas.write', { markdown: 'First line.\n\nSecond line.' });
  assert.deepEqual(last().by, { kind: 'host' });
  // (A write may add more than it names: the empty line kept after the text.)
  for (const id of written.blockIds) assert(last().added.blocks.includes(id));
  assert.equal(last().revision, written.revision);
  // The same tool called by the voice assistant is the voice's.
  const spoken = await workspace.callAsVoice('canvas.write', { markdown: 'From the voice.' });
  assert.deepEqual(last().by, { kind: 'voice' });
  for (const id of spoken.blockIds) assert(last().added.blocks.includes(id));
  // The window's own save is the user's editing: one block rewritten, nothing new.
  const doc = await workspace.call('canvas.read', {});
  const block = doc.pages.flatMap((page) => page.blocks).find((item) => item.id === written.blockIds[0]);
  block.runs = [{ text: 'Rewritten by hand.', marks: [] }];
  const before = count();
  await workspace.call('canvas.save', { baseRevision: doc.revision, canvas: doc }, { window: true });
  assert.equal(count(), before + 1);
  assert.deepEqual(last().by, { kind: 'user' });
  assert.deepEqual(last().changed, { blocks: [block.id], panels: [] });
  assert.equal(last().added, undefined);
});

test('voice.status publishes the call\'s state as voice.state, and takes nothing but the state', async (t) => {
  const { workspace, last } = await workspaceFor(t, 'voice.state');
  await workspace.call('voice.status', { call: 'live', input: 'speech', output: 'silent', work: 'idle' }, { window: true });
  assert.deepEqual(last(), { call: 'live', input: 'speech', output: 'silent', work: 'idle' });
  await workspace.call('voice.status', { call: 'live', input: 'routed', output: 'silent', work: 'thinking', decision: 'work' }, { window: true });
  assert.deepEqual(last(), { call: 'live', input: 'routed', output: 'silent', work: 'thinking', decision: 'work' });
  // Sound is the window's own, and what was said is nobody's to publish here.
  await assert.rejects(workspace.call('voice.status', { call: 'live', input: 'sound', output: 'silent', work: 'idle' }), /Invalid/);
  await assert.rejects(workspace.call('voice.status', { call: 'live', input: 'speech', output: 'silent', work: 'idle', text: 'hello' }), /Unknown argument/);
});

test('a session\'s command states are worded as session.command events', () => {
  const { commandSignal } = require('../../sources/session-events.js');
  assert.deepEqual(commandSignal({ processId: 'p', state: 'awaiting-approval', panelId: 'panel.shell.p' }), { event: 'waiting', processId: 'p', panelId: 'panel.shell.p' });
  assert.deepEqual(commandSignal({ processId: 'p', state: 'running', previous: 'awaiting-approval' }), { event: 'approved', processId: 'p' });
  assert.deepEqual(commandSignal({ processId: 'p', state: 'running' }), { event: 'started', processId: 'p' });
  assert.deepEqual(commandSignal({ processId: 'p', state: 'declined', previous: 'awaiting-approval' }), { event: 'declined', processId: 'p' });
  assert.deepEqual(commandSignal({ processId: 'p', state: 'exited', exitCode: 0 }), { event: 'ended', processId: 'p', state: 'exited', exitCode: 0 });
});

test('a rehearsal goes through the real journal when Adam is started for it, and hosts are listed', async (t) => {
  process.env.ADAM_REHEARSE = '1';
  t.after(() => { delete process.env.ADAM_REHEARSE; });
  const { workspace, count, last } = await workspaceFor(t, 'session.tool');
  assert.deepEqual(await workspace.call('sessions.hosts', {}), { hosts: [], rehearsal: true });
  const started = await workspace.call('dev.rehearse', { stepMs: 200 });
  assert.equal(started.steps.length, 6);
  for (let i = 0; i < 100 && count() < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(count(), 4, 'started, waiting, approved and finished');
  assert.equal(last().event, 'finished');
  assert.equal(last().host, 'rehearsal');
});

test('ui.effect says which id is wrong and where the right one is found', async (t) => {
  const { workspace } = await workspaceFor(t);
  const { pageId, blockIds } = await workspace.call('canvas.write', { markdown: '## Rå rim' }, { window: true });
  const effect = (target) => workspace.call('ui.effect', { action: 'highlight', target }, { window: true });
  // The page id in place of the canvas id, as a voice call once did after writing a heading.
  await assert.rejects(effect({ canvasId: pageId, element: { kind: 'block', id: blockIds[0] } }),
    /target\.canvasId was given a page id\. It takes the canvasId that canvas\.overview \(workspace_layout for the voice\) returns \("workspace"\)/);
  await assert.rejects(effect({ canvasId: 'somewhere' }), /Unknown target\.canvasId[\s\S]*canvas\.overview/);
  await assert.rejects(effect({ canvasId: 'workspace', element: { kind: 'block', id: pageId } }), /target\.element\.id was given a page id[\s\S]*blockIds/);
  await assert.rejects(effect({ canvasId: 'workspace', element: { kind: 'block', id: 'nope' } }), /No block has the id[\s\S]*blockIds/);
  await assert.rejects(effect({ canvasId: 'workspace', element: { kind: 'panel', id: 'nope' } }), /No panel has the id/);
  // The canvas id and the block id alone are a valid target.
  assert.equal(typeof (await effect({ canvasId: 'workspace', element: { kind: 'block', id: blockIds[0] } })).outcome, 'string');
});
