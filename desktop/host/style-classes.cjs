// The shared CSS classes of the app (renderer/classes.css), read from the stylesheet itself:
// each "@class name: purpose" comment there is one entry. Widget specs are checked against
// this list, and agents are shown it, so the stylesheet stays the single source.
// A widget frame gets FRAME_STYLES in this order (tokens, then the classes, then the frame's
// own page), so a class renders there exactly as on the page.
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'renderer');
const file = path.join(dir, 'classes.css');
const FRAME_STYLES = ['tokens.css', 'classes.css', 'frame.css'];
function load() {
  const css = fs.readFileSync(file, 'utf8');
  const classes = [...css.matchAll(/\/\*\s*@class\s+([a-z][a-z0-9-]*):\s*(.+?)\s*\*\//g)].map(([, name, purpose]) => ({ name, purpose }));
  const frameCss = FRAME_STYLES.map((name) => fs.readFileSync(path.join(dir, name), 'utf8')).join('\n').replace(/<\/style/gi, '');
  return { css, classes, frameCss };
}
let cached;
const shared = () => (cached ??= load());
const names = () => new Set(shared().classes.map((entry) => entry.name));
// "h-nav h-left" -> the same, or an error naming the class that does not exist.
function checkClasses(value, where) {
  if (value === undefined) return;
  if (typeof value !== 'string' || value.length > 200) throw Error(where + ' class must be a short string of class names');
  const known = names();
  const bad = value.split(/\s+/).filter(Boolean).find((name) => !known.has(name));
  if (bad) throw Error(where + ' uses an unknown class ' + bad + '. Shared classes: ' + [...known].join(', '));
}
module.exports = { shared, names, checkClasses, file, FRAME_STYLES };
