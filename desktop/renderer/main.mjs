import { button, buttonRole, call, commandList, copySelection, copyText, element, form, get, listItem, markArrived, notice } from './ui.mjs';
import { definitions, sourceEvent, subscribe } from './panels.mjs';
import { attention } from './attention.mjs';
import { pointing } from './pointing.mjs';
import { openSettings, settingsEvent } from './settings.mjs';
import { installSearch } from './search.mjs';
import { actionOf, behaviourNow, configureKeys, hint, layoutHeld } from './keys.mjs';
import { applyTheme } from './theme.mjs';
import { SHOW_LEVELS } from './voice.mjs';
import { capPanel, paintLayout, paintPanelSize, spanFor, spanOf, startOf } from './layout.mjs';
import { attachHeightResize, attachResize, placeHandle } from './resize.mjs';
import { installOutlines } from './outlines.mjs';
import { settle } from './settle.mjs';
import { webAddress } from './address.mjs';
import { wordAt } from './spelling.mjs';
import { wheelTurner, wheelPixels, wheelIsTaken } from './page-wheel.mjs';
import { addToContext, contextSection } from './context-links.mjs';
import { applyVoiceShape, voiceShape, voiceSize } from './voice-log.mjs';
import { wrapAround, wrapNodes } from './voice-wrap.mjs';
import { exportDocument, importFromBook, renderLocked } from './books.mjs';
import { renderFooter } from './chapters.mjs';
import { installMoves } from './moves.mjs';
import { History, apply as applyChange, capture, diff, pageOf } from './history.mjs';
import { branches, levelOf, paintBranches } from './lists.mjs';
import { anchorPlacement, passageAt } from './panel-anchor.mjs';
import { decodeAddress, freeRegions, locateOffset, paginate, passagePoint, sections } from './chapter-flow.mjs';
import { caretHome, columnClick, startColumn } from './columns.mjs';
import { estimateTableHeight, estimateTableWidth, indentItems, installTables, measureTable, newTable, renderTable, tableEntries } from './page-blocks.mjs';
import { attachScrollbar, scrollbarOf } from './scrollbar.mjs';
import { appendRun, colourOf, colourRuns, cursorOffset, inputEffect, isBlank, length, linkUrl, newBlock, offsetWhere, pasteLines, placeCursor, readRuns, renderMath, selectAcross, selectionFor, splitRuns, textColours, writeRuns } from './document.mjs';

const canvas = get('canvas');
const processes = 'workspace.processes';
const voiceId = 'panel.voice';
const mounted = new Map();
const blocks = new Map();
// Pages that got something new from somebody else while another page was showing (see announce).
const arrivedPages = new Set();
const heights = new Map();
const estimates = new Map();
const tableWidths = new Map();   // each table's natural width, as last measured
let pendingReflow = false;
const seenEffects = new Set();
let model;
let viewPageId;
let revision;
let newestRevision = 0;
let reading = false;
let queue = [];
let saving = false;
let saveTimer;
let measurementFrame;
let pageFrame;
let geometryFrame;
let sourceRows = [];
let modal = false;
let menuOpen = false;
let editing = false;
let clipboardBlock;
let lastEdit;
let pendingSpot;
function commitSpot() {
  const spot = pendingSpot;
  pendingSpot = null;
  if (spot && currentBlock()?.dataset.blockId === spot.block.id) queueOperation(spot.insert);
}
let observedWidth;
let metrics;
let measuredPage;
let voiceSpot = null;   // where the floating voice widget's centre is, for dragging it
// Workspace appearance: read from the host at boot, changed from Settings or by an agent.
let config = { columns: 4, font: 'serif', headingFont: 'serif', fontSize: 16, lineHeight: 1.58,
  paragraphSpacing: .78, headingScale: 1, justify: false, hyphenate: true };
const VOICE_WRAP = true;
const VOICE_GAP = 6; // clear space between the voice widget and the text wrapping around it
const VOICE_MIN_TEXT = 96; // the narrowest strip beside the voice widget worth setting text in (a dozen letters)
let voiceTail = 0; // how far below its circle the widget's log reached when last measured
const isNarrow = () => window.innerWidth <= 680;
const columnCount = () => isNarrow() ? 1 : config.columns;
const key = () => crypto.randomUUID();
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isImage = block => block?.kind === 'image';
const isFormula = block => block?.kind === 'math';
const isTable = block => block?.kind === 'table';
// Blocks that are drawn, not typed into: an image, a displayed formula, a table (its cells are
// written in one at a time, page-blocks.mjs).
const isIsland = block => isImage(block) || isFormula(block) || isTable(block);
const islandNode = node => ['image', 'math', 'table'].includes(node?.dataset.kind);
const plainText = block => block.runs.reduce((text, run) => text + run.text, '');
const IMAGE_SOURCE = /^data:image\/(svg\+xml|png|jpeg|gif|webp)[;,]/i;
const pageById = id => model.pages.find(page => page.id === id);
const renderedPage = () => viewPageId && pageById(viewPageId) ? viewPageId : model.pageId;
const activePage = () => pageById(renderedPage());
const panelById = id => model.panels.find(panel => panel.id === id);
// A panel sits in a column at a vertical offset (0..1 of the column height); text flows above and below it.
const placement = (pageId, column = 1, top = 0) => ({ kind: 'page', pageId, column, top });
const panelColumn = panel => Math.min(config.columns, Math.max(1, Number(panel.placement.column) || (panel.id === voiceId ? 2 : 1)));
const panelTop = panel => Math.min(1, Math.max(0, Number(panel.placement.top) || 0));
const findBlock = (state, id) => {
  for (const page of state.pages) {
    const index = page.blocks.findIndex(block => block.id === id);
    if (index !== -1) return { page, index, block: page.blocks[index] };
  }
  return {};
};

// record: the change is the user's and can be undone (history.mjs); false for what the app does
// by itself (the voice card put back, a browser panel following its page): the steps that touched
// the same thing take that along (history.mjs absorb). 'history' for undo and redo themselves.
// A locked book shows a placeholder, not a document: nothing is changed in it.
const writable = () => Boolean(model) && !model.locked;
function queueOperation(operation, redraw = false, record = true) {
  if (!writable()) return false;
  const before = record === 'history' || record === 'layout' ? null : capture(logicalState(model));
  operation.layout = record === 'layout';
  if (!operation(model)) return false;
  if (record === true) remember(before);
  else if (before) history.absorb(diff(before, capture(logicalState(model))));
  queue.push(operation);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 220);
  if (redraw) render();
  return true;
}

// ---------- undo ----------
// One undo for the user's changes (history.mjs has the rules). What an operation did is recorded
// around queueOperation; undo and redo are operations like any other, so they are saved with the
// revision check and survive a conflict and a re-read. Chapters and books (deleted after a
// confirmation), and what happens inside a terminal or a widget, are not part of it.
const history = new History();
let intent = null;        // what the change being made now is: { label, group, consequence }
let selectionMark = null; // the selection as last seen, before the change that is coming
let batchId = 0;
let batchOpen = false;
// Everything one user action does before the page next breathes is one step.
function batch() {
  if (!batchOpen) { batchOpen = true; batchId++; queueMicrotask(() => { batchOpen = false; }); }
  return batchId;
}
// Say what the next change is; the first word in one go wins.
function intend(next) {
  if (intent) return;
  intent = next;
  queueMicrotask(() => { intent = null; });
}
function logicalState(state) {
  const pages = sections(state.pages);
  let group;
  const homes = new Map();
  for (const page of state.pages) {
    if (!group || !decodeAddress(page.id)) group = page.id;
    homes.set(page.id, group);
  }
  return { ...state, pages, pageId: homes.get(state.pageId), panels: state.panels.map(panel => {
    const placement = { ...panel.placement };
    for (const field of ['pageId','originPageId']) if (homes.has(placement[field])) placement[field] = homes.get(placement[field]);
    return { ...panel, placement };
  }) };
}

function logicalPoint(id, offset) {
  const block = findBlock(model,id).block;
  const point = block && passagePoint(model.pages, block, offset);
  return point ? [point.id, point.offset] : [id,offset];
}

function selectionNow() {
  const ends = selectionEnds();
  return ends ? { start: logicalPoint(ends.start.dataset.blockId, ends.startOffset), end: logicalPoint(ends.end.dataset.blockId, ends.endOffset) } : null;
}
function remember(before) {
  const step = history.record(diff(before, capture(logicalState(model))), { ...intent, selection: selectionMark, batch: batch(), at: Date.now() });
  // Where the caret ends up once the action has put it there.
  if (step) queueMicrotask(() => { step.after = selectionNow(); });
}
function putSelection(mark) {
  if (!mark) return;
  const [[startId, start], [endId, end]] = [mark.start, mark.end];
  const from = blocks.get(startId);
  const to = blocks.get(endId);
  if (!from?.isConnected || !to?.isConnected || (!editing && startId === endId && start === end)) return;
  const size = id => length(findBlock(model, id).block?.runs ?? []);
  selectAcross(from, Math.min(start, size(startId)), to, Math.min(end, size(endId)));
}
// Undo (or redo) the user's last change. If what it touched was changed since by someone else, it
// is refused and dropped, with a notice. A change on another page shows that page.
function undo(redo = false) {
  if (!model || model.locked) return;
  const step = history.peek(redo);
  if (!step) { notice(redo ? 'Nothing to redo' : 'Nothing to undo'); return; }
  const name = history.label(step);
  const side = redo ? 'after' : 'before';
  closeMenu();
  if (!queueOperation(state => {
    const logical = logicalState(state);
    if (!applyChange(logical, step.change, side).ok) return false;
    state.pages = logical.pages;
    state.pageId = logical.pageId;
    state.panels = logical.panels;
    lastPagination = null;
    return true;
  }, true, 'history')) {
    history.refused(step, redo);
    notice((redo ? 'Could not redo ' : 'Could not undo ') + name + ': it has been changed since, by an agent or another window.');
    return;
  }
  history.applied(step, redo);
  const pageId = pageOf(step.change, side);
  if (pageId && pageById(pageId) && pageId !== renderedPage()) jump(pageId, null, true);
  putSelection(redo ? step.after : step.before);
}
// The page's own keys: not a field, a terminal, a widget or a dialog, which keep their own undo.
const ownsUndo = event => !get('dialog').open && (event.target === canvas || !event.target.closest?.('input, textarea, select, [contenteditable="true"], .panel, dialog, #search'));
function undoEntries() {
  const undoing = history.undoLabel();
  const redoing = history.redoLabel();
  return [
    { label: undoing ? 'Undo ' + undoing : 'Undo', run: () => undo(false), hint: hint('undo'), disabled: !undoing },
    { label: redoing ? 'Redo ' + redoing : 'Redo', run: () => undo(true), hint: hint('redo'), disabled: !redoing },
  ];
}

async function flush() {
  if (saving || !queue.length) return;
  saving = true;
  const operations = queue.splice(0);
  const snapshot = structuredClone(model);
  try {
    const committed = await call('canvas.save', { baseRevision: revision, canvas: snapshot });
    const newer = committed?.canvas ?? committed;
    revision = newer.revision;
    model.revision = revision;
    scheduleMeasure();
  } catch (err) {
    if (!/conflict|revision/i.test(err.message)) {
      // The host refused the document for a reason other than its revision. Left queued, the
      // change would be sent again with every later one and refused each time, and the window
      // would show a document the host (and every agent) does not have. So the window goes back
      // to the host's document, and each waiting change is tried on its own: the ones the host
      // takes are kept, the one it refuses is given up, by name.
      await settleRefused([...operations, ...queue.splice(0)], snapshot, err);
      saving = false;
      if (queue.length) flush();
      else syncCanvas().catch(notice);
      return;
    }
    try {
      const current = await call('canvas.read');
      const pending = [...operations, ...queue];
      const bookmark = rememberSelection();
      revision = current.revision;
      model = current;
      let refused = false;
      queue = pending.filter(operation => {
        if (operation.layout) { lastPagination = null; return false; }
        if (operation(model)) return true;
        refused = true;
        return false;
      });
      if (refused) notice('A concurrent edit changed the same target. Right-click the page to copy your version.', 0);
      if (refused) clipboardBlock = JSON.stringify(snapshot, null, 2);
      render(bookmark);
    } catch (readError) {
      queue.unshift(...operations);
      notice(readError);
      saving = false;
      return;
    }
  }
  saving = false;
  if (queue.length) flush();
  else syncCanvas().catch(notice);
}
// After a save the host refused (settle.mjs): the window takes the host's document, with each
// waiting change saved on its own, and says what could not be.
async function settleRefused(pending, snapshot, firstError) {
  const bookmark = rememberSelection();
  let result;
  try {
    result = await settle({
      read: () => call('canvas.read'),
      save: async next => { const committed = await call('canvas.save', { baseRevision: next.revision, canvas: next }); return (committed?.canvas ?? committed).revision; },
      pending,
    });
  } catch (readError) {
    // The host cannot be read either: nothing is known to be saved, and the changes wait.
    queue.unshift(...pending);
    notice('Changes are not being saved: ' + readError.message, 0);
    return;
  }
  model = result.document;
  revision = model.revision;
  newestRevision = Math.max(newestRevision, revision);
  if (viewPageId && !pageById(viewPageId)) viewPageId = null;
  render(bookmark);
  scheduleMeasure();
  if (result.refused) {
    clipboardBlock = JSON.stringify(snapshot, null, 2);
    const why = (result.reason ?? firstError).message;
    notice((result.refused === 1 ? 'A change could not be saved and was undone: ' : result.refused + ' changes could not be saved and were undone: ') + why + ' Right-click the page to copy your version.', 0);
  }
}

async function syncCanvas() {
  if (reading || saving || queue.length || newestRevision <= revision) return;
  reading = true;
  try {
    const next = await call('canvas.read');
    if (next.revision > revision && !queue.length && !saving) {
      const bookmark = rememberSelection();
      // The workspace's current page was changed from outside (an agent, a jump to a search
      // result): go there, rather than stay on a page that was only being looked at.
      if (model && next.pageId !== model.pageId) viewPageId = null;
      model = next;
      lastPagination = null;
      revision = next.revision;
      render(bookmark);
    }
  } finally {
    reading = false;
    if (!saving && !queue.length && newestRevision > revision) setTimeout(() => syncCanvas().catch(notice), 100);
  }
}

function changeBlock(node, runs, overrides = {}) {
  const id = node.dataset.blockId;
  const match = findBlock(model, id);
  if (!match.block) return;
  const previous = structuredClone(match.block);
  // An image has no text to edit and stays an image; only its alignment changes.
  // An island keeps its kind; only its alignment changes, or a formula's TeX when given.
  const next = isIsland(previous)
    ? { ...previous, ...(overrides.align && { align: overrides.align }), ...(isFormula(previous) && typeof overrides.tex === 'string' && { runs: [{ text: overrides.tex, marks: [] }] }) }
    : { ...previous, ...overrides, runs };
  if (equal(previous, next)) return;
  queueOperation(state => {
    const target = findBlock(state, id);
    if (!equal(target.block, previous)) return false;
    target.page.blocks[target.index] = structuredClone(next);
    return true;
  });
  lastEdit = id;
  scheduleMeasure();
}

function splitBlock(node, offsets) {
  const target = findBlock(model, node.dataset.blockId);
  if (!target.block || !offsets) return;
  const before = structuredClone(target.block);
  const [head] = splitRuns(before.runs, offsets[0]);
  const [, tail] = splitRuns(before.runs, offsets[1]);
  const continued = {
    ...newBlock(), kind: before.kind === 'listItem' && head.length ? 'listItem' : 'paragraph',
    align: before.align, runs: tail, ...(before.kind === 'listItem' && head.length && before.level ? { level: before.level } : {}),
  };
  queueOperation(state => {
    const old = findBlock(state, before.id);
    if (!equal(old.block, before)) return false;
    old.page.blocks.splice(old.index, 1, { ...before, runs: structuredClone(head) }, structuredClone(continued));
    // Later fragments of this paragraph follow the new paragraph after Enter.
    const root = before.logicalId ?? before.id;
    let following = false;
    for (const page of state.pages) for (const block of page.blocks) {
      if (following && block.logicalId === root) block.logicalId = continued.id;
      if (block.id === continued.id) following = true;
    }
    return true;
  }, true);
  lastEdit = continued.id;
  const next = blocks.get(continued.id);
  if (next?.isConnected) placeCursor(next, 0);
}

function joinPrevious(node) {
  const match = findBlock(model, node.dataset.blockId);
  if (!match.page || match.index < 1) return false;
  const current = structuredClone(match.block);
  const previous = structuredClone(match.page.blocks[match.index - 1]);
  if (isIsland(current) || isIsland(previous)) return true;   // text does not merge into an image or a formula
  const runs = structuredClone(previous.runs);
  for (const run of current.runs) appendRun(runs, structuredClone(run));
  queueOperation(state => {
    const target = findBlock(state, current.id);
    if (!equal(target.block, current) || !equal(target.page.blocks[target.index - 1], previous)) return false;
    target.page.blocks.splice(target.index - 1, 2, { ...previous, runs: structuredClone(runs) });
    return true;
  }, true);
  const merged = blocks.get(previous.id);
  if (merged?.isConnected) placeCursor(merged, length(previous.runs));
  return true;
}

// A code block with a known language is coloured while reading. While editing it is plain text,
// so typing never has to fight a highlighter for the caret.
function paintCode(node, block) {
  const language = block.kind === 'code' && !editing && block.lang && window.hljs?.getLanguage(block.lang) ? block.lang : '';
  if (!language) {
    if (node.dataset.painted) { writeRuns(node, block.runs); delete node.dataset.painted; }
    return;
  }
  const text = plainText(block);
  if (node.dataset.painted === language && node.textContent === text) return;
  try {
    // highlight.js escapes the code itself; its output is spans of class names around text.
    node.innerHTML = window.hljs.highlight(text, { language, ignoreIllegals: true }).value;
    node.dataset.painted = language;
  } catch { writeRuns(node, block.runs); delete node.dataset.painted; }
}

function renderBlock(block, hint) {
  const node = blocks.get(block.id) ?? element('div', 'block');
  blocks.set(block.id, node);
  node.dataset.blockId = block.id;
  node.dataset.kind = block.kind;
  node.dataset.align = block.align;
  if (hint && isBlank(block)) node.dataset.placeholder = hint;
  else delete node.dataset.placeholder;
  if (block.kind === 'code' && block.lang) node.dataset.lang = block.lang;
  else delete node.dataset.lang;
  if (levelOf(block) > 0) node.dataset.level = String(levelOf(block));
  else delete node.dataset.level;
  if (isTable(block)) return renderTable(node, block, { element, writeRuns });
  if (isFormula(block)) {
    // A displayed formula: typeset from the block's text, which is its TeX.
    node.contentEditable = 'false';
    const tex = plainText(block);
    if (node.dataset.tex !== tex || !node.firstChild) renderMath(node, tex, true);
    return node;
  }
  if (isImage(block)) {
    // An island in the editing host: shown through <img>, so SVG runs no scripts and loads nothing.
    node.contentEditable = 'false';
    let image = node.firstElementChild;
    if (image?.tagName !== 'IMG') {
      image = element('img');
      image.draggable = false;
      image.decoding = 'async';
      // Its height is only known once it has loaded; lay the column out again then.
      image.onload = () => { heights.delete(block.id); if (model) render(); };
      node.replaceChildren(image);
    }
    const src = IMAGE_SOURCE.test(block.src) ? block.src : '';
    if (image.getAttribute('src') !== src) image.src = src;
    image.alt = block.alt ?? '';
    if (block.alt) image.title = block.alt;
    return node;
  }
  if (!equal(readRuns(node), block.runs.filter(run => run.text))) { writeRuns(node, block.runs); delete node.dataset.painted; }
  if (block.kind === 'code' || node.dataset.painted) paintCode(node, block);
  return node;
}

// The canvas is one editing host, so a selection can span blocks and columns. Blocks are its
// children; panels are non-editable islands. Edits that would cross a block boundary are
// intercepted here and applied to the model instead of letting the browser merge nodes.
const blockOf = node => (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest('.block') ?? null;
function currentBlock() {
  const s = getSelection();
  return s?.rangeCount ? blockOf(s.anchorNode) : null;
}
function selectedBlocks() {
  const s = getSelection();
  if (!s?.rangeCount) return [];
  const range = s.getRangeAt(0);
  const start = blockOf(range.startContainer);
  const end = blockOf(range.endContainer);
  if (!start || !end) return [];
  if (start === end) return [start];
  return [...canvas.querySelectorAll('.block')].filter(node => range.intersectsNode(node));
}
function selectionEnds() {
  const s = getSelection();
  if (!s?.rangeCount) return null;
  const range = s.getRangeAt(0);
  const start = blockOf(range.startContainer);
  const end = blockOf(range.endContainer);
  if (!start || !end) return null;
  return { start, end, startOffset: cursorOffset(range.startContainer, range.startOffset, start),
    endOffset: cursorOffset(range.endContainer, range.endOffset, end) };
}

// Delete everything between two positions in different blocks, keeping the first block.
function deleteAcross({ start, end, startOffset, endOffset }) {
  const first = structuredClone(findBlock(model, start.dataset.blockId).block);
  const last = structuredClone(findBlock(model, end.dataset.blockId).block);
  if (!first || !last || isIsland(first) || isIsland(last)) return false;
  const [head] = splitRuns(first.runs, startOffset);
  const [, tail] = splitRuns(last.runs, endOffset);
  const runs = structuredClone(head);
  for (const run of tail) appendRun(runs, structuredClone(run));
  intend({ label: 'delete' });
  const done = queueOperation(state => {
    const from = findBlock(state, first.id);
    const to = findBlock(state, last.id);
    if (!from.block || !to.block || from.page !== to.page || to.index <= from.index) return false;
    if (!equal(from.block, first) || !equal(to.block, last)) return false;
    from.page.blocks.splice(from.index, to.index - from.index + 1, { ...first, runs: structuredClone(runs) });
    return true;
  }, true);
  if (!done) return false;
  lastEdit = first.id;
  const node = blocks.get(first.id);
  if (node?.isConnected) placeCursor(node, startOffset);
  return true;
}

function joinNext(node) {
  const match = findBlock(model, node.dataset.blockId);
  const following = match.page?.blocks[match.index + 1];
  const nextNode = following && blocks.get(following.id);
  return nextNode?.isConnected ? joinPrevious(nextNode) : false;
}

// The page's blocks as they are laid out now, for columns.mjs: the column each is in and where.
// A table laid over several columns is in the first of them, where its slot is.
function laidBlocks() {
  const slots = [...canvas.querySelectorAll('.panel-space')];
  return activePage().blocks.map(block => {
    const node = blocks.get(block.id);
    const held = node?.parentElement === canvas ? slots.find(slot => slot.dataset.spaceFor === block.id) : node;
    const box = node?.isConnected ? node.getBoundingClientRect() : { top: 0, bottom: 0 };
    return { id: block.id, column: Number(held?.closest('.column')?.dataset.column) || 0, top: box.top, bottom: box.bottom,
      text: Boolean(node?.isConnected) && !isIsland(block), blank: isBlank(block), start: startColumn(block) };
  });
}

// A caret found outside every block goes to the end of the text of the column it is in, or of
// the page when it is in no column (columns.mjs caretHome).
function parkCaret() {
  const anchor = getSelection()?.anchorNode;
  const column = (anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement)?.closest?.('.column');
  const home = blocks.get(caretHome(laidBlocks(), Number(column?.dataset.column) || 0));
  if (home) placeCursor(home, home.textContent.length);
}

// The column under the pointer: the one clicked, or the nearest across a gutter.
function columnAt(event, node) {
  return (node ?? event.target).closest?.('.column') ?? [...canvas.querySelectorAll(':scope > .column')].find(col => {
    const r = col.getBoundingClientRect();
    return event.clientX >= r.left - 12 && event.clientX <= r.right + 12;
  }) ?? null;
}

// A plain click on the bare page, beside or below the text: the caret goes into the column that
// was clicked (columns.mjs columnClick). Where the column has text, into the nearest of it; where
// the text has not reached, a new block is made that starts in that column, so what is typed next
// is there. Reading, a click beside text is only a click: writing starts in a column with none.
function writeInColumn(event) {
  if (!writable() || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const selection = getSelection();
  if (selection?.rangeCount && !selection.isCollapsed) return;
  const column = Number(columnAt(event)?.dataset.column) || 0;
  if (!column) return;
  pendingSpot = null;
  const laid = laidBlocks();
  const here = laid.filter(block => block.column === column);
  const emptySpot = !here.some(block => event.clientY >= block.top - 6 && event.clientY <= block.bottom + 6);
  if (!editing && !emptySpot && here.some(block => !block.blank)) return;
  const rect = columnAt(event).getBoundingClientRect();
  const top = Math.max(0, Math.min(.95, (event.clientY - rect.top) / rect.height));
  const later = laid.findIndex(block => block.column > column || (block.column === column && block.top > event.clientY));
  const found = emptySpot ? { insert: later < 0 ? laid.length : later, start: column,
    drop: here.filter(b => b.blank).map(b => b.id) } : columnClick(laid, column, event.clientY);
  if (found.caret) {
    const node = blocks.get(found.caret);
    if (!editing) startEditing(node);
    if (!editing) return;
    placeCursor(node, found.at === 'start' ? 0 : found.at === 'end' ? node.textContent.length : offsetAtPoint(node, { x: event.clientX, y: event.clientY }));
    lastEdit = found.caret;
    return;
  }
  const page = activePage();
  const pageId = page.id;
  const before = page.blocks[found.insert]?.id ?? null;
  const next = { ...newBlock(), ...(found.start && { column: found.start }), ...(emptySpot && { top }) };
  const drop = new Set(found.drop);
  const insert = state => {
    const target = state.pages.find(item => item.id === pageId);
    if (!target) return false;
    const index = before ? target.blocks.findIndex(block => block.id === before) : target.blocks.length;
    if (index === -1) return false;
    target.blocks.splice(index, 0, structuredClone(next));
    // The empty blocks earlier clicks left in other columns go with it.
    target.blocks = target.blocks.filter(block => !drop.has(block.id) || !isBlank(block));
    return true;
  };
  pendingSpot = { pageId, block: next, before, drop, insert };
  render(null);
  startEditing(blocks.get(next.id));
}

// Inputs inside panels fire their own input events; only edits to the host itself are block edits.
function onBeforeInput(event) {
  // The page is the editing host; a paste is announced at the element holding the selection.
  if (!canvas.contains(event.target)) return;
  commitSpot();
  const type = event.inputType;
  if (type === 'insertFromDrop') { event.preventDefault(); return; }
  // One undo: the browser's own would fight the document's (and know nothing of formatting).
  if (type === 'historyUndo' || type === 'historyRedo') { event.preventDefault(); undo(type === 'historyRedo'); return; }
  selectionMark = selectionNow();
  if (type === 'insertFromPaste') intend({ label: 'paste' });
  let ends = selectionEnds();
  // A caret outside every block (in a bare column, or in the page itself) is first put into the
  // text; what was typed is then written there, not dropped.
  const parked = !ends && getSelection()?.isCollapsed === true;
  if (!ends) { parkCaret(); if (parked) ends = selectionEnds(); }
  if (!ends) { event.preventDefault(); return; }
  const text = type === 'insertFromPaste' ? event.dataTransfer?.getData('text/plain') ?? '' : event.data ?? '';
  // What this input means where blocks meet (document.mjs inputEffect): the browser would merge
  // or split the blocks' nodes, so it is done in the document instead, or not at all.
  const effect = inputEffect(type, MARKS.map(([, mark]) => mark));
  if (parked && effect.across !== 'compose') {
    // The browser would still write where the caret was: the text is put in at its new place.
    event.preventDefault();
    if (effect.across === 'replace') putText(ends.start, ends.startOffset, ends.endOffset, text);
    else if (effect.across === 'split') splitBlock(ends.start, [ends.startOffset, ends.endOffset]);
    return;
  }
  if (ends.start !== ends.end) {
    // An input method cannot be stopped from here; it never begins over such a selection (onCompositionStart).
    if (effect.across === 'compose') return;
    event.preventDefault();
    // The step is named for what it did (formatting), not for the input the command reports.
    if (effect.across?.mark) { intend({}); markSelection(effect.across.mark); return; }
    // Anything else that is not a deletion or text leaves the selection as it is.
    if (!effect.across || !deleteAcross(ends)) return;
    const first = blocks.get(ends.start.dataset.blockId);
    if (effect.across === 'replace') putText(first, ends.startOffset, ends.startOffset, text);
    else if (effect.across === 'split') splitBlock(first, [ends.startOffset, ends.startOffset]);
    return;
  }
  const node = ends.start;
  const collapsed = ends.startOffset === ends.endOffset;
  if (type === 'insertParagraph') {
    event.preventDefault();
    splitBlock(node, [ends.startOffset, ends.endOffset]);
  } else if (type === 'insertFromPaste') {
    event.preventDefault();
    putText(node, ends.startOffset, ends.endOffset, text);
  } else if (collapsed && effect.edge === 'backward' && ends.startOffset === 0) {
    // By a letter, a word or a line: at the start of a block it joins the block before.
    if (joinPrevious(node)) event.preventDefault();
  } else if (collapsed && effect.edge === 'forward' && ends.startOffset >= length(readRuns(node))) {
    if (joinNext(node)) event.preventDefault();
  }
}

// Text put in at a place in one block. One line goes in through the browser, whose own insertion
// keeps the marks at the caret. Several lines are put into the document (document.mjs pasteLines):
// the browser would split the block's node, and all but the last line would be lost.
function putText(node, from, to, text) {
  if (!text) return;
  if (!/[\r\n]/.test(text)) { document.execCommand('insertText', false, text); return; }
  const found = findBlock(model, node?.dataset.blockId);
  if (!found.block || isIsland(found.block)) return;
  const previous = structuredClone(found.block);
  const follow = before => ({ ...newBlock(), kind: before.kind === 'listItem' ? 'listItem' : 'paragraph', align: before.align,
    ...(before.kind === 'listItem' && before.level ? { level: before.level } : {}) });
  const { blocks: next, caret } = pasteLines(previous, from, to, text, follow);
  const done = queueOperation(state => {
    const old = findBlock(state, previous.id);
    if (!equal(old.block, previous)) return false;
    old.page.blocks.splice(old.index, 1, ...structuredClone(next));
    return true;
  }, true);
  if (!done) return;
  lastEdit = next.at(-1).id;
  const last = blocks.get(lastEdit);
  if (last?.isConnected) placeCursor(last, caret);
}

// An input method writes into one block. Over a selection that spans blocks its text would merge
// their nodes, and it cannot be stopped once it has begun: the selection is let go before it
// starts (nothing is deleted) and the text goes in where the selection ended.
function onCompositionStart(event) {
  if (event.target !== canvas) return;
  const ends = selectionEnds();
  if (!ends || ends.start === ends.end) return;
  const [node, offset] = !islandNode(ends.end) ? [ends.end, ends.endOffset] : !islandNode(ends.start) ? [ends.start, ends.startOffset] : [];
  if (node) placeCursor(node, offset);
  else parkCaret();
}

// Report the user's selection to the host (debounced) so agents can ask what is selected.
let selectionTimer;
let reportedSelection = '';
function reportSelection() {
  clearTimeout(selectionTimer);
  selectionTimer = setTimeout(() => {
    if (!model) return;
    const ends = selectionEnds();
    const s = getSelection();
    let report = { pageId: renderedPage(), blocks: [], text: '' };
    if (ends && s && !s.isCollapsed) {
      const nodes = selectedBlocks();
      report.blocks = nodes.map((node, index) => ({
        id: node.dataset.blockId,
        start: index === 0 ? ends.startOffset : 0,
        end: index === nodes.length - 1 ? ends.endOffset : node.textContent.length,
      }));
      report.text = s.toString().slice(0, 16000);
    } else if (ends) {
      report.blocks = [{ id: ends.start.dataset.blockId, start: ends.startOffset, end: ends.endOffset }];
    }
    const key = JSON.stringify(report);
    if (key === reportedSelection) return;
    reportedSelection = key;
    call('canvas.selectionReport', report).catch(() => {});
  }, 250);
}

function onInput(event) {
  if (event.target !== canvas) return;
  commitSpot();
  const node = currentBlock();
  if (!node || islandNode(node)) return;
  // Typing in one block is one step until a pause (history.mjs).
  const deleting = event.inputType?.startsWith('delete');
  intend({ group: (deleting ? 'deleting:' : 'typing:') + node.dataset.blockId, label: deleting ? 'delete' : 'typing' });
  changeBlock(node, readRuns(node));
  // A continuous typing burst can outlast the autosave delay. Follow its caret
  // as soon as the edited column overflows, using the pending local document.
  const column = node.closest('.column');
  if (!event.isComposing && column && column.scrollHeight > column.clientHeight + 2 && !pageFrame) {
    pageFrame = requestAnimationFrame(() => { pageFrame = null; if (editing && currentBlock()) repaginate(); });
  }
}

const KINDS = [['Text', 'paragraph'], ['Title', 'heading1'], ['Heading', 'heading2'], ['List', 'listItem'], ['Code', 'code']];
const ALIGNS = [['Left', 'left'], ['Center', 'center'], ['Right', 'right']];
const MARKS = [['Bold', 'bold'], ['Italic', 'italic'], ['Underline', 'underline']];
function setKind(nodes, kind) {
  for (const node of nodes) {
    if (islandNode(node)) continue;
    node.dataset.kind = kind;
    changeBlock(node, readRuns(node), { kind });
  }
}
function setAlign(nodes, align) {
  for (const node of nodes) { node.dataset.align = align; changeBlock(node, readRuns(node), { align }); }
}
// Marks go through the browser's own editing command, which needs an editable host for a moment.
function markSelection(command) {
  const nodes = selectedBlocks();
  if (!nodes.length) return;
  if (!editing) canvas.contentEditable = 'true';
  document.execCommand(command, false);
  for (const node of nodes) changeBlock(node, readRuns(node));
  if (!editing) canvas.contentEditable = 'false';
}
// Text colour is applied to the model's runs (document.mjs colourRuns), block by block over the
// selection, and the selection is put back over the same text.
const colourable = node => !islandNode(node) && node.dataset.kind !== 'code';
function selectedRanges() {
  const ends = selectionEnds();
  if (!ends) return [];
  return selectedBlocks().filter(colourable).map(node => {
    const runs = readRuns(node);
    return { node, runs, from: node === ends.start ? ends.startOffset : 0, to: node === ends.end ? ends.endOffset : length(runs) };
  });
}
function colourSelection(color) {
  const ends = selectionEnds();
  const ranges = selectedRanges();
  if (!ends || !ranges.length) return;
  for (const { node, runs, from, to } of ranges) {
    const next = colourRuns(runs, from, to, color);
    writeRuns(node, next);
    changeBlock(node, next);
  }
  if (ends.start.isConnected && ends.end.isConnected) selectAcross(ends.start, ends.startOffset, ends.end, ends.endOffset);
}
// The swatches of the page menu: Default, then the palette; the selection's colour is checked,
// none when it is mixed.
function colourRow() {
  const ranges = selectedRanges().filter(({ from, to }) => from < to);
  if (!ranges.length) return [];
  const found = new Set(ranges.map(({ runs, from, to }) => colourOf(runs, from, to)));
  const current = found.size === 1 ? [...found][0] : null;
  const name = color => color ? color[0].toUpperCase() + color.slice(1) : 'Default';
  return [{ label: 'Text colour', swatches: ['', ...textColours()].map(color => ({ label: name(color), color, current: current === color, run: () => colourSelection(color) })) }];
}
function editLink() {
  const node = currentBlock();
  const initial = node && selectionFor(node);
  if (!initial || initial[0] === initial[1]) { notice('Select text within one paragraph to add a link'); return; }
  const present = readRuns(node).find(run => run.link)?.link ?? '';
  form('Edit link', [{ key: 'url', label: 'Address', required: false, value: present }], ({ url }) => {
    if (!node.isConnected) throw Error('The selected block moved. Select the text again.');
    const href = url.trim() ? linkUrl(url.trim()) : '';
    if (url.trim() && !href) throw Error('Use an HTTP, HTTPS, or mailto address');
    const source = readRuns(node);
    const [before, suffix] = splitRuns(source, initial[0]);
    const [selected, after] = splitRuns(suffix, initial[1] - initial[0]);
    for (const run of selected) appendRun(before, { ...run, link: href || undefined });
    for (const run of after) appendRun(before, run);
    writeRuns(node, before);
    changeBlock(node, before);
  }, setModal, 'Apply');
}

// ---------- reading and editing ----------
// The page is read-only until the user asks to edit: a right click opens the page menu, a double
// click (or Enter) goes straight to the text. Esc or a click outside the page ends it. The text
// tools (style, alignment, marks, link) are in the page menu, on the text they apply to.
function offsetAtPoint(node, point) {
  const position = document.caretPositionFromPoint?.(point.x, point.y);
  const range = position ? null : document.caretRangeFromPoint?.(point.x, point.y);
  const container = position?.offsetNode ?? range?.startContainer;
  if (!container || !node.contains(container)) return node.textContent.length;
  return cursorOffset(container, position?.offset ?? range.startOffset, node);
}
function startEditing(node, point) {
  closeMenu();
  if (!writable()) return;
  if (!editing) {
    editing = true;
    canvas.contentEditable = 'true';
    canvas.dataset.editing = 'true';
    canvas.removeAttribute('tabindex');
    render(null);
  }
  const target = node?.isConnected ? node : [...canvas.querySelectorAll('.block:not([data-kind="image"], [data-kind="math"], [data-kind="table"])')].at(-1);
  if (!target) return;
  if (islandNode(target)) return;
  placeCursor(target, point ? offsetAtPoint(target, point) : target.textContent.length);
  lastEdit = target.dataset.blockId;
}
function stopEditing() {
  pendingSpot = null;
  if (!editing) return;
  editing = false;
  canvas.contentEditable = 'false';
  canvas.dataset.editing = 'false';
  canvas.tabIndex = 0;
  getSelection()?.removeAllRanges();
  if (document.activeElement === canvas) canvas.blur();
  render(null);
}

// Formulas are edited as TeX in a small form: a displayed one is its block, an inline one a run.
function editFormula(node, atom) {
  const display = node.dataset.kind === 'math';
  const current = display ? plainText(findBlock(model, node.dataset.blockId).block ?? { runs: [] }) : atom.dataset.tex;
  // Which run the clicked formula is: the one that starts where the atom starts.
  const before = display ? 0 : cursorOffset(atom.parentNode, [...atom.parentNode.childNodes].indexOf(atom), node);
  form('Formula', [{ key: 'tex', label: 'TeX', multiline: true, value: current }], ({ tex }) => {
    if (!node.isConnected) throw Error('The block moved. Open the formula again.');
    const source = tex.trim();
    if (!source) throw Error('Enter the formula in TeX, for example e^{i\\pi} + 1 = 0');
    if (display) { changeBlock(node, [], { tex: source }); render(); return; }
    const runs = readRuns(node);
    let at = 0;
    const target = runs.find(run => { const here = at === before && run.marks?.includes('math'); at += run.text.length; return here; });
    if (!target) throw Error('The formula changed. Open it again.');
    target.text = source;
    writeRuns(node, runs);
    changeBlock(node, runs);
  }, setModal, 'Apply');
}
// A new formula: displayed on its own line below the block, or inline at the caret.
function insertFormula(node, inline) {
  // The caret is read now: the form takes the focus and the selection with it.
  const selection = getSelection();
  const at = inline && selection?.rangeCount && node.contains(selection.anchorNode)
    ? cursorOffset(selection.getRangeAt(0).startContainer, selection.getRangeAt(0).startOffset, node) : length(readRuns(node));
  form(inline ? 'Inline formula' : 'Formula', [{ key: 'tex', label: 'TeX', multiline: true }], ({ tex }) => {
    const source = tex.trim();
    if (!source) throw Error('Enter the formula in TeX, for example \\frac{a}{b}');
    if (inline) {
      if (!node.isConnected) throw Error('The block moved. Try again.');
      const [head, tail] = splitRuns(readRuns(node), at);
      const runs = [...head, { text: source, marks: ['math'] }, ...tail];
      writeRuns(node, runs);
      changeBlock(node, runs);
      return;
    }
    const target = findBlock(model, node.dataset.blockId);
    if (!target.block) throw Error('The block moved. Try again.');
    const anchor = target.block.id;
    const next = { ...newBlock(), kind: 'math', align: 'center', runs: [{ text: source, marks: [] }] };
    queueOperation(state => {
      const old = findBlock(state, anchor);
      if (!old.block) return false;
      old.page.blocks.splice(old.index + 1, 0, structuredClone(next));
      return true;
    }, true);
  }, setModal, 'Insert');
}

function insertBelow(node, given) {
  const target = findBlock(model, node.dataset.blockId);
  if (!target.block) return;
  const previous = structuredClone(target.block);
  const next = given ?? { ...newBlock(), kind: previous.kind === 'listItem' ? 'listItem' : 'paragraph', align: previous.align, ...(previous.kind === 'listItem' && previous.level ? { level: previous.level } : {}) };
  const done = queueOperation(state => {
    const old = findBlock(state, previous.id);
    if (!old.block) return false;
    old.page.blocks.splice(old.index + 1, 0, structuredClone(next));
    return true;
  }, true);
  if (done && !given) startEditing(blocks.get(next.id));
}
function removeBlock(node) {
  const target = findBlock(model, node.dataset.blockId);
  if (!target.block) return;
  const previous = structuredClone(target.block);
  const filler = newBlock();
  queueOperation(state => {
    const old = findBlock(state, previous.id);
    if (!equal(old.block, previous)) return false;
    old.page.blocks.splice(old.index, 1);
    if (!old.page.blocks.length) old.page.blocks.push(structuredClone(filler));
    return true;
  }, true);
}
// Go to the end of the page's writing: its last block if that is empty, otherwise a new one.
function writeAtEnd() {
  const page = activePage();
  const last = page.blocks.at(-1);
  if (last && isBlank(last)) { startEditing(blocks.get(last.id)); return; }
  const next = newBlock();
  const pageId = page.id;
  const done = queueOperation(state => {
    const target = state.pages.find(item => item.id === pageId);
    if (!target) return false;
    target.blocks.push(structuredClone(next));
    return true;
  }, true);
  if (done) startEditing(blocks.get(next.id));
}

// ---------- the page menu ----------
// Sections of entries: { label, run, hint } for a row of its own, { row: [{ label, run, current }] }
// for a strip of small choices, { title } for a caption, { note } for a quiet line of text (mono for
// a path). An entry may also carry key (data-entry, so a module finds its row: naming in place,
// dragging), menu(event) for its own right-click menu, and stay: its run gets the entry's button
// and the menu stays open (naming in place).
// A submenu is open while its parent row says so (data-open, aria-expanded on the row's button).
const isOpen = item => item.dataset.open === 'true';
function openSubmenu(item, open) {
  item.dataset.open = String(open);
  item.querySelector(':scope > button')?.setAttribute('aria-expanded', String(open));
}
// Keys in a menu: Up and Down move through the entries of the menu that has focus (wrapping),
// Home and End go to its ends, Right (or Enter) on a parent row opens its submenu and enters it,
// Left or Escape in a submenu closes it and returns to its row, Escape at the top closes the menu.
// Enter and Space on an entry press it, as on any button.
function menuKeys(event) {
  const menu = get('context');
  if (menu.hidden) return false;
  // Opened by the pointer, the menu leaves focus (and the text selection) where they were; the
  // first arrow key moves into it.
  if (!menu.contains(document.activeElement)) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return false;
    const all = [...menu.querySelectorAll(':scope > li > button')].filter(node => !node.disabled);
    event.preventDefault();
    (event.key === 'ArrowDown' ? all[0] : all[all.length - 1])?.focus({ preventScroll: true });
    return true;
  }
  const current = document.activeElement;
  const level = current.closest('menu');
  const entries = [...level.querySelectorAll(':scope > li > button, :scope > li > .menu-row > button, :scope > .menu-row > button')]
    .filter(node => !node.disabled && node.offsetParent !== null);
  const at = entries.indexOf(current);
  const parentRow = level.classList.contains('submenu') ? level.closest('.menu-parent') : null;
  const go = node => { if (node) { event.preventDefault(); node.focus({ preventScroll: true }); } return true; };
  switch (event.key) {
    case 'ArrowDown': return go(entries[(at + 1) % entries.length]);
    case 'ArrowUp': return go(entries[(at - 1 + entries.length) % entries.length]);
    case 'Home': return go(entries[0]);
    case 'End': return go(entries[entries.length - 1]);
    case 'ArrowRight': {
      const row = current.closest('.menu-parent');
      if (!row || row.querySelector(':scope > .submenu')?.contains(current)) return false;
      openSubmenu(row, true);
      return go(row.querySelector(':scope > .submenu button'));
    }
    case 'ArrowLeft':
    case 'Escape':
      if (!parentRow) { if (event.key === 'Escape') { event.preventDefault(); closeMenu(); return true; } return false; }
      openSubmenu(parentRow, false);
      return go(parentRow.querySelector(':scope > button'));
    default: return false;
  }
}
function closeMenu() {
  const menu = get('context');
  if (menu.hidden) return;
  menu.hidden = true;
  menu.replaceChildren();
  if (menuOpen) { menuOpen = false; setModal(modal); }
}
function showMenu(x, y, sections) {
  const menu = get('context');
  delete menu.dataset.anchor;
  const act = run => async () => {
    closeMenu();
    try { await run(); } catch (err) { notice(err); }
  };
  const control = (entry, item = true) => {
    const node = button(entry.label, entry.stay ? () => entry.run(node) : act(entry.run), item ? 'h-menu-item' : '');
    node.setAttribute('role', 'menuitem');
    if (entry.key) node.dataset.entry = entry.key;
    if (entry.tip) node.title = entry.tip;
    if (entry.menu) node.oncontextmenu = event => { event.preventDefault(); event.stopPropagation(); entry.menu(event, node); };
    // Keep the text selection while the menu is used.
    node.onmousedown = event => event.preventDefault();
    if (entry.current) node.setAttribute('aria-current', 'true');
    if (entry.disabled) node.disabled = true;
    if (entry.color !== undefined) {
      // A swatch: a dot of the colour, named for assistive technology, checked when current.
      node.textContent = '';
      node.className = 'swatch';
      node.setAttribute('role', 'menuitemradio');
      node.setAttribute('aria-checked', String(Boolean(entry.current)));
      node.removeAttribute('aria-current');
      node.setAttribute('aria-label', entry.label);
      node.title = entry.label;
      if (entry.color) { node.dataset.color = entry.color; node.style.setProperty('--swatch', `var(--hue-${entry.color})`); }
    }
    if (entry.hint) node.append(element('kbd', 'quiet', entry.hint));
    return node;
  };
  // { label, submenu: [entries] }: a nested menu that opens beside its entry.
  const parent = entry => {
    const item = element('li', 'menu-parent');
    const opener = button(entry.label, () => openSubmenu(item, !isOpen(item)), 'h-menu-item h-menu-item-submenu');
    opener.setAttribute('role', 'menuitem');
    opener.setAttribute('aria-haspopup', 'menu');
    opener.setAttribute('aria-expanded', 'false');
    opener.onmousedown = event => event.preventDefault();
    // Hovering opens it too; the parent row stays highlighted (aria-expanded) while it is open.
    item.onmouseenter = () => openSubmenu(item, true);
    item.onmouseleave = () => openSubmenu(item, false);
    const nested = element('menu', 'menu submenu h-menu h-submenu');
    nested.setAttribute('role', 'menu');
    nested.setAttribute('aria-label', entry.label);
    for (const child of entry.submenu) {
      const node = control(child);
      node.setAttribute('role', 'menuitemradio');
      node.setAttribute('aria-checked', String(Boolean(child.current)));
      nested.append(listItem(node));
    }
    item.append(opener, nested);
    return item;
  };
  menu.replaceChildren();
  for (const section of sections.filter(list => list?.length)) {
    if (menu.childElementCount) { const sep = element('li', 'menu-sep h-menu-separator'); sep.setAttribute('role', 'separator'); menu.append(sep); }
    for (const entry of section) {
      if (entry.title) menu.append(element('li', 'menu-title', entry.title));
      else if (entry.note !== undefined) {
        const note = element('li', 'menu-note h-small h-faint' + (entry.mono ? ' h-mono h-truncate' : ''), entry.note);
        if (entry.tip) note.title = entry.tip;
        menu.append(note);
      }
      else if (entry.submenu) menu.append(parent(entry));
      else if (entry.row || entry.swatches) {
        // { label, swatches: [{ label, color, current, run }] }: a labelled group of colour choices.
        const row = element('li', entry.swatches ? 'menu-row swatches' : 'menu-row');
        if (entry.swatches) { row.setAttribute('role', 'group'); row.setAttribute('aria-label', entry.label); }
        row.append(...(entry.row ?? entry.swatches).map(choice => control(choice, false)));
        menu.append(row);
      } else menu.append(listItem(control(entry)));
    }
  }
  menu.hidden = false;
  const box = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(x + 6, window.innerWidth - box.width - 8));
  const top = Math.max(8, Math.min(y + 10, window.innerHeight - box.height - 8));
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  // A submenu opens to the right unless that would leave the window.
  menu.dataset.side = left + box.width + 190 > window.innerWidth ? 'left' : 'right';
  // Browser panels are native views drawn above the page; hide them only if the menu lands on one.
  const covered = [...mounted.values()].some(mount => {
    if (mount.kind !== 'browser' || !mount.node.isConnected) return false;
    const r = mount.node.getBoundingClientRect();
    return r.left < left + box.width && r.right > left && r.top < top + box.height && r.bottom > top;
  });
  if (covered !== menuOpen) { menuOpen = covered; setModal(modal); }
}

// Where something added from the menu should land: the column under the pointer, below the
// clicked block or at the pointer's height.
function placeAt(event, node) {
  const column = columnAt(event, node);
  if (!column) return undefined;
  const rect = column.getBoundingClientRect();
  const y = (node ? node.getBoundingClientRect().bottom : event.clientY) - rect.top + column.scrollTop;
  const top = Math.max(0, Math.min(.95, y / (metrics?.capacity ?? rect.height)));
  return { column: Number(column.dataset.column) || 1, top: Math.round(top * 1000) / 1000 };
}

// The voice card's own menu: its actions (start, mute, end, sign in) and how much of its
// activity log to show, which is kept with the card.
async function openVoiceMenu(event) {
  const current = panelById(voiceId)?.config?.show ?? 'essential';
  const actions = mounted.get(voiceId)?.view.actions?.() ?? [];
  const panel = panelById(voiceId);
  const expanded = panel?.config?.logExpanded === true;
  const moved = Number.isFinite(panel?.placement?.x);
  const setConfig = patch => changePanel(voiceId, item => ({ ...item, config: { ...item.config, ...patch } }), { show: false });
  const layout = [
    { label: expanded ? 'Collapse log' : 'Expand log', run: () => setConfig({ logExpanded: !expanded }) },
    ...(moved ? [{ label: 'Move back to the centre', run: () => changePanel(voiceId, item => { const { x, y, ...placement } = item.placement; return { ...item, placement }; }, { show: false }) }] : []),
  ];
  const linked = await contextSection();
  showMenu(event.clientX, event.clientY, [actions, layout, [{ label: 'Show', submenu: SHOW_LEVELS.map(([id, label]) => ({
    label, current: id === current,
    run: () => changePanel(voiceId, item => ({ ...item, config: { ...item.config, show: id } }), { show: false }),
  })) }], [...linked, addToContext()]]);
}

// The spell checker's suggestions for the word under a right-click, while writing: choosing one
// replaces the word (one undo step, like typing it). Shown only for a word it marks as wrong.
function spellingEntries(node, point) {
  if (!editing || config.spellcheck === false || !window.spelling) return [];
  const at = document.caretPositionFromPoint?.(point.x, point.y);
  // The word is read in the run of text under the pointer; its place in the block is counted the
  // way the document counts (a formula is one position, whatever it shows).
  const leaf = at?.offsetNode;
  if (leaf?.nodeType !== Node.TEXT_NODE || !node.contains(leaf) || leaf.parentElement.closest('.math')) return [];
  const local = wordAt(leaf.data, at.offset);
  if (!local) return [];
  const found = { word: local.word, start: cursorOffset(leaf, local.start, node), end: cursorOffset(leaf, local.end, node) };
  const { misspelled, suggestions } = window.spelling.check(found.word);
  if (!misspelled) return [];
  const replace = text => {
    history.seal();
    intend({ label: 'spelling' });
    placeCursor(node, found.start, found.end);
    document.execCommand('insertText', false, text);
  };
  return [
    { title: 'Spelling' },
    ...(suggestions.length ? suggestions.map(text => ({ label: text, run: () => replace(text) })) : [{ label: 'No suggestions', disabled: true }]),
    { label: 'Add “' + found.word + '” to the dictionary', run: () => window.spelling.learn(found.word).then(() => {
      // The mark goes when the checker looks at the page again.
      canvas.spellcheck = false;
      requestAnimationFrame(() => { canvas.spellcheck = config.spellcheck !== false; });
    }).catch(notice) },
  ];
}

function spanEntry(node) {
  if (!node || columnCount() < 2) return [];
  const block = findBlock(model,node.dataset.blockId).block;
  if (!block) return [];
  const root = block.logicalId ?? block.id;
  const wide = block.span === 2;
  return [{ label: wide ? 'Use one column' : 'Span two columns', run: () => queueOperation(state => {
    let found = false;
    for (const page of state.pages) for (const part of page.blocks) {
      if ((part.logicalId ?? part.id) !== root) continue;
      if (wide) delete part.span;
      else part.span = 2;
      found = true;
    }
    return found;
  },true) }];
}

function openPageMenu(event, node) {
  const place = placeAt(event, node);
  const s = getSelection();
  const chosen = s && !s.isCollapsed ? selectedBlocks() : [];
  const link = event.target.closest?.('.block a')?.href;
  const formula = node && node.dataset.kind !== 'math' ? event.target.closest?.('.math') : null;
  const adding = [
    { label: 'Terminal', run: () => openTerminal(place) },
    { label: 'Browser…', run: () => openBrowser(place) },
    { label: 'Record a workflow…', run: recordWorkflow },
  ];
  const sections = [];
  if (chosen.length) {
    sections.push([
      { row: MARKS.map(([label, command]) => ({ label, run: () => markSelection(command), current: document.queryCommandState(command) })) },
      ...colourRow(),
      ...(chosen.length === 1 ? [{ label: 'Link…', run: editLink }] : []),
      { label: 'Copy', run: copySelection },
    ]);
    sections.push([
      { row: KINDS.map(([label, kind]) => ({ label, run: () => setKind(chosen, kind), current: chosen.every(item => item.dataset.kind === kind) })) },
      { row: ALIGNS.map(([label, align]) => ({ label, run: () => setAlign(chosen, align), current: chosen.every(item => item.dataset.align === align) })) },
    ]);
    if (editing) sections.push([{ label: 'Done editing', run: stopEditing, hint: 'Esc' }]);
  } else if (islandNode(node)) {
    sections.push([
      ...(node.dataset.kind === 'math' ? [{ label: 'Edit formula…', run: () => editFormula(node) }, { label: 'Copy TeX', run: () => copyText(node.dataset.tex ?? '') }] : []),
      ...(node.dataset.kind === 'table' ? tableEntries(node, event.target, { model: () => model, findBlock, queueOperation }) : []),
      { label: 'Insert below', run: () => insertBelow(node) },
      ...spanEntry(node),
      { row: ALIGNS.map(([label, align]) => ({ label, run: () => setAlign([node], align), current: node.dataset.align === align })) },
      { label: 'Delete', run: () => removeBlock(node) },
    ]);
    sections.push([{ title: 'Add here' }, { row: adding }]);
  } else if (node) {
    const point = { x: event.clientX, y: event.clientY };
    sections.push([
      editing ? { label: 'Done editing', run: stopEditing, hint: 'Esc' } : { label: 'Edit', run: () => startEditing(node, point), hint: 'double-click' },
      { label: 'Insert below', run: () => insertBelow(node) },
      ...spanEntry(node),
      ...(formula ? [{ label: 'Edit formula…', run: () => editFormula(node, formula) }] : []),
      { label: editing && currentBlock() === node ? 'Insert formula here…' : 'Insert formula below…', run: () => insertFormula(node, editing && currentBlock() === node) },
      { label: 'Insert table below', run: () => insertBelow(node, newTable()) },
      ...(link ? [{ label: 'Open link', run: () => addPanel('browser', { url: link }, undefined, place) }] : []),
    ]);
    const spelling = spellingEntries(node, point);
    if (spelling.length) sections.push(spelling);
    sections.push([
      // At a caret the marks apply to what is typed next.
      ...(editing && currentBlock() === node ? [{ row: MARKS.map(([label, command]) => ({ label, run: () => document.execCommand(command, false), current: document.queryCommandState(command) })) }] : []),
      { row: KINDS.map(([label, kind]) => ({ label, run: () => setKind([node], kind), current: node.dataset.kind === kind })) },
      { row: ALIGNS.map(([label, align]) => ({ label, run: () => setAlign([node], align), current: node.dataset.align === align })) },
    ]);
    sections.push([
      { label: 'Copy text', run: () => copyText(node.textContent) },
      { label: 'Delete', run: () => removeBlock(node) },
      { label: 'Export…', run: () => exportDocument({ what: 'page', pageId: renderedPage(), setModal }) },
      { label: 'Import from another book…', run: () => importFromBook({ setModal }).catch(notice) },
    ]);
    sections.push([{ title: 'Add here' }, { row: adding }]);
  } else {
    sections.push([
      editing ? { label: 'Done editing', run: stopEditing, hint: 'Esc' } : { label: 'Write', run: writeAtEnd, hint: 'Enter' },
      { label: 'New page', run: () => { lastEdit = null; newPage({ focus: false }); writeAtEnd(); } },
      { label: 'Export…', run: () => exportDocument({ what: 'page', pageId: renderedPage(), setModal }) },
      { label: 'Import from another book…', run: () => importFromBook({ setModal }).catch(notice) },
    ]);
    sections.push([{ title: 'Add here' }, ...adding, { label: 'Processes', run: () => openProcesses(place), hint: hint('processes') }]);
    sections.push([
      { title: 'Work' },
      { label: 'Dispatch work…', run: () => dispatchWork(place) },
      addToContext(),
      { label: 'Search recent changes…', run: searchChanges },
    ]);
    if (clipboardBlock) sections.push([{ label: 'Copy local conflict', run: () => copyText(clipboardBlock) }]);
  }
  sections.push(undoEntries());
  showMenu(event.clientX, event.clientY, sections);
}

function rememberSelection() {
  const target = currentBlock();
  const offsets = target && selectionFor(target);
  return offsets ? { id: target.dataset.blockId, offsets } : null;
}

function restoreSelection(bookmark) {
  const node = blocks.get(bookmark?.id);
  if (node?.isConnected && (editing || bookmark.offsets[0] !== bookmark.offsets[1])) placeCursor(node, ...bookmark.offsets);
}

function findRun(id) {
  return sourceRows.find(run => run.id === id || run.runId === id);
}
function running(run) {
  return ['queued', 'running', 'starting', 'cancelling'].includes(run?.runState ?? run?.state ?? run?.status);
}

// A deliberately opened blank writing surface has an authored anchor.
function newPage({ focus = true } = {}) {
  const prior = activePage().id;
  const page = { id: key(), blocks: [newBlock()] };
  if (!queueOperation(state => {
    const index = state.pages.findIndex(p => p.id === prior);
    if (index < 0) return false;
    state.pages.splice(index + 1, 0, structuredClone(page));
    state.pageId = page.id;
    for (const panel of state.panels) {
      if (panel.placement.pageId === prior && !panel.leaveBehind && panel.config?.runId && running(findRun(panel.config.runId)))
        panel.placement.pageId = page.id;
    }
    return true;
  })) return;
  viewPageId = null;
  render();
  if (focus) restoreSelection({ id: page.blocks[0].id, offsets: [0,0] });
}

// Show a page. The page the window shows is the document's current page: it is saved as such, so
// the host, and every assistant asking where the user is, has the page the user is looking at.
// brought: the window was taken there (an agent pointed at something on it, an undo showed where
// its change was), not turned there by the user: the page is current all the same, but it is not
// a step of the user's to undo.
function jump(pageId, bookmark = null, brought = false) {
  const priorView = renderedPage();
  viewPageId = null;
  if (model.pageId === pageId) {
    if (priorView !== pageId) render(bookmark);
    return;
  }
  const previous = model.pageId;
  const turned = queueOperation(state => {
    if (state.pageId !== previous || !state.pages.some(page => page.id === pageId)) return false;
    state.pageId = pageId;
    return true;
  }, false, !brought);
  // A book that cannot be written to (locked): the page is shown in this window only.
  if (!turned && pageById(pageId)) viewPageId = pageId;
  render(bookmark);
}

// What the footer controls (chapters.mjs) need of this window.
const footer = {
  showMenu: (...args) => showMenu(...args), closeMenu: () => closeMenu(), setModal: shown => setModal(shown),
  model: () => model, pageId: () => renderedPage(),
  // The revision the view was read at, when nothing here is waiting to be saved.
  revision: () => queue.length || saving ? undefined : revision,
  panelsIn: chapterId => chapterId === model.chapterId ? model.panels.filter(panel => panel.placement.kind === 'page' && model.pages.some(page => page.id === panel.placement.pageId)).length : undefined,
};

function renderPages() {
  const pages = get('pages').querySelector('ol');
  pages.replaceChildren();
  renderFooter(model, footer);
  if (model.locked) { get('page-boundary')?.remove(); return; }
  const pageForRun = new Map();
  for (const panel of model.panels) {
    const id = panel.config?.runId;
    const pageId = panel.placement.pageId ?? panel.placement.originPageId;
    if (id && pageId) pageForRun.set(id, pageId);
  }
  for (const [index, page] of model.pages.entries()) {
    const nav = button(String(index + 1), () => {
      if (page.id !== renderedPage()) stopEditing();
      jump(page.id);
    });
    nav.setAttribute('aria-label', 'Page ' + (index + 1));
    nav.dataset.pageId = page.id;
    if (page.id === renderedPage()) { nav.setAttribute('aria-current', 'page'); arrivedPages.delete(page.id); }
    // Something was put on this page while another was showing.
    else if (arrivedPages.has(page.id)) { nav.dataset.arrived = 'true'; nav.title = 'New on this page'; }
    const runs = [...pageForRun].filter(([, pageId]) => pageId === page.id).map(([id]) => id);
    if (runs.length) {
      nav.dataset.active = String(runs.some(id => running(findRun(id))));
      nav.dataset.finished = String(runs.some(id => findRun(id) && !running(findRun(id))));
    }
    pages.append(listItem(nav));
  }
  let marker = get('page-boundary');
  if (!marker) {
    marker = element('span');
    marker.id = 'page-boundary';
    get('strip').append(marker);
  }
  marker.textContent = String(model.pages.findIndex(p => p.id === renderedPage()) + 1);
  marker.setAttribute('aria-label', 'End of page ' + marker.textContent);
  const end = [...canvas.querySelectorAll(':scope > .column')].at(-1)?.getBoundingClientRect().right;
  if (end) marker.style.right = Math.max(0, window.innerWidth - end) + 'px';
  const more = button('+', () => { lastEdit = null; newPage({ focus: false }); writeAtEnd(); });
  more.setAttribute('aria-label', 'New page');
  pages.append(listItem(more));
}

async function savePanel(previous, next, { redraw = true, show = true, record = true } = {}) {
  if (next) anchorPlacement(model.pages, next.placement, previous?.placement, measuredPage);
  const selectPage = show && next?.placement.kind === 'page' && !viewPageId;
  return queueOperation(state => {
    const index = state.panels.findIndex(panel => panel.id === (previous?.id || next?.id));
    if (!previous && index !== -1) return false;
    if (previous && !equal(state.panels[index], previous)) return false;
    if (previous && !next) state.panels.splice(index, 1);
    else if (index === -1) state.panels.push(structuredClone(next));
    else state.panels[index] = structuredClone(next);
    if (selectPage) state.pageId = next.placement.pageId;
    return true;
  }, redraw, record);
}

function changePanel(id, update, options) {
  const previous = panelById(id);
  if (!previous) return;
  return savePanel(structuredClone(previous), update(structuredClone(previous)), options);
}

function columnWidth() {
  const style = getComputedStyle(canvas);
  const gutter = Number.parseFloat(style.columnGap) || 20;
  const columns = columnCount();
  return Math.max(120, (canvas.clientWidth - Number.parseFloat(style.paddingLeft) * 2 - gutter * (columns - 1)) / columns);
}

function sizePanel(node, panel, definition) {
  const minimum = definition.size.minimum;
  const span = spanOf(panel.placement, columnCount());
  const usableWidth = Math.max(minimum.width, columnWidth() * span + (Number.parseFloat(getComputedStyle(canvas).columnGap) || 20) * (span - 1));
  paintPanelSize(node, panel.placement, minimum.height);
  node.style.setProperty('--panel-height', Math.max(minimum.height,
    Math.min(370, Math.floor(usableWidth / definition.size.widthToHeight))) + 'px');
}

let reflowTimer;
function reflowSoon() {
  clearTimeout(reflowTimer);
  reflowTimer = setTimeout(() => { if (model && !document.body.classList.contains('dragging')) render(); }, 90);
}

function estimatedPanelHeight(panel, node) {
  if (heights.has(panel.id)) return heights.get(panel.id);
  const declared = Number.parseFloat(node.style.getPropertyValue('--panel-height'));
  const guess = panel.guess ?? (panel.kind === 'voice' ? 230 : (Number.isFinite(declared) ? declared : 120) + 48);
  estimates.set(panel.id, guess);
  return guess;
}

function dropPanel(panel, { column, top }) {
  const col = Number(column.dataset.column) || 1;
  const rounded = Math.round(top * 1000) / 1000;
  changePanel(panel.id, item => ({
    ...item,
    placement: item.placement.kind === 'workspace'
      ? { ...item.placement, column: col, top: rounded }
      : { ...item.placement, pageId: renderedPage(), column: col, top: rounded },
  }));
}

function panelHooks(panel) {
  return {
    activate: async (operationId, args) => {
      if (operationId === 'openRun') {
        const run = findRun(args.runId);
        // A background command's own widget, with its output so far.
        if (String(args.runId).startsWith('shell.')) return call('shell.show', { processId: args.runId });
        if (run?.kind === 'process') {
          await call('terminal.read', { sessionId: args.runId, after: 0 });
          return addPanel('terminal',
            { sessionId: args.runId, interactive: true, title: run.label }, 'panel.terminal.' + args.runId, 2);
        }
        return showRun(args.runId);
      }
      const result = operationId === 'content.read'
        ? await call('content.read', args) : await call('sources.action', { operationId, args });
      if (typeof result === 'string' || result?.text) openOutput('Result', result.text ?? result);
      return result;
    },
    browserSession: info => changePanel(panel.id, item => ({ ...item, config: { ...item.config, ...info } }),
      { redraw: false, show: false, record: false }),
    ask: (title, fields, action, label) => form(title, fields, action, setModal, label),
    menu: (x, y) => showMenu(x, y, [mounted.get(panel.id)?.view.actions?.() ?? []]),
    respond: (action, values) => call('widget.respond', { panelId: panel.id, action, values }),
    script: (name, args) => call('widget.call', { panelId: panel.id, name, args }),
    invoke: (element, event, itemId, value) => call('widget.invoke', { panelId: panel.id, element, event, ...(itemId !== undefined ? { itemId } : {}), ...(value !== undefined ? { value } : {}) }),
    // The voice widget changes its own settings (collapsing its log) through its panel.
    configure: patch => changePanel(panel.id, item => ({ ...item, config: { ...item.config, ...patch } }), { show: false, record: false }),
  };
}

function getPanel(panel) {
  const definition = definitions[panel.kind];
  if (!definition || !definition.validate(panel.config)) return null;
  let mount = mounted.get(panel.id);
  // The voice card holds a live call, so a change to its settings is handed to it in place.
  if (mount?.kind === 'voice' && panel.kind === 'voice' && !equal(mount.config, panel.config)) {
    mount.config = structuredClone(panel.config);
    mount.view.configure?.(panel.config);
  }
  if (mount && (mount.kind !== panel.kind || (panel.kind !== 'browser' && !equal(mount.config, panel.config)))) {
    mount.view.dispose?.();
    mount.sizes?.disconnect();
    mounted.delete(panel.id);
    mount = null;
  }
  if (!mount) {
    // <aside class="panel"> <header class="panel-head"> <h2> + tools </header> <div class="panel-body"> view </div> </aside>
    const node = element('aside', 'panel h-panel');
    node.contentEditable = 'false';
    node.dataset.panelId = panel.id;
    node.dataset.kind = panel.kind;
    const view = definition.create({ ...panel.config, panelId: panel.id }, panelHooks(panel));
    let tools = null;
    if (panel.kind === 'voice') { node.classList.add('voice'); node.addEventListener('pointerdown', event => dragVoice(event, node)); }
    else {
      const head = element('header', 'panel-head h-panel-header');
      tools = element('menu', 'panel-tools');
      head.append(element('h2', 'panel-title h-label', view.title ?? ''), tools);
      node.append(head);
      attachResize(node, { canvas, onResize: ({ column, columnSpan }) =>
        changePanel(panel.id, item => ({ ...item, placement: { ...item.placement, column, columnSpan } }), { show: false }) });
      const least = definition.size.minimum.height;
      attachHeightResize(node, {
        minimum: least,
        preview: height => { const now = panelById(panel.id); if (now) paintPanelSize(node, height === null ? now.placement : { ...now.placement, height }, least); },
        onResize: ({ height }) => changePanel(panel.id, item => ({ ...item, placement: { ...item.placement, height } }), { show: false }),
        onFit: () => { if (Number.isFinite(panelById(panel.id)?.placement.height)) changePanel(panel.id, item => { const { height: _height, ...placement } = item.placement; return { ...item, placement }; }, { show: false }); },
      });
    }
    view.root.classList.add('panel-body', 'h-panel-body');
    node.append(view.root);
    // A panel's body scrolls when the panel is capped at its column's height (or sized smaller).
    if (panel.kind !== 'voice') attachScrollbar(view.root, { label: (view.title ?? panel.kind) + ' panel', onContent: () => scheduleMeasure() });
    if (view.foot?.length) {
      const foot = element('footer', 'panel-foot h-panel-footer');
      foot.append(...view.foot);
      node.append(foot);
    }
    mount = { node, tools, view, kind: panel.kind, config: structuredClone(panel.config) };
    mounted.set(panel.id, mount);
    // A panel that grows or shrinks (a widget gaining rows, a frame fitting its content) changes
    // how much text its column can hold, so the page is laid out again around its new height.
    if (panel.kind !== 'voice') {
      mount.sizes = new ResizeObserver(([entry]) => {
        const known = heights.get(panel.id);
        const now = entry.contentRect.height + (Number.parseFloat(getComputedStyle(node).marginBottom) || 0);
        if (!node.isConnected || known === undefined || Math.abs(now - known) < 6) return;
        heights.set(panel.id, now);
        reflowSoon();
      });
      mount.sizes.observe(node);
    }
  }
  sizePanel(mount.node, panel, definition);
  updatePanelTools(panel, mount, definition);
  return mount.node;
}

function updatePanelTools(panel, mount, definition) {
  const controls = mount.tools;
  if (!controls) return;
  controls.replaceChildren();
  // Dragged through the one drag mechanism (moves.mjs), as is the header with Ctrl held.
  const pinned = panel.placement.kind === 'workspace';
  controls.append(button(pinned ? 'Unpin' : 'Pin', () => changePanel(panel.id, item => ({
    ...item, placement: { ...item.placement, kind: pinned ? 'page' : 'workspace',
      pageId: pinned ? renderedPage() : undefined,
      originPageId: pinned ? undefined : item.placement.pageId },
  }))));
  if (panel.config?.runId && !pinned) controls.append(button(panel.leaveBehind ? 'Carry' : 'Leave', () =>
    changePanel(panel.id, item => ({ ...item, leaveBehind: !item.leaveBehind }))));
  const close = button('×', () => savePanel(structuredClone(panelById(panel.id)), null));
  close.setAttribute('aria-label', 'Close panel');
  controls.append(close);
  for (const node of controls.querySelectorAll('button')) buttonRole(node, 'panel-tools');
  controls.replaceChildren(...[...controls.children].map(node => listItem(node)));
}

function blockSpan(block, width, gutter, columns) {
  if (block.span) return Math.min(columns, block.span);
  return isTable(block) ? spanFor(tableWidths.get(block.id) ?? estimateTableWidth(block, config.fontSize), width, gutter, columns) : 1;
}

function estimatedHeight(block, width) {
  if (heights.has(block.id)) return heights.get(block.id);
  if (isImage(block)) { estimates.set(block.id, width * .6); return width * .6; }
  if (isFormula(block)) { estimates.set(block.id, 72); return 72; }
  if (isTable(block)) { const guess = estimateTableHeight(block, width, config.fontSize, config.lineHeight); estimates.set(block.id, guess); return guess; }
  const letters = Math.max(12, Math.floor(width / (config.fontSize * (config.font === 'mono' ? .6 : .5))));
  const wrapped = block.runs.reduce((text, run) => text + run.text, '').split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / letters)), 0);
  const guess = wrapped * config.fontSize * config.lineHeight + config.fontSize * config.paragraphSpacing;
  estimates.set(block.id, guess);
  return guess;
}

// The voice card floats at the centre of the canvas, over the middle gutter. The columns on
// either side get a float of matching height, inserted into the flow where the card begins, so
// their text wraps around the card.
function placeVoice(node, count, capacity, width, panel) {
  const style = getComputedStyle(canvas);
  const gutter = Number.parseFloat(style.getPropertyValue('--gutter')) || 20;
  const padding = Number.parseFloat(style.paddingLeft) || 0;
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  // Big enough to hold the state above the line, and no bigger; the log hangs below it.
  const size = voiceSize(window.innerWidth);
  const gap = VOICE_GAP;
  node.dataset.floating = 'true';
  const shape = voiceShape(size, { expanded: panel?.config?.logExpanded === true, show: panel?.config?.show, room: capacity - 2 * gap });
  applyVoiceShape(node, shape);
  const radius = size / 2 + gap;
  const below = radius + shape.tail; // from the centre to the foot of the log
  // What the wrap is likely to cost a column: the circle and the log as last measured (the real
  // shape is measured after layout, see wrapVoice).
  const holeHeight = size + voiceTail + 2 * gap;
  // Where the centre of the circle is. By default on a gutter at mid-height (the middle gutter,
  // or the one just left of the middle column when there is none); the user can drag it anywhere.
  const left = Math.max(0, Math.floor(count / 2) - 1);
  const span = canvas.clientWidth;
  const place = panel?.placement ?? {};
  const free = Number.isFinite(place.x) && Number.isFinite(place.y);
  const cx = free ? Math.min(span - radius, Math.max(radius, place.x * span)) : padding + (left + 1) * width + left * gutter + gutter / 2;
  const cy = Math.min(capacity - below, Math.max(radius, free ? place.y * capacity : capacity / 2));
  node.style.left = Math.round(cx) + 'px';
  node.style.top = Math.round(paddingTop + cy) + 'px';
  voiceSpot = { cx, cy, radius, below, capacity, span, paddingTop };
  const holeTop = Math.max(0, Math.round(cy - radius));
  const holes = new Map();
  if (!VOICE_WRAP) return { holes, holeTop, holeHeight };
  // Every column the circle reaches into loses a slice of it, on the side the centre is nearer,
  // so its lines follow the curve wherever the circle sits.
  for (let index = 0; index < count; index++) {
    const start = padding + index * (width + gutter);
    const end = start + width;
    if (cx + radius <= start || cx - radius >= end) continue;
    const side = cx >= (start + end) / 2 ? 'right' : 'left';
    let reach = Math.round(Math.min(width, side === 'right' ? end - (cx - radius) : cx + radius - start));
    if (reach <= 0) continue;
    // Too little left beside the widget for a line of text: the text goes under it instead.
    if (width - reach < VOICE_MIN_TEXT) reach = Math.round(width);
    holes.set(index, { loss: holeHeight * Math.min(1, reach / width) * .75 });
  }
  return { holes, holeTop, holeHeight };
}

// Drag the voice widget to wherever it is out of the way. Its place is kept with the widget, as
// fractions of the canvas, so it holds through resizes and column changes.
function dragVoice(event, node) {
  // Like every move on the page, it needs the layout key held (keys.mjs).
  if (event.button !== 0 || !layoutHeld(event) || isNarrow() || !voiceSpot || event.target.closest('.voice-log[data-expanded="true"]')) return;
  const origin = { x: event.clientX, y: event.clientY };
  const start = { ...voiceSpot };
  const pointerId = event.pointerId;
  // The card keeps the pointer for the whole drag: over a widget's frame or a browser page the
  // movement would otherwise go to that frame, and the card would stop where it met one.
  try { node.setPointerCapture(pointerId); } catch {}
  let dragging = false;
  let at = null;
  const move = ev => {
    if (ev.pointerId !== pointerId) return;
    const dx = ev.clientX - origin.x;
    const dy = ev.clientY - origin.y;
    if (!dragging) {
      if (Math.hypot(dx, dy) < 5) return;
      dragging = true;
      node.dataset.dragging = 'true';
      document.body.classList.add('dragging');
    }
    at = { cx: Math.min(start.span - start.radius, Math.max(start.radius, start.cx + dx)), cy: Math.min(start.capacity - start.below, Math.max(start.radius, start.cy + dy)) };
    node.style.left = Math.round(at.cx) + 'px';
    node.style.top = Math.round(start.paddingTop + at.cy) + 'px';
    scheduleWrap();   // the text makes way as the widget moves
  };
  function stop(ev) {
    if (ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerup', stop, true);
    document.removeEventListener('pointercancel', stop, true);
    delete node.dataset.dragging;
    document.body.classList.remove('dragging');
    if (!dragging || !at || ev.type !== 'pointerup') { if (dragging) render(); return; }
    const x = Math.round(at.cx / start.span * 1000) / 1000;
    const y = Math.round(at.cy / start.capacity * 1000) / 1000;
    changePanel(voiceId, item => ({ ...item, placement: { ...item.placement, x, y } }), { show: false });
  }
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerup', stop, true);
  document.addEventListener('pointercancel', stop, true);
}

// Shape the columns' floats to the widget as it now is on the page (voice-wrap.mjs). Run after
// every layout and whenever the widget, its log or a column moves under it.
let wrapFrame = null;
function wrapVoice() {
  wrapFrame = null;
  const voice = canvas.querySelector(':scope > .voice');
  const tail = wrapAround(voice, [...canvas.querySelectorAll(':scope > .column')], { gap: VOICE_GAP, min: VOICE_MIN_TEXT });
  // A log that grew or emptied changes what a column can hold: lay the page out again for it.
  const changed = Math.abs(tail - voiceTail) > 12;
  voiceTail = tail;
  if (changed && !queue.length && !saving) render();
}
// The page can still shift after a layout (a font arriving, a frame sizing itself, a column's
// scroll position being clamped), with nothing to announce it: the wrap is measured again a
// moment later and once more after that, which costs nothing when nothing moved.
let wrapLater = [];
const scheduleWrap = () => {
  wrapFrame ??= requestAnimationFrame(wrapVoice);
  wrapLater.forEach(clearTimeout);
  wrapLater = [250, 1000].map(ms => setTimeout(() => { wrapFrame ??= requestAnimationFrame(wrapVoice); }, ms));
};

// Make parent's children exactly `children`, in order, keeping in place whatever already is.
// prune false leaves what does not belong for a later prune(): when several parents are arranged
// together, a node must reach its new parent before its old one lets go of it.
function prune(parent, children) {
  const keep = new Set(children);
  for (const child of [...parent.children]) if (!keep.has(child)) child.remove();
}
function arrange(parent, children, { prune: pruning = true } = {}) {
  if (pruning) prune(parent, children);
  children.forEach((child, index) => {
    const at = parent.children[index] ?? null;
    if (at === child) return;
    // moveBefore relocates a connected node without resetting it; anything new is inserted.
    if (child.isConnected && parent.isConnected && typeof parent.moveBefore === 'function') {
      try { parent.moveBefore(child, at); return; } catch {}
    }
    parent.insertBefore(child, at);
  });
}

// The empty slots a wide panel keeps in the columns it covers, kept from render to render.
const spaces = new Map();
function spaceFor(panelId, index) {
  if (!spaces.has(panelId)) spaces.set(panelId, []);
  const list = spaces.get(panelId);
  if (!list[index]) {
    list[index] = element('div', 'panel-space');
    list[index].dataset.spaceFor = panelId;
    list[index].contentEditable = 'false';
  }
  return list[index];
}

// Lay each wide panel over its slots: as wide as its columns' content, at its slot's height.
function layWide(wide, columnNodes) {
  for (const { panel, node, start, span, slots } of wide) {
    const height = Math.max(0, estimatedPanelHeight(panel, node) - (Number.parseFloat(getComputedStyle(node).marginBottom) || 0));
    for (const slot of slots) slot.style.height = height + 'px';
    const first = columnNodes[start];
    const last = columnNodes[start + span - 1];
    const firstStyle = getComputedStyle(first);
    const left = first.offsetLeft + first.clientLeft + (Number.parseFloat(firstStyle.paddingLeft) || 0);
    const right = last.offsetLeft + last.clientLeft + last.clientWidth - (Number.parseFloat(getComputedStyle(last).paddingRight) || 0);
    node.style.marginTop = '';
    node.style.left = left + 'px';
    node.style.width = (right - left) + 'px';
    node.style.top = (first.offsetTop + slots[0].offsetTop - first.scrollTop) + 'px';
  }
  // A panel back in a single column is laid out by the column again.
  for (const mount of mounted.values()) {
    if (mount.node.parentElement !== canvas && mount.node.style.width) {
      mount.node.style.removeProperty('left');
      mount.node.style.removeProperty('top');
      mount.node.style.removeProperty('width');
    }
  }
}

function render(bookmark = rememberSelection()) {
  if (!model) return;
  // The undo stack is the open book's and chapter's; another one, or a lock, starts it again.
  history.scope(model.locked ? null : model.bookId + '/' + model.chapterId);
  pendingReflow = false;
  let page = activePage();
  if (pendingSpot && pendingSpot.pageId === page?.id) {
    const draft = { pages: [{ ...page, blocks: page.blocks.slice() }] };
    pendingSpot.insert(draft);
    page = draft.pages[0];
  } else pendingSpot = null;
  for (const [id, mount] of mounted) {
    if (!panelById(id)) { mount.view.dispose?.(); mount.sizes?.disconnect(); mounted.delete(id); spaces.delete(id); }
  }
  // A locked book shows no pages until it is unlocked; every book has the voice card.
  if (model.locked) { blocks.clear(); renderLocked(canvas, model, setModal); renderPages(); return; }
  if (!panelById(voiceId)) setTimeout(() => ensureVoice(true));
  const blockIds = new Set(page.blocks.map(block => block.id));
  const layoutColumns = columnCount();
  const queued = Array.from({ length: layoutColumns }, () => []);
  let voiceNode = null;
  for (const panel of model.panels) {
    const p = panel.placement;
    if (p.kind !== 'workspace' && p.pageId !== page.id) continue;
    const node = getPanel(panel);
    if (!node) continue;
    if (panel.id === voiceId && layoutColumns > 1) { voiceNode = node; continue; }
    // In a single column the voice widget is an ordinary item in the flow.
    if (panel.id === voiceId) { delete node.dataset.floating; node.style.removeProperty('left'); node.style.removeProperty('top'); voiceSpot = null; applyVoiceShape(node, voiceShape(voiceSize(window.innerWidth), { expanded: panel.config?.logExpanded === true, show: panel.config?.show })); }
    // A panel wider than one column starts far enough left to fit (see layout.mjs).
    const span = spanOf(panel.placement, layoutColumns);
    const column = layoutColumns === 1 ? 0 : startOf(panelColumn(panel), span, layoutColumns) - 1;
    placeHandle(node, column + 1, span, layoutColumns);
    queued[column].push({ panel, node, top: panelTop(panel), span });
  }
  for (const list of queued) list.sort((a, b) => a.top - b.top);
  for (const id of blocks.keys()) if (!blockIds.has(id)) blocks.delete(id);
  canvas.dataset.pageId = page.id;
  canvas.style.setProperty('--columns', String(layoutColumns));
  canvas.dataset.columns = String(layoutColumns);
  const columnNodes = [];
  // Leave a little slack for sub-pixel rounding and the first item's top margin.
  const capacity = metrics?.capacity ?? window.innerHeight - 148;
  const available = Math.max(120, capacity - 10);
  const width = columnWidth();
  // The column elements are kept from one render to the next, so what is in them can stay put.
  const standing = [...canvas.querySelectorAll(':scope > .column')];
  for (let index = 0; index < layoutColumns; index++) {
    const column = standing[index] ?? element('section', 'column');
    column.dataset.column = String(index + 1);
    column.setAttribute('aria-label', 'Column ' + (index + 1));
    delete column.dataset.drop;
    columnNodes.push(column);
  }
  const wantedNodes = columnNodes.map(() => []);
  const voice = voiceNode ? placeVoice(voiceNode, layoutColumns, capacity, width, panelById(voiceId)) : null;
  const wrapped = new Set();
  const wide = [];
  let ci = 0;
  let occupied = 0;
  const wrapVoice = wanted => {
    const hole = voice?.holes.get(ci);
    if (!hole || wrapped.has(ci) || occupied + wanted <= voice.holeTop || occupied >= voice.holeTop + voice.holeHeight) return 0;
    wrapped.add(ci);
    return hole.loss;
  };
  // Put a panel at its vertical target, leaving whatever gap the text above it did not fill.
  const settle = ({ panel, node, top, span = 1, slot, fixed }) => {
    // A panel sits at its own height in the column, but never so low that it, or the panels
    // after it, would run past the bottom when there is room above.
    const rest = queued[ci].reduce((sum, item) => sum + estimatedPanelHeight(item.panel, item.node), 0);
    const latest = Math.max(occupied, available - estimatedPanelHeight(panel, node) - rest);
    let target = fixed ?? Math.min(Math.round(top * capacity), latest);
    // A wide panel also clears the panels already placed higher in the other columns it covers.
    for (let k = 1; k < span; k++) {
      for (const item of queued[ci + k]) {
        const from = Math.round(item.top * capacity);
        if (from <= Math.max(target, occupied)) target = Math.max(target, from + estimatedPanelHeight(item.panel, item.node));
      }
    }
    // …but it is not pushed off the bottom: when there is no room, it overlaps rather than vanishes.
    if (span > 1) target = Math.min(target, latest);
    const gap = Math.max(0, target - occupied);
    // A wide panel leaves an empty slot in each column it covers, all at the height it got in
    // its first column; the panel itself is laid over them once the columns are filled.
    const placed = slot ?? (span > 1 ? spaceFor(panel.id, ci) : node);
    placed.style.marginTop = gap ? gap + 'px' : '';
    wantedNodes[ci].push(placed);
    if (span > 1) {
      const at = occupied + gap;
      const entry = { panel, node, start: ci, span, slots: [placed] };
      wide.push(entry);
      for (let k = 1; k < span; k++) {
        const later = { panel, node, top: at / capacity, slot: spaceFor(panel.id, ci + k), fixed: at };
        entry.slots.push(later.slot);
        const list = queued[ci + k];
        const index = list.findIndex(item => item.top * capacity > at);
        list.splice(index === -1 ? list.length : index, 0, later);
      }
    }
    occupied += gap + estimatedPanelHeight(panel, node);
  };
  // Panels whose target the next block would cross go in first; the block follows them.
  const settleDue = wanted => {
    const list = queued[ci];
    while (list.length && list[0].top * capacity < occupied + wanted) settle(list.shift());
  };
  const settleRest = () => { while (queued[ci].length) settle(queued[ci].shift()); };
  // Would this column still hold its remaining panels if a block of this height went in now?
  // Panels slide up to sit right under the text when their own place is taken, so what matters
  // is the total: the text so far, this block, and every panel still to come in the column.
  const fitsWithPanels = wanted => occupied + wanted +
    queued[ci].reduce((sum, item) => sum + estimatedPanelHeight(item.panel, item.node), 0) <= available;
  const place = (node, wanted, projected = false) => {
    if (projected) {
      wantedNodes[ci].push(node);
      occupied += wanted;
      return;
    }
    let extra = wrapVoice(wanted);
    settleDue(wanted + extra);
    // Text fills the room around a column's widgets and moves on when it would push them, or
    // itself, past the bottom: widgets take real space in the layout. A block is only forced
    // into a column that has nothing else in it, so one taller than a column still lands.
    if ((occupied > 0 || queued[ci].length) && !fitsWithPanels(wanted + extra) && ci < layoutColumns - 1) {
      settleRest();
      ci++;
      occupied = 0;
      extra = wrapVoice(wanted);
      settleDue(wanted + extra);
    }
    wantedNodes[ci].push(node);
    occupied += wanted + extra;
  };
  // A block that says which column it starts in (columns.mjs) ends the text before it where it
  // is: the columns up to its own are closed, with their panels, and it begins at the top of it.
  const startIn = block => {
    const wanted = Math.min(layoutColumns, block.flowColumn ?? startColumn(block)) - 1;
    for (; ci < wanted; ci++, occupied = 0) settleRest();
  };
  const blank = page.blocks.every(isBlank);
  // A blank page says how to begin; once the user is writing, the caret says where.
  const hint = !editing && blank ? 'Click to write' : '';
  // A table wider than a column spans the adjacent columns it needs: it is laid over them like
  // a wide panel (settle, layWide), at the place in the text it has reached.
  const gutterWidth = Number.parseFloat(getComputedStyle(canvas).columnGap) || 20;
  const placeWide = (node, block, wanted) => {
    node.style.removeProperty('left'); node.style.removeProperty('top'); node.style.removeProperty('width');
    const span = blockSpan(block, width, gutterWidth, layoutColumns);
    node.dataset.wants = String(span);
    node.dataset.span = '1';
    if (span < 2) { place(node, wanted); return; }
    let extra = wrapVoice(wanted);
    settleDue(wanted + extra);
    if ((occupied > 0 || queued[ci].length) && !fitsWithPanels(wanted + extra) && ci < layoutColumns - 1) {
      settleRest(); ci++; occupied = 0; extra = wrapVoice(wanted); settleDue(wanted + extra);
    }
    // In the last column there is nothing to span: the table scrolls sideways in its column.
    const room = Math.min(span, layoutColumns - ci);
    if (room < 2) { wantedNodes[ci].push(node); occupied += wanted + extra; return; }
    node.dataset.span = String(room);
    settle({ panel: { id: block.id, guess: wanted }, node, top: occupied / capacity, span: room, fixed: occupied });
  };
  const branched = branches(page.blocks.map(levelOf));
  page.blocks.forEach((block, index) => {
    const node = renderBlock(block, hint);
    paintBranches(node, branched[index]);
    startIn(block);
    const at = block.flowTop ?? (block.top ?? 0) * capacity;
    if (block.flowColumn) {
      while (queued[ci].length && queued[ci][0].top * capacity < at) settle(queued[ci].shift());
    }
    const gap = Math.max(0, at - occupied);
    node.style.marginTop = gap ? gap + 'px' : '';
    if (gap) {
      settleDue(gap);
      const remaining = Math.max(0, at - occupied);
      node.style.marginTop = remaining ? remaining + 'px' : '';
      occupied += remaining;
    }
    if (isTable(block) || block.span > 1) placeWide(node, block, estimatedHeight(block, width));
    else place(node, estimatedHeight(block, width), Boolean(block.flowColumn));
  });
  for (; ci < layoutColumns; ci++, occupied = 0) settleRest();
  // Put every node where it belongs without taking it out of the page first. A node that is
  // removed and re-inserted is reset by the browser (a widget's frame reloads and its script
  // starts over; a terminal loses its scroll), so nodes that stay are left alone and nodes
  // that change place are moved in one step.
  // In two passes over the canvas and its columns: first everything moves to where it now
  // belongs, then what is left over goes. Dropping a column before its panels have moved out
  // (fewer columns, or a panel turning wide) would take them out of the page after all.
  const top = [...columnNodes, ...wide.map(entry => entry.node), ...(voiceNode ? [voiceNode] : [])];
  for (const column of columnNodes) if (!column.isConnected) canvas.append(column);
  arrange(canvas, top, { prune: false });
  // Each column keeps its two wrap nodes first: the float that makes room for the voice widget.
  const inColumn = columnNodes.map((column, index) => [...wrapNodes(column), ...wantedNodes[index]]);
  columnNodes.forEach((column, index) => arrange(column, inColumn[index], { prune: false }));
  columnNodes.forEach((column, index) => prune(column, inColumn[index]));
  prune(canvas, top);
  layWide(wide, columnNodes);
  // Panel estimates can differ from their live heights. Resolve a requested
  // writing position against the final boxes, including any column scroll.
  for (const block of page.blocks) {
    if (!block.top && block.flowTop === undefined) continue;
    const node = blocks.get(block.id);
    const column = node?.parentElement;
    if (!column?.classList.contains('column')) continue;
    const top = node.getBoundingClientRect().top - column.getBoundingClientRect().top + column.scrollTop;
    const delta = (block.flowTop ?? block.top * capacity) - top;
    if (Math.abs(delta) > 1)
      node.style.marginTop = Math.max(0, (parseFloat(node.style.marginTop) || 0) + delta) + 'px';
  }
  setModal(modal);
  renderPages();
  restoreSelection(bookmark);
  scheduleMeasure();
  scheduleWrap();
}

function setModal(shown) {
  modal = shown;
  for (const mount of mounted.values()) mount.view.visible?.(!shown && !menuOpen && mount.node.isConnected);
}

function geometry() {
  if (geometryFrame) return;
  geometryFrame = requestAnimationFrame(() => {
    geometryFrame = null;
    for (const mount of mounted.values()) mount.view.geometry?.();
  });
}

function scheduleMeasure() {
  if (!model || measurementFrame) return;
  measurementFrame = requestAnimationFrame(() => {
    measurementFrame = null;
    const capacity = Math.max(110, window.innerHeight - 136);
    canvas.style.setProperty('--column-height', capacity + 'px');
    metrics = { capacity };
    const columns = [...canvas.querySelectorAll(':scope > .column')];
    if (!columns.length) return;
    // No panel is taller than its column: past it, it is capped and its body scrolls.
    for (const mount of mounted.values()) if (mount.node.isConnected && capPanel(mount.node, capacity)) pendingReflow = true;
    const facts = columns.map((column, index) => {
      const overflow = column.scrollHeight - column.clientHeight > 3;
      column.dataset.overflow = String(overflow);
      const rect = column.getBoundingClientRect();
      const items = [];
      for (const node of column.querySelectorAll(':scope > .block, :scope > .panel, :scope > .panel-space')) {
        const id = node.dataset.blockId ?? node.dataset.panelId ?? node.dataset.spaceFor;
        const slot = node.classList.contains('panel-space');
        const sized = slot ? mounted.get(id)?.node ?? blocks.get(id) ?? node : node;
        const box = slot ? { top: node.getBoundingClientRect().top, height: sized.getBoundingClientRect().height } : node.getBoundingClientRect();
        const measured = box.height + (Number.parseFloat(getComputedStyle(sized).marginBottom) || 0);
        if (estimates.has(id)) {
          if (Math.abs(measured - estimates.get(id)) > 12) pendingReflow = true;
          estimates.delete(id);
        }
        heights.set(id, measured);
        const top = node.getBoundingClientRect().top;
        const bottom = top + box.height;
        const visible = bottom > rect.top && top < rect.bottom;
        const item = { kind: blocks.has(id) ? 'block' : 'panel', id, visible,
          top: Math.round(box.top - rect.top + column.scrollTop), height: Math.round(box.height) };
        if (visible && item.kind === 'block' && !slot && !['image', 'math', 'table'].includes(node.dataset.kind)
            && (top < rect.top || bottom > rect.bottom)) {
          item.start = top < rect.top ? offsetWhere(node, range => range.getBoundingClientRect().bottom <= rect.top) : 0;
          item.end = offsetWhere(node, range => range.getBoundingClientRect().bottom <= rect.bottom + 1);
        }
        items.push(item);
      }
      // The floating voice card takes room in the columns it reaches into (its wrap float there):
      // that room is taken, so nothing new is placed under or against the card.
      const float = column.querySelector(':scope > .voice-wrap:not([hidden])')?.getBoundingClientRect();
      if (float?.height) items.push({ kind: 'panel', id: voiceId, top: Math.round(float.top - rect.top + column.scrollTop), height: Math.round(float.height) });
      // Columns stretch to full height, so occupancy comes from the last item's bottom edge.
      const regions = freeRegions(items, capacity);
      const free = regions.reduce((sum,r) => sum+r.height, 0);
      const largest = regions.reduce((a,b) => a.height >= b.height ? a : b, { top: 0, height: 0 });
      return { column: index + 1, x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        available: free, occupied: capacity-free, freeRegions: regions, largestFree: largest, overflow, items };
    });
    const layout = {
      revision, pageId: renderedPage(), columns: facts, overflow: facts.some(value => value.overflow),
      freeSpace: facts.reduce((sum, column) => sum + column.available, 0),
      height: capacity, width: columnWidth() * columns.length,
    };
    // A table spans the columns its content asks for, measured now that it is on the page.
    for (const node of canvas.querySelectorAll('.block[data-kind="table"]')) {
      const natural = measureTable(node);
      if (!natural) continue;
      tableWidths.set(node.dataset.blockId, natural);
      if (spanFor(natural, columnWidth(), Number.parseFloat(getComputedStyle(canvas).columnGap) || 20, columnCount()) !== Number(node.dataset.wants)) pendingReflow = true;
    }
    if (pendingReflow && !queue.length && !saving) {
      pendingReflow = false;
      render();
      return;
    }
    measuredPage = layout;
    if (!queue.length && !saving) {
      call('canvas.measure', layout).then(result => {
        const sameView = layout.revision === revision && layout.pageId === renderedPage();
        if (!result.authority || !sameView || queue.length || saving) return;
        // Whatever made the page too long (typing, an agent writing, a widget growing), what does
        // not fit goes to a page of its own rather than scrolling out of sight.
        if (pageFrame) return;
        pageFrame = requestAnimationFrame(() => {
          pageFrame = null;
          if (layout.revision === revision && layout.pageId === renderedPage() && !queue.length && !saving) {
            repaginate();
          }
        });
      }).catch(() => {});
    }
    geometry();
  });
}

function repaginate() {
  if (pendingSpot) return;
  const count = columnCount();
  const col = canvas.querySelector('.column');
  if (!col || !metrics) return;
  const height = Math.min(col.clientHeight, metrics.capacity) - 4;
  if (height < 40) return;
  const groups = sections(model.pages);
  const oldPages = model.pages;
  const width = col.clientWidth - 2 * (parseFloat(getComputedStyle(col).paddingLeft) || 0);
  const pins = model.panels.map(panel => [panel, heights.get(panel.id) ?? 120]);
  const media = groups.flatMap(g => g.blocks.filter(isIsland).map(b => [b.id,heights.get(b.id),tableWidths.get(b.id)]));
  const anchored = pins.flatMap(([panel]) => {
    const p = panel.placement;
    if (p.kind !== 'page') return [];
    const valid = p.passage && locateOffset(oldPages,p.passage.id,p.passage.offset);
    const passage = valid ? p.passage : passageAt(oldPages,p,measuredPage);
    return passage ? [{ panel, passage }] : [];
  });
  const key = JSON.stringify([model.chapterId, groups, count, height, width, config, media, anchored.map(a => a.passage), pins.map(([p,h]) => [p.id,p.placement,h])]);
  if (key === lastPagination) return;
  lastPagination = key;
  const probe = element('section', 'column');
  Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', pointerEvents: 'none',
    width: width + 'px', padding: '0', minHeight: '0', maxHeight: 'none', left: '-100000px' });
  probe.inert = true;
  canvas.append(probe);
  const node = element('div', 'block');
  const rise = element('div');
  const floats = Array.from(canvas.querySelectorAll(':scope > .column')).slice(0,count)
    .map(c => wrapNodes(c).map(n => n.cloneNode(false)));
  let probeColumn;
  probe.append(rise,node);
  const gutter = parseFloat(getComputedStyle(canvas).columnGap) || 20;
  const spanOfBlock = block => blockSpan(block, width, gutter, count);
  const measure = (block, room, span, column, y) => {
    const source = span === 1 ? column : 0;
    if (source !== probeColumn) { probe.replaceChildren(...(floats[source-1] ?? []), rise, node); probeColumn = source; }
    rise.style.height = y + 'px';
    const blockWidth = width * span + gutter * (span - 1);
    probe.style.width = blockWidth + 'px';
    if (isIsland(block)) return { height: estimatedHeight(block, blockWidth), fit: 0 };
    node.dataset.kind = block.kind;
    node.dataset.align = block.align;
    node.style.setProperty('--level', levelOf(block));
    writeRuns(node, block.runs);
    const rect = node.getBoundingClientRect();
    const margin = parseFloat(getComputedStyle(node).marginBottom) || 0;
    return { height: rect.height + margin, fit: rect.height + margin <= room ? length(block.runs) :
      offsetWhere(node, range => range.getBoundingClientRect().bottom <= rect.top + room - margin) };
  };
  const holes = (pageId, column, spanWidth) => {
    const slots = [];
    for (const [panel, h] of pins) {
      const p = panel.placement;
      if (p.kind !== 'workspace' && !(owners.has(panel.id) ? owners.get(panel.id).has(pageId) : p.pageId === pageId)) continue;
      const span = spanOf(p, count);
      const start = startOf(panelColumn(panel), span, count);
      if (panel.id === voiceId && count > 1) {
        const float = canvas.querySelectorAll(':scope > .column')[column - 1]?.querySelector('.voice-wrap:not([hidden])');
        // A text column uses the identical CSS float in the measuring column.
        // An object spanning columns needs the full rectangle clear.
        if (spanWidth > 1 && float?.offsetHeight) slots.push([float.offsetTop, float.offsetTop + float.offsetHeight]);
      } else if (column >= start && column < start + span) {
        const top = Math.max(0, Math.min(panelTop(panel) * height, height - h));
        slots.push([top, Math.min(height, top + h)]);
      }
    }
    return slots.sort((a,b) => a[0] - b[0]);
  };
  const owners = new Map(anchored.map(({panel}) => [panel.id,new Set([panel.placement.pageId])]));
  function layoutPages() {
    return groups.flatMap(group => {
      const first = oldPages.findIndex(p => p.id === group.id);
      const handles = [group.id];
      for (let i = first + 1; i < oldPages.length && decodeAddress(oldPages[i].id); i++)
        handles.push(oldPages[i].id);
      const used = new Set();
      function handle(index, candidate) {
        let id = handles[index] ?? candidate;
        // An existing handle may already describe a different cut after a resize.
        while (used.has(id)) id += ':0';
        used.add(id);
        return id;
      }
      return paginate(group, { count, height, holes, measure, splitRuns, handle, spanOf: spanOfBlock });
    });
  }
  let pages;
  try {
    pages = layoutPages();
    // A pin can displace its own passage when it crosses a boundary. Retain
    // reservations encountered during this pass so the calculation converges.
    for (;;) {
      let changed = false;
      for (const {panel,passage} of anchored) {
        const owner = locateOffset(pages,passage.id,passage.offset)?.page.id;
        const reserved = owners.get(panel.id);
        if (owner && !reserved.has(owner)) { reserved.add(owner); changed = true; }
      }
      if (!changed) break;
      pages = layoutPages();
    }
  } finally { probe.remove(); }
  // An unsplit chapter fits the ordinary column renderer without extra view metadata.
  if (pages.length === groups.length && pages.every(p => p.blocks.every(b => !b.logicalId && !b.top && !b.span)))
    pages = groups;
  const targets = new Map(anchored.map(({panel,passage}) => [panel.id, { passage,
    pageId: locateOffset(pages,passage.id,passage.offset)?.page.id ?? panel.placement.pageId }]));
  if (equal(pages, oldPages) && anchored.every(({panel,passage}) =>
      equal(panel.placement.passage, passage) && panel.placement.pageId === targets.get(panel.id).pageId)) return;
  const saved = rememberSelection();
  const current = activePage();
  const selected = current.blocks.find(b => b.id === saved?.id) ?? current.blocks[0];
  const point = selected && passagePoint(oldPages, selected, saved?.offsets[1] ?? 0);
  const hit = point && locateOffset(pages, point.id, point.offset);
  const currentExists = pages.some(p => p.id === current.id);
  const followsCaret = saved && selected?.id === saved.id;
  const nextId = followsCaret && hit ? hit.page.id : currentExists ? current.id : hit?.page.id ?? pages[0].id;
  const before = JSON.stringify(oldPages);
  const sourcePage = model.pageId;
  const sourcePanels = JSON.stringify(model.panels.map(p => [p.id, p.placement]));
  const applied = queueOperation(state => {
    if (state.pageId !== sourcePage || JSON.stringify(state.pages) !== before ||
        JSON.stringify(state.panels.map(p => [p.id, p.placement])) !== sourcePanels) {
      lastPagination = null;
      return false;
    }
    for (const panel of state.panels) {
      const placement = panel.placement;
      if (targets.has(panel.id)) Object.assign(placement, targets.get(panel.id));
      for (const field of ['pageId','originPageId']) {
        const id = placement[field];
        if (!id || pages.some(p => p.id === id)) continue;
        const ref = decodeAddress(id);
        if (ref) placement[field] = locateOffset(pages, ref.id, ref.offset)?.page.id ?? nextId;
      }
    }
    state.pages = structuredClone(pages);
    state.pageId = nextId;
    return true;
  }, false, 'layout');
  if (applied) {
    viewPageId = null;
    render(followsCaret && hit ? { id: hit.block.id, offsets: [Math.max(0,hit.offset - (saved.offsets[1]-saved.offsets[0])), hit.offset] } : null);
  }
}
let lastPagination;
// `where` is a column number or a { column, top } place from the page menu. options: savePanel's
// (record: false for a panel the app opens by itself, which is not a step of the user's to undo).
function addPanel(kind, config, id = key(), where, options) {
  const column = typeof where === 'number' ? where : undefined;
  const existing = panelById(id);
  if (existing) {
    if (existing.placement.kind === 'page' && existing.placement.pageId !== renderedPage()) jump(existing.placement.pageId);
    const node = mounted.get(id)?.node;
    node?.querySelector('button')?.focus();
    return;
  }
  let at = { column: column || 1, top: 0 };
  const edited = !where && lastEdit && blocks.get(lastEdit);
  if (where && typeof where === 'object') at = where;
  else if (edited?.isConnected) {
    const col = edited.closest('.column');
    const bottom = edited.getBoundingClientRect().bottom - col.getBoundingClientRect().top + col.scrollTop;
    at = { column: Number(col.dataset.column) || 1, top: Math.min(.9, bottom / (metrics?.capacity ?? col.clientHeight)) };
  }
  return savePanel(null, { id, kind, config, placement: placement(renderedPage(), at.column, Math.round(at.top * 1000) / 1000) }, options);
}

function openProcesses(place) {
  return addPanel('source', {
    sourceId: processes, title: 'Processes', fields: ['label', 'runState', 'activity', 'cleanup'],
    order: [{ field: 'label', direction: 'asc' }],
    onClick: { operationId: 'openRun', argsFromFields: { runId: 'id' } },
  }, 'panel.processes', place);
}

async function showRun(runId) {
  if (!runId) return;
  const result = await call('agent.status', { runId });
  const run = result?.runs?.find(run => run.runId === runId || run.id === runId) ?? result?.run ?? result;
  if (!run || !runId) return;
  const sessionId = run.terminalSessionId || run.sessionId || run.runId || runId;
  return addPanel('terminal', { sessionId, runId, title: run.label || run.prompt || 'Managed worker', interactive: false },
    'panel.run.' + runId, 2);
}

async function dispatch(prompt, requireEvidenceApproval, place = 2) {
  const run = await call('agent.dispatch', { prompt, ...(requireEvidenceApproval && { requireEvidenceApproval }) });
  if (!run?.runId) return;
  await addPanel('terminal', { sessionId: run.terminalSessionId || run.sessionId || run.runId, runId: run.runId,
    title: prompt, interactive: false }, 'panel.run.' + run.runId, place);
}

async function openTerminal(place = 2) {
  const { sessionId } = await call('terminal.open');
  await addPanel('terminal', { sessionId, interactive: true }, 'panel.terminal.' + sessionId, place);
}

function openBrowser(place = 2) {
  form('Open browser', [{ key: 'url', label: 'Address' }], ({ url }) => addPanel('browser', { url: webAddress(url) }, undefined, place), setModal);
}

// A browser opened for one workflow recording; it closes again when the recording stops.
function recordWorkflow() {
  form('Record a workflow', [{ key: 'name', label: 'Workflow name' }, { key: 'url', label: 'Start at address' }], ({ name, url }) =>
    call('browser.record', { name, url: /^https?:\/\//i.test(url.trim()) ? url.trim() : 'https://' + url.trim() }).catch(notice), setModal, 'Record');
}

function dispatchWork(place) {
  form('Dispatch work', [
    { key: 'prompt', label: 'Task', multiline: true },
    { key: 'evidence', label: 'Read recent workspace changes', options: [
      { id: 'allow', label: 'Allow for this run' }, { id: 'ask', label: 'Ask first' },
    ] },
  ], ({ prompt, evidence }) => dispatch(prompt, evidence === 'ask', place), setModal, 'Dispatch');
}

function openOutput(title, text) {
  const dialog = get('dialog');
  if (dialog.open) { notice(text.slice(0, 200)); return; }
  get('dialog-form').replaceChildren(element('h2', 'h-title', title), element('pre', 'output', text),
    commandList('actions', button('Close', () => dialog.close())));
  dialog.addEventListener('close', () => setModal(false), { once: true });
  dialog.showModal();
  setModal(true);
}

// Runs a command in a new interactive terminal panel (used for CLI sign-ins).
async function runInTerminal(command, title = 'Terminal') {
  const { sessionId } = await call('terminal.open');
  await addPanel('terminal', { sessionId, interactive: true, title }, 'panel.terminal.' + sessionId);
  await call('terminal.write', { sessionId, text: command + '\n' });
}
const configure = tab => openSettings({ onVisibility: setModal, runInTerminal, current: () => config, preview: applyConfig, tab });

const FONT_STACKS = { serif: 'var(--serif)', sans: 'var(--sans)', mono: 'var(--mono)' };
function applyConfig(next) {
  if (!next || equal(config, { ...config, ...next })) return;
  config = { ...config, ...next };
  paintConfig();
  heights.clear();
  estimates.clear();
  render();
}
function paintConfig() {
  const style = document.documentElement.style;
  style.setProperty('--text-font', FONT_STACKS[config.font] ?? FONT_STACKS.serif);
  style.setProperty('--heading-font', FONT_STACKS[config.headingFont] ?? FONT_STACKS.serif);
  style.setProperty('--text-size', config.fontSize + 'px');
  style.setProperty('--text-leading', String(config.lineHeight));
  style.setProperty('--block-gap', config.paragraphSpacing + 'em');
  style.setProperty('--heading-scale', String(config.headingScale));
  canvas.dataset.justify = String(config.justify);
  canvas.dataset.hyphenate = String(config.hyphenate);
  canvas.spellcheck = config.spellcheck !== false;
  configureKeys(config);
  paintLayout(canvas, config);
  applyTheme(config).catch(notice);
}

function searchChanges() {
  form('Search recent changes', [{ key: 'query', label: 'Search terms' }], async ({ query }) => {
    const result = await call('changes.search', { text: query });
    const rows = Array.isArray(result) ? result : result.events || result.results || [];
    const text = rows.map(row => [row.utcTime ?? row.time ?? row.utc ?? '', row.type, JSON.stringify(row.payload)].join(' ')).join('\n')
      || 'No matching changes';
    setTimeout(() => openOutput('Recent changes', text), 0);
  }, setModal);
}

// A line from the books host, shown once whether it came as an event or was fetched after a reload.
const toldNotices = new Set();
function bookNotice({ id, message }) {
  if (id && toldNotices.has(id)) return;
  if (id) toldNotices.add(id);
  notice(message, 12000);
}
// What somebody else put on the canvas is shown as new (canvas.updated says what a save added,
// what it rewrote, and whose it is; the user's own editing is theirs and marks nothing). Each new
// block or panel on the page showing is marked `arrived`; a page that got something while another
// was showing carries a dot in the page strip until it is turned to. The page also says where:
// the first new thing has arrived, or else the first rewritten block is where work is.
async function announce({ revision: at, by, added, changed }) {
  if (!by || by.kind === 'user' || (!added && !changed)) return;
  // This window may not have that revision yet (it was saving, or reading): it catches up first.
  for (const until = Date.now() + 2500; revision < at && Date.now() < until;) {
    await syncCanvas().catch(() => {});
    if (revision < at) await new Promise(resolve => setTimeout(resolve, 120));
  }
  if (!model || model.locked) return;
  const here = renderedPage();
  const fresh = [];
  let elsewhere = false;
  for (const id of added?.blocks ?? []) {
    const found = findBlock(model, id);
    if (!found.page || isBlank(found.block)) continue;   // gone again already, or only an empty line
    if (found.page.id === here) fresh.push(blocks.get(id));
    else { arrivedPages.add(found.page.id); elsewhere = true; }
  }
  for (const id of added?.panels ?? []) {
    const panel = panelById(id);
    if (!panel) continue;
    if (panel.placement.kind !== 'page' || panel.placement.pageId === here) fresh.push(mounted.get(id)?.node);
    else if (pageById(panel.placement.pageId)) { arrivedPages.add(panel.placement.pageId); elsewhere = true; }
  }
  const shown = fresh.filter(node => node?.isConnected);
  for (const node of shown) markArrived(node);
  if (elsewhere) renderPages();
  if (shown.length) { attention.attend({ node: shown[0], kind: 'arrived', by }); return; }
  const rewritten = (changed?.blocks ?? []).map(id => blocks.get(id)).find(node => node?.isConnected)
    ?? (changed?.panels ?? []).map(id => mounted.get(id)?.node).find(node => node?.isConnected);
  if (rewritten) attention.attend({ node: rewritten, kind: 'work', by });
}
async function consumeEvent(event) {
  if (!event) return;
  sourceEvent(event);
  const type = event.type;
  const payload = event.payload || {};
  for (const mount of mounted.values()) mount.view.event?.(event);
  if (type === 'workspace.config.changed') applyConfig(payload.config);
  settingsEvent(type, payload);
  if (type === 'workspace.theme.changed' && payload?.name === config.theme) applyTheme(config, { force: true }).catch(notice);
  // Dispatched work always ends in a visible line, whether or not a call was there to hear it.
  if (type === 'voice.dispatch.finished') notice((payload.ok ? 'Work finished' : 'Work failed') + (payload.delivered ? '' : ' (kept for the next call)') + ': ' + payload.summary, 12000);
  if (type === 'book.notice' || type === 'book.error') bookNotice(payload);
  if (type === 'trigger.finished') notice('Trigger “' + payload.trigger + '” ' + (payload.ok ? 'finished' : 'failed') + (payload.summary ? ': ' + payload.summary : ''), 12000);
  if (type === 'canvas.updated' && Number.isSafeInteger(payload.revision)) {
    newestRevision = Math.max(newestRevision, payload.revision);
    await syncCanvas();
    announce(payload).catch(() => {});
  }
  // Output from a run or shell whose panel is here: that is where work is.
  if (type === 'terminal.output' && payload.sessionId)
    attention.attend({ node: canvas.querySelector('.panel[data-panel-id$="' + CSS.escape('.' + payload.sessionId) + '"]'), kind: 'work' });
  // A session (a helper's run) as the journal and the host tell it: where it shows on the page
  // (its own panel, or its row's list) is where work is, where something waits for the user, or
  // where a result came.
  if (type?.startsWith('session.') && payload.runId) {
    const node = [mounted.get(payload.panelId)?.node, mounted.get('panel.run.' + payload.runId)?.node, mounted.get('panel.processes')?.node].find(at => at?.isConnected);
    const kind = ['session.tool', 'session.command'].includes(type) && payload.event === 'waiting' ? 'needs-you' : type === 'session.ended' ? 'arrived' : 'work';
    if (node) attention.attend({ node, kind, by: { kind: 'worker', runId: payload.runId } });
  }
  // Delegated work runs in the background: a line says it started, and its panel opens only
  // when it needs the user or someone asks to see it (it is always in the Processes list).
  if (['worker.dispatched', 'worker.handoff.created', 'handoff.started'].includes(type) && payload.runId && !panelById('panel.run.' + payload.runId))
    notice('Working in the background: ' + String(payload.label || payload.prompt || 'managed worker').slice(0, 100), 8000);
  if (type === 'shell.background') notice('Running in the background: ' + payload.title, 8000);
  if (type === 'theme.requested') notice('A theme named ' + payload.name + ' was offered for this book' + (payload.replaces ? ' (it would replace the ' + payload.replaces + ' theme of that name)' : '') + '. Look at it and approve or decline it in Settings, Workspace.', 12000);
  if (type === 'library.requested') notice('Widget library ' + payload.library + ' was asked for by ' + payload.requestedBy + '. Approve or decline it in Settings, Libraries.', 12000);
  if (type === 'run.attention' && payload.runId) {
    const runId = payload.runId;
    addPanel('terminal', { sessionId: runId, runId, title: payload.label || 'Managed worker', interactive: false }, 'panel.run.' + runId, 2, { record: false });
    notice(payload.reason + ': ' + payload.label, 8000);
    const node = mounted.get('panel.run.' + runId)?.node;
    if (node?.isConnected) attention.attend({ node, kind: payload.reason === 'Shown on request' ? 'pointed' : 'needs-you', by: { kind: 'worker', runId } });
  }
  if (!type?.startsWith('ui.')) return;
  const id = event.eventId || event.id || payload.effectId;
  const expiry = payload.expiresAt ?? event.expiresAt;
  if (seenEffects.has(id) || (expiry && Date.parse(expiry) <= Date.now())) return;
  const address = payload.target ?? event.target ?? event.subject ?? {};
  if (address.canvasId && address.canvasId !== model.id) return;
  if (address.viewId && address.viewId !== 'primary') return;
  const effect = payload.action ?? payload.effect ?? type.slice(3);
  const blockId = address.blockId ?? (address.element?.kind === 'block' ? address.element.id : undefined);
  const panelId = address.panelId ?? (address.element?.kind === 'panel' ? address.element.id : undefined);
  // What it points at may have been written a moment ago (an agent writes, then shows what it
  // wrote), and this window may not have that revision yet: it catches up first, instead of
  // letting the effect go because its target is not here.
  // (Its revision says how far: the document as it was when the effect was asked for.)
  const known = () => (!panelId || Boolean(panelById(panelId))) && (!blockId || Boolean(findBlock(model, blockId).page)) &&
    (!Number.isSafeInteger(payload.revision) || revision >= payload.revision);
  if (Number.isSafeInteger(payload.revision)) newestRevision = Math.max(newestRevision, payload.revision);
  for (const until = Date.now() + 2500; !known() && Date.now() < until;) {
    await syncCanvas().catch(() => {});
    if (!known()) await new Promise(resolve => setTimeout(resolve, 120));
  }
  if (seenEffects.has(id)) return;
  // The page was changed after the effect was asked for (the user turned it, or something showed
  // another page), or the effect asks the window to stay: it stays where it now is, and the
  // effect only marks its target if that is on this page.
  const movedOn = payload.stay === true || (typeof payload.page === 'string' && payload.page !== model.pageId);
  const targetPanel = panelId && panelById(panelId);
  if (panelId && !targetPanel) return;
  if (targetPanel && !definitions[targetPanel.kind]?.effects.includes(effect)) return;
  if (targetPanel?.placement.kind === 'page') {
    if (movedOn && targetPanel.placement.pageId !== renderedPage()) return;
    jump(targetPanel.placement.pageId, null, true);
  }
  if (blockId) {
    const target = findBlock(model, blockId);
    if (!target.page) return;
    if (movedOn && target.page.id !== renderedPage()) return;
    jump(target.page.id, null, true);
  }
  const node = targetPanel ? mounted.get(targetPanel.id)?.node : blockId ? blocks.get(blockId) : canvas;
  if (!node?.isConnected) return;
  if (effect === 'focus') {
    if (node.classList.contains('block')) startEditing(node, null), placeCursor(node, 0);
    else {
      const focusable = node.querySelector('button,input,[tabindex]') ?? node;
      if (!focusable.matches('button,input,[tabindex]')) focusable.tabIndex = -1;
      focusable.focus();
    }
  } else if (effect === 'select' && blockId) {
    placeCursor(node, 0, node.textContent.length);
  } else if (effect === 'point') {
    // Pointed out to be talked about: it stays marked while the voice speaks of it (pointing.mjs).
    node.scrollIntoView({ block: 'nearest' });
    pointing.point(node);
  } else if (effect === 'show' || effect === 'highlight') {
    node.scrollIntoView({ block: 'nearest' });
    if (effect === 'highlight') {
      node.classList.remove('highlight');
      await new Promise(resolve => requestAnimationFrame(() => { node.classList.add('highlight'); resolve(); }));
      setTimeout(() => node.classList.remove('highlight'), 1100);
    }
  } else return;
  // Whoever follows what is happening on the page (the voice card's eye) is told it was pointed out.
  attention.attend({ node, kind: 'pointed', by: event.producer ?? null });
  if (id) {
    seenEffects.add(id);
    setTimeout(() => seenEffects.delete(id), 60000);
    if ((event.ack ?? payload.ack) === 'applied') await call('ui.ack', { effectId: id });
  }
}

function ensureVoice(redraw = false) {
  if (model.locked || panelById(voiceId)) return;
  queueOperation(state => {
    if (state.locked || state.panels.some(panel => panel.id === voiceId)) return false;
    state.panels.push({ id: voiceId, kind: 'voice', config: {}, placement: { kind: 'workspace', column: 2 } });
    return true;
  }, redraw, false);
}

async function boot() {
  get('settings').onclick = () => configure();
  // The bar is the window's drag handle, so the window system handles a double click on it
  // (maximize or restore). Where it does not, the bar gets the event and does it here.
  if (window.frame) {
    get('close').onclick = () => window.frame.close();
    get('bar').addEventListener('dblclick', event => { if (!event.target.closest('button')) window.frame.toggleMaximize(); });
  } else get('close').hidden = true;
  canvas.contentEditable = 'false';
  canvas.dataset.editing = 'false';
  canvas.tabIndex = 0;
  paintConfig();
  canvas.addEventListener('beforeinput', onBeforeInput);
  canvas.addEventListener('input', onInput);
  canvas.addEventListener('compositionstart', onCompositionStart);
  // Tab and Shift+Tab nest list items while writing (page-blocks.mjs).
  canvas.addEventListener('keydown', event => {
    if (event.target !== canvas || event.isComposing || event.key !== 'Tab' || !editing || event.ctrlKey || event.altKey) return;
    const nodes = selectedBlocks().filter(node => node.dataset.kind === 'listItem');
    if (!nodes.length) return;
    event.preventDefault();
    history.seal();
    intend({ label: event.shiftKey ? 'outdent' : 'indent' });
    indentItems(nodes, event.shiftKey ? -1 : 1, { model, findBlock, changeBlock, readRuns, render });
  });
  // Bold, italic and underline by their bound keys. The browser's own keys for them (the command
  // key with B, I or U) do nothing unless they are the bound ones.
  canvas.addEventListener('keydown', event => {
    if (event.target !== canvas || event.isComposing) return;
    const action = actionOf(event);
    const mark = MARKS.find(([, command]) => command === action)?.[1];
    const native = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && ['KeyB', 'KeyI', 'KeyU'].includes(event.code);
    if (!mark && !native) return;
    event.preventDefault();
    if (!mark || !writable()) return;
    // Within one block being written in, the browser's own command (it reports the change as
    // input); over several blocks, or outside writing, as the menu does it (onBeforeInput).
    const ends = selectionEnds();
    if (editing && ends && ends.start === ends.end) document.execCommand(mark, false);
    else { intend({}); markSelection(mark); }
  });
  canvas.addEventListener('keydown', event => {
    if (event.target !== canvas || event.isComposing || event.key !== 'Enter' || event.shiftKey || !writable()) return;
    event.preventDefault();
    if (!editing) { writeAtEnd(); return; }
    commitSpot();
    const ends = selectionEnds();
    if (!ends) return;
    if (ends.start !== ends.end) { if (deleteAcross(ends)) splitBlock(blocks.get(ends.start.dataset.blockId), [ends.startOffset, ends.startOffset]); }
    else if (ends.start.dataset.kind === 'code') {
      // In a code block Enter is a new line; Enter on an empty last line leaves the block.
      const node = ends.start;
      const text = node.textContent;
      const before = text.slice(0, ends.startOffset);
      const after = text.slice(ends.endOffset);
      if (ends.startOffset === ends.endOffset && before.endsWith('\n') && /^\n?$/.test(after)) {
        const kept = text.replace(/\n+$/, '');
        writeRuns(node, kept ? [{ text: kept, marks: [] }] : []);
        changeBlock(node, readRuns(node));
        placeCursor(node, kept.length);
        splitBlock(node, [kept.length, kept.length]);
      } else {
        // The new line is put in by hand: the browser's own command would split the block.
        // A last line needs a newline after it to exist, so one is kept at the very end.
        const runs = [{ text: before + '\n' + (after || '\n'), marks: [] }];
        writeRuns(node, runs);
        changeBlock(node, runs);
        placeCursor(node, before.length + 1);
      }
    } else splitBlock(ends.start, [ends.startOffset, ends.endOffset]);
  });
  // Reading: a right click opens the page menu; a double click goes straight into the text.
  const onPage = event => !event.target.closest('.panel');
  canvas.addEventListener('click', event => {
    if (event.target.closest('.block a')) event.preventDefault();
    if (!onPage(event) || event.detail > 1) return;
    // A click on the bare page (a column beside or below its text, a gutter) is a click in a column.
    if (event.target === canvas || event.target.classList.contains('column')) { writeInColumn(event); return; }
    if (pendingSpot && blockOf(event.target)?.dataset.blockId !== pendingSpot.block.id) { pendingSpot = null; render(); }
    if (editing) return;
    // A plain click only starts writing in an empty block; the page menu is on the right button.
    const node = blockOf(event.target);
    if (node && !islandNode(node) && getSelection()?.isCollapsed) startEditing(node, { x: event.clientX, y: event.clientY });
  });
  canvas.addEventListener('dblclick', event => {
    const node = blockOf(event.target);
    if (editing || !onPage(event) || !node || islandNode(node)) return;
    event.preventDefault();
    startEditing(node, { x: event.clientX, y: event.clientY });
  });
  canvas.addEventListener('contextmenu', event => {
    // A locked book has no page to act on: no menu.
    if (!writable()) { event.preventDefault(); return; }
    if (event.target.closest('.panel.voice')) { event.preventDefault(); openVoiceMenu(event).catch(notice); return; }
    const browserPanel = event.target.closest('.panel[data-kind=browser]');
    if (browserPanel && !event.target.closest('input, textarea')) {
      event.preventDefault();
      showMenu(event.clientX, event.clientY, [mounted.get(browserPanel.dataset.panelId)?.view.actions?.() ?? []]);
      return;
    }
    if (!onPage(event)) return;
    event.preventDefault();
    openPageMenu(event, blockOf(event.target));
  });
  document.addEventListener('selectionchange', reportSelection);
  // The selection before each change, for undo to put back: kept as it changes, and read again
  // as a key goes down (before the key changes anything).
  document.addEventListener('selectionchange', () => { selectionMark = selectionNow(); });
  canvas.addEventListener('pointerdown', () => history.seal());
  document.addEventListener('keydown', event => {
    if (event.target === canvas) selectionMark = selectionNow();
    if (/^(Arrow|Home$|End$|Page)/.test(event.key)) history.seal();
  }, true);
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest?.('#context')) closeMenu();
  }, true);
  document.addEventListener('click', event => {
    // A menu entry is already gone from the page by the time its click arrives here.
    if (editing && event.target.isConnected && !event.target.closest?.('#canvas, #strip, #context, dialog')) stopEditing();
  });
  // An open menu takes its keys before the page does (the caret would move otherwise).
  document.addEventListener('keydown', event => { if (menuKeys(event)) event.stopPropagation(); }, true);
  document.addEventListener('keydown', event => {
    // The bound keys (keys.mjs; search's is taken in search.mjs, before a panel sees it).
    const action = actionOf(event);
    if (action === 'processes') {
      event.preventDefault();
      if (writable()) openProcesses();
    } else if ((action === 'undo' || action === 'redo') && ownsUndo(event)) {
      event.preventDefault();
      undo(action === 'redo');
    } else if (action === 'settings') {
      event.preventDefault();
      configure();
    } else if (event.key === 'Escape' && !get('context').hidden) closeMenu();
    else if (event.key === 'Escape' && editing && !get('dialog').open) stopEditing();
  });
  window.addEventListener('blur', closeMenu);
  // The wheel over a part of the page that does not scroll turns the page (page-wheel.mjs). With
  // the layout key it adjusts a container instead (outlines.mjs); in a dialog or a menu it is theirs.
  const turnOf = wheelTurner();
  const scrollsNow = element => {
    const bar = scrollbarOf(element);
    if (bar) return bar.scrollable;
    if (element.scrollHeight <= element.clientHeight + 1) return false;
    const overflow = getComputedStyle(element).overflowY;
    return overflow === 'auto' || overflow === 'scroll';
  };
  window.addEventListener('wheel', event => {
    if (!behaviourNow().wheelTurnsPages || event.ctrlKey || event.metaKey || event.shiftKey || layoutHeld(event) || !event.deltaY || !writable() || get('dialog').open || !get('context').hidden) return;
    if (!canvas.contains(event.target) || wheelIsTaken(event.target, canvas, { scrolls: scrollsNow, owns: '.terminal-surface, .xterm, iframe, .browser-surface' })) return;
    const turn = turnOf(wheelPixels(event), performance.now());
    if (!turn) return;
    const at = model.pages.findIndex(page => page.id === renderedPage());
    const next = model.pages[at + turn];
    if (at >= 0 && next) jump(next.id);
  }, { passive: true });
  installSearch();
  installTables({ canvas, model: () => model, findBlock, queueOperation, readRuns, writeRuns });
  installMoves({
    canvas, model: () => model, renderedPage, queueOperation, changePanel, dropPanel, panelById, isNarrow, closeMenu,
    capacity: () => metrics?.capacity,
  });
  installOutlines({
    canvas, config: () => config, panelOf: panelById,
    previewConfig: applyConfig,
    saveConfig: patch => call('workspace.configure', patch).catch(notice),
    previewPanel: (id, node, key, value) => { const panel = panelById(id); if (panel) paintPanelSize(node, { ...panel.placement, [key]: value }, definitions[panel.kind]?.size.minimum.height); },
    savePanel: (id, key, value) => changePanel(id, item => ({ ...item, placement: { ...item.placement, [key]: value } }), { show: false }),
  });
  // The wrap follows the widget's real shape: its log growing, emptying or expanding, a column
  // scrolling under it.
  new MutationObserver(records => { if (records.some(record => record.target.closest?.('.voice-log, .voice-control'))) scheduleWrap(); })
    .observe(canvas, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-expanded', 'data-show', 'data-log'] });
  canvas.addEventListener('scroll', event => { if (event.target.classList?.contains('column')) scheduleWrap(); }, true);
  new ResizeObserver(() => {
    if (!model) return;
    const width = window.innerWidth;
    if (observedWidth !== width) {
      observedWidth = width;
      heights.clear();
      render();
    } else scheduleMeasure();
  }).observe(canvas);
  window.addEventListener('resize', () => { scheduleMeasure(); geometry(); });
  document.addEventListener('scroll', geometry, true);
  model = await call('canvas.read');
  revision = model.revision;
  try { config = { ...config, ...await call('workspace.config') }; } catch {}
  paintConfig();
  ensureVoice();
  window.adam.onEvent(event => consumeEvent(event).catch(notice));
  // What the host had to say while this window was reloading on a book (an import, a seal that failed).
  call('book.notices').then(items => items.forEach(bookNotice)).catch(() => {});
  subscribe(processes, record => {
    sourceRows = record.entries;
    renderPages();
  });
  render();
}
boot().catch(err => notice(err, 0));
