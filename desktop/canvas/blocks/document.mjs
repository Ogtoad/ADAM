import { element } from '../../ui/ui.mjs';
import { appendRun, length, splitRuns } from './runs.mjs';
import { knownFont, knownSize } from './text-styles.mjs';
export { appendRun, length, sameMarks, splitRuns } from './runs.mjs';

export const newBlock = () => ({
  id: crypto.randomUUID(), kind: 'paragraph', align: 'left', runs: [],
});

const marksByTag = { B: 'bold', STRONG: 'bold', I: 'italic', EM: 'italic', U: 'underline', CODE: 'code' };
const tagsByMark = { bold: 'strong', italic: 'em', underline: 'u', code: 'code' };

// A block with nothing to read: no text, and not something drawn (an image, a table).
export const isBlank = block => block.kind !== 'image' && block.kind !== 'table' && !(block.runs ?? []).some(run => run.text);

// What a beforeinput of this type means where blocks meet, which the browser must not do itself
// (it would merge or split the blocks' nodes): { across } for a selection that spans blocks, and
// { edge } for a caret at the start ('backward') or end ('forward') of its block.
//   across  'replace'   the selection goes and the event's text takes its place
//           'split'     the selection goes and the block is split there
//           'delete'    the selection goes
//           { mark }    the selection is kept and gets this mark (formatBold: 'bold')
//           'compose'   an input method is writing; it cannot be stopped from here
//           null        anything else: nothing is done, the selection stays as it is
const REPLACING = ['insertText', 'insertFromPaste', 'insertReplacementText'];
const SPLITTING = ['insertParagraph', 'insertLineBreak'];
const COMPOSING = ['insertCompositionText', 'insertFromComposition', 'deleteCompositionText'];
export function inputEffect(type = '', marks = []) {
  const mark = type.startsWith('format') ? type[6]?.toLowerCase() + type.slice(7) : '';
  const across = COMPOSING.includes(type) ? 'compose' : REPLACING.includes(type) ? 'replace' : SPLITTING.includes(type) ? 'split'
    : type.startsWith('delete') ? 'delete' : marks.includes(mark) ? { mark } : null;
  const edge = COMPOSING.includes(type) ? null : /^delete\w*Backward$/.test(type) ? 'backward' : /^delete\w*Forward$/.test(type) ? 'forward' : null;
  return { across, edge };
}

// Pasted text put into a block between two offsets: its first line joins the text before, its
// last line the text after, and each line between is a block of its own (made by `make`, which
// gives a new empty block to follow `block`). A code block keeps every line: it is one text.
// Returns the blocks that take the block's place, and where the caret goes (the last one, `caret`).
export function pasteLines(block, start, end, text, make) {
  const lines = String(text).replace(/\r\n?/g, '\n').split(block.kind === 'code' ? /(?!)/ : '\n');
  const [head] = splitRuns(block.runs, start);
  const [, tail] = splitRuns(block.runs, end);
  const blocks = lines.map((line, index) => {
    const runs = index === 0 ? structuredClone(head) : [];
    appendRun(runs, { text: line, marks: [] });
    return { ...(index === 0 ? block : make(block)), runs };
  });
  const last = blocks.at(-1);
  const caret = length(last.runs);
  for (const run of tail) appendRun(last.runs, structuredClone(run));
  return { blocks, caret };
}

export function linkUrl(raw) {
  try {
    const url = new URL(raw);
    if (['http:', 'https:', 'mailto:'].includes(url.protocol)) return url.href;
  } catch {}
}

// Typeset TeX into a node with KaTeX. A formula that does not parse is shown as its source.
export function renderMath(node, tex, display = false) {
  node.dataset.tex = tex;
  if (!window.katex) { node.textContent = tex; return; }
  try { window.katex.render(tex, node, { displayMode: display, throwOnError: false, errorColor: 'var(--bad)', strict: 'ignore', trust: false }); }
  catch { node.textContent = tex; }
}
// A coloured piece of text carries its palette name; one rule (canvas.css) paints every name.
function paint(node, color) {
  node.dataset.color = color;
  node.style.setProperty('--run-color', `var(--hue-${color})`);
}
// What a run carries beside its marks, on the node that holds it: its colour, size and font.
function dress(node, run) {
  if (knownColour(run.color)) paint(node, run.color);
  if (knownSize(run.size)) node.dataset.size = run.size;
  if (knownFont(run.font)) node.dataset.font = run.font;
}
const isMath = node => node.nodeType === Node.ELEMENT_NODE && node.classList.contains('math');

// Text colour is a field of a run, like its link: one value or none, never a set. Its value is
// the name of a palette entry (tokens.css, --hue-<name>), so a theme can restyle it.
const PALETTE_NAME = /^[a-z]+$/;
let palette;
// The palette, in the order tokens.css defines it, read from the stylesheet itself.
export function textColours() {
  if (palette?.length) return palette;
  const names = [];
  for (const sheet of globalThis.document?.styleSheets ?? []) {
    let rules = [];
    try { rules = [...sheet.cssRules]; } catch {}
    for (const rule of rules) {
      if (rule.selectorText !== ':root') continue;
      for (const name of rule.style) if (/^--hue-[a-z]+$/.test(name) && !names.includes(name.slice(6))) names.push(name.slice(6));
    }
  }
  return (palette = names);
}
const knownColour = name => typeof name === 'string' && PALETTE_NAME.test(name) && (!textColours().length || textColours().includes(name));

// Colour the text between two offsets (null or '' removes the colour): the runs are split at the
// edges and equal neighbours merged again, the way marks and links are applied.
export const colourRuns = (runs, start, end, color) => styleRuns(runs, start, end, 'color', color);
// The same for any field that styles a run: its colour, its size, its font (text-styles.mjs).
export function styleRuns(runs, start, end, key, value) {
  const [head, rest] = splitRuns(runs, start);
  const [middle, tail] = splitRuns(rest, Math.max(0, end - start));
  const out = [];
  for (const run of head) appendRun(out, run);
  for (const { [key]: _old, ...run } of middle) appendRun(out, value ? { ...run, [key]: value } : run);
  for (const run of tail) appendRun(out, run);
  return out;
}

// The one colour of the text between two offsets: a name, '' for the default, or null when mixed.
export const colourOf = (runs, start, end) => styleOf(runs, start, end, 'color');
export function styleOf(runs, start, end, key) {
  const found = new Set();
  let at = 0;
  for (const run of runs) {
    const from = at;
    at += run.text.length;
    if (at > start && from < end && run.text) found.add(run[key] ?? '');
  }
  return found.size === 1 ? [...found][0] : found.size ? null : '';
}

export function readRuns(root) {
  const runs = [];
  // style: the colour, size and font the text has from the spans it is in.
  function read(node, marks, link, style) {
    if (node.nodeType === Node.TEXT_NODE) {
      appendRun(runs, { text: node.nodeValue, marks, ...(link && { link }), ...style });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (knownColour(node.dataset?.color)) style = { ...style, color: node.dataset.color };
    if (knownSize(node.dataset?.size)) style = { ...style, size: node.dataset.size };
    if (knownFont(node.dataset?.font)) style = { ...style, font: node.dataset.font };
    // Rendered maths reads back as the TeX it was made from, not as what KaTeX drew.
    if (isMath(node)) { if (node.dataset.tex) runs.push({ text: node.dataset.tex, marks: ['math'], ...style }); return; }
    const mark = marksByTag[node.tagName];
    if (mark && !marks.includes(mark)) marks = [...marks, mark].sort();
    if (node.tagName === 'A') link = linkUrl(node.getAttribute('href'));
    if (node.tagName === 'BR' && node.nextSibling) appendRun(runs, { text: '\n', marks, ...style });
    if (node.tagName === 'DIV' && runs.length) appendRun(runs, { text: '\n', marks, ...style });
    for (const child of node.childNodes) read(child, marks, link, style);
  }
  for (const node of root.childNodes) read(node, [], undefined, {});
  return runs;
}

export function writeRuns(root, runs) {
  root.replaceChildren();
  for (const run of runs || []) {
    if (run.marks?.includes('math')) {
      // An island in the text: typeset, not editable in place, and one unit for the caret.
      const atom = element('span', 'math');
      atom.contentEditable = 'false';
      renderMath(atom, run.text);
      dress(atom, run);
      root.append(atom);
      continue;
    }
    let child = document.createTextNode(run.text);
    for (const mark of run.marks || []) {
      if (!tagsByMark[mark]) continue;
      const wrapper = element(tagsByMark[mark]);
      wrapper.append(child);
      child = wrapper;
    }
    if (knownColour(run.color) || knownSize(run.size) || knownFont(run.font)) {
      const tint = element('span', 'tint');
      dress(tint, run);
      tint.append(child);
      child = tint;
    }
    const href = linkUrl(run.link);
    if (href) {
      const anchor = element('a');
      anchor.href = href;
      anchor.append(child);
      child = anchor;
    }
    root.append(child);
  }
}

// Offsets count the model's text: a text node by its characters, a rendered formula by the
// length of its TeX. The caret is never inside a formula, only before or after it.
function leaves(root) {
  const found = [];
  (function walk(node) {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) found.push(child);
      else if (isMath(child)) found.push(child);
      else if (child.nodeType === Node.ELEMENT_NODE) walk(child);
    }
  })(root);
  return found;
}
const span = leaf => (leaf.nodeType === Node.TEXT_NODE ? leaf.length : (leaf.dataset.tex ?? '').length);

export function cursorOffset(node, local, block) {
  const atom = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest('.math');
  const range = document.createRange();
  range.selectNodeContents(block);
  if (atom && block.contains(atom)) range.setEndAfter(atom);
  else range.setEnd(node, local);
  let total = 0;
  const probe = document.createRange();
  for (const leaf of leaves(block)) {
    probe.selectNode(leaf);
    if (range.compareBoundaryPoints(Range.END_TO_END, probe) >= 0) { total += span(leaf); continue; }
    if (leaf.nodeType === Node.TEXT_NODE && range.endContainer === leaf) total += range.endOffset;
    break;
  }
  return total;
}

// How far into a block its text still fits: the model offset of the last point up to which
// fits(range) holds, range being the text from the start of a piece to that point. A formula is
// one piece, in or out whole.
export function offsetWhere(block, fits) {
  const range = document.createRange();
  let total = 0;
  for (const leaf of leaves(block)) {
    if (leaf.nodeType === Node.TEXT_NODE) range.selectNodeContents(leaf);
    else range.selectNode(leaf);
    if (fits(range)) { total += span(leaf); continue; }
    if (leaf.nodeType === Node.TEXT_NODE) {
      let lo = 0;
      let hi = leaf.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        range.setEnd(leaf, mid);
        if (fits(range)) lo = mid;
        else hi = mid - 1;
      }
      total += lo;
    }
    break;
  }
  return total;
}

export function selectionFor(block) {
  const s = getSelection();
  if (!s?.rangeCount || !block.contains(s.anchorNode) || !block.contains(s.focusNode)) return null;
  const range = s.getRangeAt(0);
  return [cursorOffset(range.startContainer, range.startOffset, block),
    cursorOffset(range.endContainer, range.endOffset, block)];
}

// The DOM point at a model offset in a block.
function pointAt(block, wanted) {
  let last;
  for (const leaf of leaves(block)) {
    const size = span(leaf);
    const index = () => [...leaf.parentNode.childNodes].indexOf(leaf);
    if (leaf.nodeType === Node.TEXT_NODE) { if (wanted <= size) return [leaf, wanted]; }
    else if (wanted === 0) return [leaf.parentNode, index()];
    else if (wanted <= size) return [leaf.parentNode, index() + 1];
    wanted -= size;
    last = leaf;
  }
  if (!last) return [block, 0];
  return last.nodeType === Node.TEXT_NODE ? [last, last.length] : [last.parentNode, [...last.parentNode.childNodes].indexOf(last) + 1];
}

// Select from an offset in one block to an offset in another (or the same) block.
export function selectAcross(startBlock, start, endBlock, end) {
  const host = startBlock.closest('[contenteditable="true"]') ?? startBlock;
  if (document.activeElement !== host) host.focus({ preventScroll: true });
  const range = document.createRange();
  range.setStart(...pointAt(startBlock, start));
  range.setEnd(...pointAt(endBlock, end));
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(range);
}

export function placeCursor(block, offset = 0, end = offset) {
  selectAcross(block, offset, block, end);
}
