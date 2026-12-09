// Spelling in the page menu: the word under a right-click, as text offsets, for the spell
// checker to judge and a suggestion to replace. Pure: no DOM.
const WORD = /[\p{L}\p{M}\p{N}]/u;
const JOINER = /['’\-]/;   // inside a word (don't, well-known), never at its ends

// The word around `offset` in `text`: { start, end, word }, or null where there is none.
export function wordAt(text, offset) {
  const chars = String(text ?? '');
  const inside = index => index >= 0 && index < chars.length &&
    (WORD.test(chars[index]) || (JOINER.test(chars[index]) && WORD.test(chars[index - 1] ?? '') && WORD.test(chars[index + 1] ?? '')));
  let at = Math.max(0, Math.min(offset, chars.length));
  // A click lands between two characters: the word is the one either side belongs to.
  if (!inside(at) && inside(at - 1)) at -= 1;
  if (!inside(at)) return null;
  let start = at;
  let end = at + 1;
  while (inside(start - 1)) start -= 1;
  while (inside(end)) end += 1;
  const word = chars.slice(start, end);
  // Numbers are not spelled.
  return /\p{L}/u.test(word) ? { start, end, word } : null;
}

// A language code as its name in the reader's language, with the code: "Swedish (sv)".
export function languageName(code, names = new Intl.DisplayNames(undefined, { type: 'language' })) {
  let name;
  try { name = names.of(code); } catch {}
  return name && name !== code ? name + ' (' + code + ')' : code;
}
