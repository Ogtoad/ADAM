const assert = require('node:assert/strict');
const { MOD } = require('./mod.cjs');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function wait(check) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await pause(50);
  }
  throw Error('Timed out: ' + check.toString().slice(0, 180));
}

async function verifyCanvasRefactor({ window, workspace, call, js }) {
  assert.equal(await js('typeof globalThis.__adamCanvasReflow'), 'function',
    'Install the refactor probe in a disposable copy before running this check.');
  const snapshot = () => call('canvas.read', {});
  const config = { columns: 2, autoColumns: false, font: 'serif', fontSize: 18 };
  const marker = 'Lighthouse marker';
  const title = 'Canvas refactor fixture';
  const panelId = 'panel.widget.refactor-fixture';
  const fixtureIn = process.env.ADAM_CANVAS_FIXTURE_IN;
  const fixtureOut = process.env.ADAM_CANVAS_FIXTURE_OUT;
  if (fixtureIn) await call('book.openFile', { file: fixtureIn });
  await call('workspace.configure', config);
  let blockIds;
  if (fixtureIn) {
    const doc = await snapshot();
    const chapter = doc.chapters.find(entry => entry.title === title);
    await call('chapter.open', { chapterId: chapter.id });
    const authored = (await snapshot()).pages.flatMap(page => page.blocks)
      .filter(block => /^Passage \d+\./.test(block.runs.map(run => run.text).join('')));
    blockIds = [...new Set(authored.map(block => block.logicalId ?? block.id))];
  } else {
    await call('chapter.create', { title });
    const paragraph = n => 'Passage ' + n + '. ' + 'Each sentence has several measured words and a clear ending. '.repeat(5);
    const paragraphs = Array.from({ length: 60 }, (_, n) => paragraph(n));
    paragraphs[29] = paragraph(29).repeat(16) + marker + '. ' + paragraph(29).repeat(4);
    ({ blockIds } = await call('canvas.write', { markdown: paragraphs.join('\n\n') }));
    await call('widget.create', { panelId, title: 'Pinned fixture widget', pinned: true,
      column: 1, top: 0.4, spec: { elements: [{ kind: 'text', text: 'Pinned layout fixture' }] } });
    await call('panel.arrange', { panelId, columnSpan: 2 });
  }
  await js(`(() => {
    let sample;
    globalThis.__adamCanvasProbe = {
      splitAtFit: false,
      arm(selector, prefix) { sample = { selector, prefix, blocks: 0, bytes: 0 }; },
      disarm() { sample = null; },
      measured() { if (sample?.at !== undefined) sample.blocks++; },
      sent(payload) { if (sample?.at !== undefined) sample.bytes += new TextEncoder().encode(JSON.stringify(payload)).length; },
      committed(revision) {
        if (sample?.at === undefined) return;
        sample.commit ??= performance.now() - sample.at;
        sample.revision ??= revision;
      },
      result() { return sample?.paint !== undefined && sample?.commit !== undefined ? sample : null; },
    };
    document.addEventListener('keydown', event => {
      if (!sample || event.key.toUpperCase() !== sample.prefix || sample.at !== undefined) return;
      const observed = sample;
      observed.at = performance.now();
      function checkFrame() {
        if (sample !== observed) return;
        if (!document.querySelector(observed.selector)?.textContent.startsWith(observed.prefix)) {
          requestAnimationFrame(checkFrame);
          return;
        }
        // One frame boundary after the changed text became paintable.
        requestAnimationFrame(() => { observed.paint = performance.now() - observed.at; });
      }
      requestAnimationFrame(checkFrame);
    }, true);
  })()`);
  assert.equal(blockIds.length, 60);
  const settled = () => wait(async () => {
    const doc = await snapshot();
    const geometry = await call('canvas.geometry', {});
    return doc.pages.length > 1 && geometry.measured && geometry.revision === doc.revision && doc;
  });
  const id = blockIds[29];
  const find = async () => (await call('canvas.search', { text: marker })).results.find(hit => hit.logicalId === id);
  const jump = hit => call('canvas.goto', { chapterId: hit.chapterId, blockId: hit.logicalId, offset: hit.offset });
  await wait(async () => (await call('canvas.geometry', {})).measured);
  await js('globalThis.__adamCanvasReflow()');
  const seeded = await settled();
  if (fixtureOut) {
    const result = await call('book.saveCopy', { file: fixtureOut });
    console.log('CANVAS_FIXTURE ' + JSON.stringify({ file: result.saved, revision: seeded.revision }));
  }
  const hit = await wait(find);
  await jump(hit);
  const markerIsVisible = read => read.items.some(item => item.blockId === id && item.text.includes(marker));
  const original = await wait(async () => {
    const read = await call('read.page', {});
    return markerIsVisible(read) && read;
  }).catch(async error => {
    const read = await call('read.page', {});
    const items = read.items.filter(item => item.blockId === id).map(({ start, end, fragmentId }) => ({ start, end, fragmentId }));
    throw Error(error.message + ' ' + JSON.stringify({ hit, pageId: read.pageId, items }));
  });
  assert(original.pinned.some(panel => panel.panelId === panelId));
  workspace.captureVoiceView();

  // The replay script installs this switch on a disposable copy of the layout module.
  const [width, height] = await js('[innerWidth, innerHeight]');
  await js('(() => { globalThis.__adamCanvasProbe.splitAtFit = true; globalThis.__adamCanvasReflow(); })()');
  const current = await wait(async () => {
    const result = await find();
    return result?.blockId !== hit.blockId && result;
  });
  assert.equal(current.offset, hit.offset);
  assert.equal((await jump(hit)).fragmentId, current.blockId);
  assert.deepEqual(await workspace.callAsVoice('read.page', {}), original);
  window.focus();
  const send = event => window.webContents.sendInputEvent(event);
  const key = (keyCode, modifiers = []) => {
    send({ type: 'keyDown', keyCode, modifiers });
    send({ type: 'keyUp', keyCode, modifiers });
  };
  key('f', [MOD]);
  await js(`(() => {
    const input = document.querySelector('#search input');
    input.value = ${JSON.stringify(marker)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await wait(() => js("!!document.querySelector('.search-result')"));
  await js("document.querySelector('.search-result').click()");
  await wait(() => js(`!!document.querySelector(${JSON.stringify('#canvas .highlight[data-block-id="' + current.blockId + '"]')})`));
  console.log('CANVAS_EXTENSIBILITY ' + JSON.stringify({ width, height, fromFragment: hit.blockId, toFragment: current.blockId, offset: current.offset }));
  assert(await js('globalThis.__adamCanvasProbe.ruleUsed'));
  await js('(() => { globalThis.__adamCanvasProbe.splitAtFit = false; globalThis.__adamCanvasReflow(); })()');
  const fixture = await settled();

  const stats = values => {
    const sorted = values.slice().sort((a, b) => a - b);
    const quantile = p => Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(2));
    return { median: quantile(0.5), p95: quantile(0.95) };
  };
  for (const [position, target] of [['start', blockIds[0]], ['end', blockIds.at(-1)]]) {
    const address = { blockId: target, chapterId: fixture.chapterId, offset: 0 };
    await call('canvas.goto', address);
    const selector = JSON.stringify('#canvas .block[data-block-id="' + target + '"]');
    await wait(() => js(`!!document.querySelector(${selector})`));
    await js(`(() => {
      const node = document.querySelector(${selector});
      node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      const caret = document.createRange();
      caret.selectNodeContents(node);
      caret.collapse(true);
      getSelection().removeAllRanges();
      getSelection().addRange(caret);
    })()`);
    const samples = [];
    for (let i = 0; i < 10; i++) {
      const before = await settled();
      await js(`globalThis.__adamCanvasProbe.arm(${selector}, 'X')`);
      send({ type: 'keyDown', keyCode: 'X' });
      send({ type: 'char', keyCode: 'X' });
      send({ type: 'keyUp', keyCode: 'X' });
      const measured = await wait(() => js('globalThis.__adamCanvasProbe.result()'));
      assert(measured.revision > before.revision);
      assert((await call('read.block', { blockId: target })).text.startsWith('XPassage '));
      samples.push(measured);
      await js('globalThis.__adamCanvasProbe.disarm()');
      key('Backspace');
      await wait(async () => (await call('read.block', { blockId: target })).text.startsWith('Passage '));
    }
    key('Escape');
    const metrics = ['paint', 'commit', 'blocks', 'bytes'];
    const values = samples.map(sample => Object.fromEntries([...metrics, 'revision'].map(key => [key, sample[key]])));
    console.log('CANVAS_PERF ' + JSON.stringify({ width, height, position, config, fixtureRevision: fixture.revision,
      pages: fixture.pages.length, samples: samples.length,
      ...Object.fromEntries(metrics.map(key => [key, stats(samples.map(sample => sample[key]))])) }));
    console.log('CANVAS_SAMPLES ' + JSON.stringify({ position, values }));
  }
}
module.exports = { verifyCanvasRefactor };
