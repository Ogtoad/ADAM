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
  // Adam writes into a block on screen: the pupil turns towards it.
  const target = await js(`(()=>{const v=document.querySelector('#canvas > .voice').getBoundingClientRect();
    const blocks=[...document.querySelectorAll('#canvas > .column > .block')].filter(b=>{const r=b.getBoundingClientRect();return b.textContent.trim()&&r.width&&r.top>0&&r.bottom<innerHeight&&(r.left>v.right||r.right<v.left)});
    const b=blocks.find(b=>b.getBoundingClientRect().left>v.right)??blocks[0];if(!b)return null;const r=b.getBoundingClientRect();return {id:b.dataset.blockId,x:r.left+r.width/2,y:r.top+Math.min(r.height/2,60)}})()`);
  assert(target, 'a block on screen beside the widget');
  const side = Math.sign(target.x - voice.x);
  const doc = await call('canvas.read', {});
  const { book, chapters, bookId, chapterId, locked, ...canvas } = doc;
  const block = canvas.pages.flatMap((page) => page.blocks).find((item) => item.id === target.id);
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

// The page text around the widget, at several places and Show levels.
async function verifyVoiceWrap({ window, js }) {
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

// A block of the wrap check's page: its own, or the rest of one that continued on a later page (a
// new id, the same logicalId).
const isWrapBlock = (block) => String(block.id).startsWith('wrapcheck.') || String(block.logicalId ?? '').startsWith('wrapcheck.');

// Both checks, leaving the book and the window as they found them: the check's page gathered
// up, the page that was showing shown again, the widget back in its place, the window maximized.
async function verifyVoiceWidget({ window, js, call }) {
  const before = await call('canvas.read', {});
  const voice = before.panels.find((panel) => panel.kind === 'voice');
  await verifyVoiceWrap({ window, js });
  await verifyVoiceEye({ window, js, call });
  for (let attempt = 0; ; attempt++) {
    const doc = await call('canvas.read', {});
    const { book, chapters, bookId, chapterId, locked, ...canvas } = doc;
    canvas.pages = canvas.pages.map((page) => ({ ...page, blocks: page.blocks.filter((block) => !isWrapBlock(block)) }))
      .filter((page) => page.blocks.length);
    canvas.pageId = canvas.pages.some((page) => page.id === before.pageId) ? before.pageId : canvas.pages[0].id;
    canvas.panels = canvas.panels.map((panel) => (panel.kind === 'voice' && voice ? { ...panel, placement: voice.placement, config: voice.config } : panel));
    try { await call('canvas.save', { baseRevision: doc.revision, canvas: { ...canvas, ...(chapterId ? { chapterId } : {}) } }); break; }
    catch (error) { if (attempt >= 5 || !/conflict/i.test(error.message)) throw error; await delay(200); }
  }
  window.maximize();
  await wait(() => js(`!document.querySelector('[data-block-id^="wrapcheck."]')`));
  await delay(600);
}

module.exports = { verifyVoiceEye, verifyVoiceWrap, verifyVoiceWidget };
