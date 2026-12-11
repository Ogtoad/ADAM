// The design system holds: every value a token covers comes from tokens.css, every custom
// property used is defined, the widget classes agents are shown match the stylesheet, and a
// widget frame gets the same tokens and classes as the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = new URL('.', import.meta.url);
const read = name => fs.readFileSync(new URL(name, here), 'utf8');
const strip = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
const SHEETS = ['../canvas/views/canvas.css', 'classes.css', '../canvas/layout/layout.css', 'frame.css'];
const tokens = strip(read('tokens.css'));
const declarations = css => [...strip(css).matchAll(/([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)].map(([, property, value]) => ({ property, value: value.trim() }));

test('the stylesheets take colours, type, radii, motion and layers from the tokens', () => {
  const problems = [];
  for (const sheet of SHEETS) for (const { property, value } of declarations(read(sheet))) {
    const say = why => problems.push(sheet + ': ' + property + ': ' + value + ' (' + why + ')');
    if (property.startsWith('--')) continue;
    // An alpha mask uses black as "opaque", not as a colour.
    if (property !== 'mask-image' && /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(|\b(white|black)\b/i.test(value)) say('colour literal');
    if (property === 'z-index' && !/^var\(--layer-/.test(value)) say('layer literal');
    if ((property === 'font-family' || property === 'font') && !/var\(--|^inherit$/.test(value)) say('typeface literal');
    if (property === 'font-size' && !/^(var\(|inherit$|[\d.]+em$|calc\(var)/.test(value)) say('size literal');
    if (property === 'border-radius' && !value.replace(/var\([^)]*\)/g, 'V').split(/\s+/).every(part => /^(V|0|50%)$/.test(part))) say('radius literal');
    if ((property === 'transition' || property === 'animation') && /\d(ms|s)\b/.test(value)) say('duration literal');
    if ((property === 'outline' || property.startsWith('border')) && /^\d+px solid var\(--hairline\)$/.test(value)) say('use var(--rule)');
  }
  assert.deepEqual(problems, []);
});

test('every custom property used is defined in the tokens, a stylesheet or by the renderer', () => {
  const defined = new Set([...tokens.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]));
  for (const sheet of SHEETS) for (const m of strip(read(sheet)).matchAll(/(--[a-z0-9-]+)\s*:/g)) defined.add(m[1]);
  const visited = new Set();
  function visit(file) {
    if (visited.has(file.href)) return;
    visited.add(file.href);
    const code = fs.readFileSync(file, 'utf8');
    for (const m of code.matchAll(/setProperty\('(--[a-z0-9-]+)'/g)) defined.add(m[1]);
    for (const [, imported] of code.matchAll(/from ['"](\.{1,2}\/[^'"]+\.mjs)['"]/g))
      visit(new URL(imported, file));
  }
  visit(new URL('../app/window/main.mjs', here));
  // Set from the workspace config and the measured layout, or per element by the renderer.
  for (const name of ['--panel-height', '--tone']) defined.add(name);
  const missing = new Set();
  for (const sheet of ['tokens.css', ...SHEETS]) for (const m of strip(read(sheet)).matchAll(/var\((--[a-z0-9-]+)/g)) if (!defined.has(m[1])) missing.add(sheet + ' ' + m[1]);
  assert.deepEqual([...missing], []);
});

test('the renderer and the widget frames write no colours or type of their own', () => {
  for (const file of ['../canvas/views/panels.mjs', '../app/window/main.mjs', '../app/window/settings.mjs', '../canvas/search/search.mjs', '../books/books.mjs', '../agents/voice/voice-log.mjs', '../agents/voice/voice.mjs', '../widgets/widget-frame.cjs'])
    assert.doesNotMatch(read(file), /(color|background|font)\s*:\s*(#|\d+px\s+\S*\s*(system-ui|sans|serif))/, file);
});

test('the widget classes agents are shown are exactly the documented classes of the stylesheet', () => {
  const { shared, FRAME_STYLES } = require('./style-classes.cjs');
  const { css, classes, frameCss } = shared();
  const documented = new Set(classes.map(entry => entry.name));
  const defined = new Set([...strip(css).matchAll(/\.((?:h|is)-[a-z0-9-]+)/g)].map(m => m[1]));
  assert.deepEqual([...defined].filter(name => !documented.has(name)), [], 'classes defined without an @class entry');
  assert.deepEqual([...documented].filter(name => !defined.has(name)), [], '@class entries with no rule');
  for (const { name, purpose } of classes) assert.match(purpose, /^[A-Z].{8,}\.$/, name + ' needs a one-sentence purpose');
  assert.equal(new Set(classes.map(entry => entry.name)).size, classes.length, 'a class is documented twice');
  // The schema covers what widgets need.
  for (const needed of ['h-title', 'h-heading', 'h-label', 'h-text', 'h-small', 'h-mono', 'h-strong', 'h-quiet', 'h-faint', 'h-ok', 'h-warn', 'h-bad',
    'h-stack', 'h-row', 'h-grid', 'h-between', 'h-compact', 'h-card', 'h-chip', 'h-badge', 'h-stat', 'h-stat-value', 'h-kv', 'h-table', 'h-toolbar',
    'h-progress', 'h-button', 'h-button-primary', 'h-input', 'h-link', 'h-nav', 'h-nav-item', 'is-active', 'is-disabled'])
    assert(documented.has(needed), needed);
  // A frame gets the tokens, the classes and its own page, in the same order on host and page.
  assert.deepEqual(FRAME_STYLES, ['tokens.css', 'classes.css', 'frame.css']);
  const page = /export const FRAME_STYLES = (\[[^\]]*\])/.exec(read('../canvas/views/panels.mjs'));
  assert.deepEqual(JSON.parse(page[1].replace(/'/g, '"')), FRAME_STYLES);
  assert(frameCss.indexOf('--ink:') < frameCss.indexOf('.h-stack') && frameCss.indexOf('.h-stack') < frameCss.indexOf('html, body'));
  const { frameDocument } = require('../widgets/widget-frame.cjs');
  const doc = frameDocument({ panelId: 'panel.x', html: '<p class="h-text">x</p>', script: 'root.textContent = 1;' });
  assert(doc.includes('--ink:') && doc.includes('.h-text') && doc.includes('--root-size'));
  // The page loads the same sheets, tokens first.
  const links = [...read('../app/window/index.html').matchAll(/href="([^"]+\.css)"/g)]
    .map(match => new URL(match[1], new URL('../app/window/index.html', here)).href)
    .filter(href => !href.includes('/node_modules/'));
  assert.deepEqual(links, ['tokens.css', 'classes.css', '../canvas/views/canvas.css', '../canvas/layout/layout.css']
    .map(sheet => new URL(sheet, here).href));
});

// ---------- themes (DESIGN.md, "Theme contract") ----------
const THEMES = fs.readdirSync(new URL('themes/', here)).filter(name => name.endsWith('.css'));
const tokenValues = css => Object.fromEntries([...strip(css).replace(/:root\.(density|palette)-[^{]*\{[^}]*\}/g, '').matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
// The token values of one palette of a theme sheet: its :root.palette-<name> blocks alone.
const paletteValues = (css, palette) => Object.fromEntries([...strip(css).matchAll(new RegExp(':root\\.palette-' + palette + '\\s*\\{([^}]*)\\}', 'g'))]
  .flatMap(([, body]) => [...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)]).map(([, name, value]) => [name, value.trim()]));
// A token's colour, following var() to another token: { r, g, b, a } or null.
function colourOf(tokens, name, depth = 0) {
  const value = tokens[name];
  if (!value || depth > 8) return null;
  const ref = /^var\((--[a-z0-9-]+)\)$/.exec(value);
  if (ref) return colourOf(tokens, ref[1], depth + 1);
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (!hex) return null;
  let h = hex[1];
  if (h.length <= 4) h = [...h].map(c => c + c).join('');
  const [r, g, b, a = 255] = h.match(/../g).map(part => parseInt(part, 16));
  return { r, g, b, a: a / 255 };
}
const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
const luminance = ({ r, g, b }) => [r, g, b].map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };

test('a theme sheet holds token values and role rules only, on the tokens, and every token it sets exists', async () => {
  const { lintTheme } = (await import('./themes.cjs')).default;
  const known = new Set(Object.keys(tokenValues(read('tokens.css'))));
  for (const theme of THEMES) {
    const css = read('themes/' + theme);
    assert.deepEqual(lintTheme(css), [], theme);
    for (const { property, value } of declarations(css.replace(/@font-face\s*\{[^}]*\}/g, ''))) {
      if (property.startsWith('--')) continue;
      assert.doesNotMatch(value, /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(/i, theme + ': ' + property + ' uses a colour literal; give it a token');
      if (property === 'z-index') assert.match(value, /^var\(--layer-/, theme);
    }
    const { palettesOf } = (await import('./themes.cjs')).default;
    for (const name of [...Object.keys(tokenValues(css)), ...palettesOf(css).flatMap((palette) => Object.keys(paletteValues(css, palette)))])
      assert(known.has(name) || /^--(glass|glow|branch)/.test(name), theme + ' sets ' + name + ', which tokens.css does not define');
  }
});

test('in every theme and each of its palettes, text holds 4.5:1 on the page and on overlays, state colours too, and the focus ring 3:1', async () => {
  const { palettesOf } = (await import('./themes.cjs')).default;
  const base = tokenValues(read('tokens.css'));
  const looks = THEMES.flatMap((file) => {
    const css = read('themes/' + file);
    return [[file, {}], ...palettesOf(css).map((palette) => [file + ' (palette ' + palette + ')', paletteValues(css, palette)])].map(([name, own]) => [name, { ...base, ...tokenValues(css), ...own }]);
  });
  for (const [theme, tokens] of looks) {
    const paper = colourOf(tokens, '--paper');
    const overlay = over(colourOf(tokens, '--overlay'), paper);
    const well = over(colourOf(tokens, '--well') ?? { r: 0, g: 0, b: 0, a: 0 }, paper);
    for (const text of ['--ink', '--ink-soft', '--quiet', '--faint', '--ok', '--warn', '--bad'])
      for (const [where, ground] of [['paper', paper], ['overlay', overlay], ['well', well]]) {
        const ratio = contrast(over(colourOf(tokens, text), ground), ground);
        assert(ratio >= 4.5, theme + ': ' + text + ' on ' + where + ' is ' + ratio.toFixed(2) + ':1');
      }
    const ring = /var\((--[a-z-]+)\)|(#[0-9a-f]{3,8})/i.exec(tokens['--focus-ring']);
    const ringColour = ring[1] ? colourOf(tokens, ring[1]) : colourOf({ x: ring[2] }, 'x');
    assert(contrast(ringColour, paper) >= 3, theme + ': the focus ring is ' + contrast(ringColour, paper).toFixed(2) + ':1');
  }
});
