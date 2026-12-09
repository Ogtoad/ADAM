// Install measurement hooks in a disposable copy. The normal renderer and preload
// do not need to expose measurement or pagination controls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.resolve(process.argv[2] ?? '');
assert(process.argv[2] && dir !== path.resolve(__dirname, '../..'), 'Pass a disposable repository copy.');
const desktop = path.join(dir, 'desktop');
const locate = (...paths) => {
  const match = paths.map(relative => path.join(desktop, relative)).find(fs.existsSync);
  assert(match, 'Cannot find ' + paths.join(' or '));
  return match;
};
const rendererPath = locate('app/window/main.mjs', 'renderer/main.mjs');
const flowPath = locate('canvas/layout/chapter-flow.mjs', 'renderer/chapter-flow.mjs');
function replace(source, old, updated) {
  assert(source.includes(old), 'Probe location moved: ' + old);
  return source.replace(old, updated);
}
let renderer = fs.readFileSync(rendererPath, 'utf8');
renderer = replace(renderer, "    const committed = await call('canvas.save', { baseRevision: revision, canvas: snapshot });", `    const payload = { baseRevision: revision, canvas: snapshot };
    globalThis.__adamCanvasProbe?.sent(payload);
    const committed = await call('canvas.save', payload);
    globalThis.__adamCanvasProbe?.committed((committed?.canvas ?? committed).revision);`);
renderer = replace(renderer, '  const measure = (block, room, span, column, y) => {', `  const measure = (block, room, span, column, y) => {
    globalThis.__adamCanvasProbe?.measured();`);
renderer += '\nglobalThis.__adamCanvasReflow = () => { lastPagination = null; repaginate(); };\n';
fs.writeFileSync(rendererPath, renderer);
const flow = replace(fs.readFileSync(flowPath, 'utf8'), '  if (fit >= text.length) return text.length;', `  if (fit >= text.length) return text.length;
  if (globalThis.__adamCanvasProbe?.splitAtFit) {
    globalThis.__adamCanvasProbe.ruleUsed = true;
    return /[\\uD800-\\uDBFF]/.test(text[fit - 1]) ? fit - 1 : fit;
  }`);
fs.writeFileSync(flowPath, flow);
