const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { verifyVoiceSession } = require('./voice-session-check.cjs');
const { say } = require('./shell-text.cjs');
const { MOD } = require('./mod.cjs');

const GUIDE_TOPICS = [
  'access', 'apis', 'books', 'browser', 'chapters-and-pages', 'commands', 'dispatch', 'export',
  'extensions', 'index', 'keys-and-gestures', 'mcp-and-sharing', 'memory-and-context', 'models', 'overview',
  'panels', 'reading', 'secrets', 'sources', 'themes', 'triggers-and-schedules', 'troubleshooting',
  'tutorial', 'user-only', 'widget-libraries', 'widget-scripts', 'widgets', 'writing',
];
// The topics that mounts bring, each kept in its package's folder (extensions/guide/topics.cjs).
const MOUNTED_TOPICS = { diagrams: path.join(__dirname, '..', 'extensions', 'dot', 'diagrams.md') };

async function verifyStructureMigration({ window, workspace, call, js, wait }) {
  const { topics } = await call('guide.list', {});
  const guideDirectory = path.join(__dirname, '..', 'guide');
  const filenames = fs.readdirSync(guideDirectory).filter(file => file.endsWith('.md')).sort();
  assert.deepEqual(topics.map(item => item.topic), [...GUIDE_TOPICS, ...Object.keys(MOUNTED_TOPICS)].sort());
  assert.deepEqual(filenames.map(file => file.slice(0, -3)), GUIDE_TOPICS);
  for (const { topic, title } of topics) {
    const read = await call('guide.read', { topic });
    assert.equal(read.title, title);
    assert.equal(read.markdown, fs.readFileSync(MOUNTED_TOPICS[topic] ?? path.join(guideDirectory, topic + '.md'), 'utf8'));
  }
  const voiceGuide = await workspace.callAsVoice('guide.list', {});
  assert.deepEqual(voiceGuide.topics, topics);
  const voice = await call('access.report', { agent: 'voice' });
  assert(voice.tools.some(tool => tool.tool === 'mount_widget' && tool.operation === 'widget.mount' && tool.available));
  const worker = await call('access.report', { agent: 'worker' });
  assert(worker.tools.some(tool => tool.tool === 'guide.read' && tool.available));
  assert(worker.tools.some(tool => tool.tool === 'widget.mount' && tool.available));
  console.log('PASS shipped guide enumeration and every topic read (' + topics.length + ' topics)');

  await verifyVoiceSession({ window, js, call, handsFree: false });
  const contextFile = path.join(guideDirectory, 'reading.md');
  const { added: [link] } = await call('context.add', { paths: [contextFile] });
  const note = await call('memory.remember', { text: 'Keep the migration reading reference.' });
  const memory = await call('memory.recall', {});
  const firstChapter = (await call('canvas.read', {})).chapterId;
  const { blockIds: [blockId] } = await call('canvas.write', { markdown: 'The migration passage is here.' });
  await call('canvas.revise', { edits: [{ blockId, find: 'is here', with: 'survives reopening' }] });
  await wait(() => js('document.querySelector("#canvas").textContent.includes("The migration passage survives reopening.")'));

  const checklist = await call('widget.create', { title: 'Migration checklist', pinned: true, place: { x: 0.1, y: -0.45, width: 0.35 },
    spec: { elements: [{ kind: 'checklist', key: 'checks', items: [{ id: 'checked', label: 'Verified' }] }] } });
  const checkbox = '[data-panel-id="' + checklist.panelId + '"] input[type="checkbox"]';
  await wait(() => js('!!document.querySelector(' + JSON.stringify(checkbox) + ')'));
  await js('document.querySelector(' + JSON.stringify(checkbox) + ').click()');
  await wait(async () => (await call('widget.read', { panelId: checklist.panelId })).values.checks.includes('checked'));

  const command = say('migration approval succeeded');
  const started = await workspace.callAsVoice('shell.run', { command, title: 'Migration approval' });
  assert.equal(started.state, 'awaiting-approval');
  await wait(() => js(`(() => {
    const shell = [...document.querySelectorAll('.shell')].find(node => node.querySelector('.shell-command')?.textContent === ${JSON.stringify(command)});
    const run = [...(shell?.querySelectorAll('.shell-approval button') ?? [])].find(button => button.textContent === 'Run');
    if (shell?.dataset.state !== 'awaiting-approval' || !run || run.disabled || run.hidden) return false;
    run.click();
    return true;
  })()`));
  await wait(async () => (await call('shell.list', {})).some(item => item.processId === started.processId && item.state === 'exited'));
  const finished = await call('shell.read', { processId: started.processId });
  assert.equal(finished.exitCode, 0);
  assert.match(finished.text, /migration approval succeeded/);
  const beforeActivity = await call('canvas.read', {});
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'P', modifiers: [MOD, 'shift'] });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'P', modifiers: [MOD, 'shift'] });
  await wait(() => js('document.querySelector("#dialog[open] h2")?.textContent === "Activity"'));
  const duringActivity = await call('canvas.read', {});
  assert.equal(duringActivity.revision, beforeActivity.revision);
  assert.deepEqual(duringActivity.panels, beforeActivity.panels);
  assert.deepEqual(duringActivity.blocks, beforeActivity.blocks);
  await js('document.querySelector("#dialog").close()');

  // The window has measured the page before the original chapter is closed.
  await wait(async () => (await call('canvas.geometry', {})).measured);
  const next = await call('chapter.create', { title: 'Migration destination' });
  assert.equal((await call('canvas.read', {})).chapterId, next.chapterId);
  const password = 'migration-check-only';
  await call('book.setPassword', { password });
  await call('book.lock', {});
  await assert.rejects(call('widget.read', { panelId: checklist.panelId }), /is locked/);
  await call('book.unlock', { password });
  await call('chapter.open', { chapterId: firstChapter });
  assert.equal((await call('read.block', { blockId })).text, 'The migration passage survives reopening.');
  assert.deepEqual((await call('widget.read', { panelId: checklist.panelId })).values.checks, ['checked']);
  // The book as format 9 has it: the passage in a text node on a stored page, the checklist pinned over every page.
  const reopened = await call('canvas.read', {});
  const holder = reopened.nodes.find((node) => node.id === reopened.blocks.find((block) => block.id === blockId)?.node);
  assert(holder?.type === 'text' && reopened.pages.some((page) => page.id === holder.page), 'the passage is in a text node on a stored page: ' + JSON.stringify(holder));
  const pinned = reopened.panels.find((panel) => panel.id === checklist.panelId)?.placement;
  assert(pinned?.kind === 'workspace' && Number.isFinite(pinned.x) && Number.isFinite(pinned.width), 'the checklist is pinned with a place in page units: ' + JSON.stringify(pinned));
  assert(!reopened.nodes.some((node) => node.id === checklist.panelId), 'a pinned widget is no node of a page');
  await wait(() => js('document.querySelector(' + JSON.stringify(checkbox) + ')?.checked === true'));
  const retained = (await call('context.list', {})).links.find(item => item.id === link.id);
  assert.equal(retained.path, contextFile);
  assert.equal(retained.missing, false);
  assert.equal(retained.size, fs.statSync(contextFile).size);
  const recalled = await call('memory.recall', {});
  assert(recalled.notes.some(item => item.id === note.id && item.text === note.text));
  assert.deepEqual(recalled.conversation, memory.conversation);
  console.log('PASS linked context, authored note and call history after book reopen');
  console.log('PASS passage editing, widget action, shell approval, chapter change, book lock and retained content after reopening');
}

module.exports = { verifyStructureMigration };
