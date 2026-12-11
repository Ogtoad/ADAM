// The theme in effect (DESIGN.md, "Theme contract"): its stylesheet goes in after the app's own,
// and <html> carries theme-<name>, palette-<palette> (when one is chosen) and density-<density>.
// Widget frames follow through onTheme. The workspace config names the theme, its palette and the
// density; nothing else chooses them.
import { call } from './ui.mjs';

// The theme a new book starts in, as the host has it (host/themes.cjs DEFAULT).
export const DEFAULT_THEME = '1930s';

let applied = { name: null, palette: '', density: null, css: '' };
let sequence = 0;
const listeners = new Set();

export const currentTheme = () => applied;
export const themeClasses = (theme = applied) => (theme.name ? 'theme-' + theme.name + (theme.palette ? ' palette-' + theme.palette : '') + ' density-' + (theme.density ?? 'regular') : '');
// Stylesheet text for a <style> element written as markup (a widget frame's document): nothing
// in it can end the element. Every "<" that could begin a closing tag becomes its CSS escape,
// which reads the same inside a string or a url() and leaves no "</" in the text at all.
export const styleText = css => String(css ?? '').replace(/<(?=\/)/g, '\\3c ');
export function onTheme(listener) { listeners.add(listener); return () => listeners.delete(listener); }

// config: { theme, palette, density }. force: read the stylesheet again even if the name is the same
// (the book's copy of the theme changed).
export async function applyTheme({ theme = DEFAULT_THEME, palette = '', density = 'regular' } = {}, { force = false } = {}) {
  if (!force && theme === applied.name && palette === applied.palette && density === applied.density) return applied;
  const mine = ++sequence;
  let { name, css } = applied;
  if (force || theme !== applied.name) {
    // An unknown or removed theme falls back to the one the host gives without a name.
    // A locked book answers neither: the page keeps the look it has.
    const read = await call('theme.read', { name: theme }).catch(() => call('theme.read', {})).catch(() => null);
    if (!read) return applied;
    ({ name, css } = read);
  }
  if (mine !== sequence) return applied;
  let sheet = document.getElementById('theme');
  if (!sheet) {
    sheet = document.createElement('style');
    sheet.id = 'theme';
    document.head.append(sheet);
  }
  sheet.textContent = css ?? '';
  const root = document.documentElement;
  for (const old of [...root.classList].filter(name => /^(theme|palette|density)-/.test(name))) root.classList.remove(old);
  const before = applied;
  // A palette is the chosen theme's: a theme the host fell back to is shown in its own colours.
  applied = { name, palette: name === theme ? palette ?? '' : '', density, css: css ?? '' };
  root.classList.add(...themeClasses().split(' '));
  root.dataset.theme = name;
  for (const listener of listeners) { try { listener(applied); } catch {} }
  // A theme can change type and spacing: the page measures again, and again once the theme's
  // fonts have loaded. The first theme of a page with nothing to say (dark) changes nothing.
  const says = applied.css.replace(/\/\*[\s\S]*?\*\//g, '').trim() !== '' || density !== 'regular';
  if (before.name !== null || says) {
    window.dispatchEvent(new Event('resize'));
    document.fonts?.ready.then(() => { if (applied.name === name) window.dispatchEvent(new Event('resize')); });
  }
  return applied;
}
