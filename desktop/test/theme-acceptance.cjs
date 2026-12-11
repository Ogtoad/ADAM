// The theme acceptance check (renderer/DESIGN.md, "Theme contract"), run on the real app by
// electron-check.cjs and on the Vite preview with the mock bridge: switching the theme or its
// palette through workspace.configure changes no element (the same role classes on the same elements), and in
// every theme each visible text holds its contrast and keyboard focus is visible.
//
// js(source): evaluate in the page; key(code, modifiers): send one key press to the window;
// configure(patch): workspace.configure.

// In the page: every visible text node's colour against what is behind it (composited down to
// the page), checked at 4.5:1, or 3:1 for large text. Returns { checked, failures }.
const CONTRAST = String.raw`(() => {
  const parse = (value) => { const m = /rgba?\(([^)]+)\)/.exec(value); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => [r, g, b].map((v) => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const page = parse(getComputedStyle(document.documentElement).backgroundColor) ?? { r: 0, g: 0, b: 0, a: 1 };
  const behind = (node) => {
    const layers = [];
    for (let at = node; at && at.nodeType === 1; at = at.parentElement) {
      const bg = parse(getComputedStyle(at).backgroundColor);
      if (bg && bg.a > 0) layers.push(bg);
      if (bg && bg.a === 1) break;
    }
    return layers.reverse().reduce((under, layer) => over(layer, under), { ...page, a: 1 });
  };
  const opacity = (node) => { let o = 1; for (let at = node; at && at.nodeType === 1; at = at.parentElement) o *= Number(getComputedStyle(at).opacity); return o; };
  const failures = []; let checked = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let text; (text = walker.nextNode());) {
    const node = text.parentElement;
    if (!text.nodeValue.trim() || !node || node.closest('script, style, option, .voice-log, .xterm, [aria-hidden="true"], [hidden], :disabled, .is-disabled')) continue;
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height || box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) continue;
    const style = getComputedStyle(node);
    if (style.visibility !== 'visible' || opacity(node) < .99) continue;
    const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, box.left + Math.min(4, box.width / 2))), Math.min(innerHeight - 1, Math.max(0, box.top + box.height / 2)));
    if (top && top !== node && !node.contains(top) && !top.contains(node)) continue;   // covered by something else
    const fg = parse(style.color); if (!fg) continue;
    const bg = behind(node);
    const size = parseFloat(style.fontSize), bold = Number(style.fontWeight) >= 700;
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
    const got = ratio(over(fg, bg), bg);
    checked++;
    const path = []; for (let at = node; at && at !== document.body && path.length < 5; at = at.parentElement) path.push(at.tagName.toLowerCase() + (at.id ? '#' + at.id : '') + (at.className && typeof at.className === 'string' ? '.' + at.className.trim().split(/\s+/).join('.') : ''));
    if (got < need) failures.push(text.nodeValue.trim().slice(0, 40) + ' in ' + path.join(' < ') + ': ' + style.color + ' on rgb(' + [bg.r, bg.g, bg.b].map(Math.round) + ') ' + got.toFixed(2) + ' < ' + need);
  }
  return { checked, failures: failures.slice(0, 20) };
})()`;

// In the page: the focused element shows focus (an outline, a ring of box-shadow, an underline,
// or for a text field a border that stands out), and what shows it contrasts 3:1 with behind.
const FOCUSED = String.raw`(() => {
  const node = document.activeElement;
  if (!node || node === document.body) return { none: true };
  const style = getComputedStyle(node);
  const name = node.tagName.toLowerCase() + (node.className ? '.' + String(node.className).split(' ').join('.') : '') + ' "' + (node.textContent || node.value || '').trim().slice(0, 24) + '"';
  const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
  const ring = style.boxShadow && style.boxShadow !== 'none';
  const underline = style.textDecorationLine.includes('underline');
  const field = /^(input|select|textarea)$/i.test(node.tagName) && !/^(checkbox|radio|range)$/.test(node.type);
  const border = field && [style.borderTopColor, style.borderBottomColor].some((c) => !/rgba\([^)]*,\s*0\)|transparent/.test(c)) && (parseFloat(style.borderBottomWidth) > 0 || parseFloat(style.borderTopWidth) > 0);
  const voice = node.classList.contains('voice-control') && getComputedStyle(node.querySelector('.voice-state')).textDecorationLine.includes('underline');
  return { name, shown: outline || ring || underline || border || voice, keyboard: node.matches(':focus-visible'),
    windowFocused: document.hasFocus(), focusRing: style.getPropertyValue('--focus-ring'),
    colour: outline ? style.outlineColor : field ? style.borderBottomColor : style.color };
})()`;

// The role classes on the page's elements (bar, canvas, strip), to show a theme switch changed none of them.
const ROLES = String.raw`[...document.querySelectorAll('#bar [class], #canvas [class], #strip [class]')].map((node) => [...node.classList].filter((name) => /^(h-|is-)/.test(name) && name !== 'is-recently-updated' && name !== 'is-busy').join(' ')).filter(Boolean).join('|')`;

async function acceptance({ js, key, configure, themes = ['dark', '1930s', 'plain', 'spool', 'spool:olive'], wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {} }) {
  const report = {};
  const roles = await js(ROLES);
  // A name may carry a palette: "spool:olive" is the theme spool in its palette olive.
  for (const theme of themes) {
    const [name, palette = ''] = theme.split(':');
    await configure({ theme: name, palette });
    await wait(900);
    const applied = (await js('document.documentElement.className')).split(' ');
    if (!applied.includes('theme-' + name) || (palette && !applied.includes('palette-' + palette)) || (!palette && applied.some((item) => item.startsWith('palette-'))))
      throw Error('Theme ' + theme + ' was not applied: <html class="' + applied.join(' ') + '">');
    if ((await js(ROLES)) !== roles) throw Error('Switching to ' + theme + ' changed the role classes of the page');
    const page = await js(CONTRAST);
    // The settings dialog, walked with the keyboard: every stop shows focus.
    await js(`document.getElementById('settings').click()`);
    await wait(700);
    const dialog = await js(CONTRAST);
    const stops = [];
    for (let i = 0; i < 8; i++) { await key('Tab'); await wait(120); stops.push(await js(FOCUSED)); }
    await key('Escape');
    await wait(300);
    const unseen = stops.filter((stop) => !stop.none && !stop.shown);
    report[theme] = { texts: page.checked + dialog.checked, contrast: [...page.failures, ...dialog.failures], focusStops: stops.length, unseen };
    log(theme, report[theme]);
    if (page.failures.length || dialog.failures.length) throw Error('Contrast in ' + theme + ': ' + [...page.failures, ...dialog.failures].join('; '));
    if (unseen.length) throw Error('Focus not visible in ' + theme + ': ' + JSON.stringify(unseen));
  }
  await configure({ theme: 'dark', palette: '' });
  await wait(600);
  return report;
}

// Menus by keyboard (the voice widget's menu, which has a submenu): Down enters the menu, Down
// moves to a row that opens a submenu, Right opens it and moves into it, Escape closes it and
// returns to its row, Escape again closes the menu.
async function menuKeys({ js, key, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const active = () => js(`(() => { const a = document.activeElement; return { menu: !document.getElementById('context').hidden, inMenu: !!a?.closest?.('#context'), parent: a?.getAttribute?.('aria-haspopup') === 'menu', expanded: a?.getAttribute?.('aria-expanded'), inSubmenu: !!a?.closest?.('.h-submenu'), label: (a?.textContent || '').trim() }; })()`);
  // The voice widget's menu always has a submenu (Show); the book menu has one only with several books.
  await js(`(()=>{const v=document.querySelector('.panel.voice');const r=v.getBoundingClientRect();v.querySelector('canvas').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.x+r.width/2,clientY:r.y+8}))})()`);
  await wait(400);
  await key('Down');
  await wait(100);
  let at = await active();
  if (!at.inMenu) throw Error('Down did not move into the open menu');
  for (let i = 0; i < 20 && !at.parent; i++) { await key('Down'); await wait(60); at = await active(); }
  if (!at.parent) throw Error('No row with a submenu reached with Down');
  const row = at.label;
  await key('Right');
  await wait(120);
  at = await active();
  if (!at.inSubmenu) throw Error('Right did not open the submenu of ' + row);
  await key('Escape');
  await wait(120);
  at = await active();
  if (at.inSubmenu || !at.parent || at.expanded !== 'false' || at.label !== row) throw Error('Escape in the submenu did not return to its row ' + row + ': ' + JSON.stringify(at));
  await key('Escape');
  await wait(150);
  at = await active();
  if (at.menu) throw Error('Escape at the top did not close the menu');
  return { submenuRow: row };
}

module.exports = { acceptance, menuKeys, CONTRAST, FOCUSED, ROLES };
