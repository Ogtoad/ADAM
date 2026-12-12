// Real-app check of workflow recording and sign-in capture in the embedded browser, against a
// small login form and a fake API served here. Called from electron-check.cjs.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { randomUUID } = require('node:crypto');

const ACCOUNT = { email: 'ada@example.test', password: 'pw-Check-4471' };
const LOGIN_PAGE = `<!doctype html><title>Test login</title><h1>Sign in</h1>
<form id="f"><label>Email <input name="email" type="email"></label><label>Password <input name="password" type="password"></label><button>Sign in</button></form>
<p id="state">signed out</p><ul id="items"></ul>
<script>
f.onsubmit = async (event) => {
  event.preventDefault();
  const answer = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: f.email.value, password: f.password.value }) });
  if (!answer.ok) { state.textContent = 'refused'; return; }
  const { token } = await answer.json();
  const list = await (await fetch('/api/items?state=open', { headers: { authorization: 'Bearer ' + token } })).json();
  await fetch('/api/items/' + list.items[0].id, { headers: { authorization: 'Bearer ' + token } });
  items.innerHTML = list.items.map((item) => '<li>' + item.title + '</li>').join('');
  state.textContent = 'signed in';
};
</script>`;

function testSite() {
  const tokens = new Set();
  const server = createServer((req, res) => {
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/login') { res.setHeader('content-type', 'text/html'); res.end(LOGIN_PAGE); return; }
    if (url.pathname === '/api/login' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        let given = {};
        try { given = JSON.parse(body); } catch {}
        if (given.email !== ACCOUNT.email || given.password !== ACCOUNT.password) return json(401, { error: 'wrong email or password' });
        const token = 'tok-' + randomUUID();
        tokens.add(token);
        json(200, { token, user: { email: given.email } });
      });
      return;
    }
    if (url.pathname.startsWith('/api/items')) {
      if (!tokens.has(String(req.headers.authorization).replace(/^Bearer /, ''))) return json(401, { error: 'sign in first' });
      const items = [{ id: 1, title: 'Invoice 1', state: 'open' }, { id: 2, title: 'Invoice 2', state: 'open' }];
      const id = url.pathname.split('/')[3];
      return json(200, id ? items.find((item) => String(item.id) === id) ?? {} : { items });
    }
    // A page that sends the browser on from its own script, as many sites do for an address
    // without www: the first load is given up for the second.
    if (url.pathname === '/hop') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><script>location.replace("/login")</script>'); }
    res.writeHead(404).end();
  });
  return { server, tokens };
}

async function verifyBrowserWorkflow({ window, workspace, browser, wait }) {
  const call = workspace.call;
  const js = (source) => window.webContents.executeJavaScript(source, true);
  const { server, tokens } = testSite();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;
  const pageOf = (sessionId) => browser.views.get(sessionId).view.webContents;
  const signInOn = async (page, account = ACCOUNT) => {
    await wait(() => page.executeJavaScript('document.readyState === "complete" && !!document.querySelector("form")').catch(() => false));
    await page.executeJavaScript(`(() => {
      const set = (el, value) => { el.focus(); el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      set(document.querySelector('[name=email]'), ${JSON.stringify(account.email)});
      set(document.querySelector('[name=password]'), ${JSON.stringify(account.password)});
      document.querySelector('button').click();
    })()`);
    await wait(() => page.executeJavaScript('document.getElementById("state").textContent').then((text) => text === 'signed in'));
  };
  const clean = (text, what) => {
    for (const secret of [ACCOUNT.password, ACCOUNT.email, encodeURIComponent(ACCOUNT.email), ...tokens]) assert(!text.includes(secret), what + ' shows ' + secret.slice(0, 6) + '…');
  };
  try {
    // 1. From the browser panel's own controls, with saving sign-ins off (the default): the
    //    recording runs, the sign-in is not saved, and what was typed is still redacted.
    assert.equal((await call('wallet.options', {})).saveLogins, false, 'saving sign-ins is off by default');
    // The panel opens on the page the host has current; the window may be showing another one
    // for a moment after the checks before this (an effect that brought a panel into view). The
    // footer's first page number turns the window and the host to the same page.
    if (process.env.ADAM_CHECK_ONLY === 'browser') {
      await call('chapter.create', { title: 'Recording layout' });
      await call('canvas.write', { markdown: 'Before the browser.\n\nKeep this paragraph on its page.' });
    }
    await call('page.show', { number: 1 });
    await js(`document.querySelector('#pages [aria-label="Page 1"]')?.click()`);
    const { panelId } = await call('panel.open', { url: base + '/login' });
    const panel = `document.querySelector('[data-panel-id="${panelId}"]')`;
    // (Should the window be on another page than the one the panel went on, it is turned there,
    // and that is said: a page turn queued in the chapter before once came back after a conflict.)
    await new Promise((resolve) => setTimeout(resolve, 600));
    const opened = await call('canvas.read', {});
    const home = opened.nodes.find((item) => item.id === panelId)?.page;
    if (home && opened.pageId !== home) {
      console.log('NOTE the window was on page ' + opened.pageId + ' (kept: ' + opened.pages.some((item) => item.id === opened.pageId) + '), not on the page the panel went on, ' + home);
      await call('page.show', { pageId: home });
    }
    await wait(() => js(`${panel}?.querySelector('.browser-address')?.value === ${JSON.stringify(base + '/login')}`)).catch(async (error) => {
      const doc = await call('canvas.read', {});
      console.error('The browser panel did not show its address:', await js(`JSON.stringify({ exists: !!${panel}, value: ${panel}?.querySelector('.browser-address')?.value, html: ${panel}?.outerHTML?.slice(0, 600) })`),
        JSON.stringify({ node: doc.nodes.find((item) => item.id === panelId), pageShowing: doc.pageId, pages: doc.pages, windowPage: await js(`document.querySelector('#pages [aria-current=page]')?.dataset.pageId ?? null`),
          pinned: doc.panels.filter((item) => item.placement.kind === 'workspace').map((item) => [item.id, item.placement]) }));
      throw error;
    });
    const shown = await wait(() => browser.sessions().find((session) => session.url.startsWith(base))).catch(async (error) => {
      console.error('DEBUG', await js(`JSON.stringify({ dialog: document.getElementById('dialog').open, context: document.getElementById('context').hidden, rect: ${panel}.getBoundingClientRect(), body: document.body.className, message: document.getElementById('message').textContent })`), JSON.stringify(browser.sessions()));
      throw error;
    });
    // The page is drawn exactly on the panel's surface: the native view's place, in the window's
    // own units, is the surface's place on the page times the page's zoom.
    const placed = async () => {
      const surface = await js(`(() => { const r = ${panel}.querySelector('.browser-surface').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, outer: outerWidth, inner: innerWidth }; })()`);
      const zoom = window.webContents.getZoomFactor();
      const view = browser.views.get(shown.sessionId).view.getBounds();
      return { surface, zoom, view, ok: ['x', 'y', 'width', 'height'].every((key) => Math.abs(view[key] - surface[key] * zoom) <= 2) && view.width > 100 && view.height > 60 };
    };
    await wait(async () => (await placed()).ok, 8000).catch(async () => assert.fail('the browser view is not on its surface: ' + JSON.stringify(await placed())));
    console.log('PASS the browser page is drawn on its panel\'s surface', JSON.stringify(await placed()));
    // The page menu opens the browser over the window (Browser…, below), never as a block on the
    // page: New ▸ offers text, a picture and the book's widgets.
    await js(`(()=>{const box=document.getElementById('canvas').getBoundingClientRect(); document.getElementById('canvas').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:box.right-40,clientY:box.bottom-40}))})()`);
    const offered = await wait(() => js(`(()=>{const buttons=[...document.querySelectorAll('#context button')]; const submenu=buttons.find(node=>node.firstChild?.textContent==='New'); if(!submenu) return null; submenu.click(); const labels=[...document.querySelectorAll('#context button')].map(node=>node.firstChild?.textContent?.trim()); return labels.includes('Text') ? labels : null})()`));
    assert(offered.includes('Browser…') && offered.includes('Image…') && offered.includes('Widget') && !offered.some((label) => /Browser panel|Formula|^Table$/.test(label ?? '')), 'New ▸ has no browser, formula or table: ' + JSON.stringify(offered));
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    console.log('PASS the page menu opens the browser over the window; New ▸ has text, a picture and the book\'s widgets');
    // An address whose page sends the browser on still opens: the session is the caller's and shows
    // the page it ended on. One that cannot be reached keeps its session too, and says what failed.
    const nowhere = { x: 0, y: 0, width: 0, height: 0 };
    const hop = await call('browser.open', { url: base + '/hop', bounds: nowhere });
    assert.equal(hop.failed, undefined, 'a load given up for another is no failure: ' + hop.failed);
    await wait(() => pageOf(hop.sessionId).getURL() === base + '/login');
    const dead = await call('browser.open', { url: 'http://127.0.0.1:1/', bounds: nowhere });
    assert(dead.sessionId && /ERR_CONNECTION_REFUSED|ERR_/.test(dead.failed), 'an unreachable address answers with its session and the failure: ' + JSON.stringify(dead));
    assert(browser.views.has(dead.sessionId), 'its browser is there to be sent somewhere else');
    for (const opened of [hop, dead]) await call('browser.close', { sessionId: opened.sessionId });
    console.log('PASS a browser opens on a page that sends it on, and keeps its session when the address cannot be reached');
    // The toolbar moves the same signed-in session into a window overlay and back again.
    const overlay = 'document.getElementById("recording-overlay")';
    const stopButton = `[...${overlay}.querySelectorAll('button')].find(node => node.textContent === 'Stop')`;
    const overlayBounds = async id => {
      const expected = await js(`(() => { const r = ${overlay}.querySelector('.recording-surface').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
      const view = browser.views.get(id)?.view;
      const zoom = window.webContents.getZoomFactor();
      return view?.getVisible() && expected.width > 100 && expected.height > 60 &&
        Object.keys(expected).every(key => Math.abs(view.getBounds()[key] - expected[key] * zoom) <= 2);
    };
    async function chapterLayout() {
      const doc = await call('canvas.read', {});
      const chapters = await call('chapter.list', {});
      const pages = await js(`[...document.querySelectorAll('#pages [data-page]')].map(button =>
        [button.dataset.page, button.dataset.pageId ?? null])`);
      const drawn = await js(`[...document.querySelectorAll('#canvas > .node')].map(node =>
        [node.dataset.nodeId, node.offsetLeft, node.offsetTop, node.offsetWidth, node.offsetHeight])`);
      return { chapters, revision: doc.revision, pages: doc.pages, nodes: doc.nodes, blocks: doc.blocks, panels: doc.panels, strip: pages, drawn };
    }
    const beforePlaced = await chapterLayout();
    const placedBrowser = pageOf(shown.sessionId);
    await placedBrowser.executeJavaScript(`sessionStorage.setItem('test-session', 'same session')`);
    await js(`${panel}.querySelector('.browser-record').focus(); ${panel}.querySelector('.browser-record').click()`);
    await wait(() => js(`document.getElementById('dialog').open`));
    await js(`(() => { const f = document.getElementById('dialog-form'); f.querySelector('input').value = 'Panel workflow'; f.requestSubmit(); })()`);
    const recording = await wait(async () => (await call('browser.recordings', {})).find((item) => item.name === 'Panel workflow' && item.status === 'recording'));
    assert.equal(recording.sessionId, shown.sessionId);
    await wait(() => overlayBounds(shown.sessionId));
    assert.equal(pageOf(recording.sessionId), placedBrowser, 'the native browser session was reused');
    assert.equal(await placedBrowser.executeJavaScript(`sessionStorage.getItem('test-session')`), 'same session');
    assert.deepEqual(await chapterLayout(), beforePlaced);
    await signInOn(placedBrowser);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual((await call('wallet.list', {})).credentials.filter((item) => item.site === base), [], 'nothing saved while saving is off');
    await js(`${stopButton}.click()`);
    const panelRecording = await wait(async () => (await call('browser.recordings', {})).find((item) => item.name === 'Panel workflow' && item.status === 'stopped'));
    assert(panelRecording.apiCalls >= 3, 'the API calls of the workflow are in the recording');
    clean(fs.readFileSync(panelRecording.har, 'utf8'), 'the panel recording');
    assert((await call('canvas.read', {})).panels.some((item) => item.id === panelId), 'a browser the user opened stays open after recording');
    await wait(() => js(`!${overlay}.open && document.activeElement === ${panel}.querySelector('.browser-record')`), 5000)
      .catch(async () => assert.fail('focus did not return to the browser: ' + JSON.stringify(await js(`({
        overlay: ${overlay}.open, form: document.getElementById('dialog').open,
        active: document.activeElement?.outerHTML.slice(0, 180), panel: !!${panel}
      })`))));
    await wait(async () => (await placed()).ok);
    assert.deepEqual(await chapterLayout(), beforePlaced);
    await call('panel.close', { panelId });
    await wait(() => !browser.views.has(shown.sessionId));
    console.log('PASS recording reused the placed browser, restored its bounds and focus, and redacted a typed sign-in');

    // The book menu starts a temporary browser without adding a panel or committing a canvas edit.
    await wait(() => js(`!document.querySelector('[data-panel-id="${panelId}"]')`));
    const canvasBefore = await chapterLayout();
    await js(`document.getElementById('book').click()`);
    await wait(() => js(`(() => { const item = [...document.querySelectorAll('#context button')].find(node => node.textContent === 'Record a workflow…'); if (!item) return false; item.click(); return true; })()`));
    await wait(() => js(`document.getElementById('dialog').open`));
    await js(`(() => { const f = document.getElementById('dialog-form'); const fields = f.querySelectorAll('input'); fields[0].value = 'Book workflow'; fields[1].value = ${JSON.stringify(base + '/login')}; f.requestSubmit(); })()`);
    const menuRecording = await wait(async () => (await call('browser.recordings', {})).find(item => item.name === 'Book workflow' && item.status === 'recording'));
    await wait(() => overlayBounds(menuRecording.sessionId));
    assert.deepEqual(await chapterLayout(), canvasBefore);
    await js(`${stopButton}.click()`);
    await wait(() => js(`!${overlay}.open`));
    assert(!browser.views.has(menuRecording.sessionId), 'the temporary browser closes');
    assert.deepEqual(await chapterLayout(), canvasBefore);
    console.log('PASS recording from the book menu leaves no browser panel or canvas revision');

    // The page menu's Browser…: the browser over the window, recording from the start, with tabs.
    // A second tab records into the same recording; closing it keeps what it recorded.
    const overlayBefore = await chapterLayout();
    await js(`(()=>{const box=document.getElementById('canvas').getBoundingClientRect(); document.getElementById('canvas').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:box.right-40,clientY:box.bottom-40}))})()`);
    await wait(() => js(`(()=>{const item=[...document.querySelectorAll('#context button')].find(node=>node.firstChild?.textContent==='Browser…'); if(!item) return false; item.click(); return true})()`));
    await wait(() => js(`document.getElementById('dialog').open`));
    await js(`(() => { const f = document.getElementById('dialog-form'); f.querySelector('input').value = ${JSON.stringify('127.0.0.1:' + port + '/login')}; f.requestSubmit(); })()`);
    const browsing = await wait(async () => (await call('browser.recordings', {})).find((item) => item.name.startsWith('Browsing ') && item.status === 'recording'));
    await wait(() => overlayBounds(browsing.sessionId));
    const tabs = () => js(`[...${overlay}.querySelectorAll('.browser-tab')].map(tab => ({ sessionId: tab.dataset.sessionId, current: tab.dataset.current === 'true' }))`);
    assert.deepEqual(await tabs(), [{ sessionId: browsing.sessionId, current: true }]);
    await js(`${overlay}.querySelector('.browser-tab-new').click()`);
    await js(`(() => { const f = ${overlay}.querySelector('.browser-controls'); f.querySelector('input').value = ${JSON.stringify('127.0.0.1:' + port + '/login')}; f.requestSubmit(); })()`);
    const second = await wait(() => browser.sessions().find((item) => item.workflow?.recordingId === browsing.recordingId && item.sessionId !== browsing.sessionId));
    await wait(() => overlayBounds(second.sessionId));
    assert.equal(browser.views.get(browsing.sessionId).view.getVisible(), false, 'only the tab showing is drawn');
    await wait(async () => JSON.stringify(await tabs()) === JSON.stringify([{ sessionId: browsing.sessionId, current: false }, { sessionId: second.sessionId, current: true }]));
    await signInOn(pageOf(second.sessionId));
    await js(`${overlay}.querySelector('.browser-tab[data-session-id="${browsing.sessionId}"] .browser-tab-show').click()`);
    await wait(() => overlayBounds(browsing.sessionId));
    await js(`${overlay}.querySelector('.browser-tab[data-session-id="${second.sessionId}"] .browser-tab-close').click()`);
    await wait(() => !browser.views.has(second.sessionId));
    await wait(async () => (await tabs()).length === 1);
    await wait(() => overlayBounds(browsing.sessionId));
    await js(`${stopButton}.click()`);
    await wait(() => js(`!${overlay}.open`));
    const browsed = (await call('browser.recordings', {})).find((item) => item.recordingId === browsing.recordingId);
    assert.equal(browsed.status, 'stopped');
    assert(browsed.apiCalls >= 3 && browsed.signIns >= 1, 'the closed tab\'s sign-in and API calls are in the recording: ' + JSON.stringify(browsed));
    clean(fs.readFileSync(browsed.har, 'utf8'), 'the tabbed recording');
    assert(!browser.views.has(browsing.sessionId), 'the overlay\'s browser closes with it');
    assert.deepEqual(await chapterLayout(), overlayBefore);
    console.log('PASS the page menu\'s Browser opens the overlay recording from the start; a second tab records into it and keeps its traffic when closed');

    // 2. An agent records a workflow and the user signs in inside the overlay.
    await call('wallet.setOptions', { saveLogins: true });
    const started = await workspace.callAsVoice('browser.record', { name: 'Check invoices', url: base + '/login' });
    assert.deepEqual([started.status, started.temporary], ['recording', true]);
    const page = pageOf(started.sessionId);
    await wait(() => js(`${overlay}.open && ${overlay}.textContent.includes('Check invoices')`));
    await wait(() => overlayBounds(started.sessionId));
    await signInOn(page);
    if (process.env.ADAM_CHECK_SHOTS) fs.writeFileSync(process.env.ADAM_CHECK_SHOTS, (await window.webContents.capturePage()).toPNG());
    const saved = await wait(async () => (await call('wallet.list', {})).credentials.find((item) => item.site === base));
    assert.deepEqual([saved.name, saved.kind, saved.username, saved.captured], ['127.0.0.1 ' + port + ' login', 'account', ACCOUNT.email, true]);
    await wait(() => js(`[...document.querySelectorAll('.browser-notice')].some((node) => !node.hidden && node.textContent.includes('Saved login “127.0.0.1 ${port} login”'))`));
    // The same account again: updated in place (here unchanged), never duplicated.
    await page.executeJavaScript('location.reload()');
    await signInOn(page);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal((await call('wallet.list', {})).credentials.filter((item) => item.site === base).length, 1);
    const agentView = JSON.stringify(await workspace.callAsVoice('wallet.names', {}));
    assert(agentView.includes('"site":"' + base + '"') && !agentView.includes(ACCOUNT.password) && !agentView.includes(ACCOUNT.email), 'agents see the name and site only');
    // Developer tools for agents, on the signed-in page: its elements, its storage and a script run
    // in it, each redacted (the password typed, and the account, never come back).
    await page.executeJavaScript(`localStorage.setItem('theme', 'dark'); sessionStorage.setItem('remembered', ${JSON.stringify(ACCOUNT.password)}); true`);
    const devDom = await workspace.callAsVoice('browser.dom', { sessionId: started.sessionId, selector: '#f input, #items li', styles: ['display'] });
    assert(devDom.count >= 3 && devDom.elements.some((item) => item.tag === 'li') && devDom.elements.every((item) => item.styles?.display), 'browser.dom gives the elements: ' + JSON.stringify(devDom).slice(0, 300));
    const devStore = await workspace.callAsVoice('browser.storage', { sessionId: started.sessionId });
    assert.equal(devStore.localStorage.theme, 'dark', 'browser.storage gives localStorage');
    assert('remembered' in devStore.sessionStorage, 'and sessionStorage');
    const devEval = await workspace.callAsVoice('browser.evaluate', { sessionId: started.sessionId, expression: '({ title: document.title, items: document.querySelectorAll("#items li").length, typed: document.querySelector("[name=password]").value, account: document.querySelector("[name=email]").value })' });
    assert.equal(devEval.result.title, 'Test login', 'browser.evaluate runs in the page: ' + JSON.stringify(devEval));
    assert(devEval.result.items >= 1, 'and sees its state');
    assert.ok((await workspace.callAsVoice('browser.evaluate', { sessionId: started.sessionId, expression: 'nope(' })).error, 'a broken script comes back as error');
    clean(JSON.stringify([devDom, devStore, devEval]), 'browser.dom, browser.storage and browser.evaluate');
    console.log('PASS an agent reads the page through developer tools: elements, storage and a script run in it, with the password and account redacted');
    const stopped = await workspace.callAsVoice('browser.stopRecording', { recording: 'Check invoices' });
    assert.equal(stopped.browserClosed, true);
    assert(stopped.apiCalls >= 6 && stopped.signIns >= 2, 'two sign-ins and their API calls: ' + JSON.stringify(stopped));
    await wait(() => js(`!${overlay}.open`));
    assert.deepEqual((await call('canvas.read', {})).panels, canvasBefore.panels);
    assert(!browser.views.has(started.sessionId), 'the temporary browser is gone');
    const har = fs.readFileSync(stopped.har, 'utf8');
    clean(har, 'the recording archive');
    assert.equal(JSON.parse(har).log.version, '1.2');
    console.log('PASS agent-started recording in a temporary browser; sign-in saved for its site with a notice, updated not duplicated');

    const kept = await call('browser.record', { name: 'Keep session', url: base + '/login' });
    const keptPage = pageOf(kept.sessionId);
    await wait(() => overlayBounds(kept.sessionId));
    await js(`${overlay}.querySelector('input[type="checkbox"]').click(); ${stopButton}.click()`);
    const keptPanel = await wait(async () => (await call('canvas.read', {})).panels.find(item => item.config?.sessionId === kept.sessionId));
    await wait(() => js(`!${overlay}.open && !!document.querySelector('[data-panel-id="${keptPanel.id}"] .browser-surface')`));
    assert.equal(pageOf(kept.sessionId), keptPage, 'keeping the browser places its original session');
    await call('panel.close', { panelId: keptPanel.id });
    await wait(() => !browser.views.has(kept.sessionId));
    console.log('PASS the explicit Keep choice places the same browser session after recording');

    // 3. Agents study the recording and build a utility that signs in with the saved login.
    const listed = await workspace.callAsVoice('browser.recordings', {});
    assert(listed.some((item) => item.name === 'Check invoices' && item.status === 'stopped'));
    const detail = await workspace.callAsVoice('browser.recording', { recording: 'Check invoices', apiOnly: true });
    const loginCall = detail.entries.find((entry) => entry.signIn);
    const full = await workspace.callAsVoice('browser.recording', { recording: 'Check invoices', index: loginCall.index });
    assert.deepEqual(JSON.parse(full.requestBody), { email: '[redacted]', password: '[redacted]' });
    clean(JSON.stringify([detail, full]), 'browser.recording');
    const flows = await workspace.callAsVoice('api.workflows', { recording: 'Check invoices' });
    const signIn = flows.find((flow) => flow.kind === 'sign-in');
    assert.deepEqual(signIn.auth.login, { path: '/api/login', method: 'POST', body: { email: '$username', password: '$password' }, token: 'token' });
    assert(flows.some((flow) => flow.kind === 'list' && flow.endpoint.path === '/api/items'));
    await workspace.callAsVoice('api.saveContract', { id: 'invoices', name: 'Invoices', baseUrl: base, auth: { ...signIn.auth, credential: saved.name },
      endpoints: [{ id: 'list-items', method: 'GET', path: '/api/items', query: ['state'] }] });
    await call('api.approve', { id: 'invoices', approved: true });
    await workspace.callAsVoice('program.save', { id: 'open-invoices', name: 'Open invoices', api: 'invoices', call: 'list-items', params: { state: 'open' } });
    const run = await workspace.callAsVoice('program.run', { id: 'open-invoices' });
    assert(run.ok && run.data.includes('Invoice 1'), 'the utility signed in with the saved login and listed the invoices');
    console.log('PASS recording to contract and utility; the utility signs in with the site\'s saved login');

    // 4. The saved login fills the form on its own site and is refused anywhere else, by name.
    const same = await call('browser.open', { url: base + '/login', bounds: { x: 0, y: 0, width: 0, height: 0 } });
    await wait(() => pageOf(same.sessionId).executeJavaScript('!!document.querySelector("form")').catch(() => false));
    const filled = await workspace.callAsVoice('browser.signIn', { sessionId: same.sessionId, credential: saved.name, submit: true });
    assert.deepEqual(filled.filled, ['username', 'password']);
    assert(!JSON.stringify(filled).includes(ACCOUNT.password));
    await wait(() => pageOf(same.sessionId).executeJavaScript('document.getElementById("state").textContent').then((text) => text === 'signed in'));
    const other = await call('browser.open', { url: 'http://localhost:' + port + '/login', bounds: { x: 0, y: 0, width: 0, height: 0 } });
    await assert.rejects(workspace.callAsVoice('browser.signIn', { sessionId: other.sessionId, credential: saved.name }),
      new RegExp('Wrong site: login 127\\.0\\.0\\.1 ' + port + ' login belongs to ' + base.replace(/[.]/g, '\\.') + ' and is refused for http://localhost:' + port));
    await call('browser.close', { sessionId: same.sessionId });
    await call('browser.close', { sessionId: other.sessionId });
    console.log('PASS saved login fills its own site and is refused for another origin');
  } finally {
    server.close();
    try { await call('wallet.setOptions', { saveLogins: false }); } catch {}
  }
}

module.exports = { verifyBrowserWorkflow };
