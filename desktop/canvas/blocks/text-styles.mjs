// The size and the font a run of text can carry, beside its marks, its link and its colour: one
// value each, or none (the block's own). Both are names, not numbers: a size is a step of the
// page's type scale and a font is a face by its role, so a theme or the settings restyle every
// use at once (canvas.css paints them: [data-size], [data-font]; tokens.css names the faces).
//
//   size   small | large | larger | huge     of the text around it (em)
//   font   serif | sans | mono | rounded | slab | hand
//
// Written in Markdown as [text]{size=large font=sans} (with color=, in any order: canvas-write.cjs).
export const TEXT_SIZES = Object.freeze({ small: 0.85, large: 1.25, larger: 1.6, huge: 2.2 });
// (The faces as the export writes them; on the page they are tokens.css's --serif, --sans, …)
export const TEXT_FONTS = Object.freeze({
  serif: '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif',
  sans: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  rounded: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, "Arial Rounded MT Bold", Calibri, sans-serif',
  slab: 'Rockwell, "Rockwell Nova", "Roboto Slab", "DejaVu Serif", "Sitka Small", serif',
  hand: '"Segoe Print", "Bradley Hand", Chilanka, "Comic Neue", "Comic Sans MS", cursive',
});
// The fields of a run that style it, with the names each takes.
export const RUN_STYLES = Object.freeze({ size: Object.keys(TEXT_SIZES), font: Object.keys(TEXT_FONTS) });

export const knownSize = name => Object.hasOwn(TEXT_SIZES, name);
export const knownFont = name => Object.hasOwn(TEXT_FONTS, name);
const check = (kind, names) => name => {
  if (name === undefined || name === null || name === '') return undefined;
  if (typeof name !== 'string' || !names.includes(name)) throw Error('Unknown text ' + kind + ' "' + name + '". ' + kind[0].toUpperCase() + kind.slice(1) + 's: ' + names.join(', ') + ' (or none for the default).');
  return name;
};
// A run's size or font as stored: a name, or undefined. Anything else is an error that lists them.
export const checkSize = check('size', RUN_STYLES.size);
export const checkFont = check('font', RUN_STYLES.font);
