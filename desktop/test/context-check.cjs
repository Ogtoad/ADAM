// Real-app checks for files and folders linked to the conversation's context.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function verifyContextLinks({ js, call, workspace, wait }) {
  // The project folder the app was started on: --workspace, or ADAM_WORKSPACE as desktop/README.md starts the check.
  const root = path.resolve(process.argv.find((arg) => arg.startsWith('--workspace='))?.slice(12) ?? process.env.ADAM_WORKSPACE ?? '.');
  fs.mkdirSync(path.join(root, 'context-check'), { recursive: true });
  const file = path.join(root, 'context-check', 'brief.md');
  fs.writeFileSync(file, '# Brief\n');
  fs.writeFileSync(path.join(root, 'context-check', 'other.txt'), 'x');
  // A running call is told when the user links something; the voice's own links are not echoed.
  const notes = [];
  workspace.attachVoice({ note: async (text) => { notes.push(text); }, say: async () => {} });
  try {
    const added = await call('context.add', { paths: [file] });
    assert.equal(added.added[0].kind, 'file');
    await wait(() => notes.some((note) => note.startsWith('ADAM_CONTEXT') && note.includes(file)));
    const folder = await workspace.callAsVoice('context.add', { paths: ['context-check'] });
    assert.deepEqual([folder.added[0].kind, folder.added[0].entries, folder.added[0].addedBy], ['directory', 2, 'voice']);
    assert.equal(notes.length, 1);
  } finally { workspace.attachVoice(null); }
  // The next call's helper is told, and so is dispatched work, in its assignment.
  assert.ok(workspace.contextBriefing().includes(file + ' (file, 8 bytes'));
  const dispatch = workspace.agents.dispatch;
  let assignment;
  workspace.agents.dispatch = async (given) => { assignment = given.prompt; throw Error('stopped by the check'); };
  try { await assert.rejects(workspace.coordinate('Summarise the brief.'), /stopped by the check/); }
  finally { workspace.agents.dispatch = dispatch; }
  assert.match(assignment, /^Summarise the brief\.\n\nContext linked to the conversation/);
  assert.ok(assignment.includes(file) && assignment.includes(path.join(root, 'context-check')));
  // A deleted target stays linked and is marked missing.
  fs.rmSync(file);
  const listed = (await workspace.callAsVoice('context.list', {})).links;
  assert.equal(listed.find((link) => link.path === file).missing, true);
  assert.match(workspace.contextBriefing(), /MISSING/);
  // The voice card's menu shows the links and removes one; the page menu offers the picker.
  const menuText = () => js('[...document.querySelectorAll("#context li")].map((node) => node.textContent).join("|")');
  await js(`(() => { const card = document.querySelector('.panel.voice'); const box = card.getBoundingClientRect();
    card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.x + 8, clientY: box.y + 8 })) })()`);
  await wait(() => menuText().then((text) => text.includes('In context') && text.includes('context-check/brief.md') && text.includes('missing · remove')));
  assert.match(await menuText(), /Add file or directory to context.*Files….*Directories…/);
  await js(`[...document.querySelectorAll('#context button')].find((node) => node.textContent.startsWith('context-check/brief.md')).click()`);
  await wait(() => call('context.list', {}).then(({ links }) => !links.some((link) => link.path === file)));
  await js(`(() => { const page = document.querySelector('#canvas'); const box = page.getBoundingClientRect();
    page.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.right - 20, clientY: box.bottom - 20 })) })()`);
  const pageMenu = await wait(() => menuText().then((text) => text.includes('Insert here') && text));
  assert.doesNotMatch(pageMenu, /Dispatch work|Terminal|Record a workflow|Import from another book|Processes|Activity/);
  assert.match(pageMenu, /Add file or directory to context/);
  await js('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))');
  for (const link of (await call('context.list', {})).links) await call('context.remove', { link: link.id });
  console.log('PASS context links: added by user and voice, noted to a running call, briefed, passed to dispatched work, missing kept, menu lists and removes');
}

module.exports = { verifyContextLinks };
