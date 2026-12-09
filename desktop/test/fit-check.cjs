// Real-app check for the page fitted to the window: the window chooses how many pages stand side
// by side, the line spacing is stretched or tightened so the page fills the window's height, and
// what is on each page is the same at every stretch.
const assert = require('node:assert/strict');

async function wait(check, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 200));
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function verifyFit({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const was = await call('workspace.config', {});
  const size = window.getContentSize();
  const before = (await call('canvas.read', {})).pageId;
  const { pageId } = await call('page.new', {});
  const line = 'The page sets this sentence in its column, and then one more like it. ';
  const parts = ['# Fitted'];
  for (let n = 1; n <= 46; n++) {
    parts.push('Paragraph ' + n + '. ' + line.repeat(2 + n % 3));
    if (n % 9 === 0) parts.push('## Heading ' + n, '- first item\n- second item\n  - nested item');
    if (n === 20) parts.push('```\nconst lines = 44;\nconst stretch = 1.05;\n```');
    if (n === 30) parts.push('| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |');
  }
  await call('canvas.write', { pageId, markdown: parts.join('\n\n') });
  await wait(async () => (await js(`document.getElementById('canvas').dataset.pageId`)) === pageId);
  // How the page is drawn, once two looks at it are the same.
  const look = () => js(`(() => { const c = document.getElementById('canvas'); const r = c.getBoundingClientRect(); const strip = document.getElementById('strip')?.getBoundingClientRect();
    return { columns: Number(c.dataset.columns), stretch: Number(c.style.getPropertyValue('--stretch')), scale: Number(c.style.getPropertyValue('--page-scale')),
      roomTop: c.offsetTop, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: innerWidth, foot: Math.round(strip?.top ?? innerHeight),
      log: Math.round(c.querySelector(':scope > .voice .voice-log')?.getBoundingClientRect().height ?? 0),
      leading: Number.parseFloat(getComputedStyle(c.querySelector('.block[data-kind="paragraph"]')).lineHeight),
      overflow: [...c.querySelectorAll(':scope > .column')].filter(n => n.scrollHeight - n.clientHeight > 3).length } })()`);
  // Where each of the text's pages begins: the place of its first block in the text.
  const order = (await call('canvas.read', {})).pages.find((page) => page.id === pageId).blocks.map((block) => block.id);
  const pagesNow = async () => (await call('page.list', {})).map((page) => order.indexOf(page.blockId ?? page.first)).filter((index) => index >= 0).join();
  const settled = async () => { let last = ''; await wait(async () => { const now = JSON.stringify([await look(), await pagesNow()]); const same = now === last; last = now; if (!same) await pause(350); return same; }, 20000); return JSON.parse(last); };
  // A window of a size, as far as the screen gives it (a small screen, as on a build machine,
  // may not): `got` says whether it did, and what needs that size is left out when it did not.
  let got = true;
  const at = async (width, height) => {
    window.setContentSize(width, height);
    let last = '';
    await wait(async () => { const now = await js('innerWidth + "x" + innerHeight'); const same = now === last; last = now; if (!same) await pause(300); return same; });
    const [w, h] = last.split('x').map(Number);
    if (Math.abs(w - width) > 2 || Math.abs(h - height) > 2) { got = false; console.log('NOTE the screen gives no window of ' + width + 'x' + height + ' (' + last + ')'); }
    return settled();
  };

  // The window chooses the pages across: a wide one shows two pages, an upright one a single page.
  await call('workspace.configure', { autoColumns: true, stretchLines: true, pageWidth: 100 });
  let [wide] = await at(1700, 1000);
  if (got) assert.equal(wide.columns, 4, 'a wide window shows two pages side by side: ' + JSON.stringify(wide));
  let [upright] = await at(1000, 1150);
  if (got) assert.equal(upright.columns, 2, 'an upright window shows one page: ' + JSON.stringify(upright));
  console.log((got ? 'PASS' : 'SKIPPED (no window of the sizes needed):') + ' the window chooses how many pages stand side by side: two in a wide window, one in an upright one');

  // One page across, in windows of three shapes: the line spacing follows the height, the page
  // fills the window both ways while the stretch has room, and no column runs over.
  await call('workspace.configure', { columns: 2 });
  // The voice widget's log comes and goes with what happens in the app, and the room kept for it
  // in the text with it: it is shown without its log while pages are compared.
  const showing = async (show) => {
    const doc = await call('canvas.read', {});
    const { book, chapters, bookId, chapterId, locked, ...canvas } = doc;
    const voice = canvas.panels.find((panel) => panel.kind === 'voice');
    const had = voice.config.show;
    voice.config = { ...voice.config, show };
    if (show === undefined) delete voice.config.show;
    await call('canvas.save', { baseRevision: doc.revision, canvas: { ...canvas, ...(chapterId ? { chapterId } : {}) } });
    return had;
  };
  const shownBefore = await showing('none');
  const shapes = [[900, 1130], [900, 1080], [900, 1180]];
  const seen = [];
  for (const [width, height] of shapes) {
    const [now, pages] = await at(width, height);
    assert.equal(now.columns, 2);
    assert.equal(now.overflow, 0, 'no column runs over: ' + JSON.stringify(now));
    seen.push({ ...now, pages });
    if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'fit-' + height + '.png'), (await contents.capturePage()).toPNG());
  }
  const stretches = seen.map((now) => now.stretch);
  const sized = got;
  if (sized) {
  assert(stretches[1] < stretches[0] && stretches[0] < stretches[2], 'a taller window stretches the lines more: ' + JSON.stringify(stretches));
  assert(seen[1].leading < seen[0].leading && seen[0].leading < seen[2].leading, 'the text\'s line height follows: ' + JSON.stringify(seen.map((now) => now.leading)));
  for (const now of seen) {
    if (now.stretch <= .9 || now.stretch >= 1.14) continue;
    assert(Math.abs(now.right - now.left - now.width) <= 3 && Math.abs(now.bottom - now.foot) <= 3, 'the page fills the window\'s width and height: ' + JSON.stringify(now));
  }
  assert(seen.some((now) => now.stretch > .9 && now.stretch < 1.14), 'one of the windows is within the stretch: ' + JSON.stringify(stretches));
  }
  console.log((sized ? 'PASS' : 'SKIPPED (no window of the sizes needed):') + ' the line spacing is stretched to the window\'s height (' + stretches.join(', ') + ') and the page fills the window');
  for (const now of seen) assert(now.stretch >= .9 && now.stretch <= 1.14, 'the stretch is within its range: ' + JSON.stringify(stretches));
  assert(seen[0].pages.split(',').length >= 2, 'the text takes more than one page');
  assert.equal(seen[1].pages, seen[0].pages, 'the same pages at a tighter line spacing: ' + JSON.stringify(seen));
  assert.equal(seen[2].pages, seen[0].pages, 'the same pages at a wider line spacing: ' + JSON.stringify(seen));
  await showing(shownBefore);
  console.log('PASS every page begins with the same block at every stretch: ' + seen[0].pages.split(',').length + ' pages');

  // The text made larger is laid out before it is drawn: from one frame to the next the page goes
  // from how it was to how it will stay, with no layout in between and no column running over.
  const textSize = (await call('workspace.config', {})).fontSize;
  await js(`window.__frames = []; window.__watch = true; (function frame() { if (!window.__watch) return; const c = document.getElementById('canvas');
    window.__frames.push(JSON.stringify([...c.querySelectorAll(':scope > .column')].map(n => [[...n.children].map(x => x.dataset.blockId ?? x.dataset.panelId ?? '').join(), n.scrollHeight - n.clientHeight > 3]))); requestAnimationFrame(frame); })(); true`);
  await pause(200);
  await call('workspace.configure', { fontSize: textSize + 3 });
  await pause(1200);
  const frames = await js(`(() => { window.__watch = false; return window.__frames.filter((frame, index, all) => frame !== all[index - 1]); })()`);
  assert(frames.length === 2, 'the page is seen as it was and as it stays, and nothing between: ' + frames.length + ' layouts ' + JSON.stringify(frames).slice(0, 600));
  assert(!JSON.parse(frames[1]).some(([, over]) => over), 'no column runs over');
  await call('workspace.configure', { fontSize: textSize });
  await settled();
  console.log('PASS text made larger is laid out before it is drawn: no layout from guessed heights is seen');

  // Turned off, the page is only scaled.
  await call('workspace.configure', { stretchLines: false });
  const [plain] = await settled();
  assert.equal(plain.stretch, 1);
  // What the window's height has left over is above the page as below it.
  const above = plain.top - plain.roomTop;
  const below = plain.foot - plain.bottom;
  assert(Math.abs(above - below) <= 3, 'the page stands in the middle of the window\'s height: ' + JSON.stringify({ above, below, plain }));
  console.log('PASS with the stretch turned off the lines keep their spacing, and the page stands in the middle of the height the window has (' + Math.round(above) + ' above, ' + Math.round(below) + ' below)');

  window.setContentSize(size[0], size[1]);
  await call('workspace.configure', { columns: was.columns, autoColumns: was.autoColumns !== false, stretchLines: was.stretchLines !== false,
    pageWidth: was.pageWidth ?? 100 });
  // The checks after this one count on which pages stand side by side in the view: this one
  // leaves an even number behind, its own with only its title (how many pages its text took
  // depends on the view the voice widget is in) and a blank one.
  const doc = await call('canvas.read', {});
  const { book, chapters, bookId, chapterId, locked, ...canvas } = doc;
  const own = canvas.pages.find((page) => page.id === pageId);
  own.blocks = own.blocks.slice(0, 1);
  await call('canvas.save', { baseRevision: doc.revision, canvas: { ...canvas, ...(chapterId ? { chapterId } : {}) } });
  await call('page.new', {});
  await call('page.show', { pageId: before }).catch(() => {});
  await settled();
}

module.exports = { verifyFit };
