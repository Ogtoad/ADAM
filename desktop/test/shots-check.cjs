// Screenshots of the main surfaces, for comparing a theme before and after a change. Run when
// ADAM_SHOTS names a folder (with the real-app check); ADAM_SHOTS_ONLY=1 stops the check after
// it. The window is set to one size, the document to one fixed text, so two runs compare pixel for
// pixel: <folder>/<theme>-<surface>.png.
const fs = require('node:fs');
const path = require('node:path');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SAMPLE = [
  '# Working notes',
  'A paged rich-text canvas with live panels beside the writing. Blocks flow into columns by estimated height, and a page that fills continues on the next.',
  '## Lists',
  '- Panels take real space in the layout.',
  '- A pinned panel reserves space across page turns.',
  '- The voice card stays centred and the text wraps around it.',
  'Earlier pages stay readable and navigable from the strip in the footer.',
  '## Code',
  '```js\nconst answer = 42;\n```',
  'Long words such as Donaudampfschifffahrtsgesellschaftskapitän hyphenate instead of overflowing the column. ' + 'More text to fill the column. '.repeat(30),
].join('\n\n');

async function shots({ window, call, dir, themes = ['dark', '1930s'], extra = async () => {} }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  fs.mkdirSync(dir, { recursive: true });
  window.unmaximize();
  // The window system may still be restoring it: ask until the page is that size.
  for (let tries = 0; tries < 20; tries++) {
    window.setContentSize(1440, 900);
    await pause(400);
    if (await js('innerWidth === 1440 && innerHeight === 900')) break;
  }
  await pause(400);
  const opening = await call('canvas.read', {});
  const showing = opening.pageId;
  const earlier = new Set(opening.pages.map((item) => item.id));
  const page = await call('page.new', {});
  await call('canvas.write', { markdown: SAMPLE, pageId: page.pageId });
  await call('widget.create', { title: 'Shot widget', panelId: 'panel.widget.shots', column: 3, top: 0.1, spec: { elements: [
    { kind: 'text', text: 'A widget beside the text.', class: 'h-text' },
    { kind: 'table', key: 'rows', columns: ['Name', 'Count'], rows: [['alpha', '1'], ['beta', '22'], ['gamma', '333']] },
    { kind: 'list', label: 'Sections', items: [{ id: 'a', label: 'Overview' }, { id: 'b', label: 'Details', indent: 1 }, { id: 'c', label: 'More', indent: 1 }] },
  ] } }).catch((error) => console.log('shots: widget ' + error.message));
  const save = async (name) => {
    await pause(500);
    const image = await contents.capturePage();
    fs.writeFileSync(path.join(dir, name + '.png'), image.toPNG());
  };
  const before = (await call('workspace.config', {})).theme;
  for (const theme of themes) {
    await call('workspace.configure', { theme });
    await call('page.show', { pageId: page.pageId });
    await pause(900);
    await js('document.activeElement?.blur(), getSelection().removeAllRanges()');
    await save(theme + '-page');
    // The page menu, opened by a real right-click on the first paragraph.
    const point = await js(`(()=>{const node=[...document.querySelectorAll('#canvas .block')].find(n=>n.dataset.kind==='paragraph'); const r=node.getBoundingClientRect(); return {x:Math.round(r.x+20), y:Math.round(r.y+8)}})()`);
    contents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y });
    contents.sendInputEvent({ type: 'mouseDown', x: point.x, y: point.y, button: 'right', clickCount: 1 });
    contents.sendInputEvent({ type: 'mouseUp', x: point.x, y: point.y, button: 'right', clickCount: 1 });
    await save(theme + '-menu');
    contents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    contents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await pause(200);
    await js('document.getElementById("settings").click()');
    await save(theme + '-settings');
    await js('document.querySelector("dialog[open]")?.close()');
    await extra({ theme, save, js, page });
  }
  await call('workspace.configure', { theme: before });
  await call('widget.close', { panelId: 'panel.widget.shots' }).catch(() => call('panel.close', { panelId: 'panel.widget.shots' }).catch(() => {}));
  await call('page.show', { pageId: showing }).catch(() => {});
  // Its text goes again, so the checks that follow count only their own headings.
  const written = (await call('canvas.read', {})).pages.filter((item) => !earlier.has(item.id));
  const ids = written.flatMap((item) => item.blocks.map((block) => block.id));
  if (ids.length) await call('canvas.erase', { blockIds: ids }).catch((error) => console.log('shots: erase ' + error.message));
  window.maximize();
  await pause(300);
  return page;
}

module.exports = { shots };
