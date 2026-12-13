// Real-app checks for the page's tables and nested lists, the segmented scrollbar, a widget taller
// than the page and the drag ghost, driven by the window's own mouse and keyboard
// (sendInputEvent): a table is a block of its own between the text blocks written with it, and a
// cell is written in by a double click; list items are nested and lifted with Tab and Shift+Tab
// and drawn with branches in 1930s; a tall widget stops at the page's foot and scrolls inside, its
// segmented scrollbar following the wheel and jumping on a click; the wheel turns stored pages; a
// panel Ctrl-dragged by its header shows a ghost while the page shows it where it lands. Each step works in a chapter of its own
// (deleted at the end) and closes its widgets, so the check passes again on the same state. With
// ADAM_SHOTS set, each thing is photographed in dark and 1930s there.
const assert = require('node:assert/strict');
const { page, wait, pause } = require('./page.cjs');
const { MOD, MOD_KEY } = require('./mod.cjs');
const fs = require('node:fs');
const path = require('node:path');

async function verifyCanvasFeatures({ window, call, geometryOnly = false, shots = process.env.ADAM_SHOTS }) {
  const contents = window.webContents;
  const { js, send, doc, key, type } = page({ window, call });
  const text = (runs = []) => runs.map((run) => run.text).join('');
  const at = (finder) => js(`(()=>{const node=(${finder})(); if(!node) return null; const r=node.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) }})()`);
  const click = (point, { count = 1, button = 'left' } = {}) => {
    send({ type: 'mouseMove', x: point.x, y: point.y });
    for (let n = 1; n <= count; n++) {
      send({ type: 'mouseDown', x: point.x, y: point.y, button, clickCount: n });
      send({ type: 'mouseUp', x: point.x, y: point.y, button, clickCount: n });
    }
  };
  const theme = async (name) => {
    await call('workspace.configure', { theme: name });
    await wait(() => js(`document.documentElement.classList.contains('theme-${name}')`));
    await pause(500);
  };
  const shot = async (name) => {
    if (!shots) return;
    fs.mkdirSync(shots, { recursive: true });
    await pause(300);
    fs.writeFileSync(path.join(shots, name + '.png'), (await contents.capturePage()).toPNG());
  };
  const settled = async () => {
    let last = '';
    await wait(async () => {
      const now = await js(`JSON.stringify([...document.querySelectorAll('#canvas > *')].map(n => [n.className, n.dataset.nodeId ?? n.dataset.panelId ?? '', n.style.left, n.style.top, n.style.width, Math.round(n.getBoundingClientRect().height)].join()))`);
      const same = now === last;
      last = now;
      if (!same) await pause(350);
      return same;
    });
  };
  // A chapter of its own for a step: what is written there is on its own page 1 (a new chapter
  // has no page until something is written). They are all deleted at the end.
  const made = [];
  const freshChapter = async (title, markdown) => {
    const { chapterId } = await call('chapter.create', { title });
    made.push(chapterId);
    await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === title);
    if (markdown) {
      const written = await call('canvas.write', { markdown });
      await wait(() => js(`!!document.querySelector('#canvas .block[data-block-id="${written.blockIds[0]}"]')`));
    }
    await settled();
    return chapterId;
  };
  // The page the window shows, as the footer numbers it.
  const shownPage = () => js(`document.querySelector('#pages ol button[aria-current="page"]')?.dataset.page ?? null`);
  // The page the host has as the one showing (the window's page report for its revision).
  const hostPage = async () => {
    await wait(async () => (await call('canvas.geometry', {})).measured === true);
    return String((await call('page.list', {})).find((item) => item.current)?.number);
  };
  const cleanUp = async () => {
    await call('chapter.open', { chapterId: showing }).catch(() => {});
    for (const chapterId of made.splice(0)) await call('chapter.delete', { chapterId }).catch(() => {});
  };
  const showing = (await doc()).chapterId;
  const startTheme = (await call('workspace.config', {})).theme;
  for (const id of ['panel.widget.tall', 'panel.widget.ghost']) await call('panel.close', { panelId: id }).catch(() => {});
  window.focus();
  contents.focus();
  await theme('dark');

  // ---------- a table is a block of its own, between the text written with it ----------
  const cell = (n) => 'measured content ' + n + ' that wants room';
  const intro = 'Table check: a short paragraph above the table, then the table, then text below it.';
  const tableMarkdown = '| ' + ['Name', 'Kind', 'Where', 'When', 'Who', 'Notes'].join(' | ') + ' |\n| --- | --- | --- | --- | --- | ---: |\n' +
    [1, 2, 3, 4].map((n) => '| ' + [cell(n), cell(n + 10), cell(n + 20), cell(n + 30), cell(n + 40), String(n * 1000)].join(' | ') + ' |').join('\n');
  const after = Array.from({ length: 3 }, (_, n) => 'Following paragraph ' + n + ' of the table check, long enough to wrap over a few lines.').join('\n\n');
  const tableChapter = await freshChapter('Table check');
  await call('canvas.write', { markdown: intro + '\n\n' + tableMarkdown + '\n\n' + after, x: -0.45, y: -0.45, width: 0.9 });
  const projectedTable = async () => {
    const table = (await doc()).blocks.find((block) => block.kind === 'table' && text(block.rows[0][0]) === 'Name');
    return table && { table };
  };
  const initialTable = await wait(projectedTable);
  const { id: tableId } = initialTable.table;
  // The stored page that holds it: turned to by canvas.goto, numbered as page.list numbers it.
  const tableNode = initialTable.table.node;
  const tablePageId = (await doc()).nodes.find((node) => node.id === tableNode).page;
  const tablePage = (await call('page.list', {})).find((page) => page.id === tablePageId).number;
  await call('canvas.goto', { blockId: tableId });
  await wait(async () => (await shownPage()) === String(tablePage));
  await settled();
  console.log('TABLE_LOCATION ' + JSON.stringify({ tableChapter, tablePage, tableId, viewport: await js('[innerWidth, innerHeight]') }));
  const layout = await wait(() => js(`(()=>{
    const canvas = document.getElementById('canvas');
    const holder = canvas.querySelector('.node[data-node-id="${tableNode}"]');
    const table = holder?.querySelector('.block[data-kind="table"]');
    if (!table) return null;
    const c = canvas.getBoundingClientRect(), box = holder.getBoundingClientRect();
    const others = [...canvas.querySelectorAll(':scope > .node')].filter(n => n !== holder).map(n => ({ text: n.textContent.slice(0, 30), r: n.getBoundingClientRect() }));
    return { width: box.width / c.width, type: holder.dataset.type, tables: canvas.querySelectorAll('table').length,
      order: [...holder.querySelectorAll(':scope > .block')].map(b => b.dataset.kind === 'table' ? 'TABLE' : b.textContent.slice(0, 20)),
      above: others.filter(o => o.r.bottom <= box.top + 1).map(o => o.text),
      below: others.filter(o => o.r.top >= box.bottom - 1).map(o => o.text),
      overlapping: others.filter(o => o.r.bottom > box.top + 1 && o.r.top < box.bottom - 1 && o.r.right > box.left + 1 && o.r.left < box.right - 1).map(o => o.text) };
  })()`));
  // (A table is text: it stands in the text block, between the paragraph before it and what follows.)
  assert.equal(layout.type, 'text', 'the table is in the text block: ' + JSON.stringify(layout));
  assert(layout.width > 0.85, 'as wide as it was written: ' + JSON.stringify(layout));
  assert.equal(layout.tables, 1, 'one continuous table');
  assert.deepEqual(layout.overlapping, [], 'nothing lies over the table');
  const tableAt = layout.order.indexOf('TABLE');
  assert(tableAt > 0 && layout.order.slice(0, tableAt).some((line) => line.startsWith('Table check')), 'the paragraph before it is above it: ' + JSON.stringify(layout.order));
  assert(layout.order.slice(tableAt + 1).some((line) => line.startsWith('Following paragr')), 'the text after it is below it: ' + JSON.stringify(layout.order));
  if (geometryOnly) {
    console.log('TABLE_BOUNDS ' + JSON.stringify(layout));
    const { tallChapter } = await verifyTallBounds();
    await cleanUp();
    return { tableChapter, tallChapter };
  }
  // A cell is written in place: a double click, a word, Enter.
  const target = await at(`() => document.querySelector('.block[data-kind="table"] .cell[data-row="1"][data-column="0"]')`);
  click(target, { count: 2 });
  await wait(() => js(`document.activeElement?.matches('.block[data-kind="table"] .cell[contenteditable="true"]')`));
  key('End');
  type(' edited');
  key('Enter');
  await wait(async () => { const current = await projectedTable(); return current?.table.id === tableId && text(current.table.rows[1][0]).endsWith('edited') && current; });
  const read = await call('page.read', {});
  const readTable = read.nodes.flatMap((node) => node.blocks ?? []).find((block) => block.kind === 'table');
  assert.match(readTable.markdown, /^\| Name \| Kind \| Where \| When \| Who \| Notes \|\n\| --- \| --- \| --- \| --- \| --- \| ---: \|/);
  await shot('table-dark');
  await theme('1930s');
  await settled();
  await wait(() => js(`document.querySelectorAll('#canvas table').length === 1`));
  await shot('table-1930s');
  await theme('dark');
  console.log('PASS a table is a block of the page of its own, as one table, the text written with it above and below; a cell is written in by a double click');

  // ---------- nested list items, by Tab and Shift+Tab ----------
  const listChapter = await freshChapter('List check', 'List check\n\n- first item\n- second item, which runs on long enough to wrap onto a second line in its block\n- third item\n- fourth item');
  const levels = async () => (await doc()).blocks.filter((block) => block.kind === 'listItem').map((block) => block.level ?? 0);
  const item = (start) => `() => [...document.querySelectorAll('#canvas .block[data-kind="listItem"]')].find(node => node.textContent.startsWith(${JSON.stringify(start)}))`;
  const caretIn = async (start) => {
    const point = await at(item(start));
    click({ x: point.left + 40, y: point.top + 8 }, { count: 2 });
    await wait(() => js(`(() => { const s = getSelection(); return s.rangeCount && s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('.block')?.textContent.startsWith(${JSON.stringify(start)}) })()`));
  };
  await caretIn('first item');
  key('Tab');
  await pause(300);
  assert.deepEqual(await levels(), [0, 0, 0, 0], 'the first item has nothing to nest under');
  await caretIn('second item');
  key('Tab');
  await wait(async () => JSON.stringify(await levels()) === '[0,1,0,0]');
  await caretIn('third item');
  key('Tab');
  await wait(async () => JSON.stringify(await levels()) === '[0,1,1,0]');
  key('Tab');
  await wait(async () => JSON.stringify(await levels()) === '[0,1,2,0]').catch(async (error) => { throw Error(error.message + ' — ' + JSON.stringify(await levels()) + ' ' + await js(`JSON.stringify({ editing: document.getElementById('canvas').dataset.editing, caret: getSelection().anchorNode?.parentElement?.closest('.block')?.textContent ?? String(getSelection().anchorNode?.nodeName), connected: !!getSelection().anchorNode?.isConnected, active: document.activeElement?.id || document.activeElement?.tagName })`)); });
  key('Tab');
  await pause(300);
  assert.deepEqual(await levels(), [0, 1, 2, 0], 'never two below the item before');
  key('Tab', ['shift']);
  await wait(async () => JSON.stringify(await levels()) === '[0,1,1,0]');
  await caretIn('fourth item');
  key('Tab');
  await wait(async () => JSON.stringify(await levels()) === '[0,1,1,1]');
  // Each Tab is one undo step.
  key('Z', [MOD]);
  await wait(async () => JSON.stringify(await levels()) === '[0,1,1,0]');
  key('Z', [MOD]);
  await wait(async () => JSON.stringify(await levels()) === '[0,1,2,0]');
  key('Z', [MOD, 'shift']);
  key('Z', [MOD, 'shift']);
  await wait(async () => JSON.stringify(await levels()) === '[0,1,1,1]');
  key('Escape');
  await wait(() => js(`document.getElementById('canvas').dataset.editing === 'false'`));
  const drawn = () => js(`(() => {
    const nodes = [...document.querySelectorAll('#canvas .block[data-kind="listItem"]')];
    const style = (node, pseudo) => getComputedStyle(node, pseudo);
    return nodes.map(node => ({ level: node.dataset.level ?? '0', indent: parseFloat(style(node).paddingInlineStart),
      stem: style(node).getPropertyValue('--stem').trim(), rail: style(node).getPropertyValue('--rail-1').trim(),
      elbow: style(node, '::before').borderLeftWidth, marker: style(node, '::after').width }));
  })()`);
  const dark = await drawn();
  assert.deepEqual(dark.map((entry) => entry.level), ['0', '1', '1', '1']);
  assert(dark[1].indent > dark[0].indent, 'a sub-item is indented');
  assert.equal(dark[1].elbow, '0px', 'dark draws no branches');
  await shot('list-dark');
  await theme('1930s');
  const old = await drawn();
  assert.equal(old[0].stem, '1', 'the first item has sub-items: a stem from its circle');
  assert.deepEqual(old.slice(1).map((entry) => entry.rail), ['1', '1', '0'], 'the rail runs on to the last sibling');
  assert(parseFloat(old[1].elbow) > 0, '1930s draws the branch to each sub-item');
  assert.notEqual(old[0].marker, 'auto', 'and a circle for the top-level item');
  await shot('list-1930s');
  await theme('dark');
  console.log('PASS list items nest with Tab and lift with Shift+Tab (never two below their parent); 1930s draws circles and square branches');

  // ---------- a widget taller than the page stops at its foot and scrolls inside ----------
  const { tallChapter, panel, sizes } = await verifyTallBounds();
  const bar = `${panel}.querySelector(':scope > .h-scrollbar')`;
  assert.equal(await js(`getComputedStyle(${bar}).display`), 'none', 'dark keeps the native scrollbar');
  assert.equal(await js(`${panel}.querySelector('.panel-body').dataset.scrollbar`), 'native');
  await shot('tall-dark');
  await theme('1930s');
  await wait(() => js(`${panel}.querySelector('.panel-body').dataset.scrollbar === 'segmented' && ${bar}.dataset.scrollable === 'true'`));
  const lit = () => js(`(() => { const s = [...${bar}.children]; const on = s.map((n, i) => n.classList.contains('is-active') ? i : -1).filter(i => i >= 0); return { count: s.length, from: on[0], to: on.at(-1), top: ${panel}.querySelector('.panel-body').scrollTop }; })()`);
  const atTop = await wait(async () => { const value = await lit(); return value.count > 4 && value.from === 0 && value; });
  assert.equal(await js(`${bar}.getAttribute('role')`), 'scrollbar');
  assert(atTop.to < atTop.count - 1, 'at the top the first segments are lit, not the last: ' + JSON.stringify(atTop));
  // The wheel over the body scrolls it; the lit segments follow.
  const body = await at(`() => ${panel}.querySelector('.panel-body')`);
  for (let n = 0; n < 4; n++) { send({ type: 'mouseWheel', x: body.x, y: body.y, deltaX: 0, deltaY: -120 }); await pause(60); }
  const scrolled = await wait(async () => { const value = await lit(); return value.top > 0 && value.from > 0 && value; });
  assert(scrolled.from > atTop.from, 'the highlight moved down with the scroll');
  // The wheel's scroll is animated: it has come to rest before the next step moves the view.
  await wait(async () => { const before = (await lit()).top; await pause(200); return (await lit()).top === before; });
  // A click near the foot of the track jumps there.
  const track = await at(`() => ${bar}`);
  click({ x: track.x, y: track.bottom - 4 });
  const jumped = await wait(async () => { const value = await lit(); return value.to === value.count - 1 && value; }).catch(async (error) => {
    throw Error(error.message + ' — lit=' + JSON.stringify(await lit()) + ' clicked=' + JSON.stringify(track));
  });
  assert(jumped.top > scrolled.top, 'the click took the view to the end');
  // The keyboard: the track has focus after the click; Home goes back to the top.
  assert(await js(`document.activeElement === ${bar}`));
  key('Home');
  await wait(async () => (await lit()).top === 0);
  await shot('tall-1930s');
  await theme('dark');
  console.log('PASS a widget taller than the page stops at its foot and scrolls inside (' + Math.round(sizes.content) + 'px in ' + Math.round(sizes.body) + 'px); in 1930s its segmented scrollbar follows the wheel, jumps on a click and takes Home');

  // ---------- the wheel turns pages where nothing scrolls ----------
  // The tall widget's chapter is given a second stored page, written there.
  await call('canvas.write', { markdown: 'On the second page of the tall widget\'s chapter.', page: 2 });
  await wait(async () => (await call('page.list', {})).filter((page) => !page.new).length === 2);
  await call('page.show', { number: 1 });
  await wait(async () => (await shownPage()) === '1');
  await settled();
  const tallPage = '1', nextPage = '2';
  await wait(() => js(`!!${panel}`), 6000).catch(async () => {
    const d = await call('canvas.read', {});
    throw Error('the tall widget is on page 1: ' + JSON.stringify({ showing: d.pageId, pages: d.pages.map((page) => page.id), widgets: d.nodes.filter((node) => node.type === 'widget').map(({ id, page, y, height }) => ({ id, page, y, height })) }));
  });
  const wheelAt = (point, deltaY) => send({ type: 'mouseWheel', x: point.x, y: point.y, deltaX: 0, deltaY });
  // sendInputEvent's deltaY is the scroll offset: negative is the wheel turned down.
  // A part of the page no block stands on: the left half (the tall widget is on the right).
  const bare = await js(`(() => { const c = document.getElementById('canvas').getBoundingClientRect(); for (const fy of [.6, .8, .4, .9]) for (const fx of [.2, .1, .3]) { const x = Math.round(c.left + c.width * fx), y = Math.round(c.top + c.height * fy); const at = document.elementFromPoint(x, y); if (at && (at.id === 'canvas' || !at.closest('#canvas .node, #canvas .panel'))) return { x, y }; } return null; })()`);
  assert(bare, 'some of page 1 is bare');
  // Over bare page, down goes to the next page and up back.
  wheelAt(bare, -120);
  await wait(async () => (await shownPage()) === nextPage).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify({ shown: await shownPage(), pages: (await call('page.list', {})).map((page) => page.number) })); });
  await pause(450);
  wheelAt(bare, 120);
  await wait(async () => (await shownPage()) === tallPage);
  await wait(() => js(`!!${panel}?.querySelector('.panel-body')`));
  await settled();
  // Over the tall widget the wheel scrolls it, and the page stays.
  // A point of the widget's body that nothing floats over (in a small window the voice card can).
  const tallBody = await js(`(() => { const body = ${panel}.querySelector('.panel-body'); const r = body.getBoundingClientRect();
    for (const fy of [.5, .25, .75, .1, .9]) for (const fx of [.5, .25, .75, .1, .9]) {
      const x = Math.round(r.left + r.width * fx), y = Math.round(r.top + r.height * fy);
      if (body.contains(document.elementFromPoint(x, y))) return { x, y };
    }
    return null; })()`);
  assert(tallBody, 'some part of the tall widget is not covered');
  const scrollOf = () => js(`${panel}?.querySelector('.panel-body')?.scrollTop ?? 0`);
  const scrollBefore = await scrollOf();
  for (let n = 0; n < 3; n++) { wheelAt(tallBody, -120); await pause(60); }
  await wait(async () => (await scrollOf()) > scrollBefore);
  await pause(500);
  assert.equal(await shownPage(), tallPage, 'the wheel over a scrolling panel turns no page');
  await js(`(() => { const card = document.querySelector('#canvas > .voice'); if (card) card.style.pointerEvents = ''; return true; })()`);
  console.log('PASS the wheel over a part of the page that does not scroll turns the page; over a scrolling panel it scrolls the panel');

  // ---------- the page the window shows is the page the host has as current ----------
  // An agent writes on another page and points at what it wrote: the window goes there, and so
  // does the host's current page, so a tool asked "where is the user" answers with what they see.
  assert.equal(await hostPage(), tallPage, 'the host and the window start on the same page');
  const written = await call('canvas.write', { markdown: 'Written by an agent on the other page', page: 2 });
  assert.equal(await shownPage(), tallPage, 'writing on another page by number does not turn the page');
  await call('ui.effect', { action: 'highlight', target: { canvasId: 'workspace', element: { kind: 'block', id: written.blockIds[0] } } });
  // (ui.effect turns to the page of what it points at, as canvas.goto does.)
  await wait(async () => (await shownPage()) === nextPage, 6000).catch((error) => { throw Error(error.message.slice(0, 60) + ': ui.effect highlight on a block of page ' + nextPage + ' left the window on page ' + tallPage); });
  await wait(async () => (await hostPage()) === nextPage);
  // Back by the footer, as the user turns pages: the host follows that too.
  await pause(1500);
  await js(`document.querySelector('#pages ol button[data-page="${tallPage}"]').click()`);
  await wait(async () => (await shownPage()) === tallPage && (await hostPage()) === tallPage);
  console.log('PASS the page an agent brings the window to becomes the current page for the host, as a page the user turns to does');

  // ---------- a scripted widget shows whole, in a panel as tall as its content ----------
  await freshChapter('Frame fit check', 'Frame fit check');
  const fit = await call('widget.create', { title: 'Frame fit', panelId: 'panel.widget.fit', place: { x: -0.45, y: -0.2, width: 0.4 }, spec: { elements: [{ kind: 'html', height: 100,
    html: '<div id="tall" style="height:320px">content taller than the height asked for</div>', script: 'adam.resize();' }] } });
  const fitPanel = `document.querySelector('.panel[data-panel-id="${fit.panelId}"]')`;
  const fitFrame = await wait(() => contents.mainFrame.framesInSubtree.find((item) => item.url.startsWith('adam-widget://frame/' + fit.panelId + '/')));
  // In the page's own pixels (offsetHeight), which is what the content's 320 is in.
  const frameBox = () => js(`${fitPanel}.querySelector('iframe.widget-html').offsetHeight`);
  const inner = () => fitFrame.executeJavaScript('({ content: document.documentElement.scrollHeight, shown: document.documentElement.clientHeight })', true);
  const bodyScrolls = () => js(`(() => { const body = ${fitPanel}.querySelector(':scope > .panel-body'); return body.scrollHeight > body.clientHeight + 2; })()`);
  // The spec asks for 100px and the content is 320px: the frame takes the content's height.
  await wait(async () => (await frameBox()) >= 320);
  assert.deepEqual(await inner().then((box) => box.content <= box.shown + 1), true, 'nothing in the frame needs scrolling');
  // A panel is as tall as its content: the body does not scroll around the frame.
  assert.equal(await bodyScrolls(), false);
  console.log('PASS a scripted widget is as tall as its content whatever height its spec asks for, and its panel is as tall as that');
  await call('widget.close', { panelId: fit.panelId });

  // ---------- a widget of a template: its input, the whole window, the clipboard, and what it keeps as it closes ----------
  await call('widget.define', { type: 'check-word', permissions: ['clipboard'], elements: [{ kind: 'html', height: 120,
    html: '<p id="out" class="h-text"></p><button id="go" class="h-button" style="width:100%;height:70px">Go</button>',
    script: `const out = root.querySelector('#out');
      out.textContent = 'input ' + adam.input.word;
      out.dataset.stamp = String(Math.random());
      adam.on('display', ({ mode }) => { out.dataset.mode = mode; });
      adam.on('close', () => adam.setState({ data: { kept: adam.input.word } }));
      adam.display('full').catch((error) => { out.dataset.refused = error.message; });
      root.querySelector('#go').onclick = async () => {
        try { await adam.display('full'); out.dataset.copied = String((await adam.copy('from widget')).copied); } catch (error) { out.dataset.error = error.message; }
      };
      adam.resize();` }] });
  // (What the user did a moment ago still counts as theirs for a few seconds: wait it out.)
  await pause(5500);
  const word = await call('widget.create', { title: 'Template check', panelId: 'panel.widget.word', place: { x: -0.45, y: -0.2, width: 0.4 }, spec: { type: 'check-word', input: { word: 'alpha' } } });
  const wordPanel = `document.querySelector('.panel[data-panel-id="${word.panelId}"]')`;
  const wordFrameOf = () => contents.mainFrame.framesInSubtree.find((item) => item.url.startsWith('adam-widget://frame/' + word.panelId + '/'));
  const inWord = (code) => wordFrameOf()?.executeJavaScript(code, true).catch(() => null);
  await wait(async () => (await inWord('document.querySelector("#out")?.textContent')) === 'input alpha');
  await wait(async () => /only when the user has just clicked or typed/.test(await inWord('document.querySelector("#out").dataset.refused') ?? ''));
  assert.equal(await js(`${wordPanel}.matches(':popover-open')`), false, 'a widget does not take the whole window by itself');
  const stamp = await inWord('document.querySelector("#out").dataset.stamp');
  await settled();
  const goButton = await at(`() => ${wordPanel}.querySelector('iframe.widget-html')`);
  const frameTop = await js(`${wordPanel}.querySelector('iframe.widget-html').getBoundingClientRect().bottom`);
  // (The button is the lower part of the frame.)
  const press = { x: goButton.x, y: Math.round(frameTop - 30) };
  send({ type: 'mouseMove', x: press.x, y: press.y });
  send({ type: 'mouseDown', x: press.x, y: press.y, button: 'left', clickCount: 1 });
  send({ type: 'mouseUp', x: press.x, y: press.y, button: 'left', clickCount: 1 });
  await wait(() => js(`${wordPanel}.matches(':popover-open') && ${wordPanel}.dataset.full === 'true'`));
  await wait(async () => (await inWord('document.querySelector("#out").dataset.mode')) === 'full');
  assert.equal(await inWord('document.querySelector("#out").dataset.error') ?? null, null);
  await wait(async () => (await inWord('document.querySelector("#out").dataset.copied')) === '11');
  assert.equal(await js(`(() => { const box = ${wordPanel}.getBoundingClientRect(); return box.width >= innerWidth - 1 && box.height >= innerHeight - 1; })()`), true, 'it covers the window');
  assert.equal(await inWord('document.querySelector("#out").dataset.stamp'), stamp, 'its frame kept running');
  assert.equal(await js(`Boolean(${wordPanel}.querySelector(':scope > .panel-leave'))`), true, 'with a button to leave by');
  const placedBefore = (await doc()).nodes.find((node) => node.id === word.panelId);
  send({ type: 'keyDown', keyCode: 'Escape' });
  send({ type: 'keyUp', keyCode: 'Escape' });
  await wait(async () => !(await js(`${wordPanel}.matches(':popover-open')`)) && (await inWord('document.querySelector("#out").dataset.mode')) === 'page');
  await settled();
  assert.deepEqual((await doc()).nodes.find((node) => node.id === word.panelId), placedBefore, 'its block of the page kept its place and size');
  console.log('PASS a widget of a template reads its input, takes the whole window and copies only after a click, and Escape puts it back where it was');
  // A new input: the old frame goes, and what it keeps as it closes arrives.
  await call('widget.replace', { panelId: word.panelId, spec: { type: 'check-word', input: { word: 'beta' } } });
  await wait(async () => (await call('widget.read', { panelId: word.panelId })).data?.kept === 'alpha');
  await wait(async () => (await inWord('document.querySelector("#out")?.textContent')) === 'input beta');
  console.log('PASS a closing frame keeps its data, and the widget starts again with its new input');
  await call('widget.close', { panelId: word.panelId });

  // ---------- dragging a panel shows its ghost, and the page with the panel where it lands ----------
  const created = await call('widget.create', { title: 'Ghost check', panelId: 'panel.widget.ghost', place: { x: -0.45, y: -0.3, width: 0.3 }, spec: { elements: [{ kind: 'html',
    html: '<p id="out" class="h-text">running</p>', script: 'root.querySelector("#out").textContent = "started " + Math.random();' }] } });
  const frameOf = () => contents.mainFrame.framesInSubtree.find((frame) => frame.url.startsWith('adam-widget://frame/' + created.panelId + '/'));
  const frame = await wait(frameOf);
  const started = await wait(() => frame.executeJavaScript('document.querySelector("#out")?.textContent', true).then((value) => value?.startsWith('started') && value).catch(() => null));
  await settled();
  const ghostPanel = `document.querySelector('.panel[data-panel-id="${created.panelId}"]')`;
  const ghostNode = `document.querySelector('#canvas .node[data-node-id="${created.panelId}"]')`;
  // (Its place: its height is its content's, which a theme changes.)
  const nodeOf = async () => { const { x, y, width, page } = (await doc()).nodes.find((node) => node.id === created.panelId); return { x, y, width, page }; };
  const startNode = await nodeOf();
  const before = await at(`() => ${ghostPanel}`);
  const grip = await at(`() => ${ghostPanel}.querySelector('.panel-head .panel-title, .panel-head')`);
  const canvasBox = await at(`() => document.getElementById('canvas')`);
  // To the right half of the page, lower down: bare page.
  const goal = { x: Math.round(canvasBox.left + canvasBox.width * 0.7), y: Math.round(canvasBox.top + canvasBox.height * 0.6) };
  send({ type: 'mouseMove', x: before.x, y: before.y });
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  send({ type: 'mouseMove', x: grip.x, y: grip.y, modifiers: [MOD] });
  send({ type: 'mouseDown', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  await pause(60);
  for (let i = 1; i <= 12; i++) {
    send({ type: 'mouseMove', x: Math.round(grip.x + (goal.x - grip.x) * i / 12), y: Math.round(grip.y + (goal.y - grip.y) * i / 12), button: 'left', modifiers: ['leftButtonDown', MOD] });
    await pause(30);
  }
  await wait(() => js(`!!document.querySelector('.drag-ghost') && document.getElementById('canvas').dataset.preview === 'true'`), 3000).catch(() => {});
  const mid = await js(`(() => { const ghost = document.querySelector('.drag-ghost'); const node = ${ghostNode}; const r = ghost?.getBoundingClientRect(); const p = node.getBoundingClientRect();
    return ghost && { ghost: { left: r.left, top: r.top }, node: { left: p.left, top: p.top }, frames: ghost.querySelectorAll('iframe').length, box: !!ghost.querySelector('.drag-ghost-frame'),
      layer: Number(getComputedStyle(ghost).zIndex), previewed: document.getElementById('canvas').dataset.preview === 'true' && node.dataset.previewed === 'true', opacity: Number(getComputedStyle(node).opacity) }; })()`);
  await shot('ghost-dark');
  assert(mid, 'a ghost follows the pointer');
  assert.equal(mid.frames, 0, 'the ghost loads no frame of its own');
  assert(mid.box, 'it shows the frame as a box');
  assert(mid.layer >= 20, 'above menus');
  // The page is drawn as it would be: the panel stands, outlined and not dimmed, where it lands.
  assert(mid.previewed && mid.opacity === 1 && mid.node.left > before.x, 'the page shows the panel where it lands before it is let go: ' + JSON.stringify({ mid, before }));
  assert.deepEqual(await nodeOf(), startNode, 'nothing is kept before the drop');
  send({ type: 'mouseUp', x: goal.x, y: goal.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  send({ type: 'keyUp', keyCode: MOD_KEY });
  const dropped = await wait(async () => { const now = await nodeOf(); return await js(`!document.querySelector('.drag-ghost')`) && now.x > startNode.x + 0.2 && now.y > startNode.y + 0.2 && now; });
  assert.equal(frameOf(), frame, 'the widget\'s frame was moved, not reloaded');
  assert.equal(await frame.executeJavaScript('document.querySelector("#out").textContent', true), started, 'its script did not start over');
  // The ghost in 1930s, and Escape: nothing moves.
  await theme('1930s');
  await settled();
  const grip3 = await at(`() => ${ghostPanel}.querySelector('.panel-head .panel-title, .panel-head')`);
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  send({ type: 'mouseMove', x: grip3.x, y: grip3.y, modifiers: [MOD] });
  send({ type: 'mouseDown', x: grip3.x, y: grip3.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  for (let i = 1; i <= 8; i++) { send({ type: 'mouseMove', x: grip3.x - i * 40, y: grip3.y - i * 20, button: 'left', modifiers: ['leftButtonDown', MOD] }); await pause(30); }
  await wait(() => js(`!!document.querySelector('.drag-ghost')`));
  await shot('ghost-1930s');
  key('Escape', [MOD]);
  await wait(() => js(`!document.querySelector('.drag-ghost') && !document.body.classList.contains('dragging')`));
  send({ type: 'mouseUp', x: grip3.x - 320, y: grip3.y - 160, button: 'left', clickCount: 1, modifiers: [MOD] });
  send({ type: 'keyUp', keyCode: MOD_KEY });
  await pause(300);
  assert.deepEqual(await nodeOf(), dropped, 'a cancelled drag moves nothing');
  await theme('dark');
  assert.equal(await js(`document.getElementById('canvas').dataset.preview`), 'false', 'cancelled, the page is as it was');
  console.log('PASS dragging a panel shows a ghost above everything, and the page with the panel where it lands (its frame kept running) until the drop; Esc puts it back');

  for (const id of ['panel.widget.tall', 'panel.widget.ghost']) await call('panel.close', { panelId: id }).catch(() => {});
  await call('workspace.configure', { theme: startTheme });
  await cleanUp();
  return { tableChapter, listChapter, tallChapter };

  async function verifyTallBounds() {
    // In a small window the floating voice card and its log can lie over part of the widget. These
    // steps are about the widget under the pointer, so the card lets the pointer through meanwhile.
    await js(`(() => { const card = document.querySelector('#canvas > .voice'); if (card) card.style.pointerEvents = 'none'; return true; })()`);
    const tallChapter = await freshChapter('Tall widget check', 'Tall widget check');
    window.focus();
    await wait(() => js("document.visibilityState === 'visible'"));
    const rows = Array.from({ length: 180 }, (_, n) => ['Row ' + (n + 1), String(n * 7)]);
    await call('widget.create', { title: 'Tall widget', panelId: 'panel.widget.tall', place: { x: 0.05, y: -0.45, width: 0.4 }, spec: { elements: [{ kind: 'table', key: 'rows', columns: ['Item', 'Value'], rows }] } });
    const panel = `document.querySelector('.panel[data-panel-id="panel.widget.tall"]')`;
    const widgetBounds = () => js(`(() => {
      const canvas = document.getElementById('canvas').getBoundingClientRect();
      const p = ${panel};
      const node = p?.closest('.node');
      const body = p?.querySelector('.panel-body');
      return { viewport: [innerWidth, innerHeight], visibility: document.visibilityState,
        canvasBottom: canvas.bottom, nodeBottom: node?.getBoundingClientRect().bottom, panelBottom: p?.getBoundingClientRect().bottom, clipped: node?.dataset.clipped ?? null,
        body: body?.clientHeight, content: body?.scrollHeight };
    })()`);
    const tallNode = async () => (await doc()).nodes.find(p => p.id === 'panel.widget.tall');
    await settled();
    const sizes = await wait(async () => {
      const measured = await widgetBounds();
      return measured.content > measured.body + 100 && measured.panelBottom <= measured.canvasBottom + 1 && measured;
    }).catch(async error => {
      throw Error(error.message.slice(0, 60) + ' ' + JSON.stringify({ tallChapter, node: await tallNode(), focused: window.isFocused(), ...(await widgetBounds()) }));
    });
    const stored = await tallNode();
    console.log('TALL_WIDGET ' + JSON.stringify({ tallChapter, node: stored, ...sizes }));
    assert(stored.y + stored.height <= 0.5 + 0.001, 'the block does not run past the page\'s foot: ' + JSON.stringify(stored));
    assert(sizes.content > sizes.body + 100, 'its body holds the rest and scrolls: ' + JSON.stringify(sizes));
    return { tallChapter, panel, sizes };
  }
}

module.exports = { verifyCanvasFeatures };
