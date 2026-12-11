// Real-app checks for the page's tables and nested lists, the segmented scrollbar, a widget taller
// than its column and the drag ghost, driven by the window's own mouse and keyboard
// (sendInputEvent): a wide table spans two columns with the text flowing above and below it and a
// cell is written in by a double click; list items are nested and lifted with Tab and Shift+Tab
// and drawn with branches in 1930s; a tall widget stays within its column and scrolls inside, its
// segmented scrollbar following the wheel and jumping on a click; a panel Ctrl-dragged by its header shows
// a ghost outside its column while it stays where it is. Each step works in a chapter of its own
// (deleted at the end) and closes its widgets, so the check passes again on the same state. With
// ADAM_SHOTS set, each thing is photographed in dark and 1930s there.
const assert = require('node:assert/strict');
const { MOD } = require('./mod.cjs');
const fs = require('node:fs');
const path = require('node:path');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait(check, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 240));
    await pause(80);
  }
}

async function verifyCanvasFeatures({ window, call, geometryOnly = false, shots = process.env.ADAM_SHOTS }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const text = (runs = []) => runs.map((run) => run.text).join('');
  const doc = () => call('canvas.read', {});
  const at = (finder) => js(`(()=>{const node=(${finder})(); if(!node) return null; const r=node.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) }})()`);
  const click = (point, { count = 1, button = 'left' } = {}) => {
    send({ type: 'mouseMove', x: point.x, y: point.y });
    for (let n = 1; n <= count; n++) {
      send({ type: 'mouseDown', x: point.x, y: point.y, button, clickCount: n });
      send({ type: 'mouseUp', x: point.x, y: point.y, button, clickCount: n });
    }
  };
  const key = (keyCode, modifiers = []) => { send({ type: 'keyDown', keyCode, modifiers }); send({ type: 'keyUp', keyCode, modifiers }); };
  const type = (value) => { for (const keyCode of value) send({ type: 'char', keyCode }); };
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
      const now = await js(`JSON.stringify([...document.querySelectorAll('#canvas > *')].map(n => [n.className, n.dataset.blockId ?? n.dataset.panelId ?? '', ...[...n.children].map(c => c.dataset.blockId ?? c.dataset.panelId ?? c.dataset.spaceFor ?? '')].join()))`);
      const same = now === last;
      last = now;
      if (!same) await pause(350);
      return same;
    });
  };
  // A chapter of its own for a step: its text starts on its own page 1, with nothing else in the
  // book laid out with it. They are all deleted at the end.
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
  const shownPage = () => js(`document.getElementById('canvas').dataset.sheet`);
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
  const config = await call('workspace.config', {});
  if (config.columns < 3) await call('workspace.configure', { columns: 4 });
  for (const id of ['panel.widget.tall', 'panel.widget.ghost']) await call('panel.close', { panelId: id }).catch(() => {});
  window.focus();
  contents.focus();
  await theme('dark');

  // ---------- a table wider than a column spans two, the text around it ----------
  const cell = (n) => 'measured content ' + n + ' that wants room';
  const intro = 'Table check: a short paragraph above the table, then the table, then text that flows on below it.';
  const tableMarkdown = '| ' + ['Name', 'Kind', 'Where', 'When', 'Who', 'Notes'].join(' | ') + ' |\n| --- | --- | --- | --- | --- | ---: |\n' +
    [1, 2, 3, 4].map((n) => '| ' + [cell(n), cell(n + 10), cell(n + 20), cell(n + 30), cell(n + 40), String(n * 1000)].join(' | ') + ' |').join('\n');
  const after = Array.from({ length: 8 }, (_, n) => 'Following paragraph ' + n + ' of the table check, long enough to wrap over a few lines in a column.').join('\n\n');
  const tableChapter = await freshChapter('Table check', intro + '\n\n' + tableMarkdown + '\n\n' + after);
  const projectedTable = async () => {
    const table = (await doc()).blocks.find((block) => block.kind === 'table' && text(block.rows[0][0]) === 'Name');
    return table && { table };
  };
  const initialTable = await wait(projectedTable);
  const { id: tableId } = initialTable.table;
  // The page that holds it (the first, unless the window has no room for it after the paragraph).
  await pause(1500);
  const tablePage = (await call('canvas.goto', { blockId: tableId })).page;
  await wait(async () => (await shownPage()) === String(tablePage));
  await settled();
  console.log('TABLE_LOCATION ' + JSON.stringify({ tableChapter, tablePage, tableId, viewport: await js('[innerWidth, innerHeight]') }));
  const why = () => js(`(() => { const t = document.querySelector('#canvas .block[data-kind="table"]'); const c = document.querySelector('#canvas > .column');
    return JSON.stringify({ parent: t?.parentElement?.className, wants: t?.dataset.wants, span: t?.dataset.span, width: t?.getBoundingClientRect().width, column: c?.clientWidth, columns: document.querySelectorAll('#canvas > .column').length, inner: innerWidth }); })()`);
  const layout = await wait(() => js(`(()=>{
    const canvas = document.getElementById('canvas');
    const table = canvas.querySelector('.block[data-kind="table"]');
    if (!table || table.parentElement !== canvas) return null;
    const columns = [...canvas.querySelectorAll(':scope > .column')].map(c => c.getBoundingClientRect());
    const box = table.getBoundingClientRect();
    const covered = columns.map((c, i) => ({ i, c })).filter(({ c }) => c.right > box.left + 4 && c.left < box.right - 4).map(({ i }) => i);
    const blocks = [...canvas.querySelectorAll(':scope > .column > .block')].map(b => ({ text: b.textContent.slice(0, 30), r: b.getBoundingClientRect(), column: Number(b.closest('.column').dataset.column) - 1 }));
    const inCovered = blocks.filter(b => covered.includes(b.column));
    return { span: Number(table.dataset.span), width: box.width, column: columns[0].width, covered,
      above: inCovered.filter(b => b.r.bottom <= box.top + 1).map(b => b.text),
      below: inCovered.filter(b => b.r.top >= box.bottom - 1).map(b => b.text),
      overlapping: inCovered.filter(b => b.r.bottom > box.top + 1 && b.r.top < box.bottom - 1).map(b => b.text),
      tables: canvas.querySelectorAll('table').length };
  })()`)).catch(async (error) => { throw Error(error.message.slice(0, 80) + ' ' + await why()); });
  assert(layout.span >= 2, 'the table spans ' + layout.span + ' columns');
  assert(layout.width > layout.column * 1.5, 'it is wider than a column: ' + JSON.stringify(layout));
  assert.equal(layout.tables, 1, 'one continuous table');
  assert.deepEqual(layout.overlapping, [], 'no text under the table');
  if (tablePage === 1) assert(layout.above.some((line) => line.startsWith('Table check')), 'the paragraph before it is above it');
  assert(layout.below.some((line) => line.startsWith('Following paragraph')), 'text flows on below it: ' + JSON.stringify(layout));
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
  const edited = await wait(async () => { const current = await projectedTable(); return current?.table.id === tableId && text(current.table.rows[1][0]).endsWith('edited') && current; });
  const read = await call('page.read', {});
  assert.match(read.blocks.find((block) => block.kind === 'table').markdown, /^\| Name \| Kind \| Where \| When \| Who \| Notes \|\n\| --- \| --- \| --- \| --- \| --- \| ---: \|/);
  await shot('table-dark');
  await theme('1930s');
  await settled();
  await wait(async () => Number(await js(`document.querySelector('.block[data-kind="table"]').dataset.span`)) >= 2).catch(async (error) => { throw Error('1930s: ' + error.message.slice(0, 60) + ' ' + await why()); });
  await shot('table-1930s');
  await theme('dark');
  console.log('PASS a table wider than a column spans ' + layout.span + ' columns as one table, text above and below it; a cell is written in by a double click');

  // ---------- nested list items, by Tab and Shift+Tab ----------
  const listChapter = await freshChapter('List check', 'List check\n\n- first item\n- second item, which runs on long enough to wrap onto a second line in its column\n- third item\n- fourth item');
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
  await wait(async () => JSON.stringify(await levels()) === '[0,1,2,0]').catch(async (error) => { throw Error(error.message + ' — ' + JSON.stringify(await levels()) + ' ' + await js(`JSON.stringify({ editing: document.getElementById('canvas').dataset.editing, caret: getSelection().anchorNode?.parentElement?.closest('.block')?.textContent ?? String(getSelection().anchorNode?.nodeName), connected: !!getSelection().anchorNode?.isConnected, active: document.activeElement?.id || document.activeElement?.tagName, page: document.getElementById('canvas').dataset.sheet, cols: [...document.querySelectorAll('#canvas > .column')].map(c => c.querySelectorAll(':scope > .block').length) })`)); });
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

  // ---------- a widget taller than the page stays in its column and scrolls inside ----------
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
  // The wheel's scroll is animated: it has come to rest before the next step moves the view, or
  // what is left of it would be added to that.
  await wait(async () => { const before = (await lit()).top; await pause(200); return (await lit()).top === before; });
  // A click near the foot of the track jumps there.
  const track = await at(`() => ${bar}`);
  click({ x: track.x, y: track.bottom - 4 });
  const jumped = await wait(async () => { const value = await lit(); return value.to === value.count - 1 && value; }).catch(async (error) => {
    throw Error(error.message + ' — ' + JSON.stringify(await js(`(() => { const t = ${bar}; const r = t.getBoundingClientRect(); const p = ${panel}.getBoundingClientRect(); const b = ${panel}.querySelector('.panel-body');
      const at = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.bottom - 4));
      return { viewport: [innerWidth, innerHeight], track: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)], panel: [Math.round(p.top), Math.round(p.bottom)], body: [b.scrollTop, b.clientHeight, b.scrollHeight], over: at && at.tagName + '.' + at.className, click: ${JSON.stringify('x')} }; })()`)) + ' lit=' + JSON.stringify(await lit()) + ' clicked=' + JSON.stringify(track));
  });
  assert(jumped.top > scrolled.top, 'the click took the view to the end');
  // The keyboard: the track has focus after the click; Home goes back to the top.
  assert(await js(`document.activeElement === ${bar}`));
  key('Home');
  await wait(async () => (await lit()).top === 0);
  // A column itself never scrolls and has no scrollbar.
  assert.equal(await js(`[...document.querySelectorAll('#canvas > .column')].some(column => column.dataset.scrollbar || getComputedStyle(column).overflowY !== 'clip')`), false);
  await shot('tall-1930s');
  await theme('dark');
  console.log('PASS a widget taller than its column is capped there and scrolls inside (' + Math.round(sizes.content) + 'px in ' + Math.round(sizes.body) + 'px); in 1930s its segmented scrollbar follows the wheel, jumps on a click and takes Home');

  // ---------- the wheel turns pages where nothing scrolls ----------
  // The wheel moves by a spread. Draw one two-column sheet at a time for the adjacent-page checks.
  await call('workspace.configure', { autoColumns: false, columns: 2 });
  await wait(() => js("document.getElementById('canvas').dataset.columns === '2'"));
  // The tall widget's chapter is given a second page: text that goes on past its first. (New page
  // is no page to turn to with the wheel: it is an empty view after the last, holding nothing.)
  const filler = 'More text of the tall widget\'s chapter, so that it goes on to a second page. ';
  let paragraphs = 0;
  while ((await call('page.list', {})).length < 2) {
    assert.ok(paragraphs < 120, 'the text never took a second page');
    await call('canvas.write', { markdown: 'Wheel para ' + (++paragraphs) + '. ' + filler.repeat(2) });
    await wait(async () => (await call('canvas.geometry', {})).measured === true);
  }
  // Each write shows where it wrote: they are all done before the view is turned back to page 1.
  await pause(1500);
  await settled();
  await call('page.show', { number: 1 });
  await wait(async () => (await shownPage()) === '1');
  await settled();
  const tallPage = '1', nextPage = '2';
  assert(await js(`!!${panel}`), 'the tall widget is on page 1');
  const wheelAt = (point, deltaY) => send({ type: 'mouseWheel', x: point.x, y: point.y, deltaX: 0, deltaY });
  // sendInputEvent's deltaY is the scroll offset: negative is the wheel turned down.
  // A column that holds no panel, whatever number of columns the window has room for: the first
  // (the tall widget is in the second, and the first holds text, which does not scroll).
  const emptyColumn = `() => document.querySelector('#canvas > .column[data-column="1"]')`;
  // Over an empty column, down goes to the next page and up back.
  wheelAt(await at(emptyColumn), -120);
  await wait(async () => (await shownPage()) === nextPage).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify({ shown: await shownPage(), columns: await js(`document.getElementById('canvas').dataset.columns`), auto: (await call('workspace.config', {})).autoColumns, pages: (await call('page.list', {})).map((page) => page.number) })); });
  await pause(450);
  wheelAt(await at(emptyColumn), 120);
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
  assert(tallBody, 'some part of the tall widget is not covered: ' + JSON.stringify(await js(`(() => { const body = ${panel}?.querySelector('.panel-body'); const r = body?.getBoundingClientRect();
    const name = (n) => n ? n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\\s+/).join('.') : '') : null;
    const top = r && document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2));
    const chain = []; for (let n = top; n && chain.length < 6; n = n.parentElement) chain.push(name(n));
    const p = ${panel}; const pr = p?.getBoundingClientRect(); const ps = p && getComputedStyle(p); const bs = body && getComputedStyle(body);
    const cols = [...document.querySelectorAll('#canvas > .column')].map(c => { const q = c.getBoundingClientRect(); const cs = getComputedStyle(c); return [c.dataset.column, Math.round(q.left), Math.round(q.right), cs.paddingLeft, cs.paddingRight]; });
    return { cols, panel: pr && [Math.round(pr.left), Math.round(pr.right), ps.paddingLeft, ps.paddingRight, ps.width, p.style.cssText.slice(0, 200), JSON.stringify(p.dataset)], bodyStyle: bs && [bs.width, bs.paddingLeft, bs.paddingRight, bs.display, bs.minWidth], kids: [...p.children].map(k => k.className + ':' + Math.round(k.getBoundingClientRect().width)), viewport: [innerWidth, innerHeight], body: r && [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)], page: document.getElementById('canvas').dataset.sheet, over: chain }; })()`)));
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
  const lastBlock = (await doc()).blocks.filter((block) => text(block.runs)).at(-1).id;
  const written = await call('canvas.write', { markdown: 'Written by an agent on the other page', after: lastBlock });
  await call('ui.effect', { action: 'highlight', target: { canvasId: 'workspace', element: { kind: 'block', id: written.blockIds[0] } } });
  await wait(async () => (await shownPage()) === nextPage);
  await wait(async () => (await hostPage()) === nextPage);
  // Back by the footer, as the user turns pages: the host follows that too.
  await pause(1500);
  await js(`document.querySelector('#pages ol button[data-page="${tallPage}"]').click()`);
  await wait(async () => (await shownPage()) === tallPage && (await hostPage()) === tallPage);
  console.log('PASS the page an agent brings the window to becomes the current page for the host, as a page the user turns to does');

  // ---------- a widget placed by itself keeps clear of the voice card ----------
  // At 1024×720 the voice card can occupy both columns of a two-column view.
  // Provide empty columns so there is a real choice, and read the measured geometry used for placement.
  await call('workspace.configure', { autoColumns: false, columns: 4 });
  await freshChapter('Voice clear check');
  const voiceGeometry = await wait(async () => {
    const current = await doc();
    const view = await call('canvas.geometry', {});
    return view.measured && view.revision === current.revision && view.columns.length === 4 && view;
  });
  const covered = voiceGeometry.columns.filter(c => c.items.some(item => item.id === 'panel.voice')).map(c => c.column);
  assert(covered.length && covered.length < voiceGeometry.columns.length, 'the voice card leaves some columns clear: ' + JSON.stringify(covered));
  const overviewNow = await call('canvas.overview', {});
  assert(overviewNow.view.columns.filter((c) => covered.includes(c.column)).every((c) => c.items.some((item) => item.id === 'panel.voice')), 'the overview lists the voice card in the columns it covers');
  const auto = await call('widget.create', { title: 'Placed by itself', panelId: 'panel.widget.auto', spec: { elements: [{ kind: 'text', text: 'No column asked for.' }] } });
  const placedIn = (await call('canvas.read', {})).panels.find((item) => item.id === auto.panelId).placement.column;
  assert(!covered.includes(placedIn), 'placed in column ' + placedIn + ', clear of the voice card in ' + covered.join(', '));
  await call('widget.close', { panelId: auto.panelId });
  console.log('PASS a widget placed without a column goes clear of the voice card, which the overview lists in the columns it covers');

  await call('workspace.configure', { autoColumns: false, columns: 2 });

  // ---------- a scripted widget shows whole, in a panel as tall as its content ----------
  await freshChapter('Frame fit check', 'Frame fit check');
  const fit = await call('widget.create', { title: 'Frame fit', panelId: 'panel.widget.fit', column: 1, top: 0.2, spec: { elements: [{ kind: 'html', height: 100,
    html: '<div id="tall" style="height:320px">content taller than the height asked for</div>', script: 'adam.resize();' }] } });
  const fitPanel = `document.querySelector('.panel[data-panel-id="${fit.panelId}"]')`;
  const fitFrame = await wait(() => contents.mainFrame.framesInSubtree.find((item) => item.url.startsWith('adam-widget://frame/' + fit.panelId + '/')));
  // In the page's own pixels (offsetHeight), which is what the content's 320 is in: the page is drawn at a scale.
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

  // ---------- dragging a panel shows its ghost outside the column ----------
  const created = await call('widget.create', { title: 'Ghost check', panelId: 'panel.widget.ghost', column: 1, top: 0.4, spec: { elements: [{ kind: 'html',
    html: '<p id="out" class="h-text">running</p>', script: 'root.querySelector("#out").textContent = "started " + Math.random();' }] } });
  const frameOf = () => contents.mainFrame.framesInSubtree.find((frame) => frame.url.startsWith('adam-widget://frame/' + created.panelId + '/'));
  const frame = await wait(frameOf);
  const started = await wait(() => frame.executeJavaScript('document.querySelector("#out")?.textContent', true).then((value) => value?.startsWith('started') && value).catch(() => null));
  await settled();
  const ghostPanel = `document.querySelector('.panel[data-panel-id="${created.panelId}"]')`;
  const before = await at(`() => ${ghostPanel}`);
  const columnBox = await at(`() => ${ghostPanel}.closest('.column')`);
  const grip = await at(`() => ${ghostPanel}.querySelector('.panel-head .panel-title, .panel-head')`);
  // To the other column of the panel's own page (a page is two columns).
  const cameFrom = Number(await js(`${ghostPanel}.closest('.column').dataset.column`));
  const goesTo = String(cameFrom % 2 ? cameFrom + 1 : cameFrom - 1);
  const third = await at(`() => document.querySelector('#canvas > .column[data-column="${goesTo}"]')`);
  send({ type: 'mouseMove', x: before.x, y: before.y });
  send({ type: 'mouseMove', x: grip.x, y: grip.y });
  send({ type: 'mouseDown', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  await pause(60);
  const goal = { x: third.x, y: third.top + 80 };
  for (let i = 1; i <= 12; i++) {
    send({ type: 'mouseMove', x: Math.round(grip.x + (goal.x - grip.x) * i / 12), y: Math.round(grip.y + (goal.y - grip.y) * i / 12), button: 'left', modifiers: ['leftButtonDown', MOD] });
    await pause(30);
  }
  const mid = await js(`(() => { const ghost = document.querySelector('.drag-ghost'); const panel = ${ghostPanel}; const r = ghost?.getBoundingClientRect(); const p = panel.getBoundingClientRect();
    return ghost && { ghost: { left: r.left, right: r.right, top: r.top }, frames: ghost.querySelectorAll('iframe').length, box: !!ghost.querySelector('.drag-ghost-frame'),
      layer: Number(getComputedStyle(ghost).zIndex), previewed: document.getElementById('canvas').dataset.preview === 'true' && panel.dataset.previewed === 'true', opacity: Number(getComputedStyle(panel).opacity) }; })()`);
  await shot('ghost-dark');
  assert(mid, 'a ghost follows the pointer');
  assert(mid.ghost.left > columnBox.right || mid.ghost.right < columnBox.left, 'the ghost is outside the column it came from: ' + JSON.stringify({ mid, columnBox }));
  assert.equal(mid.frames, 0, 'the ghost loads no frame of its own');
  assert(mid.box, 'it shows the frame as a box');
  assert(mid.layer >= 20, 'above menus');
  // The page is laid out as it would be: the panel stands, outlined and not dimmed, where it lands.
  assert(mid.previewed && mid.opacity === 1, 'the page shows the panel where it lands before it is let go: ' + JSON.stringify(mid));
  send({ type: 'mouseUp', x: goal.x, y: goal.y, button: 'left', clickCount: 1 });
  // Dropped, it is a box in the text, after the text that comes before the drop: where it then
  // stands is the layout's to say, and no column is kept.
  await wait(async () => await js(`!document.querySelector('.drag-ghost')`) &&
    (await call('canvas.read', {})).panels.find((panel) => panel.id === created.panelId)?.placement.flow === 'after');
  assert.equal(frameOf(), frame, 'the widget\'s frame was moved, not reloaded');
  assert.equal(await frame.executeJavaScript('document.querySelector("#out").textContent', true), started, 'its script did not start over');
  const dropped = JSON.stringify((await doc()).panels.find((item) => item.id === created.panelId).placement);
  // The ghost in 1930s, and Escape: nothing moves.
  await theme('1930s');
  await settled();
  const grip3 = await at(`() => ${ghostPanel}.querySelector('.panel-head .panel-title, .panel-head')`);
  send({ type: 'mouseMove', x: grip3.x, y: grip3.y });
  send({ type: 'mouseDown', x: grip3.x, y: grip3.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  for (let i = 1; i <= 8; i++) { send({ type: 'mouseMove', x: grip3.x - i * 40, y: grip3.y + i * 10, button: 'left', modifiers: ['leftButtonDown', MOD] }); await pause(30); }
  await wait(() => js(`!!document.querySelector('.drag-ghost')`));
  await shot('ghost-1930s');
  key('Escape');
  await wait(() => js(`!document.querySelector('.drag-ghost') && !document.body.classList.contains('dragging')`));
  send({ type: 'mouseUp', x: grip3.x - 320, y: grip3.y + 80, button: 'left', clickCount: 1 });
  await pause(200);
  assert.equal(JSON.stringify((await doc()).panels.find((item) => item.id === created.panelId).placement), dropped, 'a cancelled drag moves nothing');
  await theme('dark');
  assert.equal(await js(`document.getElementById('canvas').dataset.preview`), 'false', 'cancelled, the page is as it was');
  console.log('PASS dragging a panel shows a ghost above everything outside its column, and the page laid out with the panel where it lands (its frame kept running) until the drop; Esc puts it back');

  for (const id of ['panel.widget.tall', 'panel.widget.ghost']) await call('panel.close', { panelId: id }).catch(() => {});
  await call('workspace.configure', { theme: startTheme, columns: config.columns, autoColumns: config.autoColumns });
  await cleanUp();
  return { tableChapter, listChapter, tallChapter };

  async function verifyTallBounds() {
    // In a small window the floating voice card and its log can lie over part of the widget. These
    // steps are about the widget under the pointer, so the card lets the pointer through meanwhile.
    await js(`(() => { const card = document.querySelector('#canvas > .voice'); if (card) card.style.pointerEvents = 'none'; return true; })()`);
    const tallChapter = await freshChapter('Tall widget check', 'Tall widget check');
    // Capping runs on an animation frame. A hidden BrowserWindow can mount the panel but
    // pauses that frame, so check the same visible surface the user can see.
    window.focus();
    await wait(() => js("document.visibilityState === 'visible'"));
    const rows = Array.from({ length: 180 }, (_, n) => ['Row ' + (n + 1), String(n * 7)]);
    await call('widget.create', { title: 'Tall widget', panelId: 'panel.widget.tall', column: 2, top: 0, spec: { elements: [{ kind: 'table', key: 'rows', columns: ['Item', 'Value'], rows }] } });
    const panel = `document.querySelector('.panel[data-panel-id="panel.widget.tall"]')`;
    const widgetBounds = () => js(`(() => {
      const canvas = document.getElementById('canvas');
      const p = ${panel};
      const column = p?.closest('.column');
      const body = p?.querySelector('.panel-body');
      return { viewport: [innerWidth, innerHeight], visibility: document.visibilityState, sheet: canvas.dataset.sheet,
        capped: p?.dataset.capped, panel: p?.getBoundingClientRect().height,
        column: column?.getBoundingClientRect().height, columnScrolls: column && column.scrollHeight > column.clientHeight + 3,
        body: body?.clientHeight, content: body?.scrollHeight };
    })()`);
    const tallPlacement = async () => (await doc()).panels.find(p => p.id === 'panel.widget.tall')?.placement;
    await settled();
    const sizes = await wait(async () => {
      const measured = await widgetBounds();
      return measured.capped === 'true' && measured;
    }).catch(async error => {
      throw Error(error.message + ' ' + JSON.stringify({ tallChapter, placement: await tallPlacement(), focused: window.isFocused(), ...(await widgetBounds()) }));
    });
    console.log('TALL_WIDGET ' + JSON.stringify({ tallChapter, placement: await tallPlacement(), ...sizes }));
    assert(sizes.panel <= sizes.column + 1, 'the panel fits its column: ' + JSON.stringify(sizes));
    assert.equal(sizes.columnScrolls, false, 'the column does not scroll');
    assert(sizes.content > sizes.body + 100, 'its body holds the rest and scrolls: ' + JSON.stringify(sizes));
    return { tallChapter, panel, sizes };
  }
}

module.exports = { verifyCanvasFeatures };
