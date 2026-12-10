// The long chapter's check: a marker deep in a long paragraph is found by search and shown by its
// block, a page read by the voice is the one its request saw, and typing at the start and at the
// end of a 60-paragraph chapter is timed (CANVAS_PERF, CANVAS_SAMPLES). With the probe of
// dev/canvas-refactor-probe.cjs installed in a disposable copy the renderer also reports the
// blocks it measured, the bytes it sent and the revision each save acknowledged; without it the
// paint is timed in the window and the commit from here, and those counts are left out.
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
  const probed = (await js('typeof globalThis.__adamCanvasReflow')) === 'function';
  const snapshot = () => call('canvas.read', {});
  const config = { columns: 2, autoColumns: false, font: 'serif', fontSize: 18 };
  const marker = 'Lighthouse marker';
  const title = 'Canvas refactor fixture';
  const panelId = 'panel.widget.refactor-fixture';
  const fixtureIn = process.env.ADAM_CANVAS_FIXTURE_IN;
  const fixtureOut = process.env.ADAM_CANVAS_FIXTURE_OUT;
  if (fixtureIn) await call('book.openFile', { file: fixtureIn });
  const was = await call('workspace.config', {});
  await call('workspace.configure', config);
  const before = (await snapshot()).chapterId;
  let blockIds, own = null;
  if (fixtureIn) {
    const doc = await snapshot();
    const chapter = doc.chapters.find(entry => entry.title === title);
    await call('chapter.open', { chapterId: chapter.id });
    blockIds = (await snapshot()).blocks.filter(block => /^Passage \d+\./.test(block.runs.map(run => run.text).join(''))).map(block => block.id);
  } else {
    own = (await call('chapter.create', { title })).chapterId;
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
      // Without the probe nothing reports the commit in the window: the paint is enough here.
      result() { return sample?.paint !== undefined && (!${probed} || sample?.commit !== undefined) ? sample : null; },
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
  // The window has reported its pages for the revision the host has, and the text takes more
  // than one.
  const settled = () => wait(async () => {
    const doc = await snapshot();
    const geometry = await call('canvas.geometry', {});
    if (!geometry.measured || geometry.revision !== doc.revision) return null;
    const pages = await call('page.list', {});
    return pages.length > 1 && { doc, pages };
  });
  // Each write shows where it wrote: that is done before the view is turned.
  await pause(1500);
  const seeded = await settled();
  if (fixtureOut) {
    const result = await call('book.saveCopy', { file: fixtureOut });
    console.log('CANVAS_FIXTURE ' + JSON.stringify({ file: result.saved, revision: seeded.doc.revision }));
  }

  // ---------- the marker deep in a long paragraph: found, shown and read by its block ----------
  // (Before format 6 a paragraph longer than a page was stored in fragments, and the search's
  // logical id and offset were checked to outlast a change of where the fragments were cut. A
  // block is now whole wherever the window breaks it; what is left is the block and the offset.)
  const id = blockIds[29];
  const find = async () => (await call('canvas.search', { text: marker })).results.find(hit => hit.blockId === id);
  const hit = await wait(find);
  assert(hit.offset > 0, 'the search gives where in the block the marker is: ' + JSON.stringify(hit));
  const shown = await call('canvas.goto', { chapterId: seeded.doc.chapterId, blockId: id });
  assert.equal(shown.blockId ?? id, id);
  // The page that shows the marker: the one the block begins on, or one after it when the
  // paragraph goes on over the page.
  const markerIsVisible = read => read.items.some(item => item.blockId === id && item.text.includes(marker));
  const pageCount = seeded.pages.length;
  let original = null, page = shown.page;
  for (; page <= pageCount && !original; page++) {
    if (page !== shown.page) await call('page.show', { number: page });
    original = await wait(async () => {
      const geometry = await call('canvas.geometry', {});
      const doc = await snapshot();
      if (!geometry.measured || geometry.revision !== doc.revision) return null;
      const read = await call('read.page', {});
      return read.number === page && read.layout === 'measured' && read;
    }).then(read => markerIsVisible(read) && read);
  }
  page--;
  if (!original) {
    const read = await call('read.page', {});
    throw Error('The marker is on no page from ' + shown.page + ': ' + JSON.stringify({ hit, number: read.number,
      items: read.items.filter(item => item.blockId === id).map(({ start, end }) => ({ start, end })) }));
  }
  const item = original.items.find(entry => entry.blockId === id && entry.text.includes(marker));
  assert(item.start <= hit.offset && hit.offset < item.end, 'the read item covers the offset the search gave: ' + JSON.stringify({ hit: hit.offset, item: [item.start, item.end] }));
  assert(original.pinned.some(panel => panel.panelId === panelId));
  // The voice's request keeps the page it saw, though the window turns meanwhile.
  workspace.captureVoiceView();
  const [width, height] = await js('[innerWidth, innerHeight]');
  await call('page.show', { number: page === 1 ? 2 : 1 });
  await wait(async () => (await js(`document.getElementById('canvas').dataset.sheet`)) === String(page === 1 ? 2 : 1));
  assert.deepEqual(await workspace.callAsVoice('read.page', {}), original);
  // Found from the window's own search: the result shows the block.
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
  await wait(() => js(`!!document.querySelector(${JSON.stringify('#canvas .highlight[data-block-id="' + id + '"]')})`));
  console.log('CANVAS_EXTENSIBILITY ' + JSON.stringify({ width, height, blockId: id, offset: hit.offset, page, pages: pageCount }));
  console.log('PASS a marker deep in a long paragraph is found with its block and offset, shown by its block, and read on its page; the voice reads the page its request saw');
  key('Escape');
  await pause(300);
  const fixture = await settled();

  // ---------- typing at the start and at the end of the chapter, timed ----------
  const stats = values => {
    const sorted = values.slice().sort((a, b) => a - b);
    const quantile = p => Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(2));
    return { median: quantile(0.5), p95: quantile(0.95) };
  };
  for (const [position, target] of [['start', blockIds[0]], ['end', blockIds.at(-1)]]) {
    await call('canvas.goto', { blockId: target, chapterId: fixture.doc.chapterId });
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
      const prior = (await settled()).doc;
      await js(`globalThis.__adamCanvasProbe.arm(${selector}, 'X')`);
      const at = performance.now();
      // Without the probe the commit is timed from here: the host has the new revision.
      const commit = probed ? null : (async () => {
        for (;;) {
          const { revision } = await snapshot();
          if (revision > prior.revision) return { commit: performance.now() - at, revision };
          await pause(5);
        }
      })();
      send({ type: 'keyDown', keyCode: 'X' });
      send({ type: 'char', keyCode: 'X' });
      send({ type: 'keyUp', keyCode: 'X' });
      const measured = { ...(await wait(() => js('globalThis.__adamCanvasProbe.result()'))), ...(commit ? await commit : {}) };
      assert(measured.revision > prior.revision);
      assert((await call('read.block', { blockId: target })).text.startsWith('XPassage '));
      samples.push(measured);
      await js('globalThis.__adamCanvasProbe.disarm()');
      key('Backspace');
      await wait(async () => (await call('read.block', { blockId: target })).text.startsWith('Passage '));
    }
    key('Escape');
    const metrics = probed ? ['paint', 'commit', 'blocks', 'bytes'] : ['paint', 'commit'];
    const values = samples.map(sample => Object.fromEntries([...metrics, 'revision'].map(key => [key, sample[key]])));
    console.log('CANVAS_PERF ' + JSON.stringify({ width, height, position, config, probed, fixtureRevision: fixture.doc.revision,
      pages: fixture.pages.length, samples: samples.length,
      ...Object.fromEntries(metrics.map(key => [key, stats(samples.map(sample => sample[key]))])) }));
    console.log('CANVAS_SAMPLES ' + JSON.stringify({ position, values }));
  }
  console.log('PASS typing at the start and at the end of a 60-paragraph chapter is saved and drawn' + (probed ? '' : ' (timed without the probe)'));

  // What this check made is taken away again; a book opened from a fixture is a copy.
  if (own) {
    await call('panel.close', { panelId }).catch(() => {});
    await call('chapter.open', { chapterId: before }).catch(() => {});
    await call('chapter.delete', { chapterId: own }).catch(() => {});
  }
  await call('workspace.configure', Object.fromEntries(Object.entries({ columns: was.columns, autoColumns: was.autoColumns !== false, font: was.font, fontSize: was.fontSize }).filter(([, value]) => value !== undefined)));
}
module.exports = { verifyCanvasRefactor };
