const fs = require('node:fs');
const assert = require('node:assert/strict');
const { MOD, MOD_FLAG } = require('./mod.cjs');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const path = require('node:path');
async function wait(check, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await check();
    if (v) return v;
    await delay(100);
  }
  throw Error('Timed out: ' + String(check).slice(0, 180));
}
async function verify({ window, workspace, browser, stateDir, model }) {
  assert(
    process.env.ADAM_STATE_DIR,
    'Set an isolated ADAM_STATE_DIR for workspace verification',
  );
  const js = (source) => window.webContents.executeJavaScript(source, true);
  const call = workspace.call;
  await wait(() => js('!!document.querySelector(".voice-control canvas")'));
  if (process.env.ADAM_SHOTS) {
    await require('./shots-check.cjs').shots({ window, call, dir: process.env.ADAM_SHOTS, ...(process.env.ADAM_SHOTS_THEMES ? { themes: process.env.ADAM_SHOTS_THEMES.split(',') } : {}) });
    console.log('PASS screenshots in ' + process.env.ADAM_SHOTS);
    if (process.env.ADAM_SHOTS_ONLY === '1') return;
  }
  // ADAM_CHECK_ONLY=readme-media records the README's animations into ADAM_README_MEDIA (dev/readme-media.cjs).
  if (process.env.ADAM_CHECK_ONLY === 'readme-media') { await require('../dev/readme-media.cjs').record({ window, call, out: path.resolve(process.env.ADAM_README_MEDIA) }); return; }
  // ADAM_CHECK_SIZE=1024x720 runs the check in a window of that size (a small screen, a build runner's).
  if (/^\d+x\d+$/.test(process.env.ADAM_CHECK_SIZE ?? '')) { window.setContentSize(...process.env.ADAM_CHECK_SIZE.split('x').map(Number)); await delay(400); }
  // A new book starts in the default theme (unit-tested). The steps below were written against
  // the dark theme's layout, and switch themes themselves where a theme is what they check.
  await call('workspace.configure', { theme: 'dark' });
  if (process.env.ADAM_CHECK_ONLY === 'action-routing') {
    await require('./action-routing-check.cjs').verifyActionRouting({ window, js, call, wait });
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'settings-review') {
    await verifySettingsReview({ workspace, js, call, stateDir });
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'migrated-book') {
    await verifyMigratedBook({ window, js, call, stateDir });
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'structure-migration') {
    await require('./structure-migration-check.cjs').verifyStructureMigration({ window, workspace, call, js, wait });
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'context-copy') {
    await call('canvas.write', { markdown: 'Durable formatted document' });
    await verifyContextCopy(js, require('electron').clipboard);
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'themes') {
    await verifyThemes({ window, js, call });
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'command-status') {
    await require('./command-status-check.cjs').verifyCommandStatus({ window, workspace, call });
    return;
  }
  // ADAM_CHECK_ONLY=canvas-features runs that one group (while working on it).
  if (process.env.ADAM_CHECK_ONLY === 'book-followups') {
    await verifyBookFollowups({window,call,js});
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'chapter-flow') {
    await verifyChapterFlow({ window, js, call });
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'page-reference') {
    await verifyPageReference({ call, workspace, js });
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'panel-search') {
    await verifyPanelSearch({ window, js, call });
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'widget-placements') {
    await verifyWidgetPlacements({ js, call, stateDir });
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'selection-export') {
    await verifySelectionExport({ window, js, call, stateDir });
    return;
  }
  if (process.env.ADAM_CHECK_ONLY === 'canvas-refactor') {
    await require('./canvas-refactor-check.cjs').verifyCanvasRefactor({ window, workspace, call, js });
    return;
  }
  if (['canvas-features', 'canvas-geometry'].includes(process.env.ADAM_CHECK_ONLY)) {
    await require('./canvas-features-check.cjs').verifyCanvasFeatures({
      window, call, geometryOnly: process.env.ADAM_CHECK_ONLY === 'canvas-geometry',
    });
    return;
  }
  // ADAM_CHECK_ONLY=voice-wrap: the page text around the voice widget, in every body face and at
  // several sizes, since what fits beside the keyhole depends on the face's widths.
  if (process.env.ADAM_CHECK_ONLY === 'voice-wrap') {
    const before = await call('workspace.config', {});
    try {
      for (const font of (process.env.ADAM_WRAP_FONTS ?? 'serif,sans,mono').split(',')) for (const fontSize of (process.env.ADAM_WRAP_SIZES ?? '14,16,17,19').split(',').map(Number)) {
        await call('workspace.configure', { font, fontSize });
        await require('./voice-eye-check.cjs').verifyVoiceWrap({ window, js, call }).then(() => console.log('PASS wrap in ' + font + ' at ' + fontSize),
          (error) => console.log('FAIL wrap in ' + font + ' at ' + fontSize + ': ' + error.message.replace(/\s+/g, ' ').slice(0, process.env.ADAM_WRAP_DIAG ? 3000 : 400)));
      }
    } finally { await call('workspace.configure', { font: before.font, fontSize: before.fontSize }); }
    return;
  }
  // ADAM_CHECK_ONLY=voice-widget: the card alone (its wrap, the eye, what it looks at, arrivals).
  if (process.env.ADAM_CHECK_ONLY === 'voice-widget') { await require('./voice-eye-check.cjs').verifyVoiceWidget({ window, js, call }); return; }
  // ADAM_CHECK_ONLY=moves: the footer controls and Ctrl-dragging alone.
  if (process.env.ADAM_CHECK_ONLY === 'moves') { await require('./moves-check.cjs').verifyMoves({ window, call }); return; }
  // ADAM_CHECK_ONLY=libraries: the widget libraries check alone.
  if (process.env.ADAM_CHECK_ONLY === 'libraries') { await require('./libraries-check.cjs').verifyLibraries({ window, call, workspace, wait }); return; }
  // ADAM_CHECK_ONLY=undo: the undo check alone.
  if (process.env.ADAM_CHECK_ONLY === 'undo') { await require('./undo-check.cjs').verifyUndo({ window, call }); return; }
  // ADAM_CHECK_ONLY=layout: the layout containers alone (widths, heights, Ctrl+wheel, the outlines).
  if (process.env.ADAM_CHECK_ONLY === 'layout') { await require('./layout-check.cjs').verifyLayout({ window, call }); return; }
  // ADAM_CHECK_ONLY=spanning: a block made as wide as its page, alone.
  if (process.env.ADAM_CHECK_ONLY === 'spanning') { await require('./spanning-check.cjs').verifySpanning({ window, call }); return; }
  // ADAM_CHECK_ONLY=canvas-layout: canvases with layouts of their own, New ▸ and Widget ▸.
  if (process.env.ADAM_CHECK_ONLY === 'canvas-layout') { await require('./canvas-layout-check.cjs').verifyCanvasLayout({ window, call }); return; }
  // ADAM_CHECK_ONLY=placements: a selection of blocks and a widget moved as one (placements.mjs).
  if (process.env.ADAM_CHECK_ONLY === 'placements') { await require('./placements-check.cjs').verifyPlacements({ window, call }); return; }
  // ADAM_CHECK_ONLY=anchored: a panel as a box in the text, after its paragraph, alone.
  if (process.env.ADAM_CHECK_ONLY === 'anchored') { await require('./anchored-check.cjs').verifyAnchored({ window, call }); return; }
  // ADAM_CHECK_ONLY=fit: the page fitted to the window (pages across, the stretch of the lines), alone.
  if (process.env.ADAM_CHECK_ONLY === 'fit') { await require('./fit-check.cjs').verifyFit({ window, call }); return; }
  if (process.env.ADAM_CHECK_ONLY === 'editing') { await require('./editing-check.cjs').verifyEditing({ window, call, clipboard: require('electron').clipboard }); return; }
  if (process.env.ADAM_CHECK_ONLY === 'codex-session-update') { await require('./codex-session-update.cjs').tryCodexSessionUpdate({ js }); return; }
  if (process.env.ADAM_CHECK_ONLY === 'codex-route-thinking') { await require('./codex-route-thinking.cjs').tryRouteThinking({ js, call, workspace }); return; }
  // ADAM_CHECK_ONLY=codex-embedded: the setting for the Codex call made by Adam's own module (no call is made).
  if (process.env.ADAM_CHECK_ONLY === 'codex-embedded') { await require('./codex-embedded-check.cjs').verifyCodexEmbedded({ js }); return; }
  if (process.env.ADAM_CHECK_ONLY === 'voice-session') { await require('./voice-session-check.cjs').verifyVoiceSession({ window, js, call }); return; }
  if (process.env.ADAM_CHECK_ONLY === 'xai-voice') { await require('./xai-voice-check.cjs').verifyXaiVoice({ window, js }); return; }
  if (process.env.ADAM_CHECK_ONLY === 'keys') { await require('./keys-check.cjs').verifyKeys({ window, call }); return; }
  if (process.env.ADAM_CHECK_ONLY === 'sessions') { await require('./sessions-check.cjs').verifySessions({ js, call, wait }); return; }
  if (process.env.ADAM_CHECK_ONLY === 'connector') { await require('./connector-check.cjs').verifyConnector({ call, wait }); return; }
  if (process.env.ADAM_CHECK_ONLY === 'terminal') { await require('./terminal-check.cjs').verifyTerminal({ window, call, wait }); return; }
  if (process.env.ADAM_CHECK_ONLY === 'browser') { await require('./browser-workflow-check.cjs').verifyBrowserWorkflow({ window, workspace, browser, wait }); return; }
  await js(`(async()=>{
    // The page is read-only until asked: a double click on a block starts editing.
    const block=document.querySelector('#canvas .block')
    block.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}))
    const editor=document.querySelector('#canvas[contenteditable=true]')
    editor.focus()
    document.execCommand('insertText',false,'Durable formatted document')
  })()`);
  await wait(() =>
    call('canvas.read', {}).then((v) =>
      JSON.stringify(v.blocks).includes('Durable formatted document'),
    ),
  );
  let doc = await call('canvas.read', {});
  await assert.rejects(
    call('canvas.save', { baseRevision: doc.revision - 1, canvas: doc }),
    /Revision conflict/,
  );
  window.reload();
  await wait(() =>
    js('document.body.innerText.includes("Durable formatted document")').catch(() => false),
  );
  console.log('PASS in-place edit, stale revision rejection, renderer reload');
  await verifyVoiceLog({ window, js, call });
  await require('./voice-eye-check.cjs').verifyVoiceWidget({ window, js, call });
  // The voice checks size the window themselves; a small screen's size is put back after them.
  if (/^\d+x\d+$/.test(process.env.ADAM_CHECK_SIZE ?? '')) { window.setContentSize(...process.env.ADAM_CHECK_SIZE.split('x').map(Number)); await delay(400); }
  const { clipboard } = require('electron');
  await verifyContextCopy(js, clipboard);
  await verifyTextColour({ window, js, call, clipboard });
  await require('./undo-check.cjs').verifyUndo({ window, call });
  if (!process.env.ADAM_SKIP_EDITING) await require('./editing-check.cjs').verifyEditing({ window, call, clipboard });
  await verifyThemes({ window, js, call });
  await require('./layout-check.cjs').verifyLayout({ window, call });
  await require('./spanning-check.cjs').verifySpanning({ window, call });
  await require('./canvas-layout-check.cjs').verifyCanvasLayout({ window, call });
  await require('./placements-check.cjs').verifyPlacements({ window, call });
  await require('./anchored-check.cjs').verifyAnchored({ window, call });
  await require('./fit-check.cjs').verifyFit({ window, call });
  await require('./keys-check.cjs').verifyKeys({ window, call });
  if (process.env.ADAM_CHECK_SIZE) console.log('CONFIG ' + JSON.stringify(await call('workspace.config', {})));
  await require('./canvas-features-check.cjs').verifyCanvasFeatures({ window, call });
  await verifyHelperRuns({ workspace, call });
  await require('./command-status-check.cjs').verifyCommandStatus({ window, workspace, call });
  // A result too long to hand to the voice comes back in parts that can be read on, never cut short.
  const long = Array.from({ length: 60 }, (_, index) => '## Section ' + index + '\n\n' + 'Lorem ipsum dolor sit amet. '.repeat(12)).join('\n\n');
  await call('canvas.write', { markdown: long });
  const layout = await workspace.callAsVoice('canvas.overview', {});
  assert.equal(layout.partial, true);
  let text = layout.part;
  for (let next = layout.next; next !== null;) {
    const more = await workspace.callAsVoice('result.read', { resultId: layout.resultId, offset: next });
    text += more.part;
    next = more.next;
  }
  assert.equal(text.length, layout.totalChars);
  assert.equal(JSON.parse(text).pages.flatMap((page) => page.blocks).filter((block) => block.kind === 'heading2').length, 60, 'the parts add up to the whole result');
  // The whole result is in a file; it can be searched like grep and read around a hit.
  assert.deepEqual(JSON.parse(fs.readFileSync(layout.file, 'utf8')), JSON.parse(text));
  const hits = await workspace.callAsVoice('result.search', { resultId: layout.resultId, pattern: 'Section 41' });
  assert.equal(hits.matchingLines, 1);
  const near = await workspace.callAsVoice('result.read', { resultId: layout.resultId, fromLine: hits.matches[0].line, lines: 1 });
  assert(near.part.includes('Section 41'));
  // The outline of the chapter just written (the book may hold other chapters by now).
  const showingChapter = (await call('chapter.list', {})).chapters.find((chapter) => chapter.current).number;
  const outline = await workspace.callAsVoice('canvas.search', { kinds: ['heading2'], chapter: showingChapter });
  // In a book of one chapter the outline fits whole. With more, each hit also names its chapter
  // (and an earlier part of the check may have left one), and it may come in parts: read whole.
  const chapterCount = (await call('chapter.list', {})).chapters.length;
  if (chapterCount === 1) assert.equal(outline.partial, undefined, 'the outline alone fits');
  let outlined = outline;
  if (outline.partial) {
    let whole = outline.part;
    for (let next = outline.next; next !== null;) {
      const more = await workspace.callAsVoice('result.read', { resultId: outline.resultId, offset: next });
      whole += more.part;
      next = more.next;
    }
    outlined = JSON.parse(whole);
  }
  assert.equal(outlined.results.length, 60);
  const pageRef = await workspace.callAsVoice('content.read', { ref: { kind: 'page', number: 1 } });
  assert((pageRef.partial ? pageRef.part : JSON.stringify(pageRef)).replace(/\s/g, '').includes('"number":1'), 'a page can be read by reference');
  await assert.rejects(workspace.callAsVoice('content.read', { ref: { kind: 'chapter', id: 'x' } }), /cannot read a reference of kind "chapter".*Kinds: page/);
  console.log('PASS long results come in parts, outline and page references work');
  // Workspace search: Ctrl+F from anywhere opens the bar; typing lists matches from every page;
  // arrow keys and Enter open one, which turns to its page and highlights the block.
  const key = (keyCode, modifiers = []) => {
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  };
  const typeText = (text) => { for (const keyCode of text) window.webContents.sendInputEvent({ type: 'char', keyCode }); };
  await call('page.show', { number: 1 });
  await js('document.activeElement?.blur(), getSelection().removeAllRanges()');
  key('F', [MOD]);
  await wait(() => js('!document.getElementById("search").hidden && document.activeElement === document.querySelector("#search input")'));
  const searchStarted = Date.now();
  typeText('zebra quokka');
  await wait(() => js('document.querySelector("#search .search-status")?.dataset.empty === "true"'));
  assert.match(await js('document.querySelector("#search .search-status").textContent'), /Nothing on any page matches “zebra quokka”/);
  await js('document.querySelector("#search input").select()');
  typeText('section 41');
  const listed = await wait(() => js('(() => { const items = [...document.querySelectorAll("#search .search-result")]; return items.length && items[0].textContent.includes("Section 41") ? items.map(item => item.textContent) : null })()'));
  assert(Date.now() - searchStarted < 5000, 'search answered in ' + (Date.now() - searchStarted) + 'ms');
  const blocksSearched = (await call('canvas.read', {})).blocks.length;
  assert(blocksSearched > 120, 'searched ' + blocksSearched + ' blocks');
  const target = (await call('canvas.search', { text: 'section 41' })).results[0];
  // (In a book of more chapters the entry begins with its chapter.)
  assert.match(listed[0], new RegExp('(^|· )Page ' + target.page + ' · '));
  key('Down');
  key('Up');
  // The highlight lasts a second: it is noted as it happens, so a slow machine's poll cannot miss it.
  // The block is known by its text.
  await js(`(() => { window.__highlighted = []; window.__highlightWatch?.disconnect();
    window.__highlightWatch = new MutationObserver(() => { for (const node of document.querySelectorAll('#canvas .block.highlight')) if (!window.__highlighted.includes(node.textContent)) window.__highlighted.push(node.textContent); });
    window.__highlightWatch.observe(document.getElementById('canvas'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }); })()`);
  key('Enter');
  await wait(() => js(`document.getElementById("search").hidden && window.__highlighted.some(text => /section 41/i.test(text))`), 8000).catch(async (error) => {
    const state = await js(`({ searchHidden: document.getElementById('search').hidden, focus: document.activeElement?.id || document.activeElement?.tagName, highlighted: window.__highlighted, blockShown: !!document.querySelector('[data-block-id=${JSON.stringify(target.blockId)}]'), results: document.querySelectorAll('#search .search-result').length, status: document.querySelector('#search .search-status')?.textContent })`);
    throw Error(error.message.slice(0, 60) + ': wanted block ' + target.blockId + ' on page ' + target.page + '; ' + JSON.stringify(state) + '; window page ' + (await js('document.getElementById("canvas").dataset.sheet')) + ', reader at block ' + (await call('canvas.read', {})).blockId);
  });
  await js('window.__highlightWatch.disconnect()');
  // The window turned to the page that holds it, and the host knows it is the page showing.
  assert(await js(`!!document.querySelector('#canvas [data-block-id=${JSON.stringify(target.blockId)}]')`), 'the block is on the page showing');
  await wait(async () => (await call('canvas.geometry', {})).measured && (await call('page.list', {})).find((page) => page.current)?.number === target.page);
  // Escape closes the bar and hands focus back; in a terminal Ctrl+F is the program's.
  key('F', [MOD]);
  await wait(() => js('!document.getElementById("search").hidden'));
  key('Escape');
  await wait(() => js('document.getElementById("search").hidden'));
  const terminalKeeps = await js(`(() => {
    const surface = Object.assign(document.createElement('div'), { className: 'xterm' });
    const field = document.createElement('textarea');
    surface.append(field); document.body.append(surface); field.focus();
    const press = (shiftKey) => { const event = new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ${MOD_FLAG}: true, shiftKey, bubbles: true, cancelable: true }); field.dispatchEvent(event); return [event.defaultPrevented, !document.getElementById('search').hidden]; };
    const plain = press(false); const shifted = press(true);
    document.querySelector('#search input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    surface.remove();
    return { plain, shifted };
  })()`);
  assert.deepEqual(terminalKeeps, { plain: [false, false], shifted: [true, true] });
  console.log('PASS Ctrl+F search over ' + blocksSearched + ' blocks: empty state, keyboard choice opens the page and highlights the block, Escape, terminal keeps Ctrl+F');
  // A scripted widget: its JavaScript runs in a frame of its own, draws there, and reaches the
  // workspace through the bridge with the tools of whoever made it (here, the voice assistant).
  const scripted = await workspace.callAsVoice('widget.create', { title: 'Scripted check', panelId: 'panel.widget.scripted', pinned: true, spec: { elements: [{ kind: 'html',
    html: '<p id="out" class="h-text">starting</p><button id="add" class="h-button">Add page</button>',
    script: [
      'const out = root.querySelector("#out");',
      'const show = async () => { const pages = await adam.call("page.list"); out.textContent = "pages:" + pages.length; };',
      'out.addEventListener("refresh", () => show());',
      'root.querySelector("#add").onclick = async () => { await adam.call("page.new"); await show(); await adam.setState({ status: "added" }); };',
      'adam.on("state", (state) => { root.dataset.status = state.status; });',
      'try { await adam.call("permissions.set", { commands: { voice: "allow" } }); } catch (error) { root.dataset.refused = error.message; }',
      'await show();',
    ].join('\n') }] } });
  assert.equal(scripted.created, true);
  const widgetFrame = await wait(() => window.webContents.mainFrame.framesInSubtree.find((frame) => frame.url.startsWith('adam-widget://frame/panel.widget.scripted/')));
  const inFrame = (source) => widgetFrame.executeJavaScript(source, true);
  // The page count is read fresh: the renderer may still be flowing the long text written above
  // onto more pages when the widget first asks. It is page.list's, as the widget's own is: the
  // pages the window shows.
  const pageCount = () => call('page.list', {}).then((pages) => pages.length);
  await wait(async () => {
    if ((await inFrame('document.querySelector("#out").textContent').catch(() => '')) === 'pages:' + await pageCount()) return true;
    await inFrame('document.querySelector("#out").dispatchEvent(new Event("refresh"))').catch(() => {});
    await delay(300);
  });
  assert.match(await inFrame('document.getElementById("root").dataset.refused'), /No permission for permissions\.set/, 'a widget has its author\'s tools, not the user\'s controls');
  assert.equal(await inFrame('(() => { try { return typeof window.parent.adam; } catch (error) { return "blocked"; } })()'), 'blocked', 'the frame cannot reach the page\'s bridge');
  const beforeClick = await pageCount();
  await inFrame('document.querySelector("#add").click()');
  await wait(() => pageCount().then((count) => count >= beforeClick + 1));
  // (Read fresh here too: the widget counted the pages the moment page.new answered, with the
  // empty page after the last that it turned to; the window may report its pages a little after.)
  let counted = '';
  await wait(async () => {
    counted = (await inFrame('document.querySelector("#out").textContent + "|" + document.getElementById("root").dataset.status').catch(() => '')) + ' / pages:' + await pageCount() + '|added';
    if (counted.split(' / ')[0] === counted.split(' / ')[1]) return true;
    await inFrame('document.querySelector("#out").dispatchEvent(new Event("refresh"))').catch(() => {});
    await delay(300);
  }).catch((error) => { throw Error(error.message + ' — the widget showed / the window has: ' + counted); });
  // The page turned and the canvas was laid out again; the frame was moved, not reloaded.
  assert.equal(window.webContents.mainFrame.framesInSubtree.find((frame) => frame.url.startsWith('adam-widget://frame/panel.widget.scripted/')), widgetFrame, 'the widget kept running through a re-render');
  await call('widget.close', { panelId: scripted.panelId });
  console.log('PASS scripted widget renders, calls the workspace with its author\'s tools, follows its state');
  await require('./context-check.cjs').verifyContextLinks({ js, call, workspace, wait });
  await require('./libraries-check.cjs').verifyLibraries({ window, call, workspace, wait });
  const effect = await call('ui.effect', {
    target: { canvasId: 'workspace', element: { kind: 'panel', id: 'panel.voice' } },
    action: 'highlight',
    ack: true,
  });
  assert.equal(effect.outcome, 'applied');
  const terminal = await call('terminal.open', {});
  await call('terminal.write', {
    ...{ sessionId: terminal.sessionId },
    text: require('./shell-text.cjs').typedSum,
  });
  await wait(() =>
    call('terminal.read', { sessionId: terminal.sessionId }).then((r) => /\b63\b/.test(r.text)),
  );
  await call('terminal.resize', { sessionId: terminal.sessionId, cols: 62, rows: 18 });
  await call('terminal.stop', { sessionId: terminal.sessionId });
  console.log('PASS addressed effect acknowledgement and interactive PTY');
  const page = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<title>Target</title><h1>Browser evidence</h1>');
  });
  page.listen(0, '127.0.0.1');
  await once(page, 'listening');
  try {
    const { sessionId } = await call('browser.open', {
      url: 'http://127.0.0.1:' + page.address().port,
      bounds: { x: 10, y: 10, width: 320, height: 180 },
    });
    const info = await call('browser.inspect', { sessionId });
    assert.deepEqual(info.headings, ['Browser evidence']);
    await call('browser.devtools', { sessionId });
    await call('browser.close', { sessionId });
  } finally {
    page.close();
  }
  console.log('PASS isolated browser inspection and DevTools');
  // The browser workflow in a chapter of its own, as when it runs alone: the chapter showing is
  // full of the long text above by now.
  {
    const before = (await call('canvas.read', {})).chapterId;
    const own = (await call('chapter.create', { title: 'Browser workflow' })).chapterId;
    await call('canvas.write', { markdown: 'Before the browser.\n\nKeep this paragraph on its page.' });
    await require('./browser-workflow-check.cjs').verifyBrowserWorkflow({ window, workspace, browser, wait });
    await call('chapter.open', { chapterId: before });
    await call('chapter.delete', { chapterId: own });
  }
  // Electron's own executable runs the bridge as Node, so a packaged app needs no Node installed.
  const client = spawn(
    process.execPath,
    [path.join(__dirname, '../integrations/mcp-client.cjs'), workspace.api.descriptor],
    { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
  );
  const lines = createInterface({ input: client.stdout })[Symbol.asyncIterator]();
  async function rpc(id, method, params) {
    client.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    return JSON.parse((await lines.next()).value);
  }
  try {
    assert(
      (
        await rpc(1, 'initialize', {
          protocolVersion: '2025-06-18',
          clientInfo: { name: 'smoke', version: '1' },
          capabilities: {},
        })
      ).result.capabilities.tools,
    );
    const answer = await rpc(2, 'tools/call', { name: 'sources.list', arguments: {} });
    assert(JSON.parse(answer.result.content[0].text).some((s) => s.id === 'workspace.processes'));
    assert(
      (
        await rpc(3, 'tools/call', {
          name: 'terminal.write',
          arguments: { sessionId: 'x', text: 'x' },
        })
      ).error,
    );
  } finally {
    client.stdin.end();
  }
  console.log('PASS real MCP stdio round-trip and scope rejection');
  await require('./moves-check.cjs').verifyMoves({ window, call });
  await require('./moves-check.cjs').verifyBookDelete({ window, call, books: workspace.books });
  await verifyBooks({ window, js, call, stateDir, workspace });
  if (process.argv.includes('--verify-hardware')) {
    if (process.env.ADAM_FAKE_MEDIA === '1')
      throw Error('Hardware check requires real media devices');
    const observation = await js(`(async()=>{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true})
      const ctx=new AudioContext()
      try {
        await ctx.resume()
        const analyser=ctx.createAnalyser()
        ctx.createMediaStreamSource(stream).connect(analyser)
        let peak=0
        const wave=new Float32Array(analyser.fftSize)
        for(let i=0;i<15;i++){
          await new Promise(r=>setTimeout(r,40))
          analyser.getFloatTimeDomainData(wave)
          for(const sample of wave)peak=Math.max(peak,Math.abs(sample))
        }
        const tone=ctx.createOscillator(),gain=ctx.createGain()
        gain.gain.value=0.012
        tone.connect(gain).connect(ctx.destination);tone.start();tone.stop(ctx.currentTime+0.15)
        await new Promise(r=>tone.onended=r)
        return {input:stream.getAudioTracks()[0].label,peak,outputChannels:ctx.destination.channelCount,sampleRate:ctx.sampleRate}
      } finally {stream.getTracks().forEach(t=>t.stop());await ctx.close()}
    })()`);
    assert(observation.peak > 0 && observation.outputChannels > 0);
    console.log('PASS real microphone and local output path', JSON.stringify(observation));
  }
  await require('./mcp-check.cjs').verifyMcp({ js, workspace, call, stateDir });
  if (model) {
    let child;
    const observe = (run) => {
      if (run.role === 'worker') child = run;
    };
    workspace.agents.on('added', observe);
    try {
      const resultPromise = workspace.coordinate('Write one brief sentence about the sky.');
      resultPromise.catch(() => {});
      await wait(() => child, 120000);
      // A run works in the background; its panel opens when someone asks to see it.
      await call('agent.show', { runId: child.runId });
      await wait(
        () =>
          call('canvas.read', {}).then((d) =>
            d.panels.some((p) => p.config?.runId === child.runId),
          ),
        10000,
      );
      // New page: a new canvas, on a page of its own, which the window turns to.
      const pagesBefore = await js(`document.querySelectorAll('#pages ol button[data-page]').length`);
      await js('document.querySelector("[aria-label=\'New page\']").click()');
      await wait(() => js(`document.querySelectorAll('#pages ol button[data-page]').length === ${pagesBefore} + 1 && document.querySelector('#pages [aria-current=page]')?.dataset.canvasStart === 'true'`));
      await js(`document.activeElement?.blur?.(); true`);
      const result = await resultPromise;
      assert(result.output.trim().length > 0);
      assert.equal(workspace.agents.get(result.runId).state, 'complete');
      const snapshot = workspace.agents.snapshot(result.chatUri);
      assert(snapshot.state.turns.length);
      console.log(
        'PASS a helper on the routed provider (' + (await call('models.read', {})).routes.worker.provider + ') completed: AHP output, page turn, result',
        result.runId,
      );
    } finally {
      workspace.agents.off('added', observe);
    }
  }
}
// Click inside the rendered text so the menu receives the same target as it does from a pointer.
async function verifyContextCopy(js, clipboard) {
  for (const [label, selected] of [['Copy', true], ['Copy text', false]]) {
    clipboard.writeText('stale');
    await wait(() => js(`(() => {
      const block = [...document.querySelectorAll('#canvas .block')].find(node => node.textContent.includes('Durable formatted document'));
      if (!block?.textContent) return false;
      const range = document.createRange();
      range.selectNodeContents(block);
      const rect = [...range.getClientRects()].find(box => box.width > 0 && box.height > 0);
      if (!rect) return false;
      const selection = getSelection();
      selection.removeAllRanges();
      if (${selected}) selection.addRange(range);
      block.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true,
        clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 }));
      const item = [...document.querySelectorAll('#context button')].find(node => node.firstChild?.textContent === ${JSON.stringify(label)});
      if (!item) return false;
      item.click();
      return true;
    })()`));
    await wait(() => clipboard.readText().includes('Durable formatted document'));
  }
  console.log('PASS context-menu Copy reaches the clipboard for a selection and for a block');
}

// Themes (ui/DESIGN.md, "Theme contract"): live changes preserve text contrast, focus,
// synced widget frame themes and keyboard menu navigation.
async function verifyThemes({ window, js, call }) {
  const { acceptance, menuKeys } = require('./theme-acceptance.cjs');
  const key = async (keyCode) => { window.webContents.sendInputEvent({ type: 'keyDown', keyCode }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode }); };
  window.focus();
  window.webContents.focus();
  await wait(() => js('document.hasFocus()'));
  const frameClasses = async () => Promise.all(window.webContents.mainFrame.framesInSubtree
    .filter((frame) => frame.url.startsWith('adam-widget:')).map((frame) => frame.executeJavaScript('document.documentElement.className').catch(() => null)));
  const report = await acceptance({ js, key, configure: async (patch) => {
    await call('workspace.configure', patch);
    // A scripted widget frame follows the page, palette included.
    const wanted = (classes) => classes.split(' ').includes('theme-' + patch.theme) && (patch.palette ? classes.split(' ').includes('palette-' + patch.palette) : !/\bpalette-/.test(classes));
    await wait(async () => (await frameClasses()).every((classes) => classes === null || wanted(classes)), 5000);
  } });
  const keys = await menuKeys({ js, key });
  await assert.rejects(call('workspace.configure', { theme: 'nope' }), /No theme nope/);
  // A palette is its theme's: one the theme lacks is refused, and another theme starts in its own.
  await assert.rejects(call('workspace.configure', { palette: 'olive' }), /has no palettes/);
  await call('workspace.configure', { theme: 'spool', palette: 'olive' });
  assert.equal((await call('workspace.configure', { theme: 'dark' })).palette, '');
  assert.equal((await call('workspace.config', {})).theme, 'dark');
  console.log('PASS themes: ' + Object.entries(report).map(([name, r]) => name + ' (' + r.texts + ' texts, ' + r.focusStops + ' focus stops)').join(', ') +
    ' switched live with no element changed, contrast and focus held, frames followed; menu keys reached the ' + keys.submenuRow + ' submenu and back');
}

// Choose and clear a selection's colour through the page menu.
async function verifyTextColour({ window, js, call, clipboard }) {
  const mouse = (type, button, { x, y }) => window.webContents.sendInputEvent({ type, button, x: Math.round(x), y: Math.round(y), clickCount: 1 });
  const click = async (button, point) => { mouse('mouseDown', button, point); mouse('mouseUp', button, point); };
  const target = 'formatted';
  // Select the word, and say where it is on screen.
  const select = () => js(`(()=>{
    const block=[...document.querySelectorAll('#canvas .block')].find(node=>node.textContent.includes('Durable formatted document'))
    const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT); let text
    while((text=walker.nextNode())&&!text.nodeValue.includes(${JSON.stringify(target)}));
    const at=text.nodeValue.indexOf(${JSON.stringify(target)}); const range=document.createRange()
    range.setStart(text,at); range.setEnd(text,at+${target.length})
    getSelection().removeAllRanges(); getSelection().addRange(range)
    const box=range.getBoundingClientRect(); return { x: box.x+box.width/2, y: box.y+box.height/2 }
  })()`);
  const swatch = (name) => js(`(()=>{const node=document.querySelector('#context .swatch[title=${JSON.stringify(name)}]'); if(!node||document.getElementById('context').hidden) return null; const box=node.getBoundingClientRect(); return { x: box.x+box.width/2, y: box.y+box.height/2, checked: node.getAttribute('aria-checked'), label: node.getAttribute('aria-label'), role: node.getAttribute('role') }})()`);
  const blockRuns = async () => {
    const doc = await call('canvas.read', {});
    return doc.blocks.find((block) => block.runs.map((run) => run.text).join('').includes('Durable formatted document'))?.runs ?? [];
  };
  let point = await select();
  await click('right', point);
  await wait(() => swatch('Blue'));
  const offered = await swatch('Blue');
  assert.equal(offered.label, 'Blue');
  assert.equal(offered.role, 'menuitemradio');
  assert.equal((await swatch('Default')).checked, 'true', 'uncoloured text has Default checked');
  await click('left', offered);
  await wait(() => blockRuns().then((runs) => runs.some((run) => run.text === target && run.color === 'blue')));
  assert.equal(await js('getSelection().toString()'), target, 'the selection is kept');
  const runs = await blockRuns();
  assert.ok(runs.every((run) => run.text === target ? run.color === 'blue' : !run.color), JSON.stringify(runs));
  // Copying the coloured text gives its plain text.
  clipboard.writeText('stale');
  await js(`document.execCommand('copy')`);
  await wait(() => clipboard.readText() === target);
  window.reload();
  await wait(() => js(`(()=>{const node=document.querySelector('#canvas .block [data-color="blue"]'); return !!node && node.textContent===${JSON.stringify(target)} && getComputedStyle(node).color==='rgb(108, 171, 255)'})()`).catch(() => false));
  // After the reload the menu shows the colour as the selection's, and Default takes it away again.
  point = await select();
  await click('right', point);
  await wait(() => swatch('Blue').then((found) => found?.checked === 'true'));
  await click('left', await swatch('Default'));
  await wait(() => blockRuns().then((runs) => runs.length && runs.every((run) => !run.color)));
  // Coloured again for the rest of the checks to carry along, and for the export.
  point = await select();
  await click('right', point);
  await wait(() => swatch('Purple'));
  await click('left', await swatch('Purple'));
  await wait(() => blockRuns().then((runs) => runs.some((run) => run.color === 'purple')));
  const read = await call('page.read', {});
  assert.ok(read.blocks.some((block) => block.markdown?.includes('[formatted]{color=purple}')), JSON.stringify(read.blocks));
  console.log('PASS text colour: right-click a selection, pick a swatch, kept with the selection, in the document after a reload, removed with Default, read back as [text]{color=purple}');
}

async function verifyHelperRuns({ workspace, call }) {
  const seen = { requests: 0, holding: false, aborted: false };
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { messages, tools } = JSON.parse(body);
    seen.requests += 1;
    seen.tools = tools?.map((tool) => tool.function.name);
    // Usage as OpenAI reports it: the second request of the loop reuses the first one's prefix.
    seen.bodies = [...(seen.bodies ?? []), body];
    const reused = seen.bodies.length > 1 && body.startsWith(seen.bodies.at(-2).slice(0, -2)) ? 1024 : 0;
    const reply = (message) => response.end(JSON.stringify({ choices: [{ message }],
      usage: { prompt_tokens: 1500, completion_tokens: 9, prompt_tokens_details: { cached_tokens: reused } } }));
    if (messages.some((message) => message.role === 'user' && message.content.startsWith('Hold'))) {
      seen.holding = true;
      response.on('close', () => { if (!response.writableFinished) seen.aborted = true; });
      return;
    }
    if (messages.at(-1).role === 'tool') return reply({ role: 'assistant', content: 'Wrote the line. ' + messages.at(-1).content.slice(0, 40) });
    reply({ role: 'assistant', content: null, tool_calls: [{ id: 'call-1', type: 'function',
      function: { name: 'canvas_write', arguments: JSON.stringify({ markdown: 'Helper line from the stand-in provider' }) } }] });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const before = (await call('models.read', {})).routes.worker;
  try {
    await call('models.save', { providers: { openai: { baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1', apiKey: 'stand-in' } },
      routes: { worker: { provider: 'openai', model: 'stand-in' } } });
    const run = await call('agent.dispatch', { prompt: 'Write one line on the canvas.' });
    const done = await wait(() => {
      const current = workspace.agents.get(run.runId);
      if (['error', 'cancelled'].includes(current.state)) throw Error('Helper run ' + current.state + ': ' + current.error);
      return current.state === 'complete' && current;
    }, 30000);
    assert.match(done.output, /^Wrote the line\./);
    assert(seen.tools.includes('canvas_write'), 'the run\'s tools reach the provider as functions');
    assert.deepEqual(done.tools.map((tool) => [tool.toolName, tool.success]), [['workspace.recent', true], ['canvas.write', true]]);
    const blocks = (await call('canvas.read', {})).blocks;
    assert(JSON.stringify(blocks).includes('Helper line from the stand-in provider'), 'the tool call wrote to the canvas');
    const events = (await call('agent.logs', { runId: run.runId, stream: 'events' })).entries.map((entry) => entry.text);
    assert(events.some((text) => text.startsWith('Started worker in Adam\'s own process on openai')));
    assert(events.some((text) => text.startsWith('Tool call canvas.write')));
    assert((await call('agent.logs', { runId: run.runId, stream: 'output' })).entries.length > 0);
    const diagnosis = await call('agent.diagnose', { runId: run.runId });
    assert.deepEqual([diagnosis.stage, diagnosis.ranOn, diagnosis.toolCalls], ['finished', 'openai, in Adam\'s own process', 1]);
    assert.equal('cleanup' in diagnosis, false);
    // Each request of the loop was measured, counts only, and is readable by the cache.metrics tool.
    const cache = (await call('cache.metrics', { route: 'openai' })).groups.find((group) => group.kind === 'tool-loop');
    assert.deepEqual([cache.requests, cache.hits, cache.countersMissing, cache.models], [2, 1, 0, ['stand-in']]);
    assert(!JSON.stringify(await call('cache.metrics', {})).includes('Helper line'), 'no prompt or tool text in the metrics');
    const access = await call('access.report', { agent: 'worker' });
    assert.match(access.description, /one run in Adam's own process, completed by the provider its model is on \(openai by default\)/);
    assert.equal(access.tools.some((tool) => tool.tool === 'model.complete'), false);
    // Cancelled mid-completion: the run ends at once and its request to the provider is aborted.
    const held = await call('agent.dispatch', { prompt: 'Hold until cancelled.' });
    await wait(() => seen.holding, 15000);
    const stopped = await call('agent.cancelHandoff', { runId: held.runId, turnId: held.turnId });
    assert.equal(stopped.state, 'cancelled');
    await wait(() => seen.aborted, 5000);
    const sessions = await call('agent.sessions', {});
    assert(JSON.stringify(sessions).includes(held.runId));
    console.log('PASS helper runs in the host: tool call through the broker, answer and log recorded, append-only prefix measured in cache.metrics, cancellation aborts the provider request, access report and diagnosis');
  } finally {
    await call('models.save', { routes: { worker: before }, providers: { openai: { apiKey: '-' } } }).catch(() => {});
    server.close();
  }
}
// The voice widget's log: oldest first with the newest at the foot, following new lines,
// staying put while scrolled back, and expanding (kept with the widget through a reload).
async function verifyVoiceLog({ window, js, call }) {
  const mark = (label) => window.webContents.send('voice:event', { kind: 'mark', label });
  const log = () => js(`(()=>{const log=document.querySelector('.voice-log');const newer=document.querySelector('.voice-log-newer');
    return {expanded:log.dataset.expanded,height:log.clientHeight,top:log.scrollTop,rest:log.scrollHeight-log.scrollTop-log.clientHeight,
      last:log.lastElementChild?.textContent,first:log.firstElementChild?.textContent,count:log.children.length,newer:newer.hidden?'':newer.textContent,
      follow:document.querySelector('.voice-control').dataset.follow}})()`);
  const menu = (label) => js(`(async()=>{const v=document.querySelector('.panel.voice');const r=v.getBoundingClientRect();
    v.querySelector('canvas').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.x+r.width/2,clientY:r.y+8}));
    // The menu lists the conversation's context links, which it asks the host for first.
    for (let n = 0; n < 40; n++) {
      const item=[...document.querySelectorAll('#context button')].find(b=>b.textContent===${JSON.stringify(label)});
      if (item) { item.click(); return }
      await new Promise(r=>setTimeout(r,50));
    }
    throw Error('The voice menu has no ' + ${JSON.stringify(label)})})()`);
  for (let i = 1; i <= 40; i++) mark(i % 4 ? 'Tool · step ' + i : 'Helper answered · Reply ' + i + ', said aloud and kept in the log.');
  await wait(() => log().then((v) => v.last === 'Reply 40, said aloud and kept in the log.'));
  let state = await log();
  assert(state.first.startsWith('Reply 4,') && state.rest <= 1, 'oldest first, newest in view: ' + JSON.stringify(state));
  const compactHeight = state.height;
  await js(`(()=>{const log=document.querySelector('.voice-log');log.scrollTop=0;log.dispatchEvent(new Event('scroll'))})()`);
  for (let i = 41; i <= 43; i++) mark('Helper answered · Reply ' + i + ' arrived while reading.');
  await wait(() => log().then((v) => v.newer === '3 newer'));
  state = await log();
  assert(state.top === 0 && state.follow === 'false', 'scrolled back stays put: ' + JSON.stringify(state));
  await js(`document.querySelector('.voice-log-newer').click()`);
  await wait(() => log().then((v) => v.rest <= 1 && v.follow === 'true' && !v.newer));
  await menu('Expand log');
  await wait(() => log().then((v) => v.expanded === 'true' && v.height > compactHeight * 2 && v.rest <= 1));
  // The expanded state is kept with the widget, so it holds through a reload.
  await wait(() => call('canvas.read', {}).then((doc) => JSON.stringify(doc).includes('"logExpanded":true')));
  window.reload();
  await wait(() => js('document.querySelector(".voice-log")?.dataset.expanded').catch(() => null).then((v) => v === 'true'));
  await js(`document.querySelector('.voice-log-collapse').click()`);
  await wait(() => log().then((v) => v.expanded === 'false'));
  console.log('PASS voice log order, following, scroll-back, expansion kept through a reload');
}

// Books and chapters through the footer controls, as the user reaches them: the chapter selector
// for chapters, the book control for the book. Run twice on the same state folder, the second run
// also checks that the first run's chapter came back. Each book is a whole workspace of its own:
// opening one reloads the window on it. Names are typed in place, with the window's own keys.
async function verifyBooks({ window, js, call, stateDir, workspace }) {
  const books = workspace.books;
  // A run before this one, on the same state, left its chapter in some book: it must be there.
  const opened = (await call('chapter.list', {})).bookId;
  for (const book of (await call('book.list', {})).books.filter((item) => !item.protected)) {
    await call('book.open', { bookId: book.bookId });
    const earlier = (await call('chapter.list', {})).chapters.find((chapter) => chapter.title === 'Verified chapter');
    if (!earlier) continue;
    await call('chapter.open', { chapterId: earlier.chapterId });
    assert((await call('page.read', {})).blocks.some((block) => block.text.includes('Kept across a restart')));
    await call('chapter.open', { number: 1 });
    console.log('PASS chapters and their pages are restored when the workspace reopens');
  }
  await call('book.open', { bookId: opened });
  await wait(() => js('!!document.getElementById("chapter")'));
  const chapterLabel = () => js('document.getElementById("chapter")?.textContent');
  // The numbers in the strip: the window's pages, which is what page.list lists.
  const pageCount = () => js('document.querySelectorAll("#pages ol button[data-page]").length');
  const menuEntry = (label) => js(`(()=>{const item=[...document.querySelectorAll('#context button')].find(node=>node.firstChild?.textContent===${JSON.stringify(label)}); if(!item) return false; item.click(); return true})()`);
  // Opening another book reloads the window: the controls are there once it has loaded the book.
  // openMenu: the book's menu; openChapters: the chapter list.
  const opener = (id) => async () => {
    await wait(() => js(`!!document.getElementById(${JSON.stringify(id)}) && !document.getElementById("dialog").open`).catch(() => false));
    await js(`document.getElementById(${JSON.stringify(id)}).click()`);
  };
  const openMenu = opener('book');
  const openChapters = opener('chapter');
  // A name typed into the field that took an entry's place, and Enter.
  const nameIt = async (name) => {
    await wait(() => js('document.activeElement?.matches("input.naming")'));
    window.webContents.focus();
    for (const keyCode of name) window.webContents.sendInputEvent({ type: 'char', keyCode });
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  };
  // The footer as it is once the book that just reopened is drawn: as many page numbers as the
  // chapter has pages (read a moment too early, the strip is still the one before).
  const startPages = await wait(async () => { const shown = await pageCount(); return shown > 0 && shown === (await call('page.list', {})).length && shown; });
  const startTitle = await chapterLabel();
  await openChapters();
  await wait(() => menuEntry('New chapter'));
  await nameIt('Verified chapter');
  await wait(async () => (await chapterLabel()) === 'Verified chapter' && (await pageCount()) === 1);
  await call('canvas.write', { markdown: 'Kept across a restart' });
  await wait(() => js('document.body.innerText.includes("Kept across a restart")'));
  const listed = await call('chapter.list', {});
  const mine = listed.chapters.find((chapter) => chapter.current);
  const found = await call('canvas.search', { text: 'Kept across a restart' });
  assert(found.results.some((result) => result.chapter === mine.number), 'search reports the chapter of a match');
  // Back to the first chapter from the list: the footer shows its pages again.
  await openChapters();
  await wait(() => menuEntry(startTitle));
  // Its pages, as the book has them now: a page of it that overflows in this window's fonts is
  // continued on a new page when it is shown again, so the count may have grown by then.
  await wait(async () => (await chapterLabel()) === startTitle && (await pageCount()) >= startPages && (await pageCount()) === (await call('page.list', {})).length).catch(async (error) => {
    throw Error(error.message + ' — ' + JSON.stringify({ label: await chapterLabel(), startTitle, shown: await pageCount(), startPages, chapters: (await call('chapter.list', {})).chapters,
      menu: await js(`document.getElementById('context').hidden ? null : [...document.querySelectorAll('#context button')].map(b => b.textContent).slice(0, 12)`), message: await js('document.getElementById("message").textContent') }));
  });
  // A book of its own, and back, from the book menu: only the user switches books.
  const original = (await call('book.list', {})).books.find((item) => item.current);
  await openMenu();
  await wait(() => menuEntry('New book'));
  await nameIt('Verify book');
  await wait(async () => (await chapterLabel()) === 'Chapter 1' && (await pageCount()) === 1 && !(await js('document.body.innerText.includes("Kept across a restart")')));
  const book = (await call('book.list', {})).books.find((item) => item.current);
  assert.equal(book.title, 'Verify book');
  // No agent can: the voice's own call of a book tool gets the registry's answer, and nothing switches.
  for (const name of ['book.open', 'book.create', 'book.import', 'book.lock'])
    await assert.rejects(workspace.callAsVoice(name, { bookId: original.bookId }), new RegExp('Unknown operation ' + name.replace('.', '\\.')));
  assert.equal((await call('book.list', {})).books.find((item) => item.current).bookId, book.bookId);
  // The process law in the real app: a shell widget's process and its grandchild are gone once
  // the book they belong to is closed (here: switched away from).
  const shellText = require('./shell-text.cjs');
  const started = await call('shell.run', { command: shellText.tree, title: 'Process law check', show: true });
  const pids = await wait(async () => {
    const found = Object.fromEntries([...(await call('shell.read', { processId: started.processId })).text.matchAll(/(BG|SH)=(\d+)/g)].map(([, k, v]) => [k, Number(v)]));
    return shellText.treeNames.every((name) => found[name]) && { BG: found.SH, ...found };
  }, 60000);
  const running = shellText.running;
  assert(running(pids.SH) && running(pids.BG), 'the shell and what it started run while the book is open');
  assert((await call('canvas.read', {})).panels.some((panel) => panel.kind === 'shell' && panel.config.processId === started.processId), 'it has its shell widget');
  const index = (await call('book.list', {})).books.findIndex((item) => item.bookId === original.bookId);
  await openMenu();
  await wait(() => js(`(()=>{const item=[...document.querySelectorAll('#context menu[aria-label="Switch to"] button')][${index}]; if(!item) return false; item.click(); return true})()`));
  await wait(async () => (await chapterLabel()) === startTitle);
  assert.equal((await call('book.list', {})).books.find((item) => item.current).bookId, original.bookId);
  await wait(() => !running(pids.SH) && !running(pids.BG), 5000);
  console.log('PASS footer controls: a new chapter named in place, its own pages, back again; search names the chapter; books switch from the book menu only; a shell widget\'s process tree ended with its book');
  // Export from the right-click menu: the form asks what and in which format; the check's save
  // dialog stands in with a file in the isolated state folder.
  // The page has no menu until the book just switched to is loaded: asked for until it opens.
  await wait(async () => {
    if (await menuEntry('Export…')) return true;   // found and chosen
    await js(`(()=>{const box=document.getElementById('canvas').getBoundingClientRect(); document.getElementById('canvas').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:box.right-30,clientY:box.bottom-30}))})()`);
    return false;
  });
  await wait(() => js('document.getElementById("dialog").open'));
  await js(`(()=>{const [what, format]=document.querySelectorAll('#dialog select'); what.value='chapter'; format.value='pdf'; document.getElementById('dialog-form').requestSubmit()})()`);
  const exported = await wait(() => js('(document.getElementById("message").textContent.match(/^Exported to (.+)$/) || [])[1] || ""'), 60000);
  assert.equal(fs.readFileSync(exported).subarray(0, 5).toString(), '%PDF-', 'a PDF was printed');
  const markdown = await call('document.export', { what: 'book', format: 'markdown' });
  assert(fs.readFileSync(markdown.saved, 'utf8').includes('# ' + startTitle), 'the book export has its chapters');
  const html = await call('document.export', { what: 'page', format: 'html' });
  assert(fs.readFileSync(html.saved, 'utf8').startsWith('<!doctype html>'));
  console.log('PASS export from the page menu to PDF, and Markdown and HTML through the tool');
  // Each book is one file in the library folder; the library holds the list and nothing else.
  const libraryDir = books.library.dir;
  for (const name of fs.readdirSync(libraryDir)) assert(name === 'library.json' || name.endsWith('.librorum') || name.endsWith('.librorum-wal'), 'only book files and the list: ' + name);
  console.log('PASS each book is one file in the library folder: ' + fs.readdirSync(libraryDir).filter((name) => name.endsWith('.librorum')).length + ' books');
  await verifyPasswords({ js, call, stateDir, menuEntry, openMenu, home: original.bookId, workspace });
  // A later run on this state starts in an empty book, as the checks before this one expect.
  await call('book.create', { title: 'Verify run' });
}

// A password-protected book: set, locked, unlocked, changed and removed from the footer menu. The
// whole book is sealed while it is closed: text written into it, spoken into the voice memory and
// recorded in its journal is nowhere under the state folder once it is locked, and its runtime
// folder is gone. Its password stays set, so the next run on this state reopens it locked. Then a
// page with a widget and a saved login are imported from it, through the menu, into another book.
async function verifyPasswords({ js, call, stateDir, menuEntry, openMenu, home, workspace }) {
  const books = workspace.books;
  const bookFile = require('../books/librorum-file.cjs');
  const PASSWORD = 'verify-pass-2';
  const SECRET = 'Sealed whole: periwinkle harmonium';
  const fill = (values) => js(`(()=>{const inputs=[...document.querySelectorAll('#dialog input')]; ${JSON.stringify(values)}.forEach((value,index)=>{inputs[index].value=value}); document.querySelector('#dialog .error').textContent=''; document.getElementById('dialog-form').requestSubmit()})()`);
  const dialogError = () => js('document.getElementById("dialog").open && document.querySelector("#dialog .error").textContent');
  const locked = () => js('!!document.querySelector(".book-locked") && document.querySelectorAll("#pages ol li").length === 0').catch(() => false);
  const shows = (text) => js(`document.body.innerText.includes(${JSON.stringify(text)})`).catch(() => false);
  const unlockWith = async (password) => {
    await wait(() => js('!!document.querySelector(".book-locked button")').catch(() => false));
    await js('document.querySelector(".book-locked button").click()');
    await wait(() => js('document.getElementById("dialog").open'));
    await fill([password]);
  };
  // Every file under the state folder (the app's profile included) and the runtime folders.
  const grep = (dir, text) => fs.readdirSync(dir, { recursive: true }).map((name) => path.join(dir, String(name)))
    .filter((file) => { try { return fs.statSync(file).isFile(); } catch { return false; } })
    .filter((file) => { try { return fs.readFileSync(file).includes(Buffer.from(text)); } catch { return false; } });
  const earlier = (await call('book.list', {})).books.find((book) => book.title === 'Sealed book');
  if (earlier) {
    assert(earlier.protected && earlier.locked, 'a protected book is locked after a restart');
    await call('book.open', { bookId: earlier.bookId });
    await wait(locked);
    await unlockWith(PASSWORD);
    await wait(() => shows('Sealed text'), 30000);
    assert((await call('canvas.search', { text: 'periwinkle' })).matches >= 1, 'everything it had is back');
    console.log('PASS a protected book reopens locked after a restart and unlocks with its password, whole');
    await call('book.lock', {});
    // The session purge runs on every run of the check, on a book of its own, removed after.
    const purged = await call('book.create', { title: 'Sessions purged' });
    await verifySessionPurge({ call, stateDir, books });
    await call('book.removePassword', { current: 'temporary' });
    await call('book.open', { bookId: home });
    await call('book.delete', { bookId: purged.bookId });
    return;
  }
  const book = await call('book.create', { title: 'Sealed book' });
  await call('canvas.write', { markdown: 'Sealed text' });
  await call('widget.create', { title: 'Sealed widget', spec: { elements: [{ kind: 'text', key: 'note', text: 'kept with its page' }] } });
  await call('wallet.save', { name: 'Sealed login', kind: 'login', username: 'reader', secret: 'sealed-login-value', allow: ['browser:https://example.com'], site: 'https://example.com' });
  // The secret in a chapter of its own, so that the first chapter can be imported without it.
  const first = (await call('canvas.read', {})).chapterId;
  await call('chapter.create', { title: 'Sealed second chapter' });
  await call('canvas.write', { markdown: SECRET });
  await call('chapter.open', { chapterId: first });
  await openMenu();
  await wait(() => menuEntry('Set password…'));
  await wait(() => js('document.getElementById("dialog").open'));
  await fill(['verify-pass', 'verify-pass']);
  await wait(async () => (await call('book.list', {})).books.find((item) => item.bookId === book.bookId).protected, 60000);
  const entry = books.library.entry(book.bookId);
  assert.equal(bookFile.kindOf(entry.file), 'sealed');
  assert.deepEqual(fs.readdirSync(path.dirname(entry.file)).filter((name) => name.startsWith(book.bookId)), [book.bookId + '.librorum'], 'only the sealed file is in the library folder');
  const runtimeDir = path.join(books.library.runtime.dir, book.bookId);
  // While open its plaintext is in the runtime folder where that is memory-backed (Linux), and in
  // Adam's memory only where it is not (Windows; ADAM_RUNTIME_MEMORY=0 here).
  if (books.library.inMemory) {
    assert.equal(books.current.session.inMemory, true, 'the protected book is held in memory');
    assert(!fs.existsSync(path.join(runtimeDir, 'book.sqlite')), 'no decrypted file in the runtime folder: ' + runtimeDir);
  } else assert(fs.existsSync(path.join(runtimeDir, 'book.sqlite')), 'while open, its plaintext is in the runtime folder: ' + runtimeDir);
  // Into its voice memory and journal, as a call and the live store record them.
  await wait(() => shows('Sealed text'), 30000);
  workspace.voiceMemory.record({ call: 'verify-call', role: 'user', text: SECRET });
  await workspace.callAsVoice('memory.remember', { text: 'Remember: ' + SECRET });
  workspace.sources.publish({ id: 'node-host', kind: 'host' }, { type: 'voice.state', subject: { kind: 'panel', id: 'panel.voice' }, scope: { workspaceId: 'workspace' }, payload: { heard: SECRET } });
  assert.match(JSON.stringify(await call('changes.search', { text: 'periwinkle' })), /periwinkle/, 'the journal has it while the book is open');
  if (books.library.inMemory) {
    await books.current.session.sealNow();
    assert.deepEqual(grep(books.library.runtime.root.dir, 'periwinkle'), [], 'held in memory: while open and after a seal, nothing of it is in the runtime folders');
  }
  // Lock it from the menu: the pages go, tools say it is locked, and nothing of it is left in the clear.
  await openMenu();
  await wait(() => menuEntry('Lock now'));
  await wait(locked, 30000);
  await assert.rejects(call('canvas.search', { text: 'Sealed' }), /is locked/);
  await assert.rejects(call('canvas.write', { markdown: 'x' }), /is locked/);
  assert.deepEqual(grep(stateDir, 'periwinkle'), [], 'locked: the text is nowhere under the state folder');
  assert.deepEqual(grep(stateDir, 'Sealed text'), [], 'nor the document\'s other text');
  assert.deepEqual(grep(stateDir, 'sealed-login-value'), [], 'nor the saved login');
  assert.equal(fs.existsSync(runtimeDir), false, 'the runtime folder is gone after the lock');
  assert.deepEqual(grep(books.library.runtime.dir, 'periwinkle'), [], 'nor in any runtime folder');
  console.log('PASS locked: the book\'s text, voice memory, journal and wallet are nowhere in the clear under ' + stateDir + ' or the runtime folder, which is gone');
  await unlockWith('wrong password');
  await wait(async () => String(await dialogError()).includes('Wrong password'), 30000);
  assert(await locked(), 'a wrong password leaves it locked');
  await fill(['verify-pass']);
  await wait(() => shows('Sealed text'), 30000);
  assert.match(JSON.stringify(await call('changes.search', { text: 'periwinkle' })), /periwinkle/, 'its journal came back with it');
  // A new password from the menu; the old one stops working.
  await openMenu();
  await wait(() => menuEntry('Change password…'));
  await wait(() => js('document.getElementById("dialog").open'));
  await fill(['verify-pass', PASSWORD, PASSWORD]);
  await wait(async () => !(await js('document.getElementById("dialog").open')), 30000);
  await call('book.lock', {});
  await assert.rejects(call('book.unlock', { password: 'verify-pass' }), /Wrong password/);
  await call('book.unlock', { password: PASSWORD });
  await wait(() => shows('Sealed text'), 30000);
  // Removing a password from the menu, on a book of its own: it is a plain file again.
  const plain = await call('book.create', { title: 'Unsealed again' });
  await verifySessionPurge({ call, stateDir, books });
  await wait(() => js('!!document.getElementById("chapter")').catch(() => false));
  await openMenu();
  await wait(() => menuEntry('Remove password…'));
  await wait(() => js('document.getElementById("dialog").open'));
  await fill(['temporary']);
  await wait(async () => !(await call('book.list', {})).books.find((item) => item.bookId === plain.bookId).protected, 30000);
  assert.equal(bookFile.kindOf(books.library.entry(plain.bookId).file), 'plain');
  console.log('PASS book password: set from the menu, sealed on disk, locked, wrong password refused, unlocked, changed, removed');
  await call('book.open', { bookId: book.bookId });
  await call('book.unlock', { password: PASSWORD });
  await call('book.lock', {});
  await call('book.open', { bookId: home });
  await verifyImport({ js, call, books, fill, dialogError, menuEntry, openMenu, source: book, password: PASSWORD });
}

// Setting a password deletes what the providers kept of the book's conversations: here a helper
// run's Codex thread and the voice helper's thread, in the check's own Codex profile, deleted by the
// real Codex app-server (thread/delete), and a run's Claude Code session in the check's stand-in for
// Claude's folder. Another thread and session in the same folders, not the book's, stay.
async function verifySessionPurge({ call, stateDir, books }) {
  const { randomUUID } = require('node:crypto');
  const profile = process.env.ADAM_VOICE_PROFILE;
  // Only ever the check's own profile: without ADAM_VOICE_PROFILE the app uses the user's.
  assert(profile && !profile.includes('Adam Voice'), 'Set ADAM_VOICE_PROFILE to a folder of the check\'s own; it is ' + profile);
  const day = path.join(profile, 'sessions', '2026', '11', '30');
  fs.mkdirSync(day, { recursive: true });
  const rollout = (id) => {
    const file = path.join(day, 'rollout-2026-11-30T00-00-00-' + id + '.jsonl');
    const at = new Date().toISOString();
    fs.writeFileSync(file, JSON.stringify({ timestamp: at, type: 'session_meta', payload: { id, timestamp: at, cwd: stateDir, originator: 'adam-check', cli_version: '0', source: 'vscode' } }) + '\n');
    return file;
  };
  const claudeProject = path.join(stateDir, 'claude-config', 'projects', '-adam-check');
  fs.mkdirSync(claudeProject, { recursive: true });
  const [runThread, voiceThread, otherThread, claudeId, otherClaude] = Array.from({ length: 5 }, () => randomUUID());
  const files = { runThread: rollout(runThread), voiceThread: rollout(voiceThread), otherThread: rollout(otherThread),
    claude: path.join(claudeProject, claudeId + '.jsonl'), otherClaude: path.join(claudeProject, otherClaude + '.jsonl') };
  fs.writeFileSync(files.claude, '{}\n');
  fs.writeFileSync(files.otherClaude, '{}\n');
  // Runs from before, as the book recorded them, and the voice helper's thread record.
  const workspace = books.workspace;
  const earlier = (provider, id) => {
    const runId = randomUUID();
    workspace.agents.change({ runId, sessionUri: 'ahp-session:/' + runId, chatUri: 'ahp-chat:/' + runId, turnId: randomUUID(), commandId: 'check-' + runId,
      parentRunId: null, role: 'worker', prompt: 'Earlier work', created: new Date().toISOString(), deadline: Date.now(), state: 'complete', output: 'Done.', tools: [],
      admission: 'started', providerSession: { provider, model: '', id, fingerprint: 'check' } });
    return runId;
  };
  earlier('codex', runThread);
  earlier('claude', claudeId);
  workspace.voiceMemory.saveHelperThread({ threadId: voiceThread, fingerprint: 'check', created: Date.now(), lastActive: Date.now(), ended: 'user' });
  const result = await call('book.setPassword', { password: 'temporary' });
  assert.equal(result.protected, true);
  // Codex threads are deleted by Codex itself. On a machine without the Codex CLI (a build
  // runner, a tester's machine) those two cannot be, and the answer must say so by name.
  const codex = Boolean(require('../runtime/platform.cjs').current.resolveCommand('codex'));
  if (!codex) {
    assert.equal(result.sessions.removed, 1, JSON.stringify(result.sessions));
    assert.deepEqual(result.sessions.failed.map((item) => [item.provider, /Codex could not be reached/.test(item.error)]), [['codex', true], ['codex', true]], JSON.stringify(result.sessions));
    assert.equal(fs.existsSync(files.claude), false, 'the Claude Code session is deleted');
    assert.deepEqual([files.otherThread, files.otherClaude].filter((file) => !fs.existsSync(file)), [], 'nothing else in those folders is touched');
    for (const file of [files.runThread, files.voiceThread, files.otherThread]) fs.rmSync(file, { force: true });
    console.log('PASS book password: the Claude Code session was deleted and the two Codex threads reported as not removed, by name (no Codex CLI on this machine)');
    return;
  }
  assert.deepEqual([result.sessions.removed, result.sessions.alreadyGone, result.sessions.failed], [3, undefined, []], JSON.stringify(result.sessions));
  assert.deepEqual([files.runThread, files.voiceThread, files.claude].filter((file) => fs.existsSync(file)), [], 'the book\'s sessions are deleted');
  assert.deepEqual([files.otherThread, files.otherClaude].filter((file) => !fs.existsSync(file)), [], 'nothing else in those folders is touched');
  assert.ok(books.workspace.agents.list().every((run) => !run.providerSession), 'no run names a session any more');
  assert.equal(books.workspace.voiceMemory.helperThread(), null);
  assert.match(result.sessions.message, /^Removed 3 conversations of this book/);
  fs.rmSync(files.otherThread, { force: true });
  console.log('PASS book password: the book\'s Codex threads (real app-server thread/delete) and Claude Code session were deleted, the ids cleared, other sessions left alone');
}

// Import from another book through the menu: a chapter with its widget and a saved login, from
// the protected book, after a wrong password.
async function verifyImport({ js, call, books, fill, dialogError, menuEntry, openMenu, source, password }) {
  await wait(() => js('!!document.getElementById("chapter")').catch(() => false));
  const chapters = async () => (await call('chapter.list', {})).chapters;
  const chaptersBefore = (await chapters()).length;
  const showing = (await call('canvas.read', {})).chapterId;
  await openMenu();
  await wait(() => menuEntry('Import from another book…'));
  await wait(() => js('document.getElementById("dialog").open'));
  await js(`(()=>{const select=document.querySelector('#dialog select'); select.value=${JSON.stringify(source.bookId)}; document.getElementById('dialog-form').requestSubmit()})()`);
  await wait(() => js('document.getElementById("dialog").open && document.querySelector("#dialog h2").textContent.startsWith("Unlock")'));
  await fill(['not the password']);
  await wait(async () => String(await dialogError()).includes('Wrong password'), 30000);
  assert.equal(await js('!!document.querySelector("#dialog .import-list")'), false, 'a wrong password shows nothing of the book');
  assert.deepEqual(fs.readdirSync(books.library.runtime.dir).filter((name) => name.startsWith('import-')), [], 'and leaves nothing behind');
  await fill([password]);
  await wait(() => js('!!document.querySelector("#dialog .import-list")'), 30000);
  const listed = await js('document.querySelector("#dialog .import-list").innerText');
  assert(!listed.includes('sealed-login-value'), 'no secret value is shown');
  assert.match(await js('document.getElementById("dialog-form").innerText'), /Not imported: the journal, the voice transcript and memory/);
  assert.equal(fs.readdirSync(books.library.runtime.dir).filter((name) => name.startsWith('import-')).length, 1, 'the other book is open for the import only');
  await js(`(()=>{
    const tick=(text)=>{const label=[...document.querySelectorAll('#dialog .import-list label')].find(node=>node.textContent.includes(text)); if(!label) throw Error('no item '+text); label.querySelector('input').checked=true};
    tick('Sealed text'); tick('Sealed login');
    document.getElementById('dialog-form').requestSubmit()})()`);
  // Done when the dialog has closed and the chapter is in the book. (The "Imported" notice is not
  // waited for: on a machine without the Codex CLI the voice card's own notice follows it at once.)
  await wait(async () => !(await js('document.getElementById("dialog").open')) && (await chapters().then((list) => list.length === chaptersBefore + 1, () => false)), 60000);
  await wait(() => js('!!document.getElementById("chapter")').catch(() => false));
  const list = await chapters();
  assert.equal(list.length, chaptersBefore + 1, 'the chapter came in');
  assert((await call('canvas.search', { text: 'Sealed text' })).matches >= 1);
  // Its widget is in its text: it is listed with the chapter showing.
  await call('chapter.open', { chapterId: list.at(-1).chapterId });
  assert((await call('widget.list', {})).some((widget) => widget.title === 'Sealed widget'), 'with the widget in it: ' + JSON.stringify(await call('widget.list', {})));
  await call('chapter.open', { chapterId: showing });
  assert((await call('wallet.names', {})).some((item) => item.name === 'Sealed login'), 'and the saved login');
  assert.equal((await call('canvas.search', { text: 'periwinkle' })).matches, 0, 'only what was ticked');
  assert.deepEqual(fs.readdirSync(books.library.runtime.dir).filter((name) => name.startsWith('import-')), [], 'the import\'s runtime folder is gone');
  assert(books.library.entry(source.bookId).protected, 'the source is unchanged and still protected');
  console.log('PASS import from a protected book through the menu: wrong password refused, a chapter with its widget and a saved login imported, the temporary copy removed');
}

async function verifyWidgetPlacements({ js, call, stateDir }) {
  const original = (await call('canvas.read', {})).bookId;
  await call('workspace.configure', { columns: 2 });
  const spec = { elements: [{ kind: 'checklist', key: 'tasks', items: [{ id: 'done', label: 'Done' }] }] };
  const first = await call('widget.create', { title: 'Shared checklist', spec, column: 1 });
  const second = await call('widget.mount', { panelId: first.panelId, column: 2, pinned: true });
  assert.notEqual(first.panelId, second.panelId);
  assert.equal(first.widgetId, second.widgetId);
  const panel = id => '.panel[data-panel-id="' + id + '"]';
  const checkbox = id => panel(id) + ' input[type="checkbox"]';
  const read = id => call('widget.read', { panelId: id });
  const click = selector => js('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const seen = (id, checked) => js('document.querySelector(' + JSON.stringify(checkbox(id)) + ')?.checked === ' + checked);
  await wait(async () => await seen(first.panelId, false) && await seen(second.panelId, false));
  await click(checkbox(first.panelId));
  await wait(() => seen(second.panelId, true));
  await click(checkbox(second.panelId));
  await wait(() => seen(first.panelId, false));
  await click(checkbox(first.panelId));
  await wait(() => seen(second.panelId, true));
  await click(panel(first.panelId) + ' [aria-label="Close panel"]');
  await wait(() => read(first.panelId).then(() => false, () => true));
  assert.deepEqual((await read(second.panelId)).values, { tasks: ['done'] });

  const { saved } = await call('book.saveCopy', { file: path.join(stateDir, 'widget-copy.librorum') });
  const copy = await call('book.openFile', { file: saved });
  assert.notEqual(copy.bookId, original);
  assert.deepEqual((await read(second.panelId)).values, { tasks: ['done'] });

  const importedBook = await call('book.create', { title: 'Widget import destination' });
  const result = await call('book.import', { bookId: original, items: [{ kind: 'widget', id: second.panelId }] });
  const importedId = result.imported[0].as;
  assert.deepEqual((await read(importedId)).values, { tasks: ['done'] });
  await call('book.open', { bookId: original });
  assert.deepEqual((await read(second.panelId)).values, { tasks: ['done'] });
  await call('book.open', { bookId: importedBook.bookId });
  assert.deepEqual((await read(importedId)).values, { tasks: ['done'] });
  await call('widget.close', { panelId: importedId });
  await assert.rejects(read(importedId), /Unknown widget/);
  assert.deepEqual(await call('widget.list', {}), []);
  console.log('PASS both widget views share live checklist state, and the surviving view retains it through copy, import and reopen');
}

async function verifySettingsReview({ workspace, js, call, stateDir }) {
  await call('theme.save', { name: 'review-theme', css: ':root { --ink: #eee; }' });
  workspace.voiceMemory.record({ role: 'user', text: 'Read this before clearing.' });
  const click = label => js(`[...document.querySelectorAll('#dialog button')].find(n => n.textContent === ${JSON.stringify(label)}).click()`);
  const tab = name => js(`document.querySelector('[data-tab="' + ${JSON.stringify(name)} + '"]').click()`);
  await js("document.getElementById('settings').click()");
  await wait(() => js("!![...document.querySelectorAll('#dialog button')].find(n=>n.textContent==='Approve')"));
  await click('Approve');
  await wait(() => js("!!document.querySelector('option[value=review-theme]')"));
  await js(`(() => {const s=document.querySelector('option[value=review-theme]').parentNode; s.value='review-theme'; s.dispatchEvent(new Event('change', {bubbles:true}));})()`);
  await wait(async () => (await call('workspace.config', {})).theme === 'review-theme');
  // A removal asks first: the first press says what goes, the second does it.
  await js(`(() => { const node = [...document.querySelectorAll('#dialog button')].find(n => n.textContent === 'Remove selected book theme'); node.click(); return node.textContent; })()`)
    .then((asked) => assert.match(asked, /can’t be undone/));
  assert.equal((await call('theme.list', {})).themes.some(t => t.name === 'review-theme'), true, 'nothing removed on the first press');
  await js(`[...document.querySelectorAll('#dialog button')].find(n => n.dataset.armed).click()`);
  await wait(async () => !(await call('theme.list', {})).themes.some(t => t.name === 'review-theme') && (await call('workspace.config', {})).theme !== 'review-theme');

  // The Wallet asks for what each kind needs, and keeps a variable under its own name.
  await tab('wallet');
  await wait(() => js("!![...document.querySelectorAll('#dialog button')].find(n => n.textContent === 'Add')"));
  await click('Add');
  await wait(() => js("!!document.querySelector('[data-setting=walletKind]')"));
  const shownFor = (kind) => js(`(() => { const pick = document.querySelector('[data-setting=walletKind]'); pick.value = ${JSON.stringify(kind)}; pick.dispatchEvent(new Event('change', { bubbles: true }));
    return [...document.querySelectorAll('.wallet-editor label.h-field, .wallet-editor .wallet-allow')].filter(n => !n.closest('[hidden]') && !n.hidden).map(n => (n.firstChild?.textContent ?? '').trim()).filter(Boolean); })()`);
  assert.deepEqual(await shownFor('variable'), ['Kind', 'Name', 'Variable name', 'Value', 'Note', 'May be used by']);
  assert.deepEqual(await shownFor('account'), ['Kind', 'Site', 'Username', 'Password', 'Name']);
  assert.deepEqual(await shownFor('cookies'), ['Kind', 'Site', 'Cookies', 'Runs out on', 'Name', 'May be used by']);
  assert.deepEqual(await shownFor('oauth'), ['Kind', 'Name', 'Sign-in address', 'Token address', 'Client id', 'Scopes', 'Note', 'May be used by']);
  await shownFor('variable');
  await js(`(() => { const set = (label, value) => { const field = [...document.querySelectorAll('.wallet-editor label.h-field')].find(n => n.firstChild.textContent.trim() === label).querySelector('input'); field.value = value; };
    set('Name', 'Review token'); set('Variable name', 'REVIEW_TOKEN'); set('Value', 'review-token-value'); })()`);
  await click('Add');
  await wait(async () => (await call('wallet.list', {})).credentials.some((item) => item.name === 'Review token' && item.variable === 'REVIEW_TOKEN' && item.kind === 'variable'));
  const reviewToken = (await call('wallet.list', {})).credentials.find((item) => item.name === 'Review token');
  await call('wallet.remove', { id: reviewToken.id });
  await tab('coordination');
  await wait(() => js("!![...document.querySelectorAll('#dialog summary')].find(n=>n.textContent==='Read stored conversation')"));
  await js("[...document.querySelectorAll('#dialog summary')].find(n=>n.textContent==='Read stored conversation').click()");
  await wait(() => js("document.querySelector('#dialog').innerText.includes('Read this before clearing.')"));
  // The replayed turns are a setting of the call on the ChatGPT sign-in, the session chosen here.
  assert.equal(await js(`[...document.querySelectorAll('#dialog label')].find(n=>n.textContent.includes('Spoken turns replayed')).checkVisibility()`), true);
  await tab('voice');
  await wait(() => js("!!document.querySelector('#dialog option[value=\"realtime\"]')"));
  await tab('coordination');
  const draft = 'input[placeholder="harness"]';
  await wait(() => js('!!document.querySelector(' + JSON.stringify(draft) + ')'));
  await js(`(() => { const field=document.querySelector(${JSON.stringify(draft)}); field.closest('details').open=true; field.value='unfinished'; field.focus(); })()`);
  await call('sessions.host.add', { name: 'review-status', socket: path.join(stateDir, 'absent.sock') });
  await wait(() => js("document.querySelector('.settings-holder:not([hidden])').innerText.includes('review-status')"));
  assert.equal(await js('document.activeElement === document.querySelector(' + JSON.stringify(draft) + ') && document.activeElement.value'), 'unfinished');
  console.log('PASS Settings theme removal asks first, the Wallet asks for what each kind needs and keeps a variable by its name, stored conversation inspection and the hosts draft focus after a live update');
}

async function verifyMigratedBook({ window, js, call, stateDir }) {
  const { DatabaseSync } = require('node:sqlite');
  const { formatOne } = require('./fixtures/format-one.cjs');
  const file = path.join(stateDir, 'old-pages.librorum');
  const line = (id, text) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: [] }] });
  formatOne(file, [
    ['p1', 'c1', 0, JSON.stringify([line('intro', 'Opening chapter')])],
    ['p2', 'c1', 1, JSON.stringify([line('third', 'Third line')])],
    ['p3', 'c2', 0, JSON.stringify([line('first', 'First line'), line('second', 'Second line')])],
  ]);
  const raw = new DatabaseSync(file);
  raw.exec("INSERT INTO meta VALUES ('id','b'), ('title','Old book')");
  raw.prepare('UPDATE widget SET definition=?, settings=?, state=? WHERE id=?').run(
    JSON.stringify({ elements: [{ kind: 'text', key: 'note', text: 'Original' }] }),
    JSON.stringify({ title: 'Review list', spec: true, by: 'owner' }),
    JSON.stringify({ id: 'w', kind: 'widget', title: 'Review list', text: { note: 'Retained note' } }), 'w');
  raw.close();
  await call('book.openFile', { file });
  await call('workspace.configure', { columns: 1 });
  const doc = () => call('canvas.read', {});
  const ids = async () => (await doc()).blocks.map(block => block.id);
  assert.deepEqual(await ids(), ['intro', 'third']);
  const placement = (await doc()).panels.find(panel => panel.id === 'w').placement;
  assert.equal(placement.blockId, 'third');
  await call('chapter.open', { chapterId: 'c2' });
  const order = ['first', 'second'];
  assert.deepEqual(await ids(), order);
  await call('canvas.revise', { edits: [{ blockId: 'first', find: 'First line', with: 'Edited first line' }] });
  const rect = id => js(`(() => {
    const node = document.querySelector('[data-block-id="' + ${JSON.stringify(id)} + '"]');
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), bottom: Math.round(r.bottom) };
  })()`);
  await wait(() => js('document.querySelector("#canvas").textContent.includes("Edited first line")'));
  window.focus();
  window.webContents.focus();
  await wait(() => js('document.hasFocus() && document.querySelector("#canvas").dataset.editing === "false"'));
  await wait(async () => {
    const before = await rect('first');
    await delay(200);
    return JSON.stringify(before) === JSON.stringify(await rect('first'));
  });
  await require('./undo-check.cjs').dragBelow(window.webContents, await wait(() => rect('first')), await wait(() => rect('second')));
  await wait(async () => (await ids()).join() === 'second,first');
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'z', modifiers: [MOD] });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'z', modifiers: [MOD] });
  await wait(async () => (await ids()).join() === order.join());
  await call('chapter.open', { chapterId: 'c1' });
  assert.deepEqual((await doc()).panels.find(panel => panel.id === 'w').placement, placement);
  assert.equal((await call('widget.read', { panelId: 'w' })).text.note, 'Retained note');
  const exported = await call('document.export', { what: 'book', format: 'markdown' });
  assert.match(fs.readFileSync(exported.saved, 'utf8'), /Opening chapter[\s\S]*Third line[\s\S]*Edited first line[\s\S]*Second line/);
  console.log('PASS format-1 book migrated, edited, moved, undone and exported with original identities, placement and widget value');

  // Exercise wrapping with real navigation buttons and a change to both width and column count.
  // A page is what the window shows at once, so the chapter is given text enough for more page
  // numbers than the footer has room for in one row, with the most text a page holds here (four
  // columns); with two there are more pages still.
  const wrapped = () => js(`(() => { const buttons = [...document.querySelectorAll('#pages ol button')];
    return buttons.length > 2 && buttons[0].getBoundingClientRect().top !== buttons.at(-1).getBoundingClientRect().top })()`);
  await call('workspace.configure', { columns: 4, pageWidth: 60 });
  const filler = 'Footer check, a paragraph that fills the page so the chapter runs over many pages. '.repeat(10);
  for (let batch = 0; ; batch++) {
    await wait(async () => (await call('canvas.geometry', {})).measured);
    await delay(400);
    if (await wrapped()) break;
    assert(batch < 60, 'the footer wraps once the chapter has enough pages: ' + (await call('page.list', {})).length + ' pages');
    const layout = await doc();
    for (let n = 0; n < 30; n++) layout.blocks.push(line('footer-line-' + batch + '-' + n, filler));
    await call('canvas.save', { baseRevision: layout.revision, canvas: layout });
  }
  for (const [columns, pageWidth] of [[2, 80], [4, 60]]) {
    await call('workspace.configure', { columns, pageWidth });
    await wait(() => js(`(() => {
      const cols = [...document.querySelectorAll('#canvas > .column')];
      const buttons = [...document.querySelectorAll('#pages ol button')];
      const marker = document.getElementById('page-boundary');
      // The window shows as many sheets of that many columns side by side as fit; the page is
      // the whole canvas, so its boundary is at the right of the last column.
      return cols.length >= ${columns} && cols.length % ${columns} === 0 && buttons.length > 2 && buttons[0].getBoundingClientRect().top !== buttons.at(-1).getBoundingClientRect().top
        && marker.textContent === document.querySelector('#pages [aria-current="page"]').textContent
        && Math.abs(marker.getBoundingClientRect().right - cols.at(-1).getBoundingClientRect().right) <= 1;
    })()`)).catch(async (error) => {
      throw Error(error.message + ' ' + JSON.stringify(await js(`(() => {
        const cols = [...document.querySelectorAll('#canvas > .column')];
        const buttons = [...document.querySelectorAll('#pages ol button')];
        const marker = document.getElementById('page-boundary');
        return { columns: cols.length, buttons: buttons.length, rows: new Set(buttons.map((b) => b.getBoundingClientRect().top)).size,
          marker: marker?.textContent, current: document.querySelector('#pages [aria-current="page"]')?.textContent,
          markerRight: marker?.getBoundingClientRect().right, columnRights: cols.map((c) => c.getBoundingClientRect().right) };
      })()`)));
    });
  }
  console.log('PASS page boundary aligned after width and column changes with wrapped navigation');
}

async function verifyPanelSearch({ window, js, call }) {
  const firstChapter = (await call('canvas.read', {})).chapterId;
  const chapter = await call('chapter.create', { title: 'Search destination' });
  // Text enough for more than one page; the panel opens on a later page, anchored to its text.
  await call('canvas.write', { markdown: Array.from({ length: 40 }, (_, n) => 'Destination paragraph ' + (n + 1) + '. ' + 'A line of the chapter the search turns to. '.repeat(8)).join('\n\n') });
  const pages = await wait(async () => (await call('canvas.geometry', {})).measured && (await call('page.list', {})).length >= 2 && await call('page.list', {}));
  await delay(1500);
  await call('page.show', { number: pages.length });
  await wait(async () => (await call('canvas.geometry', {})).measured && (await call('page.list', {})).find(page => page.current)?.number === pages.length);
  const text = 'Orchid monitor';
  const { panelId } = await call('panel.open', { sourceId: 'workspace.processes', title: text });
  // The page that holds it, now that the window has laid it out.
  const onPage = await wait(async () => {
    if (!(await call('canvas.geometry', {})).measured) return null;
    const list = await call('page.list', {});
    for (const page of list) if ((await call('page.read', { number: page.number })).panels.some(panel => panel.id === panelId)) return page.number;
    return null;
  });
  assert(onPage > 1, 'the panel is on a later page: ' + onPage);
  assert.equal((await call('canvas.search', { text, page: 1 })).matches, 0);
  assert.deepEqual((await call('canvas.search', { text, page: onPage })).results.map(hit => hit.panelId), [panelId]);
  await call('chapter.open', { chapterId: firstChapter });
  // Another chapter is not laid out in the window: it is searched whole, and has no page numbers.
  assert.deepEqual((await call('canvas.search', { text, chapter: chapter.number })).results.map(hit => [hit.panelId, hit.page]), [[panelId, undefined]]);
  await assert.rejects(call('canvas.search', { text, chapter: chapter.number, page: onPage }), /page numbers are those of the chapter showing/);

  async function selectHit(text, selector) {
    window.focus();
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F', modifiers: [MOD] });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F', modifiers: [MOD] });
    await wait(() => js('!document.querySelector("#search").hidden'));
    await js(`(() => {
      const input = document.querySelector('#search input');
      input.value = ${JSON.stringify(text)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await wait(() => js(`document.querySelector('.search-excerpt')?.textContent === ${JSON.stringify(text)}`));
    await js(`(() => {
      delete document.querySelector('#search').dataset.panelSearchHighlight;
      const watcher = new MutationObserver(() => {
        if (!document.querySelector(${JSON.stringify(selector)})) return;
        document.querySelector('#search').dataset.panelSearchHighlight = 'true';
        watcher.disconnect();
      });
      watcher.observe(document.querySelector('#canvas'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
      document.querySelector('.search-result').click();
    })()`);
    await wait(() => js('document.querySelector("#search").hidden && document.querySelector("#search").dataset.panelSearchHighlight === "true"'));
  }
  await selectHit(text, '.panel[data-panel-id="' + panelId + '"].highlight');
  const shown = await call('canvas.read', {});
  assert.equal(shown.chapterId, chapter.chapterId);
  // The page showing is the one that holds the panel.
  await wait(async () => (await call('canvas.geometry', {})).measured && (await call('page.list', {})).find(page => page.current)?.number === onPage);
  const image = await call('canvas.write', { markdown: '![Orchid illustration](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7)' });
  const pin = await call('panel.open', { sourceId: 'workspace.processes', title: 'Orchid dashboard', pinned: true });
  await call('chapter.open', { chapterId: firstChapter });
  await selectHit('Orchid dashboard', '.panel[data-panel-id="' + pin.panelId + '"].highlight');
  assert.equal((await call('canvas.read', {})).chapterId, firstChapter);
  await selectHit('Orchid illustration', '.block[data-block-id="' + image.blockIds[0] + '"].highlight');
  assert.equal((await call('canvas.read', {})).chapterId, chapter.chapterId);
  await call('memory.remember', { text: 'Orchid cross-scope note' });
  // Use the same platform-specific search shortcut as the page checks.
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F', modifiers: [MOD] });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F', modifiers: [MOD] });
  await wait(() => js("!document.querySelector('#search').hidden"));
  await js(`(() => {
    const scope = document.querySelector('#search select'), input = document.querySelector('#search input');
    input.value = 'Orchid cross-scope note';
    scope.value = 'all'; scope.dispatchEvent(new Event('change'));
  })()`);
  await wait(() => js("!!document.querySelector('#search [data-kind=note]')"));
  await js("document.querySelector('#search [data-kind=note]').click()");
  await wait(() => js("document.querySelector('.search-record').textContent === 'Orchid cross-scope note'"));
  assert.equal((await call('canvas.read', {})).chapterId, chapter.chapterId);
  console.log('PASS page-scoped panel search and search-bar navigation to a cross-chapter panel, image and workspace pin');
}

async function verifySelectionExport({ window, js, call, stateDir }) {
  await call('chapter.create', { title: 'Export test' });
  const { blockIds: [first, last] } = await call('canvas.write', {
    markdown: 'omit **Alpha😀** and link\n\nOmega hide',
  });
  const selectors = [first, last].map(id => '#canvas [data-block-id="' + id + '"]');
  await wait(() => js(`${JSON.stringify(selectors)}.every(selector => document.querySelector(selector))`));
  window.focus();
  await js(`(() => {
    const [first, last] = ${JSON.stringify(selectors)}.map(selector => document.querySelector(selector));
    const range = document.createRange();
    range.setStart(first.querySelector('strong').firstChild, 0);
    range.setEnd(last.firstChild, 5);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const rect = range.getClientRects()[0];
    first.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
  })()`);
  const entry = `[...document.querySelectorAll('#context button')].find(item => item.textContent === 'Export selection…')`;
  await wait(() => js(`Boolean(${entry})`));
  await js(`(${entry}).click()`);
  await wait(() => js("document.querySelector('#dialog').open"));
  await js(`(() => {
    getSelection().removeAllRanges();
    const dialog = document.querySelector('#dialog-form');
    dialog.querySelector('select').value = 'html';
    dialog.requestSubmit();
  })()`);
  const saved = path.join(stateDir, 'verify-exports', 'Export test selection.html');
  await wait(() => {
    if (fs.existsSync(saved)) return true;
    return js("document.querySelector('#dialog-form .error')?.textContent")
      .then(error => { if (error) throw Error(error); });
  });
  const html = fs.readFileSync(saved, 'utf8');
  assert.match(html, /<strong>Alpha😀<\/strong> and link/);
  assert.match(html, /<p>Omega<\/p>/);
  assert.doesNotMatch(html, /omit|Omega hide/);
  console.log('PASS selection export preserves the captured rich-text range after the export dialog takes focus');
}

async function verifyBookFollowups({window,call,js}) {
  await call('workspace.configure',{columns:1,fontSize:18});
  await call('chapter.create',{title:'Field notes'});
  const added = await call('canvas.write',{markdown:'Opening.\n\nMiddle.\n\nPassage beside the panel.'});
  const [opening,,target] = added.blockIds;
  const g = await wait(async () => {
    const view = await call('canvas.geometry',{});
    return view.columns?.[0]?.items.some(i=>i.id===target && i.visible) && view;
  });
  const box = g.columns[0].items.find(i=>i.id===target);
  // A panel opened at a place on the page is anchored to the block the reader is at: here the
  // paragraph it is put beside.
  await call('canvas.goto',{blockId:target});
  await wait(async () => (await call('canvas.read',{})).blockId === target);
  const panel = await call('panel.open',{sourceId:'workspace.processes',title:'Adjacent panel',column:1,
    top:(box.top + box.height/2)/g.height});
  const widget = d => d.panels.find(p=>p.id===panel.panelId);
  // The panel is anchored to the paragraph it was put beside.
  await wait(async () => widget(await call('canvas.read',{}))?.placement.blockId===target);
  // The window's page that holds a block, as page.list numbers them (each with the block it begins with).
  const pageWith = async id => {
    const order = (await call('canvas.read',{})).blocks.map(b=>b.id);
    const at = order.indexOf(id);
    return at < 0 ? null : (await call('page.list',{})).filter(p => order.indexOf(p.blockId) <= at).at(-1)?.number ?? null;
  };
  const originalPage = await wait(async () => (await call('canvas.geometry',{})).measured && pageWith(target));
  const terms = 'Stable searchable passage. '.repeat(180) + 'Lighthouse at the end.';
  await call('canvas.write',{replace:opening,markdown:terms});
  const followup = async () => {
    const pages = await call('page.list',{});
    const panelPages = [];
    for (const p of pages) if ((await call('page.read',{number:p.number})).panels.some(item => item.id === panel.panelId)) panelPages.push(p.number);
    return {
      viewport: await js('[innerWidth, innerHeight]'),
      measured: (await call('canvas.geometry',{})).measured,
      pageCount: pages.length,
      originalPage,
      targetPage: await pageWith(target),
      anchor: widget(await call('canvas.read',{}))?.placement.blockId,
      panelPages,
    };
  };
  // The paragraph went on to a later page, and the panel with it: it is on the page that holds it.
  const followed = await wait(async () => {
    const observed = await followup();
    return observed.measured && observed.targetPage > observed.originalPage &&
      observed.panelPages.length === 1 && observed.panelPages[0] === observed.targetPage && observed;
  }).catch(async error => { throw Error(error.message + ' ' + JSON.stringify(await followup())); });
  assert(followed.pageCount >= 2, JSON.stringify(followed));
  assert.equal(followed.anchor, target);
  const targetText = (await call('read.block', { blockId: target })).text;
  assert.equal(targetText, 'Passage beside the panel.');
  await call('canvas.goto', { blockId: target });
  const selector = JSON.stringify('.panel[data-panel-id="' + panel.panelId + '"]');
  const bounds = await wait(() => js(`(() => {
    const node = document.querySelector(${selector});
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return rect.width && rect.height && { width: rect.width, height: rect.height, top: rect.top };
  })()`));
  console.log('BOOK_FOLLOWUP ' + JSON.stringify({ ...followed, targetText, bounds }));
  // Search after the window is resized: the same block, on the page that holds it in the new size.
  const match = (await call('canvas.search',{text:'Lighthouse'})).results[0];
  window.setContentSize(1450,980);
  await delay(800);
  const hit = await wait(async () => {
    if (!(await call('canvas.geometry',{})).measured) return null;
    const r = (await call('canvas.search',{text:'Lighthouse'})).results[0];
    return r && r.page === await pageWith(r.blockId) && r;
  });
  assert.equal(hit.blockId, match.blockId, 'a block keeps its id whatever the window');
  const shown = await call('canvas.goto',{chapterId:match.chapterId,blockId:match.blockId});
  assert.equal(shown.page,hit.page);
  // Search UI names the chapter and opens the block on selection.
  window.focus();
  window.webContents.sendInputEvent({type:'keyDown',keyCode:'f',modifiers:[MOD]});
  window.webContents.sendInputEvent({type:'keyUp',keyCode:'f',modifiers:[MOD]});
  await js("(()=>{const input=document.querySelector('#search input');input.value='Lighthouse';input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await wait(()=>js("document.querySelector('.search-where')?.textContent.includes('Field notes')"));
  await js("document.querySelector('.search-result').click()");
  await call('canvas.write',{replace:opening,markdown:'Replacement only.'});
  assert.equal((await call('canvas.search',{text:'Lighthouse'})).matches,0);
  assert.equal((await call('read.block',{blockId:opening})).text,'Replacement only.');
  await wait(async () => {
    const d = await call('canvas.read',{});
    const g = await call('canvas.geometry',{});
    return g.measured && g.revision === d.revision && (await pageWith(target)) === 1;
  });
  console.log('PASS helper replacement, search after reflow, chapter labels and a panel anchored to its paragraph on whichever page holds it');
}

async function verifyChapterFlow({ window, js, call }) {
  await call('workspace.configure', { columns: 1, fontSize: 22 });
  // A chapter of its own, with text enough for a few pages.
  const home = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Chapter flow check' })).chapterId;
  await call('canvas.write', { markdown: Array.from({ length: 24 }, (_, n) => 'Flow paragraph ' + (n + 1) + '. ' + 'The chapter runs on from page to page as the window sets it. '.repeat(5)).join('\n\n') });
  const measured = () => call('canvas.geometry', {}).then(g => g.measured);
  const current = async () => (await call('page.list', {})).find(page => page.current)?.number;
  // The window's page that holds a block (page.list: the block each one begins with).
  const pageWith = async id => {
    const order = (await call('canvas.read', {})).blocks.map(b => b.id);
    const at = order.indexOf(id);
    return at < 0 ? null : (await call('page.list', {})).filter(p => order.indexOf(p.blockId) <= at).at(-1)?.number ?? null;
  };
  const count = await wait(async () => await measured() && (await call('page.list', {})).length >= 2 && (await call('page.list', {})).length);
  await delay(1500);
  // New page: a new canvas after the last, with one empty line, on a page of its own that the
  // view turns to (the footer numbers it as the second canvas).
  const blocksBefore = (await call('canvas.read', {})).blocks;
  const fresh = await call('page.new', {});
  await wait(async () => await js(`document.querySelector('#page-boundary')?.textContent === '2' && document.querySelector('#pages [aria-current=page]')?.dataset.canvasStart === 'true'`));
  await wait(async () => (await call('page.list', {})).length === count + 1);
  const added = (await call('canvas.read', {})).blocks;
  assert.deepEqual([added.length, added.at(-1).id, added.at(-1).canvas], [blocksBefore.length + 1, fresh.blockId, fresh.canvas], 'one empty line, in the new canvas');
  // Merely pointing at blank space creates no durable block.
  const before = await call('canvas.read',{});
  await js(`(() => {
    const col = document.querySelector('.column');
    const r = col.getBoundingClientRect();
    const x = r.x+24, y = r.y+r.height*.68;
    col.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:x,clientY:y}));
    return { top:r.y, height:r.height };
  })()`);
  await delay(350);
  assert.deepEqual((await call('canvas.read',{})).blocks, before.blocks);
  // What is typed there goes on at the end of the chapter, and the view goes with it.
  const passage = 'The telescope stands beside the window. '.repeat(8);
  await js("document.execCommand('insertText', false, " + JSON.stringify(passage) + ")");
  const typed = await wait(async () => {
    const d = await call('canvas.read',{});
    const last = d.blocks.findLast(b => b.runs?.some(r => r.text));
    return !d.blank && last && last.runs.map(r => r.text).join('') === passage && await measured() && last;
  });
  assert.deepEqual((await call('canvas.read',{})).blocks.slice(0, blocksBefore.length).map(b => b.id), blocksBefore.map(b => b.id), 'typed after the text that was there');
  assert.equal(typed.canvas, fresh.canvas, 'typed into the new canvas');
  await wait(async () => await measured() && (await current()) === (await pageWith(typed.id)));
  const typedPage = await pageWith(typed.id);
  assert((await call('page.list', {})).at(-1).number === typedPage, 'the typed paragraph is on the last page');
  async function printedPages() {
    const file = await call('document.export',{what:'chapter',format:'pdf'});
    const bytes = fs.readFileSync(file.saved);
    assert.equal(bytes.subarray(0,4).toString(),'%PDF');
    return (bytes.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
  }
  const printCount = await printedPages();
  assert(printCount > 0);
  // A smaller window: the same text over more pages, the blocks as they were, the view still on
  // the paragraph being written, and the print as it was.
  const pagesBefore = (await call('page.list', {})).length;
  const view = window.webContents.debugger;
  view.attach();
  await view.sendCommand('Emulation.setDeviceMetricsOverride', {
    width: 540, height: 620, deviceScaleFactor: 1, mobile: false,
  });
  await wait(async () => await measured() && (await call('page.list', {})).length > pagesBefore);
  assert.equal((await call('read.block',{blockId:typed.id})).text,passage);
  await wait(async () => await measured() && (await current()) === (await pageWith(typed.id)));
  assert.equal(await printedPages(),printCount);
  // Undo the typing after the page count has changed, and redo it.
  window.focus();
  const key = modifiers => {
    window.webContents.sendInputEvent({type:'keyDown',keyCode:'z',modifiers});
    window.webContents.sendInputEvent({type:'keyUp',keyCode:'z',modifiers});
  };
  await js("document.getElementById('canvas').focus()");
  key([MOD]);
  await wait(async () => !(await call('canvas.read',{})).blocks.some(b => b.runs?.some(r => r.text.includes('telescope'))));
  key([MOD,'shift']);
  await wait(async () => (await call('read.block',{blockId:typed.id}).catch(()=>null))?.text === passage);
  await view.sendCommand('Emulation.clearDeviceMetricsOverride');
  view.detach();
  // A pin across both columns: the text keeps clear of it on every page.
  await call('workspace.configure', { columns:2, autoColumns:false, fontSize:18 });
  const {panelId} = await call('panel.open', {sourceId:'workspace.processes',pinned:true,column:2,top:.45,title:'Pinned across columns'});
  await call('panel.arrange', {panelId,column:2,top:.45,columnSpan:2});
  // Text enough for three pages of two columns.
  await call('canvas.write', { markdown: Array.from({ length: 30 }, (_, n) => 'Pinned page paragraph ' + (n + 1) + '. ' + 'A pinned panel leaves room for this sentence. '.repeat(6)).join('\n\n') });
  await delay(1500);
  for (const number of [2,3]) {
    await wait(async () => await measured() && (await call('page.list',{})).length >= number);
    // Pages not yet shown are set from estimated heights, and set again once shown: the page a
    // number names can begin elsewhere after the turn, so the turn is asked for again until the
    // page showing has that number.
    const target = await call('page.show',{number});
    await wait(async () => {
      const g = await call('canvas.geometry',{});
      if (g.measured && (await current()) !== target.number) { await call('page.show',{number}); return false; }
      if (!g.measured || g.columns?.length !== 2) return false;
      const touched = g.columns.filter(c=>c.items.some(i=>i.id===panelId));
      if (touched.length !== 2) return false;
      return touched.every(c=>{
        const pin = c.items.find(i=>i.id===panelId);
        return c.items.filter(i=>i.kind==='block' && i.visible).every(b=>b.top+b.height <= pin.top+2 || b.top >= pin.top+pin.height-2);
      });
    }).catch(async error => {
      const g = await call('canvas.geometry',{});
      throw Error(error.message + JSON.stringify({number, showing:await current(),
        boxes:g.columns?.map(c=>c.items.map(i=>[i.id===panelId?'pin':i.kind,i.top,i.height]))}));
    });
  }
  // Type on a new page (a new canvas) while the pin occupies both columns of the sheet: the text
  // goes into it, clear of the pin.
  const pinFresh = await call('page.new', {});
  await wait(() => js(`document.querySelector('#pages [aria-current=page]')?.dataset.canvasStart === 'true' && !!document.querySelector('#canvas .block[data-block-id="${pinFresh.blockId}"]')`));
  await js(`(() => {
    const col = document.querySelector('#canvas > .column');
    const r = col.getBoundingClientRect();
    col.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.x+24,clientY:r.y+24}));
  })()`);
  const sentence = 'A pinned panel leaves room for this sentence, typed on a new page. '.repeat(6);
  await js(`document.execCommand('insertText', false, ${JSON.stringify(sentence)})`);
  const written = await wait(async () => {
    const doc = await call('canvas.read', {});
    const last = doc.blocks.findLast(b => b.runs?.some(r => r.text));
    return !doc.blank && last?.runs.map(r => r.text).join('') === sentence && last;
  });
  async function clearOfPin(columns) {
    const g = await call('canvas.geometry', {});
    if (!g.measured || g.columns.length !== columns) return false;
    return g.columns.every(column => {
      const pin = column.items.find(item => item.id === panelId);
      return pin && column.items.filter(item => item.kind === 'block' && item.visible)
        .every(item => item.top + item.height <= pin.top + 2 || item.top >= pin.top + pin.height - 2);
    });
  }
  await wait(async () => (await current()) === (await pageWith(written.id)) && clearOfPin(2));
  view.attach();
  try {
    await view.sendCommand('Emulation.setDeviceMetricsOverride', { width:540, height:620, deviceScaleFactor:1, mobile:false });
    await wait(() => clearOfPin(1));
    const pinnedPage = await wait(async () => await measured() && (await current()));
    assert(pinnedPage > 1, 'the typed paragraph is past the first page: ' + pinnedPage);
    await call('page.show', { number:1 });
    const withPin = await wait(async () => {
      const g = await call('canvas.geometry', {});
      return g.measured && (await current()) === 1 && g.columns[0].items.some(i => i.id === panelId) && g;
    });
    await call('canvas.goto', { page:pinnedPage });
    await wait(async () => {
      const g = await call('canvas.geometry', {});
      return g.measured && (await current()) === pinnedPage && g.columns[0].items.some(i => i.id === panelId);
    });
    // Unpinned, it is anchored in the text of the page it was on, and no longer on page 1.
    await js(`[...document.querySelector('[data-panel-id="${panelId}"]').querySelectorAll('button')].find(b => b.textContent === 'Unpin').click()`);
    await wait(async () => (await call('canvas.read', {})).panels.find(p => p.id === panelId)?.placement.kind === 'page');
    await call('page.show', { number:1 });
    await wait(async () => {
      const g = await call('canvas.geometry', {});
      return g.measured && (await current()) === 1 && g.freeSpace > withPin.freeSpace &&
        g.columns.every(col => col.items.every(i => i.id !== panelId));
    });
  } finally { await view.sendCommand('Emulation.clearDeviceMetricsOverride'); view.detach(); }
  await call('chapter.open', { chapterId: home });
  await call('chapter.delete', { chapterId: own });
  console.log('PASS new page makes a new canvas with one empty line, blank click, typing on it goes into that canvas with the view, viewport reflow keeps blocks and print, undo and redo, and a two-column pin across page turns');
}

async function verifyPageReference({ call, workspace, js }) {
  await call('workspace.configure', { columns: 1, fontSize: 24 });
  // A chapter of its own, with text enough for more than three pages.
  const home = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Page reference check' })).chapterId;
  await call('canvas.write', { markdown: Array.from({ length: 30 }, (_, n) => 'Telescope paragraph ' + (n + 1) + '. ' + 'A new sentence about the telescope. '.repeat(10)).join('\n\n') });
  const { panelId } = await call('panel.open', { sourceId: 'workspace.processes', title: 'Pinned processes', pinned: true });
  await new Promise(resolve => setTimeout(resolve, 1500));
  await call('page.show', { number: 1 });
  const third = await wait(async () => {
    const doc = await call('canvas.read', {});
    const geometry = await call('canvas.geometry', {});
    if (!geometry.measured || geometry.revision !== doc.revision) return;
    const pages = await call('page.list', {});
    return pages.length > 3 && pages[0].current && pages[2];
  });
  const blockId = third.blockId;
  // Read from page 1: page 3 by its number, as the window sets it, without turning to it.
  const before = await js("document.querySelector('#pages [aria-current=page]').dataset.page");
  assert.equal(before, '1');
  const remote = await call('read.page', { number: 3 });
  assert.equal(remote.number, 3);
  assert.equal(remote.blockId, third.blockId);
  assert.equal(remote.layout, 'chapter-page');
  assert(remote.items.some(item => item.blockId === blockId && item.start === 0));
  assert.equal(await js("document.querySelector('#pages [aria-current=page]').dataset.page"), before);
  await call('page.show', { number: third.number });
  const measured = await wait(async () => {
    const result = await call('read.page', {});
    return result.layout === 'measured' && result.number === third.number && result.blockId === third.blockId && result;
  });
  // What the window shows of each block: its text from start to end (a block the column cuts
  // short ends where the column does).
  const hit = measured.items.find(item => item.blockId === blockId);
  assert(hit && hit.text);
  assert(measured.pinned.some(panel => panel.panelId === panelId));
  assert(!measured.items.some(panel => panel.panelId === panelId));
  for (const item of measured.items.filter(item => item.blockId)) {
    const full = await call('read.block', { blockId: item.blockId });
    assert.equal(full.text.slice(item.start, item.end), item.text);
  }
  // The voice's view was captured on page 3: turning the window does not change what it reads.
  workspace.captureVoiceView();
  await call('page.show', { number: 1 });
  const voiceRead = await workspace.callAsVoice('read.page', {});
  assert.equal(voiceRead.number, third.number);
  assert.equal(voiceRead.blockId, third.blockId);
  await call('panel.close', { panelId });
  await call('chapter.open', { chapterId: home });
  await call('chapter.delete', { chapterId: own });
  console.log('PASS page 3 can be read by reference before and after navigation, with text offsets and pinned objects');
}

module.exports = { verify };
