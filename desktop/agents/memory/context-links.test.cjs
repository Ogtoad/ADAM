const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Commands } = require('../../access/commands.cjs');
const { createContextLinks, registerContextLinks } = require('./context-links.cjs');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-context-'));
  // Every database opened here is closed before the folder is removed (an open file cannot be deleted on Windows).
  const opened = [];
  const database = (file) => { const db = new DatabaseSync(file); opened.push(db); return db; };
  t.after(() => { for (const db of opened) try { db.close(); } catch {} fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const root = path.join(dir, 'ws');
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'plan.md'), '# Plan\n'.repeat(100));
  fs.writeFileSync(path.join(root, 'docs', 'a.txt'), 'a');
  fs.writeFileSync(path.join(root, 'docs', 'b.txt'), 'b');
  const outside = path.join(dir, 'elsewhere.csv');
  fs.writeFileSync(outside, 'x,y\n1,2\n');
  const file = path.join(dir, 'workspace.sqlite');
  let clock = Date.parse('2026-11-29T10:00:00Z');
  const open = () => createContextLinks({ db: database(file), root, now: () => new Date(clock += 60_000) });
  return { root, outside, open };
}

test('links are references with kind, size or entries, and outlast a restart', (t) => {
  const { root, outside, open } = setup(t);
  const links = open();
  assert.equal(links.briefing(), '', 'nothing linked, nothing said');
  assert.equal(links.assignment(), '');
  const { added } = links.add(['plan.md', path.join(root, 'docs'), outside]);
  assert.equal(added.length, 3);
  const [plan, docs, csv] = added;
  assert.deepEqual([plan.kind, plan.size, plan.relative], ['file', 700, 'plan.md']);
  assert.deepEqual([docs.kind, docs.entries, docs.relative], ['directory', 2, 'docs']);
  assert.equal(csv.path, outside, 'a path outside the workspace is allowed');
  assert.equal(csv.relative, undefined);
  assert.equal(plan.addedBy, 'user');
  assert.match(plan.added, /^2026-11-29T10:01/);

  // Adding again refreshes, it does not duplicate.
  fs.writeFileSync(path.join(root, 'plan.md'), 'short');
  const again = links.add([path.join(root, 'plan.md')], { by: 'voice' });
  assert.equal(again.added.length, 0);
  assert.equal(again.refreshed[0].id, plan.id);
  assert.equal(again.refreshed[0].size, 5);

  const later = open();   // a new process
  const listed = later.list().links;
  assert.deepEqual(listed.map((link) => link.id), [plan.id, docs.id, csv.id]);
  const briefing = later.briefing();
  assert.match(briefing, /references, not contents/);
  assert.ok(briefing.includes(path.join(root, 'plan.md') + ' (file, 5 bytes, added 2026-11-29 10:01 UTC)'), briefing);
  assert.ok(briefing.includes(path.join(root, 'docs') + ' (directory, 2 entries'));
  assert.match(later.assignment(), /Context linked to the conversation this assignment came from/);
  assert.ok(later.assignment().includes(outside));
  // The content itself is never part of what agents are told.
  assert.ok(!briefing.includes('# Plan'));
});

test('a moved or deleted target is kept and marked missing, never an error', (t) => {
  const { root, open } = setup(t);
  const links = open();
  const { added: [plan, docs] } = links.add(['plan.md', 'docs']);
  fs.rmSync(path.join(root, 'plan.md'));
  fs.rmSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs'), 'now a file');
  const listed = links.list().links;
  assert.equal(listed.length, 2);
  assert.equal(listed[0].missing, true);
  assert.match(listed[0].note, /moved or deleted/);
  assert.equal(listed[1].missing, false);
  assert.equal(listed[1].kind, 'file');
  assert.match(listed[1].note, /was a directory/);
  assert.match(links.briefing(), /MISSING/);
  assert.match(links.assignment(), /MISSING/);
  // It can still be removed, by id or by path.
  assert.equal(links.remove(plan.id).removed.missing, true);
  assert.equal(links.remove('docs').removed.id, docs.id);
  assert.equal(links.list().links.length, 0);
});

test('bad input names the problem and adds nothing', (t) => {
  const { root, open } = setup(t);
  const links = open();
  assert.throws(() => links.add(['plan.md', 'nope.md']), /nothing exists at .*nope\.md\. Nothing was added/);
  assert.equal(links.list().links.length, 0);
  assert.throws(() => links.add([]), /at least one path/);
  assert.throws(() => links.add(['']), /path is empty/);
  assert.throws(() => links.remove('zzz'), /no link "zzz" in the context/);
  assert.ok(root);
});

test('the commands tell a running call about changes it did not make', async (t) => {
  const { root, open } = setup(t);
  const links = open();
  const cmds = new Commands();
  const notes = [];
  const voice = { active: () => true, note: async (text) => { notes.push(text); return true; } };
  registerContextLinks({ add: (...args) => cmds.add(...args), links, voice, root,
    pick: async ({ defaultPath, kind }) => { assert.equal(defaultPath, root); return kind === 'directories' ? [path.join(root, 'docs')] : []; } });
  const user = { id: 'local-owner', grants: new Set(cmds.handlers.keys()) };
  const asVoice = { id: 'voice', kind: 'voice', grants: user.grants };
  assert.deepEqual(await cmds.call('context.pick', { kind: 'files' }, user), { cancelled: true, added: [], refreshed: [] });
  const picked = await cmds.call('context.pick', { kind: 'directories' }, user);
  assert.equal(picked.added[0].kind, 'directory');
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^ADAM_CONTEXT — The user added to the conversation's context/);
  assert.ok(notes[0].includes(path.join(root, 'docs')));
  // The voice's own change is not echoed back to it.
  const own = await cmds.call('context.add', { paths: ['plan.md'] }, asVoice);
  assert.equal(own.added[0].addedBy, 'voice');
  assert.equal(notes.length, 1);
  await cmds.call('context.remove', { link: picked.added[0].id }, user);
  assert.match(notes[1], /removed from the context: .*docs/);
  assert.deepEqual((await cmds.call('context.list', {}, asVoice)).links.map((link) => link.relative), ['plan.md']);
  await assert.rejects(cmds.call('context.add', { paths: 'plan.md' }, asVoice), /Invalid context.add.paths/);
});
