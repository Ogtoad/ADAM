// Screenshots of the main surfaces, for comparing a theme before and after a change. Run when
// ADAM_SHOTS names a folder (with the real-app check); ADAM_SHOTS_ONLY=1 stops the check after
// it, ADAM_SHOTS_THEMES (names, comma-separated, theme:palette for a palette) picks the themes,
// ADAM_SHOTS_VOICE=1 adds the voice card as in a call. The window is set to one size, the document to one fixed text, so two runs compare pixel for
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
  // The sample in a chapter of its own, which goes again at the end.
  const showing = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Shots' })).chapterId;
  const page = { chapterId: own };
  await call('canvas.write', { markdown: SAMPLE });
  await call('widget.create', { title: 'Shot widget', panelId: 'panel.widget.shots', place: { x: 0.05, y: -0.3, width: 0.4 }, spec: { elements: [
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
  // A name may carry a palette: spool:olive.
  for (const theme of themes) {
    const [name, palette = ''] = theme.split(':');
    await call('workspace.configure', { theme: name, palette });
    await call('page.show', { number: 1 });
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
    // ADAM_SHOTS_SETTINGS=1: every tab of Settings too, each as a picture and as its text.
    if (process.env.ADAM_SHOTS_SETTINGS === '1' && theme === themes[0]) {
      const tabs = await js('[...document.querySelectorAll(".settings-tabs [data-tab]")].map((tab) => tab.dataset.tab)');
      for (const tab of tabs) {
        await js(`document.querySelector('.settings-tabs [data-tab="${tab}"]').click()`);
        await pause(900);
        await save(theme + '-settings-' + tab);
        fs.writeFileSync(path.join(dir, theme + '-settings-' + tab + '.txt'), await js('[...document.querySelectorAll(".settings-holder")].find((holder) => !holder.hidden && holder.offsetParent)?.innerText ?? ""'));
      }
    }
    await js('document.querySelector("dialog[open]")?.close()');
    // ADAM_SHOTS_VOICE=1: the voice card as in a call, live, with a log and the waveform drawn.
    if (process.env.ADAM_SHOTS_VOICE === '1') {
      await js(`(async () => {
        const root = document.querySelector('.voice-control'); if (!root) return;
        const state = root.querySelector('.voice-state'); state.dataset.live = 'true'; state.querySelector('span').textContent = 'Speaking';
        const log = root.querySelector('.voice-log');
        log.replaceChildren(...[['', 'Call started'], ['', 'Open the working notes'], ['reply', 'Opened. Lists and code are on page one.'], ['', 'Make the list numbered']]
          .map(([kind, text]) => { const li = document.createElement('li'); if (kind) li.className = kind; li.textContent = text; return li; }));
        root.dataset.empty = 'false'; root.dataset.show = 'log';
        window.dispatchEvent(new Event('resize'));
        await new Promise((r) => setTimeout(r, 300));
        const { drawScope } = await import(new URL('../../agents/voice/scope.mjs', location.href).href);
        const samples = Float32Array.from({ length: 1024 }, (_, i) => Math.sin(i / 9) * .35 + Math.sin(i / 3.1) * .15 * Math.sin(i / 40));
        // a copy of the line's canvas, so the eye does not draw over the waveform before the picture
        const live = root.querySelector('.voice-scope canvas'); const still = live.cloneNode(); live.replaceWith(still);
        drawScope(still, samples, 1);
      })()`);
      fs.writeFileSync(path.join(dir, theme + '-voice.png'), (await contents.capturePage()).toPNG());
    }
    await extra({ theme, save, js, page });
  }
  await call('workspace.configure', { theme: before });
  await call('widget.close', { panelId: 'panel.widget.shots' }).catch(() => call('panel.close', { panelId: 'panel.widget.shots' }).catch(() => {}));
  // Its text goes again, so the checks that follow count only their own headings.
  await call('chapter.open', { chapterId: showing });
  await call('chapter.delete', { chapterId: own }).catch((error) => console.log('shots: delete ' + error.message));
  window.maximize();
  await pause(300);
  return page;
}

module.exports = { shots };
