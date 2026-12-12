// Records the animations in the README from the running app: the voice card through a call, widgets
// and live panels arriving on a page, and scripted widgets drawn and handled with the pointer.
// It runs inside the real-app check on a throwaway state folder and Git fixture:
//
//   ADAM_CHECK_ONLY=readme-media ADAM_README_MEDIA=<output folder> ADAM_STATE_DIR=<new folder> \
//     ADAM_VOICE_PROFILE=<new folder> ADAM_WORKSPACE=<a small Git repository> electron43 desktop --verify-workspace
//
// Everything on screen is the app's own: pages written with canvas.write, widgets made with
// widget.create, commands started with shell.run, a feed connected with connections.connect (served
// here from this process). Two things stand in for what a recording cannot have: the call's audio
// is the voice card's own probe (agents/voice/voice.mjs, voiceProbe), as in test/voice-eye-check.cjs,
// and the pointer is drawn into the page, since a page capture does not include the system's.
// ffmpeg turns the frames into GIFs. ADAM_README_ONLY=voice,widgets,maths records some of them.
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { spawnSync } = require('node:child_process');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const WIDTH = 1200, HEIGHT = 640;

const FOURIER = {
  html: '<div class="h-stack-tight"><div class="h-between"><span class="h-label">Terms in the sum</span><span id="n" class="h-mono"></span></div>'
    + '<input id="s" type="range" min="1" max="25" step="1" value="1" style="width:100%;accent-color:var(--ink)">'
    + '<svg id="p" style="width:100%;display:block;overflow:visible"></svg></div>',
  script: `
const svg = root.querySelector('#p'), slider = root.querySelector('#s'), out = root.querySelector('#n');
const line = (d, style) => '<path d="' + d + '" fill="none" style="' + style + '"/>';
function draw() {
  const w = Math.max(200, root.clientWidth), h = Math.round(w * .52), n = +slider.value;
  svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.style.height = h + 'px';
  out.textContent = 'n = ' + n;
  const X = (x) => (x + 2 * Math.PI) / (4 * Math.PI) * w, Y = (y) => h / 2 - y * h / 3;
  let sum = '', square = '';
  for (let i = 0; i <= 480; i++) {
    const x = -2 * Math.PI + i / 480 * 4 * Math.PI;
    let y = 0; for (let k = 1; k <= n; k++) y += Math.sin((2 * k - 1) * x) / (2 * k - 1);
    sum += (i ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(4 / Math.PI * y).toFixed(1);
    square += (i ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(Math.sign(Math.sin(x)) || 1).toFixed(1);
  }
  svg.innerHTML = line('M0 ' + h / 2 + 'H' + w, 'stroke:var(--quiet);stroke-width:.6')
    + line('M' + w / 2 + ' 0V' + h, 'stroke:var(--quiet);stroke-width:.6')
    + line(square, 'stroke:var(--quiet);stroke-width:1;stroke-dasharray:3 4')
    + line(sum, 'stroke:var(--ink);stroke-width:1.6');
  adam.resize();
}
slider.addEventListener('input', draw);
new ResizeObserver(draw).observe(root);
draw();`,
};

const CIRCLE = {
  html: '<div class="h-stack-tight"><svg id="c" style="width:100%;display:block;touch-action:none;cursor:pointer"></svg>'
    + '<div class="h-between h-mono h-small"><span id="a"></span><span id="x"></span><span id="y"></span></div></div>',
  script: `
const svg = root.querySelector('#c');
let theta = Math.PI / 5, box = null;
function draw() {
  const w = Math.max(220, root.clientWidth), h = Math.round(w * .5), r = h * .4, cx = r + 12, cy = h / 2;
  box = { cx, cy };
  svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.style.height = h + 'px';
  const px = cx + r * Math.cos(theta), py = cy - r * Math.sin(theta);
  const left = cx + r + 26, span = w - left - 6, t = ((theta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let wave = '';
  for (let i = 0; i <= 200; i++) { const u = i / 200 * 2 * Math.PI; wave += (i ? 'L' : 'M') + (left + u / (2 * Math.PI) * span).toFixed(1) + ' ' + (cy - r * Math.sin(u)).toFixed(1); }
  const wx = left + t / (2 * Math.PI) * span;
  const s = (style) => ' style="fill:none;' + style + '"';
  svg.innerHTML = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '"' + s('stroke:var(--quiet);stroke-width:1') + '/>'
    + '<path d="M' + (cx - r - 8) + ' ' + cy + 'H' + (w - 2) + 'M' + cx + ' ' + (cy - r - 8) + 'V' + (cy + r + 8) + '"' + s('stroke:var(--quiet);stroke-width:.6') + '/>'
    + '<path d="' + wave + '"' + s('stroke:var(--quiet);stroke-width:1') + '/>'
    + '<path d="M' + cx + ' ' + cy + 'L' + px + ' ' + py + '"' + s('stroke:var(--ink);stroke-width:1.4') + '/>'
    + '<path d="M' + px + ' ' + py + 'V' + cy + '"' + s('stroke:var(--ink);stroke-width:1.4;stroke-dasharray:3 3') + '/>'
    + '<path d="M' + px + ' ' + py + 'H' + wx + '"' + s('stroke:var(--quiet);stroke-width:.8;stroke-dasharray:2 4') + '/>'
    + '<path d="M' + wx + ' ' + cy + 'V' + py + '"' + s('stroke:var(--ink);stroke-width:1.4') + '/>'
    + '<circle cx="' + px + '" cy="' + py + '" r="5" style="fill:var(--ink)"/>'
    + '<circle cx="' + wx + '" cy="' + py + '" r="3.5" style="fill:var(--ink)"/>';
  root.querySelector('#a').textContent = 'θ = ' + t.toFixed(2);
  root.querySelector('#x').textContent = 'cos θ = ' + Math.cos(t).toFixed(2);
  root.querySelector('#y').textContent = 'sin θ = ' + Math.sin(t).toFixed(2);
  adam.resize();
}
function turn(event) {
  const b = svg.getBoundingClientRect(), k = b.width / svg.viewBox.baseVal.width;
  theta = Math.atan2(-(event.clientY - b.top - box.cy * k), event.clientX - b.left - box.cx * k);
  draw();
}
svg.addEventListener('pointerdown', (event) => { svg.setPointerCapture(event.pointerId); turn(event); });
svg.addEventListener('pointermove', (event) => { if (event.buttons) turn(event); });
new ResizeObserver(draw).observe(root);
draw();`,
};

async function record({ window, call, out, only = (process.env.ADAM_README_ONLY ?? 'voice,widgets,maths').split(',') }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  // The mouse goes through the debugger's input, which reaches a widget's sandboxed frame as well.
  if (!contents.debugger.isAttached()) contents.debugger.attach('1.3');
  const mouse = (type, x, y, more = {}) => contents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x: Math.round(x), y: Math.round(y), ...more });
  const frames = path.join(out, 'frames');
  fs.mkdirSync(out, { recursive: true });
  const step = async (name, run) => { try { return await run(); } catch (error) { console.log('readme-media: ' + name + ': ' + error.message); return null; } };

  window.unmaximize();
  for (let tries = 0; tries < 20; tries++) {
    window.setContentSize(WIDTH, HEIGHT);
    await pause(400);
    if (await js(`innerWidth === ${WIDTH} && innerHeight === ${HEIGHT}`)) break;
  }

  // The pointer, drawn into the page and moved with the real mouse events.
  await js(`(()=>{ if (document.getElementById('readme-pointer')) return; const n=document.createElement('div'); n.id='readme-pointer';
    n.style.cssText='position:fixed;left:-40px;top:-40px;z-index:2147483647;pointer-events:none;width:22px;height:22px';
    n.innerHTML='<svg viewBox="0 0 22 22" width="22" height="22"><path d="M2 1.5v16l4.2-4 2.9 6.6 2.6-1.1-2.9-6.5H15z" fill="#111" stroke="#fff" stroke-width="1.3" stroke-linejoin="round"/></svg>';
    document.body.append(n) })()`);
  let pointer = { x: WIDTH * .7, y: HEIGHT * .85 };
  const place = (x, y, buttons) => { pointer = { x, y }; mouse('mouseMoved', x, y, buttons ? { button: 'left', buttons: 1 } : {}); return js(`(()=>{const n=document.getElementById('readme-pointer'); n.style.left='${x - 2}px'; n.style.top='${y - 1}px'})()`); };
  const glide = async (x, y, ms = 600, buttons = false) => {
    const from = { ...pointer }, steps = Math.max(2, Math.round(ms / 30));
    for (let i = 1; i <= steps; i++) { const t = i / steps, e = t * t * (3 - 2 * t); await place(from.x + (x - from.x) * e, from.y + (y - from.y) * e, buttons); await pause(22); }
  };
  const press = () => mouse('mousePressed', pointer.x, pointer.y, { button: 'left', buttons: 1, clickCount: 1 });
  const release = () => mouse('mouseReleased', pointer.x, pointer.y, { button: 'left', buttons: 0, clickCount: 1 });
  const click = async (x, y, ms) => { await glide(x, y, ms); await pause(120); await press(); await pause(60); await release(); await pause(250); };
  const hidePointer = () => place(-60, -60);
  // The middle of a node in the page, or inside a widget's frame (frame coordinates added to the frame's own).
  const rect = (source) => js(`(()=>{const n=(${source})(); if(!n) return null; const r=n.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}})()`);
  const panel = (id) => `document.querySelector('[data-panel-id="${id}"]')`;

  // Frames are taken as fast as the page gives them, each with its time; ffmpeg lays them on a steady clock.
  async function film(name, area, play, { fps = 12, width = 1000 } = {}) {
    const dir = path.join(frames, name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const taken = [];
    let on = true;
    const loop = (async () => {
      while (on) {
        const at = Date.now();
        const image = await contents.capturePage(area);
        const file = path.join(dir, String(taken.length).padStart(5, '0') + '.png');
        fs.writeFileSync(file, image.toPNG());
        taken.push({ file, at });
        const rest = 1000 / fps - (Date.now() - at);
        if (rest > 0) await pause(rest);
      }
    })();
    try { await play(); } finally { on = false; await loop; }
    const list = taken.map((frame, i) => `file '${frame.file}'\nduration ${(((taken[i + 1]?.at ?? frame.at + 1500) - frame.at) / 1000).toFixed(3)}`).join('\n') + `\nfile '${taken.at(-1).file}'\n`;
    fs.writeFileSync(path.join(dir, 'frames.txt'), list);
    const gif = path.join(out, name + '.gif');
    const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'frames.txt'),
      '-vf', `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, '-loop', '0', gif], { encoding: 'utf8' });
    if (made.status !== 0) throw Error('ffmpeg: ' + (made.stderr || made.error?.message));
    fs.copyFileSync(taken[Math.floor(taken.length / 2)].file, path.join(out, name + '-still.png'));
    console.log('readme-media: ' + name + '.gif ' + taken.length + ' frames, ' + Math.round(fs.statSync(gif).size / 1024) + ' KB');
  }

  // Each scene is a chapter of its own, named by its title, so its text starts on a page of its
  // own. They are taken away again at the end.
  const home = (await call('canvas.read', {})).chapterId;
  const made = [];
  const fresh = async (markdown) => {
    const title = markdown.match(/^# (.*)$/m)?.[1] ?? 'README scene';
    const { chapterId } = await call('chapter.create', { title });
    made.push(chapterId);
    await call('canvas.write', { markdown });
    await pause(900);
    await call('page.show', { number: 1 });
    await pause(400);
    await js('document.activeElement?.blur(), getSelection().removeAllRanges()');
    return chapterId;
  };
  const closeAll = async (ids) => { for (const id of ids) await call('widget.close', { panelId: id }).catch(() => call('panel.close', { panelId: id }).catch(() => {})); };

  // The call's audio, from the card's own probe: silence while it listens, samples while it speaks,
  // and the microphone level while the user does. Between scenes the card listens, as in a call.
  await js(`(()=>{ if (window.__call) return; let ticker=null, until=0, heardUntil=0, n=0;
      const probe=()=>document.querySelector('.voice-control').voiceProbe;
      const frame=()=>{ n++; const out=new Float32Array(512); const loud=.07+.06*Math.sin(n/7)+.03*Math.sin(n/2.3); for(let i=0;i<512;i++) out[i]=Math.sin((i+n*40)/9)*loud+Math.sin((i+n*17)/23)*loud*.5; return out };
      const tick=()=>{ const speaking=performance.now()<until; probe().audio(speaking?frame():null, speaking?'Speaking':'Listening', !speaking&&performance.now()<heardUntil?.05:0) };
      window.__call={ listen(){ if(!ticker) ticker=setInterval(tick,25); tick() }, speak(ms){ until=performance.now()+ms; this.listen() }, hear(ms){ heardUntil=performance.now()+ms; this.listen() },
        end(){ clearInterval(ticker); ticker=null; until=0; probe().end() } } })()`);
  const before = await call('workspace.config', {});
  // (columns: what the scene was shot with when the page had columns; the page has none now.)
  const look = async (_columns, fontSize = 17) => { await call('workspace.configure', { fontSize }); await pause(500); };
  await js('__call.listen()');

  // 1. Widgets and live panels: a checklist made from a description and used with the pointer, a
  // process source panel while commands run, changed files bound to the Git source, and a connected feed.
  if (only.includes('widgets')) {
    await look(4);
    await fresh([
      '# Release day',
      'Say what you need and it is built on the page while you talk: a checklist to tick, the commands that are running, the files that changed, the feed you follow.',
      'Each one is live. A table bound to a source fills and refreshes itself, a progress bar moves as the work does, and what you tick or press goes back to the assistant.',
      'They take real room among the text, follow the theme, and are saved with the book, so they are there when you open it again.',
    ].join('\n\n'));
    const feed = createServer((request, response) => {
      const entries = ['Panels span any number of columns', 'A terminal whose shell has ended starts again on request', 'Helpers can read the embedded browser', 'Activity shows running commands and helpers', 'Adam 0.1.1']
        .map((title, i) => `<entry><id>urn:adam:${i}</id><title>${title}</title><link href="https://example.com/changes/${i}"/><updated>2026-12-0${2 - Math.min(1, i >> 1)}T0${9 - i}:00:00Z</updated></entry>`).join('');
      response.setHeader('content-type', 'application/atom+xml');
      response.end(`<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Adam changes</title><id>urn:adam:changes</id><updated>2026-12-02T09:00:00Z</updated>${entries}</feed>`);
    }).listen(0, '127.0.0.1');
    await once(feed, 'listening');
    const opened = [];
    await place(WIDTH * .62, HEIGHT * .9);
    await film('widgets', undefined, async () => {
      await pause(1000);
      await step('checklist', () => call('widget.create', { title: 'Release checklist', panelId: 'panel.widget.readme-release', place: { x: 0.006, y: -0.48, width: 0.238 }, pinned: true, spec: { elements: [
        { kind: 'text', key: 'note', text: 'Three steps left.' },
        { kind: 'checklist', key: 'steps', items: [{ id: 'tests', label: 'Tests pass' }, { id: 'notes', label: 'Release notes written' }, { id: 'tag', label: 'Tag pushed' }] },
        { kind: 'progress', key: 'done', value: 0, label: 'Done' },
        { kind: 'actions', buttons: [{ id: 'ship', label: 'Ship it', primary: true }] },
      ] } }));
      opened.push('panel.widget.readme-release');
      await pause(1300);
      const boxes = await js(`[...${panel('panel.widget.readme-release')}.querySelectorAll('input[type=checkbox]')].map(n=>{const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})`);
      for (const [i, box] of boxes.slice(0, 2).entries()) {
        await click(box.x, box.y, 650);
        await step('progress', () => call('widget.set', { panelId: 'panel.widget.readme-release', progress: { done: (i + 1) / 3 }, text: { note: i ? 'One step left.' : 'Two steps left.' } }));
        await pause(450);
      }
      // Off the widget, so its controls go again.
      await glide(WIDTH * .34, HEIGHT * .72, 600);
      await step('processes', async () => opened.push((await call('panel.open', { sourceId: 'workspace.processes', title: 'Commands', x: 0.256, y: -0.48, width: 0.238, pinned: true, fields: ['label', 'runState'] })).panelId ?? 'panel.processes'));
      await pause(700);
      for (const [title, command] of [['Unit tests', 'sleep 4'], ['Linux package', 'sleep 9']])
        await step(title, () => call('shell.run', { command, title }));
      await pause(1600);
      await step('git', () => call('widget.create', { title: 'Changed files', panelId: 'panel.widget.readme-git', place: { x: 0.256, y: -0.27, width: 0.238 }, pinned: true, spec: { elements: [
        { kind: 'table', columns: ['File', 'Change'], bind: { sourceId: 'workspace.git', entryKinds: ['changedFile'], fields: ['path', 'change'], order: [{ field: 'path' }], limit: 8 } },
      ] } }));
      opened.push('panel.widget.readme-git');
      await pause(1500);
      const linked = await step('feed', () => call('connections.connect', { kind: 'feed', id: 'changes', url: `http://127.0.0.1:${feed.address().port}/feed.xml` }));
      if (process.env.ADAM_README_DEBUG) console.log('readme-media: feed', JSON.stringify(linked), JSON.stringify(await call('connections.list', {})));
      const sourceId = linked?.sourceId ?? (await call('connections.list', {})).find((item) => item.id === 'changes')?.sourceId;
      if (sourceId) await step('feed panel', async () => opened.push((await call('panel.open', { sourceId, title: 'Adam changes', x: 0.006, y: -0.06, width: 0.238, pinned: true, fields: ['title'] })).panelId));
      await pause(1200);
      await glide(WIDTH * .5, HEIGHT * .93, 700);
      await pause(4200);
    });
    if (process.env.ADAM_README_DEBUG) console.log('readme-media: panels', JSON.stringify((await call('canvas.read', {})).panels.map((p) => [p.id, p.kind, p.placement])));
    feed.close();
    await step('disconnect', () => call('connections.disconnect', { id: 'changes' }));
    await closeAll(opened.filter(Boolean));
  }

  // 2. Mathematics: formulas typeset on the page, and two scripted widgets handled with the pointer.
  if (only.includes('maths')) {
    await look(3, 16);
    await fresh([
      '# A square wave from sines',
      'A square wave of period $2\\pi$ is odd, so its Fourier series has only sine terms, and only the odd harmonics survive:',
      '$$f_n(x)=\\frac{4}{\\pi}\\sum_{k=1}^{n}\\frac{\\sin(2k-1)x}{2k-1}$$',
      'Each term added sharpens the edges. The overshoot beside each jump never goes away, though: it narrows, and settles at about $9\\%$ of the jump. That is the Gibbs phenomenon.',
      'A point on the unit circle at angle $\\theta$ has coordinates $(\\cos\\theta,\\ \\sin\\theta)$, and $e^{i\\theta}=\\cos\\theta+i\\sin\\theta$. Unroll its height against the angle and the curve is $\\sin\\theta$.',
    ].join('\n\n'));
    const opened = ['panel.widget.readme-fourier', 'panel.widget.readme-circle'];
    await place(WIDTH * .5, HEIGHT * .92);
    await film('maths', undefined, async () => {
      await pause(900);
      await step('fourier', () => call('widget.create', { title: 'Partial sums', panelId: opened[0], spec: { elements: [{ kind: 'html', height: 200, ...FOURIER }] } }));
      await pause(1500);
      await step('circle', () => call('widget.create', { title: 'Unit circle', panelId: opened[1], spec: { elements: [{ kind: 'html', height: 180, ...CIRCLE }] } }));
      await pause(1600);
      const frameOf = (id) => rect(`()=>${panel(id)}?.querySelector('iframe')`);
      const slide = await frameOf(opened[0]);
      if (slide) {
        // The slider is the first thing in the frame, a few pixels under its label.
        const y = slide.y + 34, left = slide.x + 14, right = slide.x + slide.width - 14;
        await glide(left, y, 800); await press();
        await glide(left + (right - left) * .3, y, 1500, true); await pause(500);
        await glide(right, y, 1900, true); await pause(700);
        await glide(left + (right - left) * .16, y, 1300, true); await release(); await pause(600);
      }
      const circle = await frameOf(opened[1]);
      if (circle) {
        const h = circle.width * .5, r = h * .4, cx = circle.x + r + 12, cy = circle.y + h / 2;
        const at = (a) => [cx + r * Math.cos(a), cy - r * Math.sin(a)];
        await glide(...at(Math.PI / 5), 900); await press();
        for (let i = 1; i <= 60; i++) { await place(...at(Math.PI / 5 + i / 60 * 2.2 * Math.PI), true); await pause(55); }
        await release(); await pause(1500);
      }
    });
    if (process.env.ADAM_README_DEBUG) console.log('readme-media: panels', JSON.stringify((await call('canvas.read', {})).panels.map((p) => [p.id, p.kind, p.placement])));
    await closeAll(opened);
  }
  // 3. The voice card through a call: it opens to listen, attends while the user speaks, looks at
  // what is written for them, and its line carries the voice when it answers.
  if (only.includes('voice')) {
    await look(3);
    await fresh([
      '# Thursday release',
      'The 0.2 build is cut from `main` on Thursday morning. Everything the release needs is on this page: the notes, the open questions and the steps that are left.',
      '## Open questions',
      'Whether the Windows installer is signed for this release is still undecided. If it is not, the notes say so, with the checksum to compare.',
      'The import from an older book keeps its chapters and widgets. Recorded browser sessions are left behind, and the notes should say that too.',
      '## What is left',
    ].join('\n\n'));
    const say = (event) => contents.send('voice:event', event);
    await hidePointer();
    // The left two thirds of the window, where the card and the page it wraps are.
    await film('voice', { x: 0, y: 0, width: 800, height: HEIGHT }, async () => {
      await pause(1200);
      await js('__call.hear(2200)');
      await pause(2300);
      say({ kind: 'mark', label: 'Helper is working' });
      await pause(700);
      for (const item of ['- Run the full check on both packages', '- Write the release notes from the changes since 0.1.1', '- Tag `v0.2.0` and publish the checksums']) {
        await call('canvas.write', { markdown: item });
        await pause(1100);
      }
      say({ kind: 'mark', label: 'Helper answered · Three steps are on the page.' });
      await js('__call.speak(3000)');
      await pause(3300);
      await pause(2200);
    }, { width: 800 });
    await pause(300);
  }

  await js('__call.end()');
  await call('chapter.open', { chapterId: home }).catch(() => {});
  for (const chapterId of made) await call('chapter.delete', { chapterId }).catch(() => {});
  await call('workspace.configure', { fontSize: before.fontSize });
  console.log('PASS readme media in ' + out);
}

module.exports = { record };
