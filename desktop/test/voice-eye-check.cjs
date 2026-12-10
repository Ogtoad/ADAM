// The voice widget in the running app: the listening eye through its states, and the page text
// wrapping around the keyhole at several places. With ADAM_SHOTS set to a folder, a picture
// of each state is saved there.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');

async function wait(check, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await check();
    if (v) return v;
    await delay(40);
  }
  throw Error('Timed out: ' + String(check).slice(0, 180));
}

// Stands in for a call's audio in the page, the way AudioCall delivers it: a frame every 25 ms,
// samples while the assistant speaks and null while it is silent (voice.mjs, root.voiceProbe).
function installDriver() {
  if (window.__eyeDrive) return;
  let ticker = null, until = 0, heardUntil = 0, n = 0;
  const probe = () => document.querySelector('.voice-control').voiceProbe;
  const frame = () => { n++; const out = new Float32Array(512); for (let i = 0; i < 512; i++) out[i] = Math.sin((i + n * 40) / 9) * .1 + Math.sin((i + n * 17) / 23) * .05; return out; };
  const tick = () => { const speaking = performance.now() < until; probe().audio(speaking ? frame() : null, speaking ? 'Speaking' : 'Listening', !speaking && performance.now() < heardUntil ? .05 : 0); };
  window.__eyeDrive = {
    listen() { if (!ticker) ticker = setInterval(tick, 25); tick(); },
    speak(ms) { until = performance.now() + ms; this.listen(); },
    // The user speaking for a while: the microphone level the call would report.
    hear(ms) { heardUntil = performance.now() + ms; this.listen(); },
    end() { clearInterval(ticker); ticker = null; until = 0; probe().end(); },
  };
}

async function sizeWindow(window) {
  if (window.isMaximized()) { window.unmaximize(); await delay(400); }
  window.setBounds({ width: 1440, height: 900 });
  await delay(800);
}

async function verifyVoiceEye({ window, js, call }) {
  await sizeWindow(window);
  const shots = process.env.ADAM_SHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const state = () => js(`(()=>{const n=document.querySelector('.voice-control');const [x,y]=(n.dataset.pupil||'0,0').split(',').map(Number);return {eye:n.dataset.eye,look:n.dataset.eyeLook,call:n.dataset.eyeCall,mood:n.dataset.eyeMood,x,y}})()`);
  let last = null;
  const until = (test, ms) => wait(async () => { const s = await state(); last = s; return test(s) && s; }, ms)
    .catch((error) => { throw Error(error.message + ' — the widget showed ' + JSON.stringify(last)); });
  const shoot = async (name, whole = false) => {
    if (!shots) return;
    const rect = whole ? undefined : await js(`(()=>{const r=document.querySelector('#canvas > .voice').getBoundingClientRect();const pad=70;return {x:Math.max(0,Math.round(r.left-pad)),y:Math.max(0,Math.round(r.top-pad)),width:Math.round(r.width+2*pad),height:Math.round(r.height*1.9+2*pad)}})()`);
    const image = await window.webContents.capturePage(rect);
    fs.writeFileSync(path.join(shots, name + '.png'), image.toPNG());
  };
  await js(`(${installDriver})()`);
  const seen = {};
  seen.idle = await until((s) => s.eye === 'flat' && s.call === 'none');
  await shoot('eye-0-no-call');
  // A call that listens opens the eye.
  await js('__eyeDrive.listen()');
  seen.listening = await until((s) => s.eye === 'open' && s.call === 'listening');
  await shoot('eye-1-listening');
  // The voice speaks: the lids close and the line is the waveform.
  await js('__eyeDrive.speak(1500)');
  seen.speaking = await until((s) => s.eye === 'speaking', 2000);
  await delay(250);
  await shoot('eye-2-speaking');
  // It stops: the waveform settles to the line, then the eye opens again.
  seen.settling = await until((s) => s.eye === 'settling', 3000);
  seen.reopened = await until((s) => s.eye === 'open' || s.eye === 'opening', 3000);
  await shoot('eye-3-opening');
  await until((s) => s.eye === 'open' && !s.look, 4000);
  // A click far to the left of the widget: the pupil looks left, then comes back to rest.
  const voice = await js(`(()=>{const r=document.querySelector('#canvas > .voice').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  const click = { x: Math.max(8, Math.round(voice.x - 420)), y: Math.round(voice.y - 120) };
  window.webContents.sendInputEvent({ type: 'mouseDown', x: click.x, y: click.y, button: 'left', clickCount: 1 });
  window.webContents.sendInputEvent({ type: 'mouseUp', x: click.x, y: click.y, button: 'left', clickCount: 1 });
  seen.click = await until((s) => s.look === 'click' && s.x < -.5 && s.y < 0, 2000);
  // The user speaks: the eye attends, looking straight ahead, and a click does not turn it;
  // when they stop the lids lower again (mood quiet).
  await js('window.__eyeDrive.hear(1500)');
  seen.heard = await until((s) => s.mood === 'heard' && !s.look && s.x === 0 && s.y === 0, 2000);
  window.webContents.sendInputEvent({ type: 'mouseDown', x: click.x, y: click.y, button: 'left', clickCount: 1 });
  window.webContents.sendInputEvent({ type: 'mouseUp', x: click.x, y: click.y, button: 'left', clickCount: 1 });
  await delay(300);
  assert.equal((await state()).look, '', 'no look at a click while the user speaks');
  seen.quiet = await until((s) => s.mood === 'quiet' && s.eye === 'open', 4000);
  await delay(200);
  await shoot('eye-4-click');
  seen.rest = await until((s) => !s.look && s.x === 0 && s.y === 0, 4000);
  await verifyHearing({ js, until });
  await verifySessions({ js });
  seen.hearing = true;
  // Adam writes into a block on screen: the pupil turns towards it.
  const target = await js(`(()=>{const v=document.querySelector('#canvas > .voice').getBoundingClientRect();
    const blocks=[...document.querySelectorAll('#canvas > .column > .block')].filter(b=>{const r=b.getBoundingClientRect();return b.textContent.trim()&&r.width&&r.top>0&&r.bottom<innerHeight&&(r.left>v.right||r.right<v.left)});
    const b=blocks.find(b=>b.getBoundingClientRect().left>v.right)??blocks[0];if(!b)return null;const r=b.getBoundingClientRect();return {id:b.dataset.blockId,x:r.left+r.width/2,y:r.top+Math.min(r.height/2,60)}})()`);
  assert(target, 'a block on screen beside the widget');
  const side = Math.sign(target.x - voice.x);
  const doc = await call('canvas.read', {});
  const { book, chapters, bookId, chapterId, locked, ...canvas } = doc;
  const block = canvas.blocks.find((item) => item.id === target.id);
  block.runs = [...block.runs, { text: ' Adam added this.', marks: [] }];
  await call('canvas.save', { baseRevision: doc.revision, canvas: { ...canvas, ...(chapterId ? { chapterId } : {}) } });
  seen.work = await until((s) => s.look === 'work' && Math.sign(s.x) === side && Math.abs(s.x) > .3, 4000);
  await delay(250);
  await shoot('eye-5-work');
  await until((s) => !s.look, 5000);
  // An effect on a block (as the voice's tools put one) is looked at too.
  const left = await js(`(()=>{const v=document.querySelector('#canvas > .voice').getBoundingClientRect();
    const b=[...document.querySelectorAll('#canvas > .column > .block')].find(b=>{const r=b.getBoundingClientRect();return b.textContent.trim()&&r.width&&r.top>0&&r.bottom<innerHeight&&r.right<v.left});return b?.dataset.blockId})()`);
  if (left) {
    // The eye takes repeated work on one block within 2.5 s as a single look (a stream of output),
    // and this block may be the one the write above was just looked at in: let that pass.
    await new Promise((resolve) => setTimeout(resolve, 2700));
    await call('ui.effect', { action: 'highlight', target: { canvasId: 'workspace', element: { kind: 'block', id: left } } });
    seen.effect = await until((s) => s.look === 'work' && s.x < 0, 4000);
    await until((s) => !s.look, 5000);
  }
  await verifyArrivals({ js, call, until, shoot, after: target.id });
  seen.arrived = true;
  await verifyPointing({ js, call, shoot, blockId: target.id });
  seen.pointed = true;
  // A helper working: the eye stays open and no longer wanders.
  await js(`document.querySelector('.voice-control').voiceProbe.work(true)`);
  seen.thinking = await until((s) => s.call === 'thinking' && s.eye === 'open');
  await js(`document.querySelector('.voice-control').voiceProbe.work(false)`);
  // The voice speaks again: the lids close and the line becomes the waveform.
  await js('__eyeDrive.speak(1200)');
  seen.closing = await until((s) => s.eye === 'closing' || s.eye === 'speaking', 2000);
  seen.speakingAgain = await until((s) => s.eye === 'speaking', 2000);
  await js('__eyeDrive.end()');
  seen.ended = await until((s) => s.eye === 'flat' && s.call === 'none', 3000);
  console.log('PASS voice eye: speaking → settling → open → click look → work look (canvas write, ui effect) → thinking → closing → speaking → ended', JSON.stringify(seen));
}

// What somebody else puts on the canvas is shown as new, and the eye looks at it; the user's own
// editing is not; and a page that got something while another was showing is marked in the strip
// until it is turned to (main.mjs announce, from canvas.updated's `by` and `added`).
async function verifyArrivals({ js, call, until, shoot, after }) {
  const marked = (id) => js(`!!document.querySelector('[data-block-id="${id}"].arrived')`);
  const shown = (id) => js(`!!document.querySelector('[data-block-id="${id}"]')`);
  const paragraph = (id, text) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: [] }] });
  const strip = ({ book, chapters, bookId, chapterId, locked, ...canvas }) => ({ ...canvas, ...(chapterId ? { chapterId } : {}) });
  const added = [];
  await new Promise((resolve) => setTimeout(resolve, 2700));   // the look at the effect above has passed
  // A tool writes a paragraph: it is marked, and the eye looks at it.
  const written = await call('canvas.write', { markdown: 'This paragraph arrived from Adam.', after });
  added.push(...written.blockIds);
  await wait(() => marked(written.blockIds[0]), 4000);
  await until((s) => s.look === 'work', 4000);
  await shoot('eye-6-arrived', true);
  // The window's own save (the user typing) adds one: it is shown, and not marked.
  // It goes right after the paragraph that just arrived, which is on the page showing: at the
  // page's end it may not be, in a window too small for the whole page (a hosted runner's).
  const own = 'check-own-' + Date.now();
  added.push(own);
  // Tried again when the window saved in between (it may still be settling what just arrived,
  // as on a slow Mac): the save is then refused for its revision, and the document is read anew.
  await js(`(async()=>{for(let attempt=0;;attempt++){const doc=await window.adam.call('canvas.read',{});const {book,chapters,bookId,chapterId,locked,...canvas}=doc;
    const list=canvas.blocks;
    list.splice(list.findIndex(b=>b.id===${JSON.stringify(written.blockIds[0])})+1,0,${JSON.stringify(paragraph(own, 'Typed by the user.'))});
    try{await window.adam.call('canvas.save',{baseRevision:doc.revision,canvas:{...canvas,...(chapterId?{chapterId}:{})}});return}
    catch(error){if(attempt>=4||!/conflict|revision/i.test(error.message))throw error;await new Promise(r=>setTimeout(r,150))}}})()`);
  await wait(() => shown(own), 4000).catch(async (error) => {
    // Say where it is instead: in the document or not, on which page, and which page shows.
    const doc = await call('canvas.read', {});
    const at = doc.blocks.findIndex((block) => block.id === own);
    const page = (await call('page.list', {})).findLast((item) => at >= 0 && doc.blocks.findIndex((block) => block.id === item.blockId) <= at);
    const showing = await js(`({ blocks: document.querySelectorAll('#canvas [data-block-id]').length, page: document.querySelector('#pages [aria-current]')?.textContent ?? null, width: innerWidth, height: innerHeight })`);
    throw Error(error.message + ': the paragraph is ' + (at < 0 ? 'not in the document' : 'block ' + (at + 1) + ' of ' + doc.blocks.length + ', on page ' + page?.number) + ' (the workspace is at block ' + doc.blockId + ', revision ' + doc.revision + '); the window shows ' + JSON.stringify(showing));
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(await marked(own), false, 'the user\'s own new paragraph is not marked as arrived');
  // Something is put at the end of the chapter, on another page than the one showing: that page
  // is marked in the strip until it is turned to. (The text before it is made long enough that
  // the end is on a later page in any window.)
  const far = 'check-far-' + Date.now();
  const filler = (n) => paragraph('check-fill-' + Date.now() + '-' + n, 'Filler that runs the chapter on to a later page, so what comes at its end is elsewhere. '.repeat(8));
  const buttons = () => js(`[...document.querySelectorAll('#pages ol button[data-page]')].map((b) => ({ page: Number(b.dataset.page), start: b.dataset.start ?? null, current: b.getAttribute('aria-current') === 'page', arrived: b.dataset.arrived === 'true', blank: b.dataset.blank === 'true' }))`);
  const home = (await buttons()).find((item) => item.current);
  assert(home, 'a page is showing: ' + JSON.stringify(await buttons()));
  let doc = await call('canvas.read', {});
  await call('canvas.save', { baseRevision: doc.revision, canvas: strip({ ...doc, blocks: [...doc.blocks, ...Array.from({ length: 40 }, (_, n) => filler(n)), paragraph(far, 'Put on another page.')] }) });
  added.push(far);
  // The page that holds it, as the footer numbers the window's pages (data-start: the block each begins with).
  const pageOf = async (id) => {
    const order = (await call('canvas.read', {})).blocks.map((block) => block.id);
    const at = order.indexOf(id);
    return (await buttons()).filter((item) => !item.blank && (item.start === null || order.indexOf(item.start) <= at)).at(-1);
  };
  const dot = async () => (await pageOf(far))?.arrived === true;
  await wait(async () => (await call('canvas.geometry', {})).measured && (await dot()), 6000).catch(async (error) => {
    throw Error(error.message + ': ' + JSON.stringify({ far: await pageOf(far), home, pages: await buttons() }));
  });
  const elsewhere = await pageOf(far);
  assert.notEqual(elsewhere.page, home.page, 'the end of the chapter is on another page than the one showing');
  await shoot('eye-7-arrived-elsewhere', true);
  await js(`document.querySelector('#pages ol button[data-page="${elsewhere.page}"]').click()`);
  await wait(async () => !(await dot()) && (await shown(far)), 4000);
  // The user turns back, and the window has said so (the host's page showing is that one again).
  await js(`document.querySelector('#pages ol button[data-page="${home.page}"]').click()`);
  await wait(async () => (await call('canvas.geometry', {})).measured && (await call('page.list', {})).find((item) => item.current)?.number === home.page, 4000);
  await delay(300);
  // Back as it was: the page showing, without the added paragraphs.
  for (let attempt = 0; ; attempt++) {
    doc = await call('canvas.read', {});
    const canvas = strip(doc);
    canvas.blocks = canvas.blocks.filter((block) => !added.includes(block.id) && !String(block.id).startsWith('check-fill-'));
    try { await call('canvas.save', { baseRevision: doc.revision, canvas }); break; }
    catch (error) { if (attempt >= 4 || !/conflict|revision/i.test(error.message)) throw error; await delay(150); }
  }
  await wait(async () => !(await shown(own)) && !(await shown(far)), 4000);
  console.log('PASS arrivals: a tool\'s paragraph is marked and looked at, the user\'s own is not, another page is marked in the strip until turned to');
}

// Listening is not hearing speech (voice-state.mjs): the service's own voice detection opens the
// eye wide and its recognition is written on the card; once the service reports speech, a sound
// by itself only lifts the lids, and comes to nothing.
// The sessions the voice asked for are its work (voice-state.mjs sessionWork): thinking, in a
// tool, waiting for the user, and idle again when the last one ends.
async function verifySessions({ js }) {
  const work = () => js(`document.querySelector('.voice-control').dataset.voiceWork`);
  const say = (type, payload) => js(`document.querySelector('.voice-control').voiceProbe.session(${JSON.stringify({ type, payload })})`);
  assert.equal(await work(), 'idle');
  await say('session.started', { runId: 'check-other' });
  assert.equal(await work(), 'idle', 'a session nobody dispatched is not the voice\'s work');
  await say('session.started', { runId: 'check-run', origin: 'check-dispatch' });
  assert.equal(await work(), 'thinking');
  await say('session.tool', { runId: 'check-run', event: 'started', toolCallId: 'k' });
  assert.equal(await work(), 'tool');
  await say('session.tool', { runId: 'check-run', event: 'waiting', toolCallId: 'k' });
  assert.equal(await work(), 'waiting');
  await say('session.tool', { runId: 'check-run', event: 'approved', toolCallId: 'k' });
  assert.equal(await work(), 'thinking');
  await say('session.ended', { runId: 'check-run', outcome: 'completed' });
  assert.equal(await work(), 'idle');
  console.log('PASS sessions: a dispatched session is the voice\'s work as it thinks, calls a tool and waits; another session is not');
}

async function verifyHearing({ js, until }) {
  const input = () => js(`document.querySelector('.voice-control').dataset.voiceInput`);
  const stage = (name) => js(`document.querySelector('.voice-control').voiceProbe.stage(${JSON.stringify(name)})`);
  assert.equal(await input(), 'silent');
  await stage('speech-started');
  await until((s) => s.mood === 'heard', 2000);
  assert.equal(await input(), 'speech');
  await delay(1200);
  assert.equal((await js(`document.querySelector('.voice-control').dataset.eyeMood`)), 'heard', 'still attending: speech lasts until the service says it stopped');
  await stage('speech-stopped');
  assert.equal(await input(), 'recognising');
  await stage('transcribed');
  assert.equal(await input(), 'recognised');
  await wait(async () => (await input()) === 'silent', 3000);
  await until((s) => s.mood === 'quiet', 3000);
  // A sound with no speech reported: the lids lift (mood sound), and it never becomes speech.
  await js('window.__eyeDrive.hear(1200)');
  await until((s) => s.mood === 'sound', 2000);
  assert.equal(await input(), 'sound');
  await delay(700);
  assert.equal(await input(), 'sound', 'a sound that lasts is still not speech once the service reports speech itself');
  await until((s) => s.mood === 'quiet', 3000);
  await wait(async () => (await input()) === 'silent', 2000);
  console.log('PASS hearing: speech as the service reports it opens the eye wide; recognising and recognised follow; a sound alone only lifts the lids');
}

// Something pointed out to be talked about stays marked while the voice speaks, with a tick on
// the card towards it, and is let go a moment after the voice stops (pointing.mjs).
async function verifyPointing({ js, call, shoot, blockId }) {
  const pointed = () => js(`!!document.querySelector('[data-block-id="${blockId}"].pointed')`);
  const tick = () => js(`document.querySelector('.voice-control').dataset.pointing==='true'`);
  const result = await call('ui.effect', { action: 'point', ack: true, target: { canvasId: 'workspace', element: { kind: 'block', id: blockId } } });
  assert.equal(result.outcome, 'applied');
  assert.equal(await pointed(), true, 'the block is marked as pointed at');
  assert.equal(await tick(), true, 'the card has its tick towards it');
  await js('__eyeDrive.speak(2600)');
  await delay(2300);
  assert.equal(await pointed(), true, 'still marked while the voice speaks, past a highlight\'s time');
  await shoot('eye-8-pointed', true);
  await wait(async () => !(await pointed()) && !(await tick()), 4000);
  // With nothing said, it is let go on its own.
  await call('ui.effect', { action: 'point', target: { canvasId: 'workspace', element: { kind: 'block', id: blockId } } });
  await wait(pointed, 2000);
  await wait(async () => !(await pointed()), 8000);
  console.log('PASS pointing: marked with a tick on the card, held while the voice speaks, let go after it stops, and on its own when nothing is said');
}

// The page text around the widget, at several places and Show levels.
async function verifyVoiceWrap({ window, js, call, keepChapter = false }) {
  // A chapter of its own: the check's text is the whole of it (voice-wrap-assert.mjs showWrapPage).
  const chapter = await ownChapter(call, js);
  try {
    await wrapAround({ window, js });
  } finally {
    if (!keepChapter) await chapter.end();
  }
  return chapter;
}

// Opens a new chapter for a check and gives back how to end it: the chapter that was showing
// opened again and the check's chapter deleted.
async function ownChapter(call, js) {
  const before = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Voice widget check' })).chapterId;
  await wait(() => js(`document.getElementById('chapter')?.textContent === 'Voice widget check'`));
  return {
    id: own,
    async end() {
      await call('chapter.open', { chapterId: before });
      await call('chapter.delete', { chapterId: own });
    },
  };
}

async function wrapAround({ window, js }) {
  const shots = process.env.ADAM_SHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const wrap = await import(pathToFileURL(path.join(__dirname, 'voice-wrap-assert.mjs')).href);
  const blocks = wrap.wrapPageBlocks();
  const show = (options) => js(`(${wrap.showWrapPage})(${JSON.stringify({ ...options, blocks })})`);
  const report = () => js(`(${wrap.wrapReport})()`);
  // The log has lines, so the stem is there.
  // An ordinary window size, so the page's columns are full around the widget.
  await sizeWindow(window);
  // The log has lines it shows at every level (replies are essential), so the stem is there.
  for (let i = 1; i <= 4; i++) window.webContents.send('voice:event', { kind: 'mark', label: 'Helper answered · Wrap check reply ' + i + '.' });
  await show({});
  const places = await js(`(()=>{const c=document.querySelector('#canvas');const b=c.getBoundingClientRect();const cols=[...c.querySelectorAll(':scope > .column')].map(n=>n.getBoundingClientRect());
    const x=px=>(px-b.left)/c.clientWidth;const mid=cols[Math.min(1,cols.length-1)];
    return {gutter:null, inColumn:{x:x((mid.left+mid.right)/2),y:.5}, columnEdge:{x:x(mid.left+80),y:.65}, leftEdge:{x:0,y:.4}, rightEdge:{x:1,y:.5}, top:{x:.5,y:0}, bottom:{x:.45,y:1}}})()`);
  const failures = [];
  const results = {};
  for (const [name, at] of Object.entries(places)) {
    for (const [level, logExpanded] of [['essential', false], ['none', false], ['debug', true]]) {
      await show({ at, show: level, logExpanded });
      // The wrap is measured from the page a moment after it changes (and again a little later):
      // a report that is not yet in order is taken again until it is, or stays wrong.
      let r = await report();
      for (let tries = 0; !r.ok && tries < 20; tries++) { await delay(150); r = await report(); }
      const key = name + '/' + level + (logExpanded ? '+expanded' : '');
      results[key] = { ok: r.ok, beside: r.beside, clearance: r.clearance, stem: !!r.stem };
      if (!r.ok) failures.push({ key, intersecting: r.intersecting, unmet: r.unmet, heldAway: r.heldAway, ...(process.env.ADAM_WRAP_DIAG ? { diag: await js(fs.readFileSync(process.env.ADAM_WRAP_DIAG, 'utf8')) } : {}) });
      if (!r.stem !== (level === 'none')) failures.push({ key, stem: 'the stem is there exactly when the log shows lines' });
      if (name === 'gutter' && !r.beside) failures.push({ key, beside: 'no text beside the widget on the gutter: the check would prove nothing' });
      if (shots && level === 'essential') fs.writeFileSync(path.join(shots, 'wrap-' + name + '.png'), (await window.webContents.capturePage()).toPNG());
    }
  }
  await show({ at: null, show: 'essential' });
  assert.deepEqual(failures, [], 'page text and the voice widget: ' + JSON.stringify(failures, null, 1));
  console.log('PASS voice wrap: no line meets the keyhole, none shortened that does not, none held away', JSON.stringify(results));
}

// Both checks, in a chapter of their own, leaving the book and the window as they found them: the
// chapter that was showing shown again, the check's chapter gone, the widget back in its place,
// the window maximized.
async function verifyVoiceWidget({ window, js, call }) {
  const before = await call('canvas.read', {});
  const voice = before.panels.find((panel) => panel.kind === 'voice');
  // The eye check works on the wrap check's text, in its chapter.
  const chapter = await verifyVoiceWrap({ window, js, call, keepChapter: true });
  try {
    await verifyVoiceEye({ window, js, call });
  } finally {
    await chapter.end();
  }
  for (let attempt = 0; ; attempt++) {
    const doc = await call('canvas.read', {});
    const { book, chapters, bookId, chapterId, locked, ...canvas } = doc;
    canvas.panels = canvas.panels.map((panel) => (panel.kind === 'voice' && voice ? { ...panel, placement: voice.placement, config: voice.config } : panel));
    try { await call('canvas.save', { baseRevision: doc.revision, canvas: { ...canvas, ...(chapterId ? { chapterId } : {}) } }); break; }
    catch (error) { if (attempt >= 5 || !/conflict/i.test(error.message)) throw error; await delay(200); }
  }
  window.maximize();
  await wait(() => js(`!document.querySelector('[data-block-id^="wrapcheck."]')`));
  await delay(600);
}

module.exports = { verifyVoiceEye, verifyVoiceWrap, verifyVoiceWidget };
