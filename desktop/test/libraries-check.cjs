// Real-app checks for widget libraries: two real libraries of different shapes (uPlot, an ES
// module with a stylesheet; d3, a classic UMD script) are added through the registry, one by
// the user from local files and one asked for by the voice from a URL and approved, then each
// draws in a widget on the canvas and follows the panel when it is resized.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { MOD_FLAG } = require('./mod.cjs');
const { once } = require('node:events');
const { createServer } = require('node:http');

const fixtures = path.join(__dirname, 'fixtures', 'widget-libraries');

async function verifyLibraries({ window, call, workspace, wait }) {
  const installed = await call('library.install', { name: 'uplot', version: '1.6.31',
    sources: [path.join(fixtures, 'uPlot.esm.js'), path.join(fixtures, 'uPlot.min.css')] });
  assert.deepEqual(installed.library.files.map((file) => file.format), ['module', 'style']);
  // The voice asks for d3 by URL; nothing is fetched until the user approves it.
  let fetched = 0;
  const server = createServer((_req, res) => { fetched++; res.setHeader('content-type', 'text/javascript'); res.end(fs.readFileSync(path.join(fixtures, 'd3.min.js'))); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/d3.min.js';
    const asked = await workspace.callAsVoice('library.request', { name: 'd3', version: '7.9.0', sources: [url], reason: 'a tree diagram' });
    assert.equal(asked.state, 'awaiting-approval');
    assert.equal(fetched, 0);
    await assert.rejects(workspace.callAsVoice('widget.create', { title: 'Too early', spec: { libraries: ['d3@7.9.0'], elements: [{ kind: 'html', html: '<svg></svg>', script: '1' }] } }),
      /Widget library d3@7\.9\.0 is not installed; it is waiting for the user's approval/);
    await call('library.approve', { library: 'd3@7.9.0' });
    assert.equal(fetched, 1);
  } finally { server.close(); }
  await assert.rejects(workspace.callAsVoice('widget.create', { title: 'Wrong version', spec: { libraries: ['uplot@1.6.30'], elements: [{ kind: 'html', html: '<div></div>', script: '1' }] } }),
    /Widget library uplot@1\.6\.30 is not installed\. Installed versions of uplot: 1\.6\.31/);

  const chart = await workspace.callAsVoice('widget.create', { title: 'Throughput', panelId: 'panel.widget.uplot', pinned: true, spec: { libraries: ['uplot@1.6.31'], elements: [{ kind: 'html',
    html: '<div class="chart"></div>',
    script: [
      'const uPlot = libraries.uplot.default;',
      'const host = root.querySelector(".chart");',
      'const size = () => ({ width: Math.max(120, root.clientWidth), height: 180 });',
      'const plot = new uPlot({ ...size(), series: [{}, { label: "req/s", stroke: "#f4f4f2" }], axes: [{ stroke: "#999" }, { stroke: "#999" }] },',
      '  [[1, 2, 3, 4, 5, 6], [3, 1, 4, 1, 5, 9]], host);',
      'new ResizeObserver(() => { plot.setSize(size()); root.dataset.width = String(plot.width); adam.resize(); }).observe(root);',
      'root.dataset.width = String(plot.width); root.dataset.drawn = "uplot"; adam.resize();',
    ].join('\n') }] } });
  assert.equal(chart.created, true);
  const graph = await workspace.callAsVoice('widget.create', { title: 'Module tree', panelId: 'panel.widget.d3', pinned: true, spec: { libraries: ['d3@7.9.0'], elements: [{ kind: 'html',
    html: '<svg class="tree"></svg>',
    script: [
      'const d3 = libraries.d3;',
      'if (d3 !== window.d3) throw new Error("libraries.d3 is not the global d3 defined");',
      'const data = { name: "app", children: [{ name: "host", children: [{ name: "canvas" }, { name: "widgets" }] }, { name: "renderer", children: [{ name: "panels" }] }] };',
      'const draw = () => {',
      '  const width = Math.max(120, root.clientWidth), height = 160;',
      '  const tree = d3.tree().size([width - 40, height - 40])(d3.hierarchy(data));',
      '  const svg = d3.select(root.querySelector("svg")).attr("width", width).attr("height", height).attr("viewBox", [-20, -20, width, height]);',
      '  svg.selectAll("*").remove();',
      '  svg.append("g").selectAll("path").data(tree.links()).join("path").attr("fill", "none").attr("stroke", "#777")',
      '    .attr("d", d3.linkVertical().x((d) => d.x).y((d) => d.y));',
      '  svg.append("g").selectAll("circle").data(tree.descendants()).join("circle").attr("cx", (d) => d.x).attr("cy", (d) => d.y).attr("r", 4).attr("fill", "#f4f4f2");',
      '  root.dataset.width = String(width); adam.resize();',
      '};',
      'new ResizeObserver(draw).observe(root);',
      'draw(); root.dataset.drawn = "d3";',
    ].join('\n') }] } });
  assert.equal(graph.created, true);

  const frameOf = (id) => wait(() => window.webContents.mainFrame.framesInSubtree.find((frame) => frame.url.startsWith('adam-widget://frame/' + id + '/')));
  const plotFrame = await frameOf('panel.widget.uplot');
  const treeFrame = await frameOf('panel.widget.d3');
  const inFrame = (frame, source) => frame.executeJavaScript(source, true);
  await wait(() => inFrame(plotFrame, 'document.getElementById("root").dataset.drawn').then((v) => v === 'uplot').catch(() => false), 20000);
  await wait(() => inFrame(treeFrame, 'document.getElementById("root").dataset.drawn').then((v) => v === 'd3').catch(() => false), 20000);
  // uPlot drew to its canvas and its stylesheet applies; d3 drew the whole tree.
  assert.equal(await inFrame(plotFrame, 'document.querySelectorAll(".uplot canvas").length'), 1);
  assert.equal(await inFrame(plotFrame, 'getComputedStyle(document.querySelector(".u-wrap")).position'), 'relative', 'the library stylesheet is applied');
  assert.equal(await inFrame(treeFrame, 'document.querySelectorAll("svg circle").length'), 6);
  assert.equal(await inFrame(treeFrame, 'document.querySelectorAll("svg path").length'), 5);
  // The frame has no network: the policy only lets in library files from Adam.
  assert.equal(await inFrame(plotFrame, 'fetch("http://127.0.0.1:9/").then(() => "fetched", () => "blocked")'), 'blocked');
  // Resizing the panel redraws both at the new width: each pinned panel is made narrower
  // (canvas.place width), then put back.
  const widths = async () => [await inFrame(plotFrame, 'Number(document.getElementById("root").dataset.width)'), await inFrame(treeFrame, 'Number(document.getElementById("root").dataset.width)')];
  const before = await wait(() => widths().then((list) => list.every((width) => width > 100) && list));
  const ids = ['panel.widget.uplot', 'panel.widget.d3'];
  const was = Object.fromEntries((await call('canvas.read', {})).panels.filter((panel) => ids.includes(panel.id)).map((panel) => [panel.id, panel.placement.width ?? 0.3]));
  const wide = (width) => Promise.all(ids.map((panelId) => call('canvas.place', { panelId, width: width ?? was[panelId] })));
  await wide(0.3);
  try {
    await wait(async () => { const after = await widths().catch(() => before); return after.every((width, i) => width > 100 && Math.abs(width - before[i]) > 20); }, 15000).catch(async (error) => {
      throw Error(error.message.slice(0, 60) + ' ' + JSON.stringify({ before, now: await widths().catch(() => null), was, placements: (await call('canvas.read', {})).panels.filter((panel) => ids.includes(panel.id)).map((panel) => panel.placement),
        drawn: await window.webContents.executeJavaScript(`[...document.querySelectorAll('.panel[data-panel-id^="panel.widget."]')].map(p => [p.dataset.panelId, Math.round(p.getBoundingClientRect().width), p.style.width])`, true) }));
    });
    const canvasWidth = await inFrame(plotFrame, 'document.querySelector(".uplot canvas").getBoundingClientRect().width');
    assert.ok(Math.abs(canvasWidth - (await widths())[0]) < 4, 'the chart canvas follows the panel width');
  } finally { await wide(); }
  const report = (await widths()).join(', ');
  // Settings lists both, with Remove; an optional folder keeps screenshots for a person to look at.
  const shots = process.env.ADAM_CHECK_SHOTS;
  if (shots) fs.writeFileSync(path.join(shots, 'library-widgets.png'), (await window.webContents.capturePage()).toPNG());
  const js = (source) => window.webContents.executeJavaScript(source, true);
  await js('document.dispatchEvent(new KeyboardEvent("keydown", { key: ",", code: "Comma", ' + MOD_FLAG + ': true }))');
  await wait(() => js('!!document.querySelector("[data-tab=widgets]")'));
  await js('document.querySelector("[data-tab=widgets]").click()');
  await wait(() => js('document.querySelector("#dialog").innerText').then((text) => text.includes('uplot@1.6.31') && text.includes('d3@7.9.0') && text.includes('Add a library')));
  if (shots) fs.writeFileSync(path.join(shots, 'library-settings.png'), (await window.webContents.capturePage()).toPNG());
  await js('document.querySelector("#dialog").close()');
  await call('widget.close', { panelId: chart.panelId });
  await call('widget.close', { panelId: graph.panelId });
  for (const { library } of (await call('library.list', {})).libraries) await call('library.remove', { library });
  console.log('PASS widget libraries: uPlot (ES module + CSS, from files) and d3 (classic, by URL after approval) render in widgets, follow a panel resize (' + before.join(', ') + ' -> ' + report + ') and are listed in Settings');
}

module.exports = { verifyLibraries };
