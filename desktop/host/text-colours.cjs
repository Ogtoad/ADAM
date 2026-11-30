// The text colours of the document, read from the design tokens (renderer/tokens.css): every
// "--hue-<name>" there is one colour a run of text can carry, with "--hue-<name>-print" for the
// export's white page. The stylesheet stays the single source; this only reads it.
const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, '..', 'renderer', 'tokens.css');
let cached;
function palette() {
  if (cached) return cached;
  const css = fs.readFileSync(file, 'utf8');
  const screen = new Map();
  const print = new Map();
  for (const [, name, kind, value] of css.matchAll(/--hue-([a-z]+)(-print)?\s*:\s*(#[0-9a-f]{3,8})\s*;/gi)) (kind ? print : screen).set(name, value);
  cached = [...screen].map(([name, value]) => ({ name, screen: value, print: print.get(name) ?? value }));
  return cached;
}
const names = () => palette().map((entry) => entry.name);
const known = (name) => names().includes(name);
function unknownColour(name) {
  return Error('Unknown text colour "' + name + '". Colours: ' + names().join(', ') + ' (or none for the default).');
}
// A run's colour as stored: a palette name, or undefined. Anything else is an error that lists the palette.
function checkColour(name) {
  if (name === undefined || name === null || name === '') return undefined;
  if (typeof name !== 'string' || !known(name)) throw unknownColour(name);
  return name;
}
module.exports = { palette, names, known, checkColour, unknownColour };
