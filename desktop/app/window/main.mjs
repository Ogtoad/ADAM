import { openBrowserOverlay, recordingOverlay } from './recording.mjs';
import { openActivity } from './activity.mjs';
import { openGoto } from './goto.mjs';
import { button, buttonRole, call, commandList, copySelection, copyText, element, form, get, listItem, markArrived, notice } from '../../ui/ui.mjs';
import { definitions, sourceEvent, subscribe } from '../../canvas/views/panels.mjs';
import { attention } from '../../agents/voice/attention.mjs';
import { pointing } from '../../agents/voice/pointing.mjs';
import { openSettings, settingsEvent } from './settings.mjs';
import { installSearch } from '../../canvas/search/search.mjs';
import { formatActions, marks } from '../../canvas/editing/format-actions.mjs';
import { windowOwnsKey } from '../../ui/action-routing.mjs';
import { actionOf, behaviourNow, configureKeys, hint, layoutHeld, sizeHeld } from '../../ui/keys.mjs';
import { applyTheme } from '../../ui/theme.mjs';
import { SHOW_LEVELS } from '../../agents/voice/voice.mjs';
import { capPanel, paintLayout, paintPanelSize, spanFor, spanOf, startOf } from '../../canvas/layout/layout.mjs';
import { placeHandle } from '../../canvas/views/resize.mjs';
import { installOutlines } from '../../canvas/views/outlines.mjs';
import { installFrame } from '../../canvas/views/frame.mjs';
import { settle } from '../../canvas/views/settle.mjs';
import { webAddress } from '../../browser/address.mjs';
import { wordAt } from '../../ui/spelling.mjs';
import { wheelTurner, wheelPixels, wheelIsTaken } from '../../canvas/views/page-wheel.mjs';
import { addToContext, contextSection } from '../../agents/memory/context-links.mjs';
import { applyVoiceShape, voiceShape, voiceSize } from '../../agents/voice/voice-log.mjs';
import { wrapAround, wrapNodes } from '../../agents/voice/voice-wrap.mjs';
import { renderLocked } from '../../books/books.mjs';
import { exportDocument } from '../../canvas/export/export.mjs';
import { selectionBlocks } from '../../canvas/export/selection.mjs';
import { renderFooter, renameCurrentChapter } from '../../books/chapters.mjs';
import { installMoves } from '../../canvas/views/moves.mjs';
import { History, apply as applyChange, capture, diff, placeOf } from '../../canvas/editing/history.mjs';
import { branches, levelOf, paintBranches } from '../../canvas/blocks/lists.mjs';
import { columnSpace } from '../../canvas/layout/chapter-flow.mjs';
import { caretHome, columnClick, spansPage } from '../../canvas/layout/columns.mjs';
import { installEdges } from '../../canvas/views/edges.mjs';
import { installNodeSelection } from '../../canvas/views/node-selection.mjs';
import { FREE_SPAN, FREE_UNITS, canvasIds, canvasRuns, changedLayout, frameOf, newCanvasId, keepTexts, leaveText, putInCanvas, textBlocks, tidyFrame } from '../../canvas/blocks/canvases.mjs';
import { TURN_STEP, arrange as arrangePlaces, authored, turnCss, turnOf as nodeTurn, turned, withTracks } from '../../canvas/layout/placements.mjs';
import { GRID, SNAP, lines as guideLines, snapMove, snapSide, within } from '../../canvas/layout/guides.mjs';
import { RUN_STYLES } from '../../canvas/blocks/text-styles.mjs';
import { anchorFor, flowItems, flows, rankAmong } from '../../canvas/layout/anchors.mjs';
import { estimateTableHeight, estimateTableWidth, indentItems, installTables, measureTable, renderTable, tableEntries } from '../../canvas/blocks/page-blocks.mjs';
import { attachScrollbar, scrollbarOf } from '../../ui/scrollbar.mjs';
import { PER_PAGE, STRETCH, bestFit, fitFor, pageRect, stretchFor, pageSize, scale, setScale, unscaled } from '../../canvas/layout/scale.mjs';
import { appendRun, colourOf, styleOf, styleRuns, cursorOffset, inputEffect, isBlank, length, linkUrl, newBlock, offsetWhere, pasteLines, placeCursor, readRuns, renderMath, selectAcross, selectionFor, splitRuns, textColours, writeRuns } from '../../canvas/blocks/document.mjs';

const canvas = get('canvas');
const processes = 'workspace.processes';
const voiceId = 'panel.voice';
const mounted = new Map();
const blocks = new Map();
// Blocks and panels that something new from somebody else was anchored at while another page was
// showing (see announce): the page that holds them is marked in the footer.
const arrivedPages = new Set();
// Blocks put on a page that was not in view, to be marked as new when they are first shown.
const arrivedBlocks = new Set();
const heights = new Map();
// The blocks of text taller than a column: each is set in two columns across its page (render).
// A paragraph that does not fit the rest of its column is cut between two lines, and the rest
// goes on at the top of the next column of its page (fill, settleSplits). The block keeps one
// node, which takes the caret; the other part shows a copy of it (an echo), clipped to the
// lines that part holds. frontPart: which part the block's own node is in (0: the first, 1:
// the rest), so that the caret, wherever it is in the paragraph, is in view.
const echoes = new Map();
const frontPart = new Map();
let lastSplits = [];
// What the free nodes took of the pages when they were last counted (renderNow): their boxes by
// screen of pages, and what those said.
let freeBoxes = new Map();
let freeSaid = '';
const estimates = new Map();
const tableWidths = new Map();   // each table's natural width, as last measured
let pendingReflow = false;
// Text blocks of more than one block (canvases.mjs): each is one node on the page, a box that
// holds its blocks. textGroups: by its first block's id, { id, blocks }; textMembers: the ids of
// its other blocks (they are in the box, not in the page's own text); textNodes: its node, by
// its id; textFacts: what was measured of it, by its id ({ key, natural: how tall its text is,
// parts: how many pages it is on }). viewRest: the page showing is one that only holds the
// rest of text blocks ({ canvas, n }), which no block of the chapter's order names.
let textGroups = new Map();
let textMembers = new Set();
const textNodes = new Map();
const textFacts = new Map();
let viewRest = null;
const seenEffects = new Set();
let model;
// The chapter is its blocks in order; nothing about pages is stored. The window lays the text out
// in sheets (two columns each, render()) and shows as many side by side as fit: a page is what
// the canvas shows at once, those sheets together, and page numbers count canvases. Nothing of
// them is saved; the window reports where each page begins (measurePage) for page numbers to
// mean the same to agents (window-pages.cjs).
let viewBlock = null;   // a block of the page showing (null: the first page)
let sheets = [];        // the chapter's sheets in order: { slot, start, end, first, next, panels, blank? }
let shown = null;       // the sheet showing: the page the reader is at
let spread = [];        // the sheets in view: `shown` and the ones beside it
const screensOf = list => list.reduce((out, sheet) => { if (sheet.slot === 0 || !out.length) out.push([]); out.at(-1).push(sheet); return out; }, []);
const pageNumberOf = sheet => screensOf(sheets).findIndex(group => group.includes(sheet)) + 1;
// What the footer calls each screen: the canvas's number (canvases.mjs), and after its first
// screen, which screen of it ("3", "3·2"). A page number of the tools counts screens.
function screenLabels(groups) {
  let canvasNumber = 0, screen = 0, last = null;
  return groups.map(([sheet]) => {
    if (sheet.blank || sheet.canvas !== last || !canvasNumber) { canvasNumber++; screen = 1; last = sheet.canvas; }
    else screen++;
    return { label: screen === 1 ? String(canvasNumber) : canvasNumber + '·' + screen, starts: screen === 1, canvas: sheet.canvas ?? '' };
  });
}
// The page a block is on, by number (0: none; null: the first page).
const pageOf = blockId => {
  if (!blockId) return 1;
  const sheet = sheets.find(item => !item.blank && item.source.blocks[item.start] && item.source.blocks.slice(item.start, item.end).some(block => block.id === blockId));
  return sheet ? pageNumberOf(sheet) : 0;
};
let revision;
let newestRevision = 0;
let reading = false;
let queue = [];
let saving = false;
let saveTimer;
let measurementFrame;
let geometryFrame;
let sourceRows = [];
let modal = false;
const recording = recordingOverlay({ onVisibility: () => setModal(modal) });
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
let voiceSpot = null;   // where the floating voice widget's centre is, for dragging it
// Workspace appearance: read from the host at boot, changed from Settings or by an agent.
let config = { columns: 4, font: 'serif', headingFont: 'serif', fontSize: 16, lineHeight: 1.58,
  paragraphSpacing: .78, headingScale: 1, justify: false, hyphenate: true };
const VOICE_WRAP = true;
const VOICE_GAP = 6; // clear space between the voice widget and the text wrapping around it
const VOICE_MIN_TEXT = 96; // the narrowest strip beside the voice widget worth setting text in (a dozen letters)
let voiceTail = 0; // how far below its circle the widget's log reached when last measured
const isNarrow = () => window.innerWidth <= 680;
// A page is two columns of a fixed size (scale.mjs); the column count is how many the window
// shows, two to a page. A narrow window still has the old single column, sized by the window.
// Each canvas can have a layout of its own (canvases.mjs): what it does not name is the book's.
// The canvas in view is the one the page showing is of, and its layout is the page's.
let viewCanvas = '';
let livePatch = null;   // the view canvas's layout as the wheel turns it, not kept yet
const layoutOf = (id = viewCanvas) => ({ ...((model?.canvases ?? {})[id ?? ''] ?? {}), ...((id ?? '') === viewCanvas ? livePatch ?? {} : {}) });
const perFor = id => (isNarrow() ? 1 : layoutOf(id).columns ?? PER_PAGE);
const layoutConfig = (id = viewCanvas) => { const { columns: _columns, free: _free, grid: _grid, separate: _separate, tracks: _tracks, ...spacing } = layoutOf(id); return { ...config, ...spacing }; };
const perPage = () => perFor(viewCanvas);
// How the page is fitted to the window (fitPage, scale.mjs): the pages side by side it chose
// (when the window chooses: config.autoColumns), the stretch of the line spacing, and the room
// added between pages.
let fitted = { across: 0, r: 1, gap: 0 };

const stretch = () => isNarrow() ? 1 : fitted.r;
// The room kept in the text for the voice widget is stretched with the lines (voice-wrap.mjs
// outlineOf): by the stretch over its least, so it is never less than the widget itself.
// What has a height of its own cannot be made lower: it is as tall as it is at the tightest
// stretch and gets room around it above that, this many times its height (canvas.css --room).
const ownRoom = () => isNarrow() || config.stretchLines === false ? 0 : fitted.r / STRETCH.min - 1;
const voiceStretch = () => isNarrow() || config.stretchLines === false ? 1 : fitted.r / STRETCH.min;
const pagesAcross = () => (isNarrow() ? 1 : (config.autoColumns !== false && fitted.across) || Math.max(1, Math.round(config.columns / perPage())));
const columnCount = () => perPage() * pagesAcross();
// The height a column holds: the page's own, whatever the window's.
// The width the page is laid out in: its own, not the window's, once it has one.
const layoutWidth = () => isNarrow() ? window.innerWidth : canvas.offsetWidth || window.innerWidth;
// (Stretched with the line spacing: every height in it is, so it holds the same.)
// The page: how tall it is (pageCapacity) and what it measures across between its margins
// (pageInner: its columns at their full width, n of them, with the room between them, seps).
// The text block is a node on it (canvases.mjs frameOf: where it stands and how large it is, as
// shares of the page; the whole page where none is set), and its columns are as wide and as
// tall as it gives them (columnWidth, columnCapacity).
const pageCapacity = () => (isNarrow() ? Math.max(110, window.innerHeight - 136) : pageSize(config).columnHeight * stretch());
const frameNow = () => (isNarrow() ? frameOf(null) : frameOf(layoutOf(viewCanvas)));
function pageInner() {
  const n = perPage() * pagesAcross();
  const gutter = Number.parseFloat(getComputedStyle(canvas).columnGap) || 20;
  const seps = (n - 1) * gutter + (pagesAcross() - 1) * (gutter + (fitted.gap || 0));
  return { n, seps, wide: n * pageSize(config).columnWidth + seps };
}
const columnCapacity = () => pageCapacity() * frameNow().h;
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
// The number of the page showing.
const renderedPage = () => shown ? pageNumberOf(shown) : 1;
const panelById = id => model.panels.find(panel => panel.id === id);
// A panel sits in a column at a vertical offset (0..1 of the column height); text flows above and below it.
// `column` is a column of the view: the panel goes on the sheet in view that owns it, in that
// sheet's column, anchored to the block the sheet begins with.
const placement = (column = 1, top = 0) => {
  const sheet = shown ? sheetAt(column) : null;
  const first = sheet?.first ?? (sheet?.blank ? model.blocks.at(-1)?.id : null);
  return { kind: 'page', column: sheet ? pageColumn(column) : column, top, ...(first ? { blockId: first } : {}) };
};
// A panel's column on its page (a column past the page's, from when a page was as wide as the
// window, counts on from the first again).
const panelColumn = panel => ((Math.max(1, Number(panel.placement.column) || (panel.id === voiceId ? 2 : 1)) - 1) % perPage()) + 1;
const panelTop = panel => Math.min(1, Math.max(0, Number(panel.placement.top) || 0));
// A block of the chapter: the list it is in (the chapter's blocks), its index there, and itself.
const findBlock = (state, id) => {
  const index = state.blocks.findIndex(block => block.id === id);
  return index === -1 ? {} : { list: state.blocks, index, block: state.blocks[index] };
};

// record: the change is the user's and can be undone (history.mjs); false for what the app does
// by itself (the voice card put back, a browser panel following its page): the steps that touched
// the same thing take that along (history.mjs absorb). 'history' for undo and redo themselves.
// A locked book shows a placeholder, not a document: nothing is changed in it.
const writable = () => Boolean(model) && !model.locked;
function queueOperation(operation, redraw = false, record = true) {
  if (!writable()) return false;
  const before = record === 'history' || record === 'layout' ? null : capture(model);
  // (What is typed in a text block of several blocks stays in it, and its box is not lost with its first block.)
  if (model.blocks.some(block => block.text || block.place)) {
    const inner = operation;
    const caret = document.activeElement?.closest?.('.block')?.dataset.blockId ?? null;
    operation = state => {
      const known = new Set(state.blocks.map(block => block.id));
      const was = state.blocks.filter(block => block.text && block.place).map(block => ({ ...block }));
      if (!inner(state)) return false;
      keepTexts(state.blocks, known, caret, was);
      return true;
    };
  }
  operation.layout = record === 'layout';
  if (!operation(model)) return false;
  if (record === true) remember(before);
  else if (before) history.absorb(diff(before, capture(model)));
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

// A place in the text: a block and an offset in it (UTF-16 units).
const logicalPoint = (id, offset) => [id, offset];
const pointAt = (id, offset) => { const block = findBlock(model, id).block; return block ? { block, offset: Math.min(offset, length(block.runs ?? [])) } : null; };

function selectionNow() {
  const ends = selectionEnds();
  return ends ? { start: logicalPoint(ends.start.dataset.blockId, ends.startOffset), end: logicalPoint(ends.end.dataset.blockId, ends.endOffset) } : null;
}
function remember(before) {
  const step = history.record(diff(before, capture(model)), { ...intent, selection: selectionMark, batch: batch(), at: Date.now() });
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
  if (!queueOperation(state => applyChange(state, step.change, side).ok, true, 'history')) {
    history.refused(step, redo);
    notice((redo ? 'Could not redo ' : 'Could not undo ') + name + ': it has been changed since, by an agent or another window.');
    return;
  }
  history.applied(step, redo);
  // Where the change was: the page that holds what was selected, or what it changed.
  const mark = redo ? step.after : step.before;
  const at = [mark?.start?.[0], mark?.end?.[0]].find(id => id && findBlock(model, id).block) ?? placeOf(step.change, side);
  if (at && findBlock(model, at).block && (model.blank || pageOf(at) !== renderedPage())) jump(at, null, true);
  putSelection(mark);
}
function undoEntries() {
  const undoing = history.undoLabel();
  const redoing = history.redoLabel();
  return [
    { label: undoing ? 'Undo ' + undoing : 'Undo', run: () => undo(false), id: 'undo', disabled: !undoing },
    { label: redoing ? 'Redo ' + redoing : 'Redo', run: () => undo(true), id: 'redo', disabled: !redoing },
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
        if (operation.layout) return false;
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
      // The place was changed from outside (an agent showed a page, a jump to a search result):
      // the page that holds that block is shown.
      if (model && ((next.blockId ?? null) !== (model.blockId ?? null) || Boolean(next.blank) !== Boolean(model.blank))) { viewBlock = next.blockId ?? null; viewRest = null; lastEdit = null; }
      model = next;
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
    target.list[target.index] = structuredClone(next);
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
  // Set before the redraw, which shows the sheet of the block written in: the caret may go on
  // to the next sheet.
  lastEdit = continued.id;
  queueOperation(state => {
    const old = findBlock(state, before.id);
    if (!equal(old.block, before)) return false;
    old.list.splice(old.index, 1, { ...before, runs: structuredClone(head) }, structuredClone(continued));
    return true;
  }, true);
  const next = blocks.get(continued.id);
  if (next?.isConnected) placeCursor(next, 0);
}

function joinPrevious(node) {
  const match = findBlock(model, node.dataset.blockId);
  if (!match.list || match.index < 1) return false;
  const current = structuredClone(match.block);
  const previous = structuredClone(match.list[match.index - 1]);
  if (isIsland(current) || isIsland(previous)) return true;   // text does not merge into an image or a formula
  const runs = structuredClone(previous.runs);
  for (const run of current.runs) appendRun(runs, structuredClone(run));
  lastEdit = previous.id;
  queueOperation(state => {
    const target = findBlock(state, current.id);
    if (!equal(target.block, current) || !equal(target.list[target.index - 1], previous)) return false;
    target.list.splice(target.index - 1, 2, { ...previous, runs: structuredClone(runs) });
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

// The scale of a block's content (Ctrl and the wheel; canvas.css --block-scale): a picture's own
// size, in columns (not its block's width: a block made wider gives it room and does not stretch
// it), the text of the others.
function paintScale(node, block) {
  // (And the columns a free block of text sets its own text in.)
  const columns = Number.isInteger(block.columns) && block.columns > 1 && !isImage(block) && !isTable(block) ? String(block.columns) : '';
  if (node.style.columnCount !== columns) node.style.columnCount = columns;
  const scale = Number.isFinite(block.scale) ? String(block.scale) : '';
  if (node.style.getPropertyValue('--block-scale') === scale) return;
  if (scale) node.style.setProperty('--block-scale', scale); else node.style.removeProperty('--block-scale');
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
    paintScale(node, block);
    return node;
  }
  if (!equal(readRuns(node), block.runs.filter(run => run.text))) { writeRuns(node, block.runs); delete node.dataset.painted; }
  if (block.kind === 'code' || node.dataset.painted) paintCode(node, block);
  paintScale(node, block);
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
    if (!from.block || !to.block || to.index <= from.index) return false;
    if (!equal(from.block, first) || !equal(to.block, last)) return false;
    from.list.splice(from.index, to.index - from.index + 1, { ...first, runs: structuredClone(runs) });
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
  const following = match.list?.[match.index + 1];
  const nextNode = following && blocks.get(following.id);
  return nextNode?.isConnected ? joinPrevious(nextNode) : false;
}

// The page's blocks as they are laid out now, for columns.mjs: the column each is in and where.
// A table laid over several columns is in the first of them, where its slot is.
// Of one page in view (`sheet`), with its columns counted on that page: 1 and 2.
// The page in view that a column of the view belongs to (the view's columns are numbered across
// its pages), and that column's number on its page.
const sheetAt = column => spread[Math.floor((Math.max(1, column) - 1) / perPage())] ?? shown;
const pageColumn = column => ((Math.max(1, column) - 1) % perPage()) + 1;
const sheetBlocks = (sheet = shown) => sheet ? model.blocks.slice(sheet.start, sheet.end) : model.blocks;
function laidBlocks(sheet = shown) {
  const slots = [...canvas.querySelectorAll('.panel-space')];
  const first = (sheet?.slot ?? 0) * perPage();
  return sheetBlocks(sheet).map(block => {
    const node = blocks.get(block.id);
    const held = node?.parentElement === canvas ? slots.find(slot => slot.dataset.spaceFor === block.id) : node;
    const box = node?.isConnected ? node.getBoundingClientRect() : { top: 0, bottom: 0 };
    return { id: block.id, column: Math.max(0, (Number(held?.closest('.column')?.dataset.column) || 0) - first), top: box.top, bottom: box.bottom,
      text: Boolean(node?.isConnected) && !isIsland(block), blank: isBlank(block),
      wide: spansPage(block) && node?.dataset.wide === 'true' };
  });
}

// A caret found outside every block goes to the end of the text of the column it is in, or of
// the page when it is in no column (columns.mjs caretHome).
function parkCaret() {
  const anchor = getSelection()?.anchorNode;
  const column = (anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement)?.closest?.('.column');
  const at = Number(column?.dataset.column) || 0;
  const home = blocks.get(caretHome(laidBlocks(at ? sheetAt(at) : shown), at ? pageColumn(at) : 0));
  if (home) placeCursor(home, home.textContent.length);
}

// The column under the pointer: the one clicked, or the nearest across a gutter.
function columnAt(event, node) {
  return (node ?? event.target).closest?.('.column') ?? [...canvas.querySelectorAll(':scope > .column')].find(col => {
    const r = col.getBoundingClientRect();
    return event.clientX >= r.left - 12 && event.clientX <= r.right + 12;
  }) ?? null;
}

// ---------- the page nodes stand on: across in thousandths of its width, and the lines they align to ----------
// The page things stand on, measured: the canvas's box on the screen (in the page's pixels), and
// within it the area of the columns in view (pageArea): where that begins and how wide it is.
function freeBox() {
  const area = pageArea() ?? { left: 0, top: 0, wide: 1, high: 1 };
  return { box: pageRect(canvas), left: area.left, top: area.top, wide: area.wide, high: area.high };
}
// The track (canvases.mjs FREE_UNITS) a point on the screen is over.
function cellAt(x) {
  const { box, left, wide } = freeBox();
  return { col: Math.max(1, Math.min(FREE_UNITS, Math.round((unscaled(x) - box.left - left) / wide * FREE_UNITS) + 1)) };
}
// The tracks a free node is drawn in (as the layout set them: layFree).
function drawnCell(node) {
  const col = Number(node?.dataset.track), span = Number(node?.dataset.tracks);
  return col ? { col, span: span || 1 } : null;
}
// A node's rectangle within the area things stand in.
function rectIn(node, { box, left, top } = freeBox()) {
  const r = pageRect(node);
  return { left: r.left - box.left - left, top: r.top - box.top - top, width: r.right - r.left, height: r.bottom - r.top };
}
// The box a node stands in as the layout put it, before it is turned (a turned node's rectangle
// on the screen is the one around it, which is larger): what a move and a place are of.
function laidRect(node, geo = freeBox()) {
  const zoom = Number(getComputedStyle(node).zoom) || 1;
  return { left: (Number(node.dataset.track) - 1) / FREE_UNITS * geo.wide, top: (Number.parseFloat(node.style.top) || 0) * zoom - geo.top,
    width: Number(node.dataset.tracks) / FREE_UNITS * geo.wide, height: node.offsetHeight * zoom };
}
// The lines a moved or sized node can come to rest on (guides.mjs): the page's, a soft grid's and
// those of the nodes that stay (not `moving`).
function freeLines(moving, geo = freeBox()) {
  const others = [...canvas.querySelectorAll(':scope > [data-free="true"]')]
    .filter(node => !node.hidden && !moving.has(node.dataset.blockId ?? node.dataset.panelId)).map(node => rectIn(node, geo));
  // (The columns of the page's text are lines too: a node set on one stands with the text.)
  // (The text block is a node too: its edges, its middle, and the edges of its columns.)
  const text = frameRect(frameNow(), geo);
  const offered = guideLines({ width: geo.wide, height: geo.high, grid: GRID, gap: Number.parseFloat(getComputedStyle(canvas).columnGap) || 0 }, [...others, text]);
  for (const node of canvas.querySelectorAll(':scope > .column')) for (const at of [node.offsetLeft - geo.left, node.offsetLeft - geo.left + node.offsetWidth]) offered.x.push({ at, of: 'node', from: text.top, to: text.top + text.height });
  return offered;
}
// The text block's rectangle on the page (within the area things stand in).
function frameRect(frame = frameNow(), geo = freeBox()) {
  return { left: frame.x * geo.wide, top: frame.at * geo.high, width: frame.w * geo.wide, height: frame.h * geo.high };
}
// A rectangle on the page as a text block's frame (canvases.mjs tidyFrame: null when it fills the page).
const frameFor = (rect, geo = freeBox()) => tidyFrame({ x: rect.left / geo.wide, w: rect.width / geo.wide, at: rect.top / geo.high, h: rect.height / geo.high });
// The lines the text block can come to rest on when it is moved or sized: the page's, the soft
// grid's and the free nodes' (not its own columns').
function frameLines(geo = freeBox()) {
  const others = [...canvas.querySelectorAll(':scope > [data-free="true"]')].filter(node => !node.hidden).map(node => rectIn(node, geo));
  return guideLines({ width: geo.wide, height: geo.high, grid: GRID, gap: Number.parseFloat(getComputedStyle(canvas).columnGap) || 0 }, others);
}
// The guides of the lines taken, drawn over the column while the node is held.
const guideLayer = document.createElement('div');
guideLayer.className = 'guide-layer';
guideLayer.dataset.overlay = 'true';
function showGuides(guides, geo = freeBox()) {
  if (!guides?.length) { guideLayer.remove(); return; }
  guideLayer.replaceChildren(...guides.map(guide => {
    const line = document.createElement('div');
    line.className = 'guide-line';
    line.dataset.axis = guide.axis;
    line.dataset.of = guide.of;
    const high = geo.high;
    if (guide.axis === 'x') Object.assign(line.style, { left: Math.round(geo.left + guide.at) + 'px', top: (guide.whole ? Math.round(geo.top) : Math.round(geo.top + guide.from)) + 'px', height: (guide.whole ? high : Math.round(guide.to - guide.from)) + 'px' });
    else Object.assign(line.style, { top: Math.round(geo.top + guide.at) + 'px', left: (guide.whole ? Math.round(geo.left) : Math.round(geo.left + guide.from)) + 'px', width: (guide.whole ? geo.wide : Math.round(guide.to - guide.from)) + 'px' });
    return line;
  }));
  if (guideLayer.parentElement !== canvas) canvas.append(guideLayer);
}
const clearGuides = () => guideLayer.remove();
// Where a node comes to rest that is let go with its top left at a point of the screen (x, y):
// drawn to a line near it, and the line shown. moving: the ids that move with it; lead: the one
// held. Returns its track and its height on the page (`at`, a share of it; at the nearest line of
// the text unless a line across took it).
function freeSpot(x, y, moving, lead) {
  const geo = freeBox();
  const node = standing(lead) ?? mounted.get(lead)?.node;
  if (!node?.isConnected) return null;
  // (x and y are of what is seen, the rectangle around it; its box is where it stands.)
  const seen = rectIn(node, geo);
  const laid = node.dataset.track ? laidRect(node, geo) : seen;
  const page = { width: geo.wide, height: geo.high };
  const asked = within({ left: unscaled(x) - geo.box.left - geo.left - (seen.left - laid.left), top: unscaled(y) - geo.box.top - geo.top - (seen.top - laid.top), width: laid.width, height: laid.height }, page);
  // (With the guides off, in Settings, it goes exactly where it is let go.)
  const { rect, guides } = config.alignGuides === false ? { rect: asked, guides: [] } : snapMove(asked, freeLines(new Set(moving), geo), SNAP / scale());
  const rest = within(rect, page);
  showGuides(guides, geo);
  const step = config.fontSize * config.lineHeight * stretch();
  const top = guides.some(guide => guide.axis === 'y') ? rest.top : Math.round(rest.top / step) * step;
  return { track: Math.max(1, Math.min(FREE_UNITS, Math.round(rest.left / geo.wide * FREE_UNITS) + 1)), at: Math.max(0, Math.min(1, Math.round(top / geo.high * 10000) / 10000)) };
}
// Where a side that is dragged comes to rest: the edge between tracks (0 to FREE_UNITS) nearest
// the pointer, drawn to a line near it. node: the one sized (the guide runs beside it).
function freeEdge(x, moving, node) {
  const geo = freeBox();
  const own = rectIn(node, geo);
  const at = Math.max(0, Math.min(geo.wide, unscaled(x) - geo.box.left - geo.left));
  const { rect, guides } = config.alignGuides === false ? { rect: { left: at }, guides: [] }
    : snapSide({ left: at, top: own.top, width: geo.wide, height: own.height }, 'left', freeLines(new Set(moving), geo), SNAP / scale(), 0);
  showGuides(guides, geo);
  return Math.max(0, Math.min(FREE_UNITS, Math.round(rect.left / geo.wide * FREE_UNITS)));
}

// A point of the screen is on the page and beside its text block: on open space.
function besideText(point) {
  const geo = freeBox();
  if (!pageArea()) return false;
  const x = unscaled(point.x) - geo.box.left - geo.left, y = unscaled(point.y) - geo.box.top - geo.top;
  if (x < 0 || x > geo.wide || y < 0 || y > geo.high) return false;
  const text = frameRect(frameNow(), geo);
  return x < text.left || x > text.left + text.width || y < text.top || y > text.top + text.height;
}
// Where blocks of the text stand on the page as it shows them, as free nodes would: what one
// lifted out of the text starts from (placements.mjs: track, span, at).
function textPlaces(ids) {
  const geo = freeBox();
  return ids.map(id => {
    const node = blocks.get(id);
    if (!node?.isConnected) return null;
    const rect = rectIn(node, geo);
    const span = Math.max(FREE_UNITS / 40, Math.min(FREE_UNITS, Math.round(rect.width / geo.wide * FREE_UNITS)));
    return { id, track: Math.max(1, Math.min(FREE_UNITS - span + 1, Math.round(rect.left / geo.wide * FREE_UNITS) + 1)), span, at: Math.max(0, Math.min(1, Math.round(rect.top / geo.high * 10000) / 10000)) };
  }).filter(Boolean);
}
// Where a height on the screen is on the page, as a share of its height, at the nearest line of
// the text.
function columnPlaceAt(y) {
  const step = config.fontSize * config.lineHeight * stretch();
  const tall = pageCapacity();
  const geo = freeBox();
  const line = Math.max(0, Math.round((unscaled(y) - geo.box.top - geo.top) / step));
  return Math.max(0, Math.min(1, Math.round(line * step / tall * 1000) / 1000));
}

// The node a block stands on the page as: its own, or the box of the text block of several it is in.
const standing = id => { const node = blocks.get(id); return node?.parentElement?.classList.contains('text-flow') ? node.parentElement.parentElement : node; };
// Where a free node is as the page shows it (placements.mjs): the
// track it starts in, how many it is wide, and where its top is. What a move starts from: a node
// with no place of its own, or pushed down under another, moves from where it is seen.
function displayedPlace(id) {
  const block = findBlock(model, id).block;
  const panel = block ? null : panelById(id);
  const node = block ? standing(id) : mounted.get(id)?.node;
  const drawn = node?.isConnected && node.dataset.free ? drawnCell(node) : null;
  if (!drawn || (!block && !panel)) return null;
  // (own: where it was put: the page may show it lower, pushed down under another. Seen exactly,
  // not at the nearest line: a move is by as much as it is seen to move.)
  const own = authored(block ? 'block' : 'panel', block ?? panel, layoutOfRecord(block ? 'block' : 'panel', block ?? panel));
  const geo = freeBox();
  return { id, kind: block ? 'block' : 'panel', track: drawn.col, span: drawn.span, at: Math.round(laidRect(node, geo).top / geo.high * 10000) / 10000, own: { track: own.track, at: own.at },
    anchored: Boolean(panel?.placement.kind === 'page' && panel.placement.blockId) };
}

// A plain click on the bare page, beside or below the text: the caret goes into the block at the
// click, or a new block is made after the text that comes before the click (columns.mjs
// columnClick), and the layout puts it at the first place it fits. Reading, a click beside text
// is only a click: writing starts where there is none.
// fresh: always a new block there (New ▸ Text), never the caret into one that is there.
function writeTarget(event, { fresh = false } = {}) {
  const viewColumn = Number(columnAt(event)?.dataset.column) || 0;
  if (!viewColumn) return null;
  const sheet = sheetAt(viewColumn);
  const column = pageColumn(viewColumn);
  const laid = laidBlocks(sheet);
  const here = laid.filter(block => block.column === column);
  const emptySpot = !here.some(block => event.clientY >= block.top - 6 && event.clientY <= block.bottom + 6);
  if (!editing && !emptySpot && here.some(block => !block.blank)) return null;
  // On the empty page after the last (New page) the text goes on at the end of the chapter.
  if (sheet.blank) return { before: null, next: newBlock() };
  // New ▸ Text: a free block where it was right-clicked, after what the page holds.
  if (fresh) {
    const next = putInCanvas(newBlock(), sheet.canvas ?? '');
    const { col } = cellAt(event.clientX);
    Object.assign(next, withTracks('block', next, col, Math.min(FREE_SPAN, FREE_UNITS - col + 1)));
    next.at = columnPlaceAt(event.clientY);
    return { beforeId: sheet.next ?? null, next };
  }
  const found = columnClick(laid, column, event.clientY);
  if (found.caret && !fresh) {
    const node = blocks.get(found.caret);
    if (!node?.isConnected) return null;
    const offset = found.at === 'start' ? 0 : found.at === 'end' ? length(readRuns(node)) :
      offsetAtPoint(node, { x: event.clientX, y: event.clientY });
    return { point: logicalPoint(found.caret, offset) };
  }
  // The new block is in the canvas the page is of.
  const next = putInCanvas(newBlock(), sheet.canvas ?? '');
  // Save the passage before which the new text goes.
  const order = sheetBlocks(sheet).map(block => block.id);
  const before = (fresh && found.caret ? order[order.indexOf(found.caret) + 1] : order[found.insert]) ?? sheet.next ?? null;
  return { before: before && logicalPoint(before, 0), next };
}

// A click on the bare page makes nothing new: it puts the caret into a block that is there (an
// empty line, as a new canvas has), and otherwise only ends writing. New text is made with the page
// menu (New ▸ Text, at the place right-clicked) or Enter at the end of a block.
function writeInColumn(event) {
  if (!writable() || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const selection = getSelection();
  if (selection?.rangeCount && !selection.isCollapsed) return;
  const target = writeTarget(event);
  if (target?.point) { writeAtTarget(target); return; }
  // A new page nothing is written on yet (newPage) is that one empty line: a click on the page
  // keeps it, with the caret in it. (Dropped, the view would go back to the page before.)
  if (pendingSpot && pendingSpot.block.canvas && !canvasIds(model.blocks).includes(pendingSpot.block.canvas)) {
    const node = blocks.get(pendingSpot.block.id);
    if (node?.isConnected) {
      if (!editing) startEditing(node);
      if (editing) placeCursor(node, 0);
      return;
    }
  }
  if (pendingSpot) { pendingSpot = null; render(); }
  if (editing) stopEditing();
}

function writeAtTarget(target) {
  if (!writable() || !target) return;
  if (target.point) {
    const place = pointAt(...target.point);
    const node = place && blocks.get(place.block.id);
    if (!node?.isConnected) return notice('The writing position moved. Open the menu again.');
    if (!editing) startEditing(node);
    if (!editing) return;
    placeCursor(node, place.offset);
    lastEdit = place.block.id;
    return;
  }
  const { next } = target;
  const anchor = target.before && pointAt(...target.before);
  // (beforeId: the block it goes before, named, not found from a point.)
  const before = target.beforeId ?? anchor?.block.id ?? null;
  if (target.before && !anchor) return notice('The writing position moved. Open the menu again.');
  lastEdit = next.id;
  const insert = state => {
    // (Put into a column: the others' columns are written out first, so they stay in theirs.)
    const index = before ? state.blocks.findIndex(block => block.id === before) : state.blocks.length;
    if (index === -1) return false;
    state.blocks.splice(index, 0, structuredClone(next));
    return true;
  };
  pendingSpot = { block: next, before, insert };
  render(null);
  startEditing(blocks.get(next.id));
}

// Inputs inside panels fire their own input events; only edits to the host itself are block edits.
function onBeforeInput(event) {
  // The page is the editing host; a paste is announced at the element holding the selection.
  const host = event.target.closest?.('input, textarea, select, [contenteditable="true"], .panel');
  if (!canvas.contains(event.target) || (host && host !== canvas)) return;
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
  const effect = inputEffect(type, marks.map(mark => mark.id));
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
    if (effect.across?.mark) { formats.key(effect.across.mark); return; }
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
  lastEdit = next.at(-1).id;
  const done = queueOperation(state => {
    const old = findBlock(state, previous.id);
    if (!equal(old.block, previous)) return false;
    old.list.splice(old.index, 1, ...structuredClone(next));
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
    let report = { blocks: [], text: '' };
    if (s?.rangeCount && !s.isCollapsed) {
      // What the highlight covers of each block it reaches. An end of it may lie outside every
      // block (a drag begun beside a paragraph, in the bare column): the block is then taken
      // from its first character, or to its last.
      const range = s.getRangeAt(0);
      report.blocks = [...canvas.querySelectorAll('.block[data-block-id]')].filter(node => range.intersectsNode(node)).map(node => ({
        id: node.dataset.blockId,
        start: node.contains(range.startContainer) ? cursorOffset(range.startContainer, range.startOffset, node) : 0,
        end: node.contains(range.endContainer) ? cursorOffset(range.endContainer, range.endOffset, node) : node.textContent.length,
      })).filter((block, index, all) => block.end > block.start || all.length === 1);
      if (report.blocks.length) report.text = s.toString().slice(0, 16000);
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

}

const KINDS = [['Text', 'paragraph'], ['Title', 'heading1'], ['Heading', 'heading2'], ['List', 'listItem'], ['Code', 'code']];
const ALIGNS = [['Left', 'left'], ['Center', 'center'], ['Right', 'right']];
const formats = formatActions({
  target: selectedBlocks, editing: () => editing, readRuns, changeBlock, canvas, intend,
});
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
// Whether blocks span both columns of their page (columns.mjs spansPage).
function setSpan(ids, wide) {
  const wanted = new Set(ids);
  // Their heights were measured at the other width.
  for (const id of wanted) heights.delete(id);
  intend({ label: 'layout' });
  queueOperation(state => {
    let changed = false;
    for (const block of state.blocks) {
      if (!wanted.has(block.id) || (spansPage(block) === wide && !(isTable(block) && !wide && block.span !== 1))) continue;
      // (A table kept to one column says so: without a span it takes the columns its width needs.)
      if (wide) block.span = 2; else if (isTable(block)) block.span = 1; else delete block.span;
      // A picture given more room than itself stands in the middle of it, unless it was aligned.
      if (wide && isImage(block) && (block.align ?? 'left') === 'left') block.align = 'center';
      changed = true;
    }
    return changed;
  }, true);
}
// How many columns blocks of text set their own text in (1: none of its own).
function setTextColumns(ids, count) {
  intend({ label: 'layout' });
  for (const id of ids) heights.delete(id);
  queueOperation(state => {
    let changed = false;
    for (const block of state.blocks) {
      if (!ids.includes(block.id) || (block.columns ?? 1) === count) continue;
      if (count > 1) block.columns = count; else delete block.columns;
      changed = true;
    }
    return changed;
  }, true);
}
const spanEntry = node => {
  // A free block is as wide as it is made; one of text can set its text in columns of its own.
  if (node.dataset.free) {
    const block = findBlock(model, node.dataset.blockId).block;
    if (!block || ['image', 'table', 'math', 'code'].includes(block.kind)) return [];
    const ids = nodeSelection?.has(block.id) ? chosenBlockIds() : [block.id];
    return [{ row: [1, 2, 3, 4].map(count => ({ label: count === 1 ? '1 column' : String(count), run: () => setTextColumns(ids, count), current: (block.columns ?? 1) === count })) }];
  }
  if (perPage() < 2) return [];
  // (As it shows: a table with no span of its own may be laid across the columns.)
  const wide = spansPage(findBlock(model, node.dataset.blockId).block) || node.parentElement === canvas;
  return [{ label: wide ? 'Keep to one column' : 'Span both columns', run: ({ node: target }) => setSpan([target.dataset.blockId], !wide) }];
};
// Up and down between a block that spans the page and the text above and below it. The
// spanning block is laid over the columns, outside them, so the browser's own caret does not
// find the way: from the last line of a block the caret goes into the next block of the text,
// and from the first line into the one before, when either of the two spans the page.
function crossSpan(event) {
  const down = event.key === 'ArrowDown';
  if (!editing || (!down && event.key !== 'ArrowUp') || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
  const selection = getSelection();
  const node = currentBlock();
  if (!selection?.rangeCount || !node || islandNode(node)) return false;
  const match = findBlock(model, node.dataset.blockId);
  const other = match.list?.[match.index + (down ? 1 : -1)];
  const across = block => spansPage(block);
  if (!other || isIsland(other) || !(across(match.block) || across(other))) return false;
  const target = blocks.get(other.id);
  if (!target?.isConnected) return false;
  const k = scale();
  const inner = item => {
    const style = getComputedStyle(item);
    const box = item.getBoundingClientRect();
    const line = (Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.4 || 20) * k;
    return { top: box.top + (Number.parseFloat(style.paddingTop) || 0) * k, bottom: box.bottom - (Number.parseFloat(style.paddingBottom) || 0) * k, left: box.left, line };
  };
  const here = inner(node);
  // With words selected (a double click in a block being written in selects one) the arrow
  // leaves from the end of them it points to, as it does within a column.
  const range = selection.getRangeAt(0).cloneRange();
  if (!range.collapsed) { if (!node.contains(range.startContainer) || !node.contains(range.endContainer)) return false; range.collapse(!down); }
  const caret = range.getClientRects()[0] ?? null;
  // No caret rectangle (an empty block): it is on the block's only line.
  if (caret && (down ? here.bottom - caret.bottom > here.line * .6 : caret.top - here.top > here.line * .6)) return false;
  if (!caret && here.bottom - here.top > here.line * 1.5) return false;
  const there = inner(target);
  event.preventDefault();
  placeCursor(target, offsetAtPoint(target, { x: caret?.left ?? here.left, y: down ? there.top + there.line / 2 : there.bottom - there.line / 2 }));
  lastEdit = other.id;
  return true;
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
const colourSelection = color => styleSelection('color', color);
// The same for the size and the font of the text selected (text-styles.mjs): key, and its name
// ('' for the block's own).
function styleSelection(key, value) {
  const ends = selectionEnds();
  const ranges = selectedRanges();
  if (!ends || !ranges.length) return;
  for (const { node, runs, from, to } of ranges) {
    heights.delete(node.dataset.blockId);
    const next = styleRuns(runs, from, to, key, value);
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
// Text size and Font in the page menu: the names a run can take, the selection's checked (none
// when it is mixed).
function typeEntries(wrap = run => run) {
  const ranges = selectedRanges().filter(({ from, to }) => from < to);
  if (!ranges.length) return [];
  const mark = (on, label) => (on ? '✓ ' : '\u2003') + label;
  const title = name => (name ? name[0].toUpperCase() + name.slice(1) : 'Default');
  return [['size', 'Text size'], ['font', 'Font']].map(([key, label]) => {
    const found = new Set(ranges.map(({ runs, from, to }) => styleOf(runs, from, to, key)));
    const current = found.size === 1 ? [...found][0] : null;
    return { label, submenu: ['', ...RUN_STYLES[key]].map(name => ({ label: mark(current === name, title(name)), run: wrap(() => styleSelection(key, name)) })) };
  });
}
function editLink() {
  const node = currentBlock();
  const initial = node && selectionFor(node);
  if (!initial || initial[0] === initial[1]) { notice('Select text within one paragraph to add a link'); return; }
  const sourceId = node.dataset.blockId;
  const restore = captureMenuTarget([node], logicalPoint(sourceId, initial[0]), logicalPoint(sourceId, initial[1]));
  const present = readRuns(node).find(run => run.link)?.link ?? '';
  form('Edit link', [{ key: 'url', label: 'Address', required: false, value: present }], ({ url }) => {
    const current = restore(false);
    if (!current || current.node !== current.endNode) throw Error('The selected passage changed. Select the text again.');
    const { node, offset, endOffset } = current;
    const href = url.trim() ? linkUrl(url.trim()) : '';
    if (url.trim() && !href) throw Error('Use an HTTP, HTTPS, or mailto address');
    const source = readRuns(node);
    const [before, suffix] = splitRuns(source, offset);
    const [selected, after] = splitRuns(suffix, endOffset - offset);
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
  if (!container || !node.contains(container)) return length(readRuns(node));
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
function editFormula(node, atom, offset) {
  const display = node.dataset.kind === 'math';
  const current = display ? plainText(findBlock(model, node.dataset.blockId).block ?? { runs: [] }) : atom.dataset.tex;
  // Which run the clicked formula is: the one that starts where the atom starts.
  const before = display ? 0 : offset ?? cursorOffset(atom.parentNode, [...atom.parentNode.childNodes].indexOf(atom), node);
  const restore = captureMenuTarget([node], logicalPoint(node.dataset.blockId, before));
  form('Formula', [{ key: 'tex', label: 'TeX', multiline: true, value: current }], ({ tex }) => {
    const target = restore(false);
    if (!target) throw Error('The formula moved or changed. Open it again.');
    const { node, offset } = target;
    const source = tex.trim();
    if (!source) throw Error('Enter the formula in TeX, for example e^{i\\pi} + 1 = 0');
    if (display) { changeBlock(node, [], { tex: source }); render(); return; }
    const runs = readRuns(node);
    let at = 0;
    const run = runs.find(run => { const here = at === offset && run.marks?.includes('math'); at += run.text.length; return here; });
    if (!run) throw Error('The formula changed. Open it again.');
    run.text = source;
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
  const restore = captureMenuTarget([node], logicalPoint(node.dataset.blockId, at));
  form(inline ? 'Inline formula' : 'Formula', [{ key: 'tex', label: 'TeX', multiline: true }], ({ tex }) => {
    const source = tex.trim();
    if (!source) throw Error('Enter the formula in TeX, for example \\frac{a}{b}');
    const current = restore(false);
    if (!current) throw Error('The block moved or changed. Open the menu again.');
    const { node, offset } = current;
    if (inline) {
      const [head, tail] = splitRuns(readRuns(node), offset);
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
      old.list.splice(old.index + 1, 0, structuredClone(next));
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
    old.list.splice(old.index + 1, 0, structuredClone(next));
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
    old.list.splice(old.index, 1);
    if (!old.list.length) old.list.push(structuredClone(filler));
    return true;
  }, true);
}
// Go to the end of the page's writing: its last block if that is empty, otherwise a new one.
// (The end of the chapter's writing: the view follows to the page that holds it.)
function writeAtEnd() {
  const last = model.blocks.at(-1);
  // The view follows to the sheet that holds it (render() shows the sheet of the block written in).
  if (last && isBlank(last)) { lastEdit = last.id; if (!blocks.get(last.id)?.isConnected) render(); startEditing(blocks.get(last.id)); return; }
  const next = newBlock();
  lastEdit = next.id;
  const done = queueOperation(state => {
    state.blocks.push(structuredClone(next));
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
    const binding = entry.id ? hint(entry.id) : entry.hint;
    if (binding) node.append(element('kbd', 'quiet', binding));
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
  const y = unscaled((node ? node.getBoundingClientRect().bottom : event.clientY) - rect.top) + column.scrollTop;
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
  const id = node.dataset.blockId;
  const restore = captureMenuTarget([node], logicalPoint(id, found.start), logicalPoint(id, found.end));
  const replace = text => {
    if (!restore()) return;
    history.seal();
    intend({ label: 'spelling' });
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

// Save logical addresses and the affected blocks while the menu owns focus.
function captureMenuTarget(nodes, start, end = start) {
  const owner = { bookId: model.bookId, chapterId: model.chapterId };
  const ids = [...new Set(nodes.map(node => node.dataset.blockId))];
  const expected = ids.map(id => structuredClone(findBlock(model, id).block));
  return (restoreSelection = true) => {
    const current = writable() && owner.bookId === model.bookId && owner.chapterId === model.chapterId && model;
    const order = current && current.blocks.map(block => block.id);
    const first = order && order.indexOf(ids[0]);
    if (!current || !equal(order.slice(first, first + ids.length), ids) || ids.some((id, index) => !equal(findBlock(current, id).block, expected[index]))) {
      notice('The selected content changed. Open the menu again.');
      return null;
    }
    const points = [start, end].map(point => point && pointAt(...point));
    const places = points.map(point => point && blocks.get(point.block.id));
    if (!places.every(place => place?.isConnected)) {
      notice('The selected content is off the page. Open the menu again.');
      return null;
    }
    if (restoreSelection) selectAcross(places[0], points[0].offset, places[1], points[1].offset);
    return { node: places[0], endNode: places[1], nodes: restoreSelection ? selectedBlocks() : places, offset: points[0].offset, endOffset: points[1].offset };
  };
}

function selectionExport(target) {
  if (!target) return null;
  const [first, last] = [target.start, target.end].map(([blockId, offset]) => ({ blockId, offset }));
  const range = { start: first, end: last };
  const { bookId, chapterId } = model;
  let expected;
  try { expected = structuredClone(selectionBlocks(model.blocks, range)); }
  catch { return null; }
  const resolveSelection = async () => {
    await flush();
    if (saving || queue.length) throw Error('Wait for canvas edits to finish saving, then try again.');
    if (!writable() || model.bookId !== bookId || model.chapterId !== chapterId ||
        !equal(selectionBlocks(model.blocks, range), expected))
      throw Error('The selected content changed. Capture the selection again.');
    return { chapterId, selection: { ...range, bookId, revision } };
  };
  return () => exportDocument({ what: 'selection', resolveSelection, setModal });
}

// ---------- New ▸ and Widget ▸: something new at the place right-clicked ----------
// The widgets the book has (widget.list { book }), asked for as the menu opens.
let bookWidgets = [];
// Where a new block goes for a right-click: as a click there would write (writeTarget). Its
// canvas is the place's.
function newEntries(event) {
  const spot = writeTarget(event, { fresh: true });
  const viewColumn = Number(columnAt(event)?.dataset.column) || 0;
  const entries = [];
  if (spot) {
    entries.push({ label: 'New', submenu: [
      { label: 'Text', run: () => writeAtTarget(spot) },
      { label: 'Image…', run: () => pickImage(src => insertAtSpot(spot, { id: crypto.randomUUID(), kind: 'image', align: 'left', runs: [], src })) },
    ] });
  }
  // Another view of a widget of the book: the same widget, its state shared (widget.mount).
  const place = viewColumn ? boxPlace(viewColumn, event.clientY) : null;
  const freeSpotOf = viewColumn && columnAt(event)
    ? { place: { x: Math.min(75, Math.round((cellAt(event.clientX).col - 1) / FREE_UNITS * 100)), width: 25, y: Math.round(columnPlaceAt(event.clientY) * 100) } } : null;
  if (place && bookWidgets.length) {
    entries.push({ label: 'Widget', submenu: bookWidgets.slice(0, 24).map(widget => ({
      label: widget.title || 'Untitled widget',
      // (Where it was right-clicked, a quarter of the page wide: a box in hundredths of the page,
      // canvas-places.cjs.)
      run: () => call('widget.mount', freeSpotOf ? { panelId: widget.panelId, ...freeSpotOf } : { panelId: widget.panelId, placement: { blockId: place.placement.blockId, flow: place.placement.flow ?? 'after', ...(Number.isFinite(place.placement.rank) ? { rank: place.placement.rank } : {}) } }).catch(notice),
    })) });
  }
  return entries;
}
// The columns this page's text is set in (the canvas's own; the book's, in Settings, where it has
// none): the one setting of the text that flows. One step to undo.
function canvasLayoutEntry() {
  const columns = layoutOf().columns ?? PER_PAGE;
  return { row: [1, 2, 3, 4].map(count => ({ label: count === 1 ? 'Text in 1 column' : String(count), current: columns === count, run: () => setCanvasLayout(viewCanvas, { columns: count }) })) };
}
// The text block back to the whole page, when it was put somewhere.
function fillPageEntry() {
  return layoutOf().frame ? [{ label: 'Text block fills the page', run: () => setCanvasLayout(viewCanvas, { frame: null }) }] : [];
}
// Put a new block at a spot a click works out (writeTarget): where its new line would go.
function insertAtSpot(spot, block) {
  let before = null;
  let like = spot.next ?? null;
  if (spot.point) {
    // (The spot is an empty line that would take the caret: the block goes after it.)
    const at = pointAt(...spot.point);
    if (!at) return notice('The place moved. Open the menu again.');
    const order = model.blocks.map(item => item.id);
    before = order[order.indexOf(at.block.id) + 1] ?? null;
    like = at.block;
  } else before = spot.beforeId ?? (spot.before ? pointAt(...spot.before)?.block.id ?? null : null);
  const ids = canvasIds(model.blocks);
  const canvasId = like?.canvas ?? (spot.point ? ids[model.blocks.indexOf(like)] : '') ?? '';
  putInCanvas(block, canvasId);
  // (Where it was asked for, as New ▸ Text would stand there: a free block. writeTarget.)
  if (spot.next?.place) { block.place = spot.next.place; if (Number.isFinite(spot.next.at)) block.at = spot.next.at; }
  intend({ label: 'insert' });
  queueOperation(state => {
    const index = before ? state.blocks.findIndex(item => item.id === before) : state.blocks.length;
    state.blocks.splice(index === -1 ? state.blocks.length : index, 0, structuredClone(block));
    return true;
  }, true);
  showBlock(block.id, null, false);
}
// A picture file chosen by the user, as a data URL.
function pickImage(done) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml' });
  input.onchange = () => {
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => notice('The picture could not be read');
    reader.readAsDataURL(file);
  };
  input.click();
}

function openPageMenu(event, node) {
  const place = placeAt(event, node);
  const s = getSelection();
  const range = s?.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null;
  const inSelection = range && [...range.getClientRects()].some(rect =>
    event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom);
  // (Nodes selected on the canvas, the one right-clicked among them: what the menu acts on.)
  const selectedNodes = nodeSelection.has(node?.dataset.blockId ?? node?.dataset.echoOf ?? '') ? nodeSelection.ids().filter(id => findBlock(model, id).block).map(id => blocks.get(id)).filter(item => item?.isConnected) : [];
  const chosen = selectedNodes.length ? selectedNodes : inSelection ? selectedBlocks() : [];
  const point = { x: event.clientX, y: event.clientY };
  const link = event.target.closest?.('.block a')?.href;
  const formula = node && node.dataset.kind !== 'math' ? event.target.closest?.('.math') : null;
  const offset = islandNode(node) ? 0 : formula
    ? cursorOffset(formula.parentNode, [...formula.parentNode.childNodes].indexOf(formula), node)
    : node && offsetAtPoint(node, point);
  const picked = node && logicalPoint(node.dataset.blockId, offset);
  const selected = chosen.length && selectionNow();
  const restore = selected ? captureMenuTarget(chosen, selected.start, selected.end) : node && captureMenuTarget([node], picked);
  const withTarget = run => () => { const target = restore?.(); if (target) return run(target); };
  const exportSelection = selectionExport(selected);
  const allText = chosen.every(choice => !islandNode(choice));
  const sections = [];
  if (chosen.length) {
    const marks = formats.entries(chosen, () => restore()?.nodes);
    sections.push([
      ...(marks.length ? [{ row: marks }] : []),
      ...(allText && chosen.every(colourable) ? colourRow().map(row => ({ ...row, swatches: row.swatches.map(swatch => ({ ...swatch, run: withTarget(swatch.run) })) })) : []),
      ...(allText && chosen.every(colourable) ? typeEntries(withTarget) : []),
      ...(chosen.length === 1 && colourable(chosen[0]) ? [{ label: 'Link…', run: withTarget(editLink) }] : []),
      { label: 'Copy', run: withTarget(copySelection) },
      ...(exportSelection ? [{ label: 'Export selection…', run: exportSelection }] : []),
    ]);
    sections.push([
      ...(allText ? [{ row: KINDS.map(([label, kind]) => ({ label, run: withTarget(({ nodes }) => setKind(nodes, kind)), current: chosen.every(item => item.dataset.kind === kind) })) }] : []),
      { row: ALIGNS.map(([label, align]) => ({ label, run: withTarget(({ nodes }) => setAlign(nodes, align)), current: chosen.every(item => item.dataset.align === align) })) },
    ]);
    if (selectedNodes.length) sections.push([
      ...(selectedNodes.length === 1 ? spanEntry(selectedNodes[0]) : [{ label: 'Span both columns', run: () => setSpan(selectedNodes.map(item => item.dataset.blockId), true) }, { label: 'Keep to one column', run: () => setSpan(selectedNodes.map(item => item.dataset.blockId), false) }]),
      { label: nodeSelection.ids().length > 1 ? 'Delete ' + nodeSelection.ids().length + ' nodes' : 'Delete', run: () => deleteNodes(nodeSelection.ids()) },
    ]);
    if (editing) sections.push([{ label: 'Done editing', run: stopEditing, hint: 'Esc' }]);
  } else if (islandNode(node)) {
    sections.push([
      ...(node.dataset.kind === 'math' ? [{ label: 'Edit formula…', run: withTarget(({ node }) => editFormula(node)) }, { label: 'Copy TeX', run: withTarget(({ node }) => copyText(node.dataset.tex ?? '')) }] : []),
      ...(node.dataset.kind === 'table' ? tableEntries(node, event.target, { model: () => model, findBlock, queueOperation }).map(entry => ({ ...entry, run: withTarget(entry.run) })) : []),
      { label: 'Insert below', run: withTarget(({ node }) => insertBelow(node)) },
      { row: ALIGNS.map(([label, align]) => ({ label, run: withTarget(({ node }) => setAlign([node], align)), current: node.dataset.align === align })) },
      ...spanEntry(node).map(entry => ({ ...entry, run: withTarget(entry.run) })),
      { label: 'Delete', run: withTarget(({ node }) => removeBlock(node)) },
    ]);
    if (node.dataset.blockId) sections.push(nodeEntries(node.dataset.blockId));
    sections.push([canvasLayoutEntry(), ...fillPageEntry()]);
  } else if (node) {
    sections.push([
      editing ? { label: 'Done editing', run: stopEditing, hint: 'Esc' } : { label: 'Edit', run: withTarget(({ node, offset }) => { startEditing(node); placeCursor(node, offset); }), hint: 'double-click' },
      { label: 'Insert below', run: withTarget(({ node }) => insertBelow(node)) },
      ...(formula ? [{ label: 'Edit formula…', run: withTarget(({ node, offset }) => editFormula(node, formula, offset)) }] : []),
      { label: editing ? 'Insert formula here…' : 'Insert formula below…', run: withTarget(({ node }) => insertFormula(node, editing)) },
      ...(link ? [{ label: 'Open link', run: withTarget(() => addPanel('browser', { url: link }, undefined, place)) }] : []),
    ]);
    const spelling = spellingEntries(node, point);
    if (spelling.length) sections.push(spelling);
    const marks = editing ? formats.entries([node], () => restore()?.nodes) : [];
    sections.push([
      ...(marks.length ? [{ row: marks }] : []),
      { row: KINDS.map(([label, kind]) => ({ label, run: withTarget(({ node }) => setKind([node], kind)), current: node.dataset.kind === kind })) },
      { row: ALIGNS.map(([label, align]) => ({ label, run: withTarget(({ node }) => setAlign([node], align)), current: node.dataset.align === align })) },
      ...spanEntry(node).map(entry => ({ ...entry, run: withTarget(entry.run) })),
    ]);
    sections.push([
      { label: 'Copy text', run: withTarget(({ node }) => copyText(node.textContent)) },
      { label: 'Delete', run: withTarget(({ node }) => removeBlock(node)) },
      { label: 'Export…', run: withTarget(({ node }) => exportDocument({ what: 'page', page: pageOf(node.dataset.blockId) || renderedPage(), setModal })) },
    ]);
    if (node?.dataset.blockId) sections.push(nodeEntries(node.dataset.blockId));
    sections.push([{ label: 'Browser…', run: () => openBrowserOverlay({ form, setModal }) }, canvasLayoutEntry(), ...fillPageEntry()]);
  } else {
    sections.push([
      ...(editing ? [{ label: 'Done editing', run: stopEditing, hint: 'Esc' }] : []),
      ...newEntries(event),
      { label: 'New page', run: () => newPage() },
      canvasLayoutEntry(),
      ...fillPageEntry(),
      { label: 'Export…', run: () => exportDocument({ what: 'page', page: renderedPage(), setModal }) },
    ]);
    // The browser over the window, with tabs, recording what it does from the start; or one placed on the page.
    sections.push([
      { label: 'Browser…', run: () => openBrowserOverlay({ form, setModal }) },
      { label: 'Insert here', submenu: [{ label: 'Browser panel…', run: () => openBrowser(place) }] },
    ]);
    sections.push([
      { title: 'Work' },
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

// New page: a new canvas after the one showing (canvases.mjs). Where nothing can be written, the
// view turns to an empty page after the last, as a place to look at.
function newPage() {
  if (!writable()) {
    if (!queueOperation(state => { state.blank = true; return true; }, false, false)) return;
    stopEditing();
    lastEdit = null;
    render();
    return;
  }
  // A new canvas (canvases.mjs), after the one showing: a fresh, empty page whose text never
  // flows back onto the pages before. Nothing is written until something is typed in it.
  const runs = canvasRuns(model.blocks);
  const here = runs.findIndex(run => run.id === (shown?.canvas ?? ''));
  const after = runs[here + 1] ?? null;
  // The canvas after this one is an empty one already: it is where writing goes.
  if (after && after.to - after.from === 1 && isBlank(model.blocks[after.from]) && !isIsland(model.blocks[after.from])) {
    const id = model.blocks[after.from].id;
    jump(id);
    const node = blocks.get(id);
    if (!node?.isConnected) return;
    if (!editing) startEditing(node);
    if (editing) { placeCursor(node, 0); lastEdit = id; }
    return;
  }
  writeAtTarget({ beforeId: after ? model.blocks[after.from].id : null, next: putInCanvas(newBlock(), newCanvasId()) });
}

// Show the page that holds a block. The place the reader is at is the document's (blockId): it
// is saved as such, so the host, and every assistant asking where the user is, has the page the
// user is looking at. brought: the window was taken there (an agent pointed at something on it,
// an undo showed where its change was), not turned there by the user: the place changes all the
// same, but it is not a step of the user's to undo. A book that cannot be written to (locked)
// turns in this window only.
function jump(at, bookmark = null, brought = false) {
  const prior = shown;
  viewBlock = at;
  viewRest = null;
  lastEdit = null;
  if (model.blank || (model.blockId ?? null) !== (at ?? null)) {
    queueOperation(state => { delete state.blank; state.blockId = at; return true; }, false, !brought);
  }
  if (!prior || prior.blank || prior.rest || pageOf(at) !== pageNumberOf(prior)) render(bookmark);
}
// Show the page that holds a block.
function showBlock(id, bookmark = null, brought = true) {
  if (findBlock(model, id).block) jump(id, bookmark, brought);
}
// Turn to the page before or after the one showing (-1, 1).
function turnSheet(by) {
  if (!shown) return;
  // By a whole canvas: to the leftmost sheet of the next (or the previous) one.
  const groups = screensOf(sheets);
  const at = groups.findIndex(group => group.includes(shown));
  const next = groups[Math.max(0, Math.min(groups.length - 1, at + by))]?.[0];
  if (next && next !== shown && next.rest) showRest(next);
  else if (next && next !== shown && !next.blank) jump(next.first, null, false);
}
// Show a page that holds only the rest of text blocks begun on the page before it.
function showRest(sheet) {
  stopEditing();
  viewRest = { canvas: sheet.canvas ?? '', n: sheet.rest };
  lastEdit = null;
  render();
}

// What the footer controls (chapters.mjs) need of this window.
const footer = {
  showMenu: (...args) => showMenu(...args), closeMenu: () => closeMenu(), setModal: shown => setModal(shown),
  model: () => model, page: () => renderedPage(), pages: () => screensOf(sheets).length,
  // The blocks the page showing holds (for moving it to another chapter).
  pageBlocks: () => screensOf(sheets).find(group => group.includes(shown))?.flatMap(sheet => sheet.source.blocks.slice(sheet.start, sheet.end).map(block => block.id)) ?? [],
  // The revision the view was read at, when nothing here is waiting to be saved.
  revision: () => queue.length || saving ? undefined : revision,
  panelsIn: chapterId => chapterId === model.chapterId ? model.panels.filter(panel => panel.placement.kind === 'page').length : undefined,
};

function renderPages() {
  const pages = get('pages').querySelector('ol');
  pages.replaceChildren();
  renderFooter(model, footer);
  if (model.locked) { get('page-boundary')?.remove(); return; }
  // The runs whose panels are on the text, by the block each is anchored to.
  const blockForRun = new Map();
  for (const panel of model.panels) {
    const id = panel.config?.runId;
    if (id && panel.placement.kind === 'page') blockForRun.set(id, panel.placement.blockId ?? null);
  }
  // One number for each canvas of the chapter: what the window shows as a page. data-start is the
  // canvas's first block and data-next the block after its last.
  const groups = screensOf(sheets);
  const labels = screenLabels(groups);
  for (const [index, group] of groups.entries()) {
    const sheet = group[0];
    const ids = new Set(group.flatMap(item => item.source.blocks.slice(item.start, item.end).map(block => block.id)));
    const current = group.includes(shown);
    const nav = button(labels[index].label, () => {
      if (!current) stopEditing();
      // (A page that is only the rest of a paragraph: shown by the part of it that is there.)
      if (sheet.carry && sheet.first === sheet.carry.id) frontPart.set(sheet.first, 1);
      if (sheet.blank) newPage(); else if (sheet.rest) showRest(sheet); else jump(sheet.first, null, false);
    });
    nav.setAttribute('aria-label', 'Page ' + (index + 1));
    nav.dataset.page = String(index + 1);
    // The canvas it is a screen of, and whether it is that canvas's first.
    nav.dataset.canvas = labels[index].canvas;
    if (labels[index].starts) nav.dataset.canvasStart = 'true';
    if (sheet.first) nav.dataset.start = sheet.first;
    if (group.at(-1).next) nav.dataset.next = group.at(-1).next;
    if (sheet.blank) nav.dataset.blank = 'true';
    if (current) { nav.setAttribute('aria-current', 'page'); for (const id of ids) arrivedPages.delete(id); }
    // Something was put on this page while another was showing.
    else if ([...ids].some(id => arrivedPages.has(id))) { nav.dataset.arrived = 'true'; nav.title = 'New on this page'; }
    const runs = [...blockForRun].filter(([, blockId]) => blockId ? ids.has(blockId) : index === 0).map(([id]) => id);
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
  marker.textContent = labels[pageNumberOf(shown) - 1]?.label ?? String(pageNumberOf(shown));
  marker.setAttribute('aria-label', 'End of page ' + marker.textContent);
  // The page is the whole canvas: it ends after the canvas's last column.
  const end = [...canvas.querySelectorAll(':scope > .column')].at(-1)?.getBoundingClientRect().right;
  if (end) marker.style.right = (get('strip').getBoundingClientRect().right - end) + 'px';
  const more = button('+', () => newPage());
  more.setAttribute('aria-label', 'New page');
  more.title = 'New page: a new canvas after this one';
  pages.append(listItem(more));
}

async function savePanel(previous, next, { redraw = true, show = true, record = true } = {}) {
  const selectPage = show && next?.placement.kind === 'page' && writable();
  // The view goes to the page the panel is on, when that is another page.
  const anchor = next?.placement.blockId ?? null;
  const turn = selectPage && (model.blank || pageOf(anchor) !== renderedPage());
  if (turn) { viewBlock = anchor; lastEdit = null; }
  return queueOperation(state => {
    const index = state.panels.findIndex(panel => panel.id === (previous?.id || next?.id));
    if (!previous && index !== -1) return false;
    if (previous && !equal(state.panels[index], previous)) return false;
    if (previous && !next) state.panels.splice(index, 1);
    else if (index === -1) state.panels.push(structuredClone(next));
    else state.panels[index] = structuredClone(next);
    if (turn) { delete state.blank; state.blockId = anchor; }
    return true;
  }, redraw, record);
}

function changePanel(id, update, options) {
  const previous = panelById(id);
  if (!previous) return;
  return savePanel(structuredClone(previous), update(structuredClone(previous)), options);
}

function columnWidth() {
  if (!isNarrow()) {
    // (As wide as the text block gives each of its columns.)
    const frame = frameNow();
    if (frame.w === 1) return pageSize(config).columnWidth;
    const { n, seps, wide } = pageInner();
    return Math.max(60, (wide * frame.w - seps) / n);
  }
  const style = getComputedStyle(canvas);
  const gutter = Number.parseFloat(style.columnGap) || 20;
  const columns = columnCount();
  return Math.max(120, (canvas.clientWidth - Number.parseFloat(style.paddingLeft) * 2 - gutter * (columns - 1)) / columns);
}

function sizePanel(node, panel, definition) {
  const minimum = definition.size.minimum;
  const span = spanOf(panel.placement, columnCount());
  const usableWidth = Math.max(minimum.width, columnWidth() * span + (Number.parseFloat(getComputedStyle(canvas).columnGap) || 20) * (span - 1));
  paintPanelSize(node, panel.placement);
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
  const guess = panel.guess ?? (panel.kind === 'voice' ? 230 : (Number.isFinite(declared) ? declared : 120) + 48) * stretch();
  estimates.set(panel.id, guess);
  return guess;
}

// Where a panel put at a height (on the screen) of a column of the view comes as a box in the
// text (anchors.mjs): anchored to the last paragraph that starts at or above the place, after
// the boxes that paragraph already has above or left of it. The layout puts it at the first
// place after that paragraph where it fits; nothing about the column is kept. Also where a line is drawn to show that: under what it will come
// after. Null in a column past the chapter's last page. `skip`: the panel being placed.
function boxPlace(viewColumn, y, skip = null) {
  const sheet = spread[Math.floor((Math.max(1, viewColumn) - 1) / perPage())];
  if (!sheet) return null;
  const col = pageColumn(viewColumn);
  const first = sheet.slot * perPage();
  const laid = laidBlocks(sheet);
  const anchor = anchorFor(laid, col, y);
  const siblings = model.panels.filter(item => item.id !== skip && flows(item.placement) &&
    (item.placement.blockId ?? null) === (anchor.blockId ?? null) && item.placement.flow === anchor.flow).map(item => {
    const node = mounted.get(item.id)?.node;
    const on = node?.isConnected ? (Number(node.dataset.start) || 0) - first : 0;
    return { node, rank: item.placement.rank, column: on >= 1 && on <= perPage() ? on : 0, top: node?.isConnected ? node.getBoundingClientRect().top : 0 };
  });
  const rank = rankAmong(siblings, col, y);
  const columns = [...canvas.querySelectorAll(':scope > .column')];
  // What is laid over the columns has its place in them as a slot.
  const inColumn = node => node?.parentElement === canvas
    ? [...canvas.querySelectorAll(':scope > .column > .panel-space')].find(slot => slot.dataset.spaceFor === (node.dataset.blockId ?? node.dataset.panelId)) : node;
  const before = siblings.filter(item => item.column && (item.rank ?? 0) < rank).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).at(-1)?.node;
  const under = inColumn(before ?? (anchor.flow === 'after' ? blocks.get(anchor.blockId) : null));
  const column = under?.closest('.column') ?? columns[first];
  const mark = { node: column, axis: 'y', at: under?.isConnected ? Math.round(pageRect(under).bottom - pageRect(column).top + 3) : 2 };
  return { placement: { ...anchor, rank }, mark };
}

// Where a panel dropped there is placed (null: nowhere).
// Where a panel dropped on a page of flowing text goes: it becomes a box in the text (boxPlace);
// a pinned panel is the view's and keeps its height in its column. `y`: the drop's height on the
// screen. Null in a column past the chapter's last page: there is no page there to drop on.
function droppedPlacement(panel, { column, top, y }) {
  const col = Number(column.dataset.column) || 1;
  const rounded = Math.round(top * 1000) / 1000;
  if (panel.placement.kind === 'workspace') return { ...panel.placement, column: pageColumn(col), top: rounded };
  const place = boxPlace(col, y ?? column.getBoundingClientRect().top + top * columnCapacity() * scale(), panel.id);
  if (!place) return null;
  const { blockId: _blockId, starts: _starts, column: _column, top: _top, ...rest } = panel.placement;
  return { ...rest, ...place.placement };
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
    ask: (title, fields, action, label, focus) => form(title, fields, action, setModal, label, focus),
    menu: (x, y) => showMenu(x, y, [mounted.get(panel.id)?.view.actions?.() ?? [], nodeEntries(panel.id)].filter(section => section.length)),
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
    const view = definition.create({ ...panel.config, panelId: panel.id, widgetId: panel.widgetId ?? panel.id }, panelHooks(panel));
    let tools = null;
    if (panel.kind === 'voice') { node.classList.add('voice'); node.addEventListener('pointerdown', event => dragVoice(event, node)); }
    else {
      const head = element('header', 'panel-head h-panel-header');
      tools = element('menu', 'panel-tools');
      head.append(element('h2', 'panel-title h-label', view.title ?? ''), tools);
      node.append(head);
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
  // Unpinned, it is a box in the text where it stands (boxPlace); pinned, it is the view's, at
  // its height in its column, and no paragraph's.
  controls.append(button(pinned ? 'Unpin' : 'Pin', () => {
    const node = mounted.get(panel.id)?.node;
    const place = pinned && node?.isConnected ? boxPlace(Number(node.dataset.start) || 1, node.getBoundingClientRect().top + 1, panel.id) : null;
    // Pinned, it stays at the column and height it is at now.
    const box = !pinned && node?.isConnected ? node.closest('.column') ?? [...canvas.querySelectorAll(':scope > .column')][(Number(node.dataset.start) || 1) - 1] : null;
    const at = box ? { column: pageColumn(Number(box.dataset.column) || 1),
      top: Math.max(0, Math.min(.95, Math.round((node.getBoundingClientRect().top - box.getBoundingClientRect().top) / (columnCapacity() * scale()) * 1000) / 1000)) } : {};
    changePanel(panel.id, item => {
      const { flow: _flow, rank: _rank, starts: _starts, column: _column, top: _top, ...kept } = item.placement;
      return { ...item, placement: { ...kept, ...(pinned ? {} : at), kind: pinned ? 'page' : 'workspace',
        blockId: pinned ? shown?.first ?? model.blocks.at(-1)?.id ?? undefined : item.placement.blockId, ...place?.placement } };
    });
  }));
  if (panel.config?.runId && !pinned) controls.append(button(panel.leaveBehind ? 'Carry' : 'Leave', () =>
    changePanel(panel.id, item => ({ ...item, leaveBehind: !item.leaveBehind }))));
  if (panel.kind === 'widget') controls.append(button('Add view', () => call('widget.mount', { panelId: panel.id }).catch(notice)));
  const close = button('×', () => savePanel(structuredClone(panelById(panel.id)), null));
  close.setAttribute('aria-label', 'Close panel');
  controls.append(close);
  for (const node of controls.querySelectorAll('button')) buttonRole(node, 'panel-tools');
  controls.replaceChildren(...[...controls.children].map(node => listItem(node)));
}


function estimatedHeight(block, width) {
  if (heights.has(block.id)) return heights.get(block.id);
  const s = stretch();
  if (isImage(block)) { estimates.set(block.id, width * .6 * s); return width * .6 * s; }
  if (isFormula(block)) { estimates.set(block.id, 72 * s); return 72 * s; }
  if (isTable(block)) { const guess = estimateTableHeight(block, width, config.fontSize, config.lineHeight) * s; estimates.set(block.id, guess); return guess; }
  const letters = Math.max(12, Math.floor(width / (config.fontSize * (config.font === 'mono' ? .6 : .5))));
  const wrapped = block.runs.reduce((text, run) => text + run.text, '').split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / letters)), 0);
  const guess = (wrapped * config.fontSize * config.lineHeight + config.fontSize * config.paragraphSpacing) * s;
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
  const size = voiceSize(layoutWidth());
  const gap = VOICE_GAP;
  node.dataset.floating = 'true';
  const shape = voiceShape(size, { expanded: panel?.config?.logExpanded === true, show: panel?.config?.show, room: capacity - 2 * gap });
  applyVoiceShape(node, shape);
  const radius = size / 2 + gap;
  const below = radius + shape.tail; // from the centre to the foot of the log
  // What the wrap is likely to cost a column: the circle and the log as last measured (the real
  // shape is measured after layout, see wrapVoice).
  const tall = voiceStretch();
  const holeHeight = (size + voiceTail + 2 * gap) * tall;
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
  const holeTop = Math.max(0, Math.round(cy - radius * tall));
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
    // The card's place is in the page's own pixels; the pointer moves in the screen's.
    const dx = unscaled(ev.clientX - origin.x);
    const dy = unscaled(ev.clientY - origin.y);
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
  // (What stands free on the page is wrapped too: the text makes way for it as for the widget.)
  const boxes = [...canvas.querySelectorAll(':scope > [data-free="true"]')].filter(node => !node.hidden && node !== voice)
    .map(node => { const box = pageRect(node); return { id: node.dataset.blockId ?? node.dataset.panelId, left: box.left, right: box.right, top: box.top, bottom: box.bottom }; });
  const tail = wrapAround(voice, [...canvas.querySelectorAll(':scope > .column')], { gap: VOICE_GAP, min: VOICE_MIN_TEXT, stretch: voiceStretch(), boxes });
  // A paragraph cut between columns is cut again at its lines as they now wrap.
  if (lastSplits.length) settleSplits(lastSplits);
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
  // (What is drawn over the page while the layout key is held stays: edges.mjs, outlines.mjs.)
  for (const child of [...parent.children]) if (!keep.has(child) && child.dataset?.overlay !== 'true') child.remove();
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

// ---------- a paragraph cut between two columns ----------
// What can be cut between lines: running text. A heading, an image, maths and a table move on
// whole.
const splittable = block => ['paragraph', 'listItem', 'code'].includes(block?.kind);
// The copy of a block that shows the part its own node is not in. It is not a block of the text:
// it takes no caret and is no place for a drop; a press on it brings the block's node there.
function echoFor(id, real) {
  let echo = echoes.get(id);
  if (!echo || echo.tagName !== real.tagName) {
    echo?.remove();
    echo = document.createElement(real.tagName);
    echoes.set(id, echo);
  }
  syncEcho(real, echo);
  return echo;
}
function syncEcho(real, echo) {
  const classes = real.className + ' block-echo';
  if (echo.className !== classes) echo.className = classes;
  for (const [key, value] of Object.entries(real.dataset)) {
    if (key !== 'blockId' && key !== 'split' && key !== 'full' && echo.dataset[key] !== value) echo.dataset[key] = value;
  }
  for (const key of Object.keys(echo.dataset)) if (!(key in real.dataset) && key !== 'echoOf' && key !== 'split') delete echo.dataset[key];
  echo.dataset.echoOf = real.dataset.blockId;
  echo.contentEditable = 'false';
  echo.setAttribute('aria-hidden', 'true');
  if (echo.innerHTML !== real.innerHTML) echo.innerHTML = real.innerHTML;
}
// The text of a block as the cut counts it: its text nodes in order, without what is inside a
// typeset formula (one unit, never cut). position: where offset `at` is, { node, offset }.
const cutTexts = root => {
  const out = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: node => node.parentElement?.closest('.math, .split-hidden') && node.parentElement.closest('.math, .split-hidden') !== root ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) out.push(node);
  return out;
};
function cutPosition(root, at) {
  let rest = at;
  const texts = cutTexts(root);
  for (const node of texts) { if (rest <= node.length) return { node, offset: rest }; rest -= node.length; }
  const last = texts.at(-1);
  return last ? { node: last, offset: last.length } : { node: root, offset: root.childNodes.length };
}
const cutLength = root => cutTexts(root).reduce((sum, node) => sum + node.length, 0);
function cutOffsetOf(root, container, offset) {
  let sum = 0;
  for (const node of cutTexts(root)) { if (node === container) return sum + offset; sum += node.length; }
  // (The caret beside an element: counted by the text before it.)
  if (container?.nodeType === Node.ELEMENT_NODE && root.contains(container)) {
    const marker = container.childNodes[offset] ?? null;
    let before = 0;
    for (const node of cutTexts(root)) { if (marker && (marker === node || marker.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) break; before += node.length; }
    return before;
  }
  return null;
}
// Take away the text before (or after) offset `at`.
function cutAway(root, at, before) {
  const place = cutPosition(root, at);
  const range = document.createRange();
  if (before) { range.setStart(root, 0); range.setEnd(place.node, place.offset); }
  else { range.setStart(place.node, place.offset); range.setEnd(root, root.childNodes.length); }
  range.deleteContents();
}
// The block's own node, showing the rest: the text before the cut is kept in it, hidden, so the
// block's text is all there for the editor to read (a plain span is no mark), and the caret
// cannot go into it.
function hideBefore(root, at) {
  const place = cutPosition(root, at);
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(place.node, place.offset);
  const hidden = document.createElement('span');
  hidden.className = 'split-hidden';
  hidden.contentEditable = 'false';
  hidden.append(range.extractContents());
  root.insertBefore(hidden, root.firstChild);
}
function showAll(root) {
  for (const hidden of root.querySelectorAll(':scope > .split-hidden')) {
    while (hidden.firstChild) root.insertBefore(hidden.firstChild, hidden);
    hidden.remove();
  }
}
function unsplit(node) {
  if (!node?.style) return;
  showAll(node);
  for (const name of ['height', 'overflow']) node.style.removeProperty(name);
  delete node.dataset.split;
  delete node.dataset.full;
}
// Where each cut paragraph is cut, as an offset in its text, and the text it was worked out
// for: kept for when only the rest is in view, which cannot measure the first part's lines.
const cutAt = new Map();
// Cut each paragraph the fill split (fill placeText) after the last of its lines that fits the
// foot of the column its first part is in. The first part shows the text up to there and the
// rest the text after it, each laid out in its own column (around the voice widget where it
// stands there). The block's own node shows one of them: the whole paragraph clipped below the
// cut, or the rest with the text before the cut hidden in it. The other is a copy (an echo)
// holding only its own text. A part the caret has gone into takes the block's own node.
function settleSplits(list) {
  const now = new Set(list.map(item => item.id));
  for (const node of canvas.querySelectorAll('.block[data-split]:not(.block-echo)')) if (!now.has(node.dataset.blockId)) unsplit(node);
  for (const [id, echo] of echoes) if (!now.has(id) || !list.some(item => item.echo === echo)) { echo.remove(); echoes.delete(id); }
  for (const id of frontPart.keys()) if (!now.has(id)) frontPart.delete(id);
  let swap = false;
  for (const record of list) {
    const { id, real, echo, head, tail, front, frame, foot = null } = record;
    // Where the caret is in the block's text, before anything is moved.
    const selection = getSelection();
    const caret = editing && selection?.rangeCount && real.contains(selection.anchorNode) ? cutOffsetOf(real, selection.anchorNode, selection.anchorOffset) : null;
    unsplit(real);
    if (echo) { unsplit(echo); syncEcho(real, echo); echo.hidden = false; }
    else if (echoes.has(id)) { echoes.get(id).remove(); echoes.delete(id); }
    if (!real.isConnected) continue;
    const text = cutLength(real);
    // The first part's lines, where it is: the cut goes after the last one that fits.
    // (A part as wide as the page is laid over its columns: counted from its page's first.)
    const column = head?.isConnected ? frame ?? head.parentElement : null;
    let at = null;
    let cut = 0;
    let full = unscaled(real.getBoundingClientRect().height);
    if (column?.classList.contains('column')) {
      const box = head.getBoundingClientRect();
      full = unscaled(box.height);
      const room = (foot === null ? columnCapacity() : foot + 1) - (pageRect(head).top - pageRect(column).top);
      const texts = cutTexts(head);
      // The first character whose line is below the room, found by halving.
      const topOf = index => {
        const place = cutPosition(head, index);
        const range = document.createRange();
        range.setStart(place.node, place.offset);
        range.setEnd(place.node, Math.min(place.node.length, place.offset + 1));
        const rect = range.getClientRects()[0];
        return rect ? { top: unscaled(rect.top - box.top), bottom: unscaled(rect.bottom - box.top) } : null;
      };
      let low = 0, high = text;
      while (low < high) {
        const mid = (low + high) >> 1;
        const rect = topOf(mid);
        if (rect && rect.bottom > room + .5) high = mid; else low = mid + 1;
      }
      // Back to the start of that line, so no line is cut through.
      at = low;
      const line = at < text ? topOf(at) : null;
      while (line && at > 0) { const prior = topOf(at - 1); if (!prior || prior.top < line.top - 2) break; at--; }
      cut = line ? Math.min(room, line.top) : full;
      if (texts.length && at > 0 && at < text) cutAt.set(id, { at, text });
    } else {
      const kept = cutAt.get(id);
      if (kept?.text === text) at = kept.at;
    }
    if (at === null || at <= 0 || at >= text) { if (echo) echo.hidden = true; continue; }
    if (head === real) { real.style.height = cut + 'px'; real.style.overflow = 'clip'; }
    else if (echo && head === echo) cutAway(echo, at, false);
    if (echo && tail === echo) cutAway(echo, at, true);
    else if (tail === real) hideBefore(real, at);
    if (head) head.dataset.split = 'head';
    if (tail) tail.dataset.split = 'tail';
    real.dataset.full = String(full);
    if (caret !== null) {
      const want = caret >= at ? 1 : 0;
      if (want !== front) { frontPart.set(id, want); swap = true; }
    }
  }
  if (swap) requestAnimationFrame(() => render());
}
// The caret moved into the part of a cut paragraph its node does not show: the node goes there.
function followCaret() {
  if (!editing) return;
  const node = currentBlock();
  const id = node?.dataset.blockId;
  if (!node?.dataset.split || !id) return;
  const selection = getSelection();
  if (!selection?.rangeCount) return;
  const kept = cutAt.get(id);
  if (!kept) return;
  // Clipped, the whole paragraph is in the node: past the cut, the caret is out of sight.
  if (node.dataset.split !== 'head') return;
  const offset = cutOffsetOf(node, selection.anchorNode, selection.anchorOffset);
  if (offset !== null && offset >= kept.at && (frontPart.get(id) ?? 0) !== 1) { frontPart.set(id, 1); render(); }
}
// A press on the copy: the block's node takes that part, and the caret goes where it was pressed.
function pressEcho(event) {
  const echo = event.target.closest?.('.block-echo');
  if (!echo || event.button) return;
  const id = echo.dataset.echoOf;
  const real = blocks.get(id);
  if (!real?.isConnected) return;
  event.preventDefault();
  frontPart.set(id, real.dataset.split === 'head' ? 1 : 0);
  render(null);
  if (editing || event.detail >= 2) {
    if (!editing) startEditing(real);
    if (!editing) return;
    // The block's node is where the copy was now: the place pressed is in it.
    placeCursor(real, offsetAtPoint(real, { x: event.clientX, y: event.clientY }));
    lastEdit = id;
  }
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
// ---------- free nodes: what was put somewhere on the page ----------
// A block or a panel with a place of its own (placements.mjs: across, in thousandths of the
// page's width; down, a share of its height) stands there, over the page, whatever the text under
// it does. (What an older canvas placed by column or by cell is read as the place it was.)
const isFree = (kind, record) => authored(kind, record, layoutOfRecord(kind, record)).track !== null;
const layoutOfRecord = (kind, record) => {
  const id = kind === 'block' ? record.id : record.placement?.blockId;
  const at = model.blocks.findIndex(block => block.id === id);
  return layoutOf(at === -1 ? '' : canvasIds(model.blocks)[at] ?? '');
};
// The area of the page things stand in: between its margins, as tall as the page. In the page's
// own pixels, within the canvas. (The text block is one of the things: frameRect.)
function pageArea() {
  if (isNarrow()) return null;
  const style = getComputedStyle(canvas);
  return { left: Number.parseFloat(style.paddingLeft) || 0, top: Number.parseFloat(style.paddingTop) || 0, wide: pageInner().wide, high: pageCapacity() };
}
// Lay the free nodes of the pages in view over them (items: { block } or { panel }, in the order
// of the text). One whose place another covers is pushed down under it (placements.mjs arrange):
// free nodes do not overlap each other. Returns their nodes, to be children of the canvas.
// Where the free nodes of a page stand on it (placements.mjs arrange), before anything is drawn:
// nodeOf gives each item's node (to be laid, or only to be measured).
function freePlaces(items, area, capacity, nodeOf) {
  const across = span => span / FREE_UNITS * area.wide;
  const nodes = items.map((item, index) => {
    const own = authored(item.block ? 'block' : 'panel', item.block ?? item.panel, layoutOfRecord(item.block ? 'block' : 'panel', item.block ?? item.panel));
    const span = own.span ?? FREE_SPAN;
    const node = nodeOf(item);
    return { key: index, track: own.track, span, asked: own.at === null ? null : Math.round(own.at * capacity),
      // (One given a height is that tall, whatever it holds.)
      height: () => (item.text ? textFit(item.text, across(span), own.at === null ? 0 : own.at * capacity, own.tall ? Math.round(own.tall * capacity) : null, capacity).height
        : own.tall ? Math.round(own.tall * capacity) : item.block ? estimatedHeight(item.block, across(span)) : estimatedPanelHeight(item.panel, node)), node, tall: own.tall ? Math.round(own.tall * capacity) : null };
  });
  return { nodes, placed: arrangePlaces(nodes, { columns: FREE_UNITS, capacity }) };
}
// How a text block of several blocks fits its box. Given a height it is that tall; with none it
// is as tall as its text, down to the foot of the page at most. What does not fit goes on on the
// next page (`paged`: its text is set in pages of that height, and each page shows one).
const textKey = (group, width, tall) => [Math.round(width), group.blocks[0].columns ?? 1, tall ?? ''].join('|');
function textFit(group, width, top, tall, capacity) {
  const fact = textFacts.get(group.id);
  const known = fact?.key === textKey(group, width, tall) ? fact : null;
  const columns = group.blocks[0].columns > 1 ? group.blocks[0].columns : 1;
  const natural = known?.natural ?? group.blocks.reduce((sum, block) => sum + estimatedHeight(block, width / columns), 0) / columns;
  const room = tall ?? Math.max(config.fontSize * config.lineHeight * 3, capacity - top);
  const paged = tall ? true : natural > room + 1;
  return { paged, height: paged ? room : natural, parts: paged ? known?.parts ?? 1 : 1 };
}
// A block that is in a text block's box has no place of its own.
function plainNode(node) {
  for (const name of ['free', 'track', 'tracks', 'sized', 'turned', 'wide']) delete node.dataset[name];
  for (const name of ['left', 'top', 'width', 'height', 'overflow', 'transform', 'margin-top', 'column-count']) node.style.removeProperty(name);
  return node;
}
// The node of a text block of several blocks: a box, and in it its blocks, in order.
function textNode(group, hint) {
  let node = textNodes.get(group.id);
  if (!node) {
    node = document.createElement('div');
    node.className = 'text-block';
    node.append(Object.assign(document.createElement('div'), { className: 'text-flow' }));
    textNodes.set(group.id, node);
  }
  node.dataset.textId = group.id;
  node.dataset.textHead = group.blocks[0].id;
  arrange(node.firstChild, group.blocks.map(block => plainNode(renderBlock(block, hint))));
  return node;
}
// Its text set in its box: as it comes, or in pages of the box's height of which one shows.
function layText(node, group, { width, top, tall, capacity, part = 0 }) {
  const flow = node.firstChild;
  const fit = textFit(group, width, top, tall, capacity);
  const columns = group.blocks[0].columns > 1 ? group.blocks[0].columns : 1;
  const gap = Number.parseFloat(getComputedStyle(canvas).columnGap) || 20;
  node.dataset.textKey = textKey(group, width, tall);
  node.dataset.part = String(part);
  if (fit.paged) {
    node.dataset.paged = 'true';
    node.style.height = Math.round(fit.height) + 'px';
    Object.assign(flow.style, { height: Math.round(fit.height) + 'px', width: Math.round(width * 100) / 100 + 'px', columnWidth: Math.round((width - (columns - 1) * gap) / columns * 100) / 100 + 'px',
      columnCount: '', columnGap: gap + 'px', columnFill: 'auto', transform: part ? 'translateX(' + -Math.round(part * (width + gap) * 100) / 100 + 'px)' : '' });
  } else {
    delete node.dataset.paged;
    node.style.removeProperty('height');
    for (const name of ['height', 'width', 'column-width', 'column-fill', 'transform']) flow.style.removeProperty(name);
    flow.style.columnCount = columns > 1 ? String(columns) : '';
    flow.style.columnGap = columns > 1 ? gap + 'px' : '';
  }
}
// What a text block's node says of itself once it is on the page: how tall its text is, and how
// many pages it is on. True when that is not what the page was laid out with.
function measureTexts() {
  let changed = false;
  for (const node of canvas.querySelectorAll(':scope > .text-block:not([data-echo])')) {
    const flow = node.firstChild;
    const key = node.dataset.textKey;
    const before = textFacts.get(node.dataset.textId);
    let fact;
    if (node.dataset.paged) {
      const wide = flow.clientWidth, gap = Number.parseFloat(flow.style.columnGap) || 0;
      const parts = Math.max(1, Math.ceil((flow.scrollWidth + gap - 1) / (wide + gap)));
      const last = flow.lastElementChild;
      // (All of it in the first column of its only page: it may be less tall than its box.)
      const used = parts === 1 && last && Math.abs(Number.parseFloat(flow.style.columnWidth) - wide) < 1 ? last.offsetTop + last.offsetHeight : null;
      fact = { key, parts, natural: parts > 1 || used === null ? flow.clientHeight * parts + 2 : used };
    } else fact = { key, parts: 1, natural: flow.offsetHeight };
    if (!before || before.key !== fact.key || before.parts !== fact.parts || Math.abs(before.natural - fact.natural) > 1) { textFacts.set(node.dataset.textId, fact); changed = true; }
  }
  return changed;
}
function layFree(items, { capacity, hint }) {
  const area = pageArea();
  if (!items.length || !area) return [];
  const across = span => span / FREE_UNITS * area.wide;
  // (A text block that is on two of the pages in view: its own node is the first of them, and
  // the other shows a copy of it, which is only looked at.)
  const drawn = new Set();
  const nodeFor = item => {
    if (!item.text) return item.block ? renderBlock(item.block, hint) : getPanel(item.panel);
    const real = textNode(item.text, hint);
    if (!drawn.has(item.text.id)) { drawn.add(item.text.id); return real; }
    const copy = real.cloneNode(true);
    copy.dataset.echo = 'true';
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    for (const inner of copy.querySelectorAll('[data-block-id]')) { delete inner.dataset.blockId; inner.removeAttribute('contenteditable'); }
    return copy;
  };
  const { nodes, placed } = freePlaces(items, area, capacity, nodeFor);
  return nodes.map(({ key, node, tall }) => {
    const { block, panel, text, part } = items[key];
    const { track, span, top } = placed.get(key);
    node.dataset.free = 'true';
    if (text) {
      layText(node, text, { width: across(span), top, tall, capacity, part: part ?? 0 });
      node.dataset.track = String(track);
      node.dataset.tracks = String(span);
      node.style.left = Math.round((area.left + (track - 1) / FREE_UNITS * area.wide) * 100) / 100 + 'px';
      node.style.width = Math.round(across(span) * 100) / 100 + 'px';
      node.style.top = Math.round(area.top + top) + 'px';
      const turn = turnCss(nodeTurn('block', block));
      if (turn) { node.style.transform = turn; node.dataset.turned = 'true'; }
      else if (node.dataset.turned) { node.style.removeProperty('transform'); delete node.dataset.turned; }
      return node;
    }
    // A box given a height keeps it: what does not fit is scrolled inside it.
    if (tall) { node.style.height = tall + 'px'; node.style.overflow = 'auto'; node.dataset.sized = 'true'; }
    else if (node.dataset.sized) { node.style.removeProperty('height'); node.style.removeProperty('overflow'); delete node.dataset.sized; }
    node.dataset.track = String(track);
    node.dataset.tracks = String(span);
    if (block && node.dataset.wide) delete node.dataset.wide;
    if (block && isTable(block)) node.dataset.span = '1';
    node.style.removeProperty('margin-top');
    // (A block scaled with zoom has its place and its width scaled too: given in its own pixels.)
    const zoom = block && !isImage(block) && Number.isFinite(block.scale) ? block.scale : 1;
    node.style.left = Math.round((area.left + (track - 1) / FREE_UNITS * area.wide) / zoom * 100) / 100 + 'px';
    node.style.width = Math.round(across(span) / zoom * 100) / 100 + 'px';
    node.style.top = Math.round((area.top + top) / zoom) + 'px';
    // Turned about its middle and mirrored, in the box it stands in (placements.mjs).
    const turn = turnCss(nodeTurn(block ? 'block' : 'panel', block ?? panel));
    if (turn) { node.style.transform = turn; node.dataset.turned = 'true'; }
    else if (node.dataset.turned) { node.style.removeProperty('transform'); delete node.dataset.turned; }
    return node;
  });
}
function layWide(wide, columnNodes) {
  for (const { panel, node, start, span, slots, height: part } of wide) {
    // A block that spans its page keeps the room below it in its slots, which have none of their own.
    const own = node.dataset.wide === 'true';
    const height = part ?? Math.max(0, estimatedPanelHeight(panel, node) - (own ? 0 : Number.parseFloat(getComputedStyle(node).marginBottom) || 0));
    for (const slot of slots) { slot.style.height = height + 'px'; if (own) slot.style.marginBottom = '0'; }
    const first = columnNodes[start];
    const last = columnNodes[start + span - 1];
    const firstStyle = getComputedStyle(first);
    const left = first.offsetLeft + first.clientLeft + (Number.parseFloat(firstStyle.paddingLeft) || 0);
    const right = last.offsetLeft + last.clientLeft + last.clientWidth - (Number.parseFloat(getComputedStyle(last).paddingRight) || 0);
    node.style.marginTop = '';
    node.style.left = left + 'px';
    node.style.width = (right - left) + 'px';
    // (In the middle of the room its slots keep for it, which under a stretch is more than its height.)
    node.style.top = (first.offsetTop + slots[0].offsetTop - first.scrollTop + (own ? 0 : Math.max(0, (height - node.offsetHeight) / 2))) + 'px';
  }
  // A panel back in a single column is laid out by the column again.
  // What was free and is in the text again has no place of its own any more.
  for (const node of canvas.querySelectorAll(':scope > .column [data-free]')) {
    delete node.dataset.free;
    delete node.dataset.track;
    delete node.dataset.tracks;
    for (const name of ['left', 'top', 'width']) node.style.removeProperty(name);
    if (node.dataset.turned) { node.style.removeProperty('transform'); delete node.dataset.turned; }
  }
  for (const mount of mounted.values()) {
    if (mount.node.dataset.free) continue;
    if (mount.node.parentElement !== canvas && mount.node.style.width) {
      mount.node.style.removeProperty('left');
      mount.node.style.removeProperty('top');
      mount.node.style.removeProperty('width');
    }
  }
}

// ---------- free nodes made wider and narrower ----------
// Give free nodes other tracks (where each starts, how many it spans); their heights stay their own.
function setCells(cells) {
  intend({ label: 'layout' });
  for (const { id } of cells) heights.delete(id);
  queueOperation(state => {
    let changed = false;
    for (const { id, cell } of cells) {
      const block = state.blocks.find(item => item.id === id);
      const panel = block ? null : state.panels.find(item => item.id === id);
      if (!block && !panel) continue;
      const next = withTracks(block ? 'block' : 'panel', block ?? panel, cell.col, cell.colSpan ?? 1);
      const was = block ? block.place : panel.placement.place;
      const now = block ? next.place : next.placement.place;
      if (JSON.stringify(was) === JSON.stringify(now)) continue;
      if (block) { for (const key of ['cell', 'region', 'span']) delete block[key]; block.place = now; } else panel.placement = next.placement;
      changed = true;
    }
    return changed;
  }, true);
}
// What a change to one node applies to: the nodes selected with it, blocks and panels alike (as a
// drag of one moves them all), else that node alone.
const groupOf = id => (nodeSelection?.has(id) ? nodeSelection.ids() : [id]);
// A grid's nodes made wider or narrower together. groupCells: the columns each of the group is
// drawn in, taken once when the change begins (a preview draws them where they would be).
// resizedCells: the one changed goes from `was` to `next` ({ col, colSpan }), and each of the
// others by as much, within the grid.
const groupCells = id => groupOf(id).map(each => ({ id: each, ...(drawnCell(standing(each) ?? mounted.get(each)?.node) ?? {}) })).filter(item => item.col);
function resizedCells(group, id, was, next) {
  const count = FREE_UNITS;
  const tidy = (col, span) => ({ col, ...(span > 1 ? { colSpan: span } : {}) });
  return group.map(item => {
    if (item.id === id) return { id, cell: tidy(next.col, next.colSpan) };
    const col = Math.max(1, Math.min(count, item.col + (next.col - was.col)));
    return { id: item.id, cell: tidy(col, Math.max(1, Math.min(count - col + 1, item.span + (next.colSpan - was.colSpan)))) };
  });
}
// Nodes turned or mirrored together (placements.mjs turned): the one changed and what is selected
// with it. One step to undo.
function setTurn(ids, change) {
  intend({ label: 'layout' });
  queueOperation(state => {
    let changed = false;
    for (const id of ids) {
      const block = state.blocks.find(item => item.id === id);
      const panel = block ? null : state.panels.find(item => item.id === id);
      if ((!block && !panel) || id === voiceId) continue;
      const next = turned(block ? 'block' : 'panel', block ?? panel, change);
      if (JSON.stringify(nodeTurn(block ? 'block' : 'panel', next)) === JSON.stringify(nodeTurn(block ? 'block' : 'panel', block ?? panel))) continue;
      if (block) { delete block.turn; delete block.flip; Object.assign(block, { ...(next.turn ? { turn: next.turn } : {}), ...(next.flip ? { flip: next.flip } : {}) }); }
      else panel.placement = next.placement;
      changed = true;
    }
    return changed;
  }, true);
}
// A block or a panel lifted out of the text: it stands where it is seen, as wide as it is, and is
// free from then on (what is selected with it too). One step to undo.
function liftOut(ids) {
  const geo = freeBox();
  const spots = ids.map(id => {
    const node = blocks.get(id) ?? mounted.get(id)?.node;
    if (!node?.isConnected || id === voiceId) return null;
    const rect = rectIn(node, geo);
    const span = Math.max(FREE_UNITS / 40, Math.min(FREE_UNITS, Math.round(rect.width / geo.wide * FREE_UNITS)));
    return { id, track: Math.max(1, Math.min(FREE_UNITS - span + 1, Math.round(rect.left / geo.wide * FREE_UNITS) + 1)), span, at: Math.max(0, Math.min(1, Math.round(rect.top / geo.high * 1000) / 1000)) };
  }).filter(Boolean);
  intend({ label: 'layout' });
  for (const { id } of spots) heights.delete(id);
  queueOperation(state => {
    let changed = false;
    for (const spot of spots) {
      const block = state.blocks.find(item => item.id === spot.id);
      const panel = block ? null : state.panels.find(item => item.id === spot.id);
      if (!block && !panel) continue;
      // (One of a text block of several is no longer one of its blocks.)
      if (block?.text) leaveText(state.blocks, [block.id]);
      const moved = withTracks(block ? 'block' : 'panel', block ?? panel, spot.track, spot.span);
      if (block) { for (const key of ['cell', 'region', 'span']) delete block[key]; block.place = moved.place; block.at = spot.at; }
      else panel.placement = { ...moved.placement, kind: 'page', flow: moved.placement.flow ?? 'after', at: spot.at };
      changed = true;
    }
    return changed;
  }, true);
}
// Back into the text: where its place in the order of the text is, as any block of it.
function backIntoText(ids) {
  intend({ label: 'layout' });
  for (const id of ids) heights.delete(id);
  queueOperation(state => {
    let changed = false;
    for (const id of ids) {
      const block = state.blocks.find(item => item.id === id);
      const panel = block ? null : state.panels.find(item => item.id === id);
      const holder = block ?? panel?.placement;
      if (!holder) continue;
      // (A text block of several blocks: all of them are in the page's text again.)
      if (block?.text) { const all = state.blocks.filter(item => item.text === block.text).map(item => item.id); changed = leaveText(state.blocks, all, { box: false }) || changed; }
      for (const key of ['place', 'cell', 'region', 'at', 'turn', 'flip']) if (key in holder) { delete holder[key]; changed = true; }
      if (block?.columns) { delete block.columns; changed = true; }
    }
    return changed;
  }, true);
}
// A node's own entries in its menu. In the text: lifted out of it. Free: turned, mirrored, or put
// back into the text.
function nodeEntries(id) {
  const block = findBlock(model, id).block;
  const record = block ?? panelById(id);
  if (!record || id === voiceId || isNarrow()) return [];
  const ids = groupOf(id);
  if (!isFree(block ? 'block' : 'panel', record)) return (block || record.placement.kind === 'page') ? [{ label: 'Lift out of the text', run: () => liftOut(ids) }] : [];
  const now = nodeTurn(block ? 'block' : 'panel', record);
  const mark = (on, label) => (on ? '✓ ' : '\u2003') + label;
  return [
    { label: 'Rotate', submenu: [
      { label: 'Quarter turn right', run: () => setTurn(ids, { by: 90 }) },
      { label: 'Quarter turn left', run: () => setTurn(ids, { by: -90 }) },
      { label: 'Half turn', run: () => setTurn(ids, { by: 180 }) },
      { label: mark(now.turn === 0, 'Upright'), run: () => setTurn(ids, { to: 0 }) },
    ] },
    { label: 'Mirror', submenu: [
      { label: mark(now.flip.includes('h'), 'Left to right'), run: () => setTurn(ids, { flip: 'h' }) },
      { label: mark(now.flip.includes('v'), 'Top to bottom'), run: () => setTurn(ids, { flip: 'v' }) },
    ] },
    { label: 'Back into the text', run: () => backIntoText(ids) },
  ];
}
// The content of nodes scaled together (the layout key with the wheel over one of a selection).
function setNodeScale(ids, value) {
  intend({ label: 'size' });
  for (const id of ids) heights.delete(id);
  queueOperation(state => {
    let changed = false;
    for (const block of state.blocks) if (ids.includes(block.id) && block.scale !== value) { block.scale = value; changed = true; }
    for (const panel of state.panels) if (ids.includes(panel.id) && panel.id !== voiceId && panel.placement.scale !== value) { panel.placement = { ...panel.placement, scale: value }; changed = true; }
    return changed;
  }, true);
}
const paintScales = (ids, value) => {
  for (const id of ids) {
    blocks.get(id)?.style.setProperty('--block-scale', String(value));
    const panel = panelById(id);
    if (panel && mounted.get(id)?.node) paintPanelSize(mounted.get(id).node, { ...panel.placement, scale: value });
  }
};

// ---------- nodes selected on the canvas (node-selection.mjs) ----------
let nodeSelection = null;
let textFrame = null;   // the text block's outline, tab and grips (frame.mjs)
let measuredAtWidth = null;   // the column width the kept heights of the text are of
// The blocks selected: nodes selected on the canvas, else those the text selection reaches over.
function chosenBlockIds() {
  const nodes = nodeSelection?.ids().filter(id => findBlock(model, id).block) ?? [];
  if (nodes.length) return model.blocks.map(block => block.id).filter(id => nodes.includes(id));
  return getSelection()?.isCollapsed === false ? selectedBlocks().map(node => node.dataset.blockId).filter(Boolean) : [];
}
// Take nodes away: blocks out of the text (a chapter keeps one line), panels off the page.
function deleteNodes(ids) {
  const gone = new Set(ids);
  if (!gone.size) return;
  intend({ label: 'delete' });
  queueOperation(state => {
    const blocksBefore = state.blocks.length, panelsBefore = state.panels.length;
    state.blocks = state.blocks.filter(block => !gone.has(block.id));
    state.panels = state.panels.filter(panel => !gone.has(panel.id) || panel.id === voiceId);
    if (!state.blocks.length) state.blocks.push(newBlock());
    return state.blocks.length !== blocksBefore || state.panels.length !== panelsBefore;
  }, true);
  nodeSelection.clear();
}

// ---------- a canvas's own layout (canvases.mjs) ----------
// patch: settings to change; null takes one back to the book's. Kept with the chapter.
function setCanvasLayout(id, patch) {
  livePatch = null;
  intend({ label: 'layout' });
  // Blocks across the page were measured at its other width.
  if ('columns' in patch || 'frame' in patch) heights.clear();
  queueOperation(state => {
    const all = { ...(state.canvases ?? {}) };
    // (What a change of layout carries over, and what it does not: canvases.mjs changedLayout.)
    const next = changedLayout(all[id], patch);
    if (Object.keys(next).length) all[id] = next; else delete all[id];
    if (JSON.stringify(all) === JSON.stringify(state.canvases ?? {})) return false;
    state.canvases = all;
    return true;
  }, true);
  render();
}
// The canvas in view laid out with settings the wheel is still turning (not kept yet).
function previewCanvasLayout(patch) {
  // (undefined: the page as it is again. Text is measured anew when its columns' width changes.)
  const wasFrame = livePatch && 'frame' in livePatch;
  livePatch = patch ?? null;
  if (wasFrame || (patch && ('columns' in patch || 'frame' in patch))) heights.clear();
  render();
}

// ---------- the page as it would be (a drag or a resize under way) ----------
// While a block or a panel is dragged, or made wider or narrower by its side, the page is laid
// out as it would be if it were let go there: the text makes room and the thing stands where it
// lands. Nothing is stored until it is let go; let go elsewhere, or Esc, and the page is laid out
// as it is. preview: { key, blocks?(blocks) → blocks, panels?(panels) → panels, ids?: the ids
// that move or change, resized?: those whose width changes }. key: what the preview is, so the same one is not laid out twice.
let layoutPreview = null;
function previewLayout(next) {
  if ((next?.key ?? null) === (layoutPreview?.key ?? null)) return;
  // A block made wider or narrower was measured at its other width.
  for (const id of [...(layoutPreview?.resized ?? []), ...(next?.resized ?? [])]) heights.delete(id);
  layoutPreview = next;
  canvas.dataset.preview = String(Boolean(next));
  for (const node of canvas.querySelectorAll('[data-previewed]')) delete node.dataset.previewed;
  render();
  for (const id of next?.ids ?? []) {
    for (const node of [blocks.get(id), mounted.get(id)?.node]) if (node?.isConnected) node.dataset.previewed = 'true';
  }
}
function render(...args) {
  if (!layoutPreview || !model) return renderNow(...args);
  const saved = { blocks: model.blocks, panels: model.panels };
  try {
    model.blocks = layoutPreview.blocks?.(model.blocks.map(block => ({ ...block }))) ?? model.blocks;
    model.panels = layoutPreview.panels?.(model.panels.map(panel => ({ ...panel, placement: { ...panel.placement } }))) ?? model.panels;
    return renderNow(...args);
  } finally {
    model.blocks = saved.blocks;
    model.panels = saved.panels;
  }
}
function renderNow(bookmark = rememberSelection()) {
  if (!model) return;
  if (model.locked) recording.close();
  // The undo stack is the open book's and chapter's; another one, or a lock, starts it again.
  history.scope(model.locked ? null : model.bookId + '/' + model.chapterId);
  pendingReflow = false;
  // The chapter as it is laid out: its blocks, with the one a click is about to begin (pendingSpot).
  const draft = { blocks: model.blocks.slice() };
  if (pendingSpot) pendingSpot.insert(draft);
  const source = { id: model.chapterId, blocks: draft.blocks };
  // The text blocks of more than one block (canvases.mjs): each a node of its own. (In a narrow
  // window nothing stands free: their blocks are in the text.)
  textGroups = new Map();
  textMembers = new Set();
  if (!isNarrow()) for (const group of textBlocks(draft.blocks)) {
    const list = group.blocks.map(index => draft.blocks[index]);
    if (list.length < 2 || !list[0].place) continue;
    textGroups.set(list[0].id, { id: group.id, blocks: list });
    for (const block of list.slice(1)) textMembers.add(block.id);
  }
  for (const id of [...textNodes.keys()]) if (![...textGroups.values()].some(group => group.id === id)) { textNodes.delete(id); textFacts.delete(id); }
  // The canvas in view: that of the block being written in, or the block the view is at (the
  // last canvas on the empty page after the last). Its layout is the page's.
  {
    const ids = canvasIds(draft.blocks);
    const at = id => draft.blocks.findIndex(block => block.id === id);
    const index = lastEdit && at(lastEdit) >= 0 ? at(lastEdit) : at(viewBlock);
    viewCanvas = index >= 0 ? ids[index] : model.blank ? ids.at(-1) ?? '' : ids[0] ?? '';
    paintLayout(canvas, layoutConfig());
  }
  for (const [id, mount] of mounted) {
    if (!panelById(id)) { mount.view.dispose?.(); mount.sizes?.disconnect(); mounted.delete(id); spaces.delete(id); }
  }
  // A locked book shows no pages until it is unlocked; every book has the voice card.
  if (model.locked) { blocks.clear(); renderLocked(canvas, model, setModal); renderPages(); return; }
  if (!panelById(voiceId)) setTimeout(() => ensureVoice(true));
  // Every block of the chapter can have a node.
  const blockIds = new Set(source.blocks.map(block => block.id));
  // How the window fits the page says how many pages stand side by side and how tall a column is.
  canvas.dataset.fixed = String(!isNarrow());
  fitPage();
  const per = perPage();
  const across = pagesAcross();
  const layoutColumns = per * across;
  canvas.style.setProperty('--column-width', columnWidth() + 'px');
  // The page keeps its size whatever the text block's: the block stands in it where it was put.
  {
    const frame = frameNow();
    const inner = isNarrow() ? null : pageInner();
    // (Where the text block's columns stand in the page: canvas.css.)
    if (inner && frame.x) canvas.style.setProperty('--frame-x', Math.round(frame.x * inner.wide * 100) / 100 + 'px'); else canvas.style.removeProperty('--frame-x');
    if (inner && frame.at) canvas.style.setProperty('--frame-y', Math.round(frame.at * pageCapacity() * 100) / 100 + 'px'); else canvas.style.removeProperty('--frame-y');
    canvas.dataset.framed = String(Boolean(inner) && (frame.w < 1 || frame.h < 1 || frame.x > 0 || frame.at > 0));
  }
  // Beside several columns the voice widget floats over them; in a single column it is an
  // ordinary item in the flow.
  const voicePanel = layoutColumns > 1 ? model.panels.find(panel => panel.id === voiceId && ['workspace', 'page'].includes(panel.placement.kind)) : null;
  const voiceNode = voicePanel ? getPanel(voicePanel) : null;
  for (const id of blocks.keys()) if (!blockIds.has(id)) blocks.delete(id);
  canvas.style.setProperty('--columns', String(layoutColumns));
  canvas.dataset.columns = String(layoutColumns);
  // Pages side by side stand further apart than columns (canvas.css: the margin before a page's
  // first column). That room is added to its track, not taken from the column: every column is
  // as wide as the page says, so a paragraph cut between two of them breaks its lines alike.
  if (isNarrow()) canvas.style.removeProperty('grid-template-columns');
  else canvas.style.gridTemplateColumns = Array.from({ length: layoutColumns }, (_, index) =>
    (index > 0 && index % per === 0 ? 'calc(var(--column-width) + var(--gutter) + var(--page-gap, 0px))' : 'var(--column-width)')).join(' ');
  const columnNodes = [];
  // Leave a little slack for sub-pixel rounding and the first item's top margin.
  const capacity = columnCapacity();
  // (Stretched with the lines, as every height is: the same text fills the same pages whatever
  // the line spacing the window's height gives.)
  const available = Math.max(120, capacity - 10 * stretch());
  const width = columnWidth();
  // (Text measured at another width, as when the text block was made wider or narrower, by the
  // user or by an agent, is measured anew.)
  if (measuredAtWidth !== null && Math.abs(measuredAtWidth - width) > .5) { heights.clear(); estimates.clear(); }
  measuredAtWidth = width;
  // The column elements are kept from one render to the next, so what is in them can stay put.
  const standing = [...canvas.querySelectorAll(':scope > .column')];
  for (let index = 0; index < layoutColumns; index++) {
    const column = standing[index] ?? element('section', 'column');
    column.dataset.column = String(index + 1);
    column.setAttribute('aria-label', 'Column ' + (index + 1));
    // The first column of a page that stands beside another.
    column.dataset.pageStart = String(index > 0 && index % per === 0);
    delete column.dataset.drop;
    columnNodes.push(column);
  }
  const voice = voiceNode ? placeVoice(voiceNode, layoutColumns, capacity, width, voicePanel) : null;
  const gutterWidth = Number.parseFloat(getComputedStyle(canvas).columnGap) || 20;
  // A blank page says how to begin; once the user is writing, the caret says where.
  const hintFor = source => !editing && source.blocks.every(isBlank) ? 'Click to write' : '';
  // Fill one sheet (two columns of the page, `per`) with the chapter's blocks from block `start`
  // on, and the panels on it (`own`: the ids of the panels on the text that it takes; pinned
  // panels are on every page), until its last column is full. `slot` is where the page stands in the
  // view (0: leftmost): its columns are the view's columns from slot * per on, which matters
  // only for what belongs to the view (the voice widget the text wraps around, the nodes).
  // Returns what goes in each of its columns and `end`, the block the next page begins with.
  // live: the nodes are made and placed; otherwise it only counts, with the same heights, so
  // the pages it finds are the ones a live fill would show.
  // The chapter as the fill goes through it: its blocks, with the boxes in the text (anchors.mjs)
  // anchored to each.
  const inText = panel => panel !== voicePanel && flows(panel.placement) && Boolean(definitions[panel.kind]?.validate(panel.config));
  let flowing = null;
  const itemsOf = source => flowing ??= flowItems(source.blocks, model.panels.filter(inText));
  // The canvas each item is in (canvases.mjs): a block's own, a box the canvas of the block it is
  // anchored to. A canvas begins a fresh sheet, and its items never go on onto another canvas's.
  let itemCanvases = null;
  const canvasOfItems = source => itemCanvases ??= (() => {
    const ids = canvasIds(source.blocks);
    return itemsOf(source).map(item => item.block ? ids[item.index]
      : item.panel.placement.flow === 'after' && item.index > 0 ? ids[item.index - 1] : ids[Math.min(item.index, ids.length - 1)] ?? '');
  })();
  const ghost = { style: { removeProperty() {}, setProperty() {}, getPropertyValue: () => '' }, dataset: {} };
  // What a column of the view (`index`, from 0) loses to boxes on the page (free nodes with the
  // clear space round them, in the page's pixels within the area things stand in): for each that
  // reaches into it, where it begins in the column, how tall it is there, and how much text that
  // costs (its height, by the share of the column's width it takes: all of it where the strip
  // left beside it is too narrow to set text in).
  const boxHoles = (boxes, index, per) => {
    if (!boxes.length) return [];
    const frame = frameNow();
    const area = pageArea();
    const left = frame.x * area.wide + index * (width + gutterWidth) + Math.floor(index / per) * (gutterWidth + (fitted.gap || 0));
    const right = left + width;
    const above = frame.at * area.high;
    const out = [];
    for (const box of boxes) {
      if (box.right <= left || box.left >= right) continue;
      const top = Math.max(0, box.top - above), bottom = Math.min(capacity, box.bottom - above);
      if (bottom <= top) continue;
      const side = (Math.max(box.left, left) + Math.min(box.right, right)) / 2 >= (left + right) / 2 ? 'right' : 'left';
      let depth = side === 'right' ? right - Math.max(box.left, left) : Math.min(box.right, right) - left;
      if (width - depth < VOICE_MIN_TEXT) depth = width;
      out.push({ top, height: bottom - top, loss: (bottom - top) * depth / width });
    }
    return out;
  };
  // The boxes of the free nodes of each screen of pages (by the first of its sheets), from where
  // the layout will put them, and what they say taken together (to tell when they have changed).
  const freeBoxesOf = sheets => {
    const area = pageArea();
    const boxes = new Map();
    if (!area) return { boxes, said: '' };
    sheets.forEach((sheet, index) => {
      if (!sheet.free?.length) return;
      const screen = index - sheet.slot;
      boxes.set(screen, [...(boxes.get(screen) ?? []), ...sheet.free]);
    });
    for (const [screen, items] of boxes) {
      const { nodes, placed } = freePlaces(items, area, pageCapacity(), item => (item.block ? blocks.get(item.block.id) : mounted.get(item.panel.id)?.node) ?? ghost);
      boxes.set(screen, nodes.map(({ key }) => {
        const { track, span, top, tall } = placed.get(key);
        const left = (track - 1) / FREE_UNITS * area.wide;
        return { left: Math.round(left - VOICE_GAP), right: Math.round(left + span / FREE_UNITS * area.wide + VOICE_GAP), top: Math.round(top - VOICE_GAP), bottom: Math.round(top + tall + VOICE_GAP) };
      }));
    }
    return { boxes, said: JSON.stringify([...boxes]) };
  };
  // carry: the page before ended part way through a paragraph, { id, first } (how much of it,
  // in pixels, that page showed): this page begins with the rest. prior: that cut's record when
  // the page before is in view beside this one (the two parts share the block's node and its
  // echo). beside: the page after this one is in view.
  const fill = (source, from, own, live, slot = 0, { carry = null, prior = null, beside = false, screen = 0 } = {}) => {
    // The columns of a page of this canvas (its own layout, or the book's).
    const per = perFor(canvasOfItems(source)[from] ?? viewCanvas);
    const base = slot * per;
    // What each of its columns loses to what the text wraps around: the voice widget, and the
    // free nodes of the pages it is in view with (`screen`: the first of them).
    const holes = Array.from({ length: per }, (_, column) => [
      ...(voice?.holes.has(base + column) ? [{ top: voice.holeTop, height: voice.holeHeight, loss: voice.holes.get(base + column).loss }] : []),
      ...boxHoles(freeBoxes.get(screen) ?? [], base + column, per)]);
    const items = itemsOf(source);
    const hint = live ? hintFor(source) : '';
    const queued = Array.from({ length: per }, () => []);
    for (const panel of model.panels) {
      const p = panel.placement;
      if (panel === voicePanel || inText(panel)) continue;
      if (p.kind !== 'workspace' && !own.has(panel.id)) continue;
      const node = live ? getPanel(panel) : mounted.get(panel.id)?.node ?? ghost;
      if (!node) continue;
      if (live && panel.id === voiceId) { delete node.dataset.floating; node.style.removeProperty('left'); node.style.removeProperty('top'); voiceSpot = null; applyVoiceShape(node, voiceShape(voiceSize(layoutWidth()), { expanded: panel.config?.logExpanded === true, show: panel.config?.show })); }
      // A panel wider than one column starts far enough left to fit (see layout.mjs).
      const span = spanOf(panel.placement, per);
      const column = per === 1 ? 0 : startOf(panelColumn(panel), span, per) - 1;
      if (live) placeHandle(node, base + column + 1, span, layoutColumns, per);
      queued[column].push({ panel, node, top: panelTop(panel), span });
    }
    for (const list of queued) list.sort((a, b) => a.top - b.top);
    const wantedNodes = Array.from({ length: per }, () => []);
    const wrapped = new Set();
    const wide = [];
    const splits = [];
    let carryOut = null;
    let ci = 0;
    let occupied = 0;
    // A page is a stack of bands: two columns of text, then a block that spans both, then two
    // columns again. `floor` is where the band being filled begins (under the last spanning
    // block), `reach` how far down each column has got in it, and `limit` the foot the band is
    // given while the text above a spanning block is spread evenly over the columns (null: the
    // page's own foot). `strict`: nothing is forced into a column that cannot hold it.
    let floor = 0;
    let limit = null;
    let strict = false;
    const reach = Array.from({ length: per }, () => 0);
    const wrapVoice = wanted => {
      let loss = 0;
      for (const hole of holes[ci]) {
        if (wrapped.has(hole) || occupied + wanted + loss <= hole.top || occupied >= hole.top + hole.height) continue;
        wrapped.add(hole);
        loss += hole.loss;
      }
      return loss;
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
      const placed = slot ?? (span > 1 ? (live ? spaceFor(panel.id, base + ci) : ghost) : node);
      placed.style.marginTop = gap ? gap + 'px' : '';
      wantedNodes[ci].push(placed);
      if (span > 1) {
        const at = occupied + gap;
        const entry = { panel, node, start: base + ci, span, slots: [placed] };
        wide.push(entry);
        for (let k = 1; k < span; k++) {
          const later = { panel, node, top: at / capacity, slot: live ? spaceFor(panel.id, base + ci + k) : ghost, fixed: at };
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
    // A column is done with: its panels go in. In a band that a spanning block ends, only the
    // ones that belong above the band's foot; the rest are for the bands below.
    const closeColumn = () => {
      if (limit === null) settleRest();
      else while (queued[ci].length && queued[ci][0].top * capacity < limit) settle(queued[ci].shift());
      reach[ci] = occupied;
    };
    const nextColumn = () => { closeColumn(); ci++; occupied = floor; };
    // Would this column still hold its remaining panels if a block of this height went in now?
    // Panels slide up to sit right under the text when their own place is taken, so what matters
    // is the total: the text so far, this block, and every panel still to come in the column.
    const fitsWithPanels = wanted => occupied + wanted +
      queued[ci].reduce((sum, item) => sum + (limit === null || item.top * capacity < limit ? estimatedPanelHeight(item.panel, item.node) : 0), 0) <= (limit === null ? available : limit + .5);
    // The sheet is full when the next block would have to be forced into its last column beside
    // what is already there: that block begins the next sheet (`more`: the sheet has a block).
    const full = wanted => ci === per - 1 && (occupied > 0 || queued[ci].length) && !fitsWithPanels(wanted);
    const place = (node, wanted, more) => {
      let extra = wrapVoice(wanted);
      settleDue(wanted + extra);
      // Text fills the room around a column's widgets and moves on when it would push them, or
      // itself, past the bottom: widgets take real space in the layout. A block is only forced
      // into a column that has nothing else in it, so one taller than a column still lands.
      if ((occupied > 0 || queued[ci].length) && !fitsWithPanels(wanted + extra) && ci < per - 1) {
        nextColumn();
        extra = wrapVoice(wanted);
        settleDue(wanted + extra);
      }
      if (more && full(wanted + extra)) return false;
      wantedNodes[ci].push(node);
      occupied += wanted + extra;
      return true;
    };
    // A paragraph (or list item, or code) that does not fit the rest of the column is cut
    // between two lines when the page has a column after this one: the lines that fit stay at
    // the foot of this column and the rest goes on at the top of the next (settleSplits cuts it
    // at a real line). Not for a line or two either side: then it moves on whole, as anything
    // else does.
    const lineStep = config.fontSize * config.lineHeight * stretch();
    const splitAt = (wanted, extra, block) => {
      const later = queued[ci].reduce((sum, item) => sum + (limit === null || item.top * capacity < limit ? estimatedPanelHeight(item.panel, item.node) : 0), 0);
      const room = (limit === null ? available : limit) - occupied - later - extra;
      const first = Math.floor(room / lineStep) * lineStep;
      return first >= 2 * lineStep && wanted - first >= 2 * lineStep ? first : 0;
    };
    const placeText = (block, node, wanted, more) => {
      let extra = wrapVoice(wanted);
      settleDue(wanted + extra);
      if (!fitsWithPanels(wanted + extra)) {
        const first = splitAt(wanted, extra, block);
        if (first && ci < per - 1) {
          const echo = live ? echoFor(block.id, node) : ghost;
          const front = live && frontPart.get(block.id) === 1 ? 1 : 0;
          const head = front ? echo : node;
          const tail = front ? node : echo;
          wantedNodes[ci].push(head);
          // (Where the column ends for it: the band's foot, above a block that spans the page.)
          const foot = limit;
          occupied += first;
          nextColumn();
          const rest = wanted + extra - first;
          const below = wrapVoice(rest);
          settleDue(rest + below);
          wantedNodes[ci].push(tail);
          occupied += rest + below;
          if (live) splits.push({ id: block.id, real: node, echo, head, tail, front, first, foot });
          return true;
        }
        // At the foot of the page's last column: the lines that fit end the page, and the next
        // one begins with the rest (carry). Not while a band is spread over the columns above a
        // block that spans the page: that band ends on this page.
        if (first && limit === null) {
          const echo = live && beside ? echoFor(block.id, node) : null;
          const front = echo && frontPart.get(block.id) === 1 ? 1 : 0;
          const head = live ? (front ? echo : node) : ghost;
          wantedNodes[ci].push(head);
          occupied += first;
          const record = live ? { id: block.id, real: node, echo, head, tail: null, front, first } : null;
          if (record) splits.push(record);
          carryOut = { id: block.id, first, record };
          return false;
        }
        if (ci < per - 1 && (occupied > 0 || queued[ci].length)) {
          nextColumn();
          extra = wrapVoice(wanted);
          settleDue(wanted + extra);
        }
      }
      if (more && full(wanted + extra)) return false;
      wantedNodes[ci].push(node);
      occupied += wanted + extra;
      return true;
    };
    // A table wider than a column spans the adjacent columns it needs: it is laid over them like
    // a wide panel (settle, layWide), at the place in the text it has reached.
    const placeWide = (node, block, wanted, more) => {
      node.style.removeProperty('left'); node.style.removeProperty('top'); node.style.removeProperty('width');
      // (Kept to one column by the user: it scrolls sideways there.)
      const span = block.span === 1 ? 1 : spanFor(tableWidths.get(block.id) ?? estimateTableWidth(block, config.fontSize), width, gutterWidth, per);
      node.dataset.wants = String(span);
      node.dataset.span = '1';
      if (span < 2) return place(node, wanted, more);
      let extra = wrapVoice(wanted);
      settleDue(wanted + extra);
      if ((occupied > 0 || queued[ci].length) && !fitsWithPanels(wanted + extra) && ci < per - 1) {
        nextColumn(); extra = wrapVoice(wanted); settleDue(wanted + extra);
      }
      if (more && full(wanted + extra)) return false;
      // In the last column there is nothing to span: the table scrolls sideways in its column.
      const room = Math.min(span, per - ci);
      if (room < 2) { wantedNodes[ci].push(node); occupied += wanted + extra; return true; }
      node.dataset.span = String(room);
      settle({ panel: { id: block.id, guess: wanted }, node, top: occupied / capacity, span: room, fixed: occupied });
      return true;
    };
    const branched = live ? branches(source.blocks.map(levelOf)) : null;
    // `index` here and below counts the page's items (flowItems): its blocks in order, with the
    // boxes anchored to each.
    const nodeFor = index => {
      const { block, panel, index: own } = items[index];
      if (panel) return live ? getPanel(panel) : mounted.get(panel.id)?.node ?? ghost;
      const node = live ? renderBlock(block, hint) : ghost;
      if (live) paintBranches(node, branched[own]);
      return node;
    };
    const heightOf = (index, across) => items[index].block ? estimatedHeight(items[index].block, across) : estimatedPanelHeight(items[index].panel, nodeFor(index));
    const spans = index => per > 1 && (items[index].block ? spansPage(items[index].block) : spanOf(items[index].panel.placement, per) > 1);
    // One item into the columns, after the ones before it. False: the page is full before it.
    const put = index => {
      if (carryOut) return false;
      const { block, panel } = items[index];
      const node = nodeFor(index);
      if (panel) {
        // A box in the text: where the text has got to, as tall as it is.
        node.style.marginTop = '';
        if (!place(node, heightOf(index), strict || index > from)) return false;
        if (live) placeHandle(node, base + ci + 1, 1, layoutColumns, per);
        return true;
      }
      // (What a node had as a free one is not a margin in the text.)
      if (live && node.style.marginTop) node.style.marginTop = '';
      if (live && (node.style.gridColumn || node.style.gridRow)) { node.style.gridColumn = ''; node.style.gridRow = ''; node.style.removeProperty('top'); }
      if (live && node.dataset.wide) {
        // It spanned the columns before: its column lays it out again.
        delete node.dataset.wide;
        for (const name of ['left', 'top', 'width']) node.style.removeProperty(name);
      }
      const wanted = estimatedHeight(block, width);
      const more = strict || index > from;
      return isTable(block) ? placeWide(node, block, wanted, more) : splittable(block) && per > 1 ? placeText(block, node, wanted, more) : place(node, wanted, more);
    };
    // What laying a band out changes, to try it again another way.
    const keep = () => ({ ci, occupied, queued: queued.map(list => [...list]), counts: wantedNodes.map(list => list.length),
      wide: wide.length, splits: splits.length, carryOut, wrapped: [...wrapped], reach: [...reach] });
    const back = kept => {
      ci = kept.ci; occupied = kept.occupied;
      kept.queued.forEach((list, at) => { queued[at] = [...list]; });
      wantedNodes.forEach((list, at) => { list.length = kept.counts[at]; });
      wide.length = kept.wide;
      splits.length = kept.splits;
      carryOut = kept.carryOut;
      wrapped.clear();
      for (const column of kept.wrapped) wrapped.add(column);
      kept.reach.forEach((value, at) => { reach[at] = value; });
    };
    // A block that spans the page's columns (edges.mjs): the text of the band above it, from
    // block `from` on and laid out as usual so far (`kept`: as things stood before it), is spread
    // over the columns so that they end level, and the block goes under them at full width, with
    // a slot kept for it in each column (laid over them by layWide, like a wide panel). The text
    // after it begins a new band under it. False: there is no room for it under the text, which
    // stays as it was, and the next page begins with it.
    const pageWide = per * width + (per - 1) * gutterWidth;
    // carried: the rest of a wide paragraph the page before was cut in, { node, rest }: it goes
    // at the top of this page, as wide as the first part.
    const placeSpan = (index, since, kept, carried = null) => {
      const { block, panel } = items[index];
      const id = (block ?? panel).id;
      let node = carried?.node ?? nodeFor(index);
      let wanted = carried?.rest ?? heightOf(index, pageWide);
      const usual = () => { back(kept); for (let at = since; at < index; at++) put(at); };
      if (index > since) {
        // The band's foot is tried at each height its first column could end at, from an even
        // split down; the first that holds all of the text is the one.
        const sums = [];
        for (let at = since, sum = 0; at < index; at++) sums.push(sum += heightOf(at, width));
        const total = sums.at(-1);
        let level = false;
        // First the even split, cut between lines when a paragraph can be; then each foot a
        // whole block ends at.
        for (const sum of [Math.ceil(total / 2 / lineStep) * lineStep, ...sums]) {
          if (sum < total / 2 - .5 || floor + sum > available) continue;
          back(kept);
          limit = floor + sum;
          strict = true;
          let at = since;
          while (at < index && put(at)) at++;
          level = at === index;
          if (level) break;
          limit = null;
          strict = false;
        }
        // (Not while `limit` stands: the panels below the band stay for the bands below.)
        if (!level) usual();
        // The band ran past the page, cutting a paragraph at its foot: the block that spans the
        // page goes on the next one.
        if (carryOut) return false;
      }
      if (limit === null) reach[ci] = occupied;
      else closeColumn();
      limit = null;
      strict = false;
      // Panels that belong above where the block will be go in above it, in each column.
      let top;
      do {
        top = Math.max(...reach);
        for (let column = 0; column < per; column++) {
          ci = column;
          occupied = reach[column];
          while (queued[column].length && queued[column][0].top * capacity < top) settle(queued[column].shift());
          reach[column] = occupied;
        }
      } while (Math.max(...reach) > top);
      // It does not run under the voice widget: it starts below it.
      // (Unless it would not fit the page from there and does from where the text ends: then it
      // stays, and the widget stands over it until it is moved away.)
      // (Nor under a node that stands free on the page.)
      for (const hole of holes.flat().sort((a, b) => a.top - b.top))
        if (top < hole.top + hole.height && top + wanted > hole.top && (hole.top + hole.height + wanted <= available || top + wanted > available)) top = hole.top + hole.height;
      // A paragraph as wide as the page that runs past its foot is cut there, after the last
      // line that fits, as one in a column is (placeText): the rest goes on at the top of the
      // next page, as wide as this part. Not for a line or two either side: then it moves on
      // whole.
      let cut = null;
      if (!carried && block && splittable(block) && top + wanted > available) {
        const first = Math.floor((available - top) / lineStep) * lineStep;
        if (first >= 2 * lineStep && wanted - first >= 2 * lineStep) {
          const real = node;
          if (live) real.dataset.wide = 'true';
          const echo = live && beside ? echoFor(block.id, real) : null;
          const front = echo && frontPart.get(block.id) === 1 ? 1 : 0;
          node = live ? (front ? echo : real) : ghost;
          const record = live ? { id: block.id, real, echo, head: node, tail: null, front, first, frame: columnNodes[base] } : null;
          if (record) splits.push(record);
          cut = { id: block.id, first, record };
          wanted = first;
        }
      }
      if (!cut && index > from && top + wanted > available) { usual(); return false; }
      const slots = reach.map((reached, column) => {
        const slot = live ? spaceFor(id, base + column) : ghost;
        slot.style.marginTop = top - reached > 0 ? (top - reached) + 'px' : '';
        wantedNodes[column].push(slot);
        return slot;
      });
      if (live && block) node.dataset.wide = 'true';
      if (live && panel) placeHandle(node, base + 1, per, layoutColumns, per);
      // (A part of a cut paragraph is as tall as its part, not as the paragraph.)
      wide.push({ panel: panel ?? { id, guess: wanted }, node, start: base, span: per, slots, ...(cut || carried ? { height: wanted } : {}) });
      if (cut) carryOut = cut;
      floor = top + wanted;
      reach.fill(floor);
      ci = 0;
      occupied = floor;
      return true;
    };
    // The rest of a paragraph the page before ended part way through: at the top of this one.
    let begin = from;
    if (carry && items[from]?.block?.id === carry.id) {
      const { block } = items[from];
      const node = nodeFor(from);
      const rest = Math.max(lineStep, estimatedHeight(block, width) - carry.first);
      settleDue(rest);
      let tail = ghost;
      if (live) {
        if (prior?.id === carry.id && prior.echo) { tail = prior.front ? node : prior.echo; prior.tail = tail; }
        else { tail = node; splits.push({ id: block.id, real: node, echo: null, head: null, tail: node, front: 1, first: carry.first }); }
      }
      if (spans(from)) {
        // Cut as wide as the page, it goes on as wide as the page.
        if (live) tail.dataset.wide = 'true';
        placeSpan(from, from, keep(), { node: tail, rest: Math.max(lineStep, heightOf(from, pageWide) - carry.first) });
      } else {
        wantedNodes[ci].push(tail);
        occupied += rest;
      }
      begin = from + 1;
    }
    let to = begin;
    let band = { from: begin, kept: keep() };
    const canvasOf = canvasOfItems(source);
    // What was put somewhere (a free node: placements.mjs) is not part of the text that flows: it
    // takes no room in the columns, and is drawn over the page where it stands (layFree). It is
    // on the page its place in the order of the text is on.
    const freeItems = [];
    for (let index = begin; index < items.length; index++) {
      // The end of its canvas: the next canvas begins a sheet of its own.
      if (index > from && canvasOf[index] !== canvasOf[index - 1]) break;
      // (A block in a text block's box is where the box is: with the block the box is kept with.)
      if (items[index].block && textMembers.has(items[index].block.id)) { to = index + 1; continue; }
      if (isFree(items[index].block ? 'block' : 'panel', items[index].block ?? items[index].panel)) {
        const group = items[index].block ? textGroups.get(items[index].block.id) : null;
        freeItems.push(group ? { ...items[index], text: group } : items[index]); to = index + 1; continue;
      }
      if (spans(index)) {
        if (!placeSpan(index, band.from, band.kept) || carryOut) break;
        band = { from: index + 1, kept: keep() };
      } else if (!put(index)) break;
      to = index + 1;
    }
    // A paragraph cut at the foot of the page: the next page begins with it, and this one holds it too.
    if (carryOut) to = items.findIndex((item, index) => index >= begin && item.block?.id === carryOut.id);
    for (; ci < per; ci++, occupied = floor) settleRest();
    // `to`: the item the next page begins with; `end`: the block it begins with, or that follows
    // the boxes it begins with (after the cut paragraph, which this page holds the start of).
    return { to, end: carryOut ? items[to].index + 1 : items[to]?.index ?? source.blocks.length, wantedNodes, wide, splits, freeItems, carry: carryOut, canvas: canvasOf[from] ?? '' };
  };
  // The sheets of the chapter: two columns after two columns, each as much as fits, standing side
  // by side in canvases of as many as the window shows across (a page is a canvas). A panel on
  // the text is on the sheet that holds the block it is anchored to (placement.blockId; without
  // one, the first). Counting it in can push that block off the sheet: the panel stays on the
  // sheet that took it.
  const sheetsOf = source => {
    const items = itemsOf(source);
    const anchored = model.panels.filter(panel => panel !== voicePanel && !inText(panel) && panel.placement.kind === 'page')
      .map(panel => ({ id: panel.id, at: Math.max(0, source.blocks.findIndex(block => block.id === panel.placement.blockId)) }));
    const taken = new Set();
    const out = [];
    // A page begins with an item: a block, or a box that did not fit under its paragraph on the
    // page before (`at`); `start` and `end` are the blocks it holds.
    let at = 0;
    let carry = null;
    let canvasAt = null;   // the canvas the sheets are of, and the sheet it begins with
    let canvasFrom = 0;
    do {
      const own = new Set();
      // Each canvas begins on a fresh screen: its first sheet is the leftmost in view.
      const canvasHere = canvasOfItems(source)[at] ?? '';
      if (canvasHere !== canvasAt) { canvasAt = canvasHere; canvasFrom = out.length; }
      const slot = (out.length - canvasFrom) % across;
      let end, to, cut, free;
      for (;;) {
        ({ end, to, carry: cut, freeItems: free } = fill(source, at, own, false, slot, { carry, screen: out.length - slot }));
        const more = anchored.filter(item => !taken.has(item.id) && !own.has(item.id) && (item.at < end || !source.blocks.length));
        if (!more.length) break;
        for (const item of more) own.add(item.id);
      }
      for (const id of own) taken.add(id);
      for (const item of items.slice(at, to)) if (item.panel) own.add(item.panel.id);
      const start = items[at]?.index ?? 0;
      // A page that begins with the rest of a paragraph is named by the block after it, when it
      // holds one: the paragraph itself is the page before's, where it begins.
      const first = carry && start + 1 < end ? source.blocks[start + 1]?.id : source.blocks[start]?.id;
      out.push({ source, slot, at, start, end, first: first ?? null, next: source.blocks[end]?.id ?? null, panels: own, canvas: canvasHere, free, ...(carry ? { carry } : {}) });
      at = to;
      carry = cut ? { id: cut.id, first: cut.first } : null;
    } while (at < items.length || carry);
    // A text block that is on more pages than one goes on on the pages after its own, of its
    // canvas: on the canvas's next sheet, or on one more, which holds only that (`rest`).
    for (let index = 0; index < out.length; index++) {
      for (const item of out[index].free ?? []) {
        if (!item.text || item.part) continue;
        const parts = textFacts.get(item.text.id)?.parts ?? 1;
        for (let part = 1; part < parts; part++) {
          const to = index + part;
          if (!out[to] || out[to].blank || out[to].canvas !== out[index].canvas) {
            const prior = out[to - 1];
            out.splice(to, 0, { source, slot: (prior.slot + 1) % across, at: items.length, start: prior.end, end: prior.end, first: null, next: prior.next, panels: new Set(), canvas: prior.canvas, free: [],
              rest: out.filter(sheet => sheet.rest && sheet.canvas === prior.canvas).length + 1 });
          }
          out[to].free = [...(out[to].free ?? []), { ...item, part }];
          out[to].more = [...(out[to].more ?? []), { ...item, part }];
        }
      }
    }
    return out;
  };
  // The text makes way for the free nodes of its page (the wrap: voice-wrap.mjs), which costs
  // its columns room; and which page a free node is on comes of how the text fills the pages.
  // So the pages are counted with the boxes known, and again when they turn out otherwise (a
  // time or two: boxes that will not settle are left as they were last counted with).
  for (let pass = 0; ; pass++) {
    sheets = sheetsOf(source);
    const next = freeBoxesOf(sheets);
    if (next.said === freeSaid || pass === 2) break;
    freeBoxes = next.boxes;
    freeSaid = next.said;
  }
  // The page showing is the one that holds the block the reader is at: the block being written
  // in, otherwise the block the view was last turned to; or the empty page after the last
  // (New page), until something is written. The view shows its sheets side by side.
  const writing = lastEdit && source.blocks.some(block => block.id === lastEdit);
  if (writing) { viewBlock = lastEdit; viewRest = null; }
  const blankPage = Boolean(model.blank) && !writing;
  if (model.blank && writing && !layoutPreview) queueOperation(state => { delete state.blank; return true; }, false, false);
  if (blankPage) sheets.push({ source, slot: 0, at: itemsOf(source).length, start: source.blocks.length, end: source.blocks.length, first: null, next: null, panels: new Set(), blank: true });
  const at = source.blocks.findIndex(block => block.id === viewBlock);
  // (A paragraph cut at the foot of a page is on two: the one with the part its node is in.)
  const holding = sheets.filter(sheet => at >= sheet.start && at < sheet.end);
  shown = blankPage ? sheets.at(-1) : (frontPart.get(viewBlock) === 1 ? holding.at(-1) : holding[0]) ?? sheets[0];
  if (viewRest && !blankPage) {
    const rest = sheets.find(sheet => sheet.rest === viewRest.n && (sheet.canvas ?? '') === viewRest.canvas);
    if (rest) shown = rest; else viewRest = null;
  }
  const leftmost = sheets.indexOf(shown) - shown.slot;
  spread = sheets.slice(leftmost, leftmost + across).filter((sheet, index) => sheet.slot === index);
  canvas.dataset.sheet = String(pageNumberOf(shown));
  canvas.dataset.blank = String(blankPage);
  const wantedNodes = columnNodes.map(() => []);
  const wide = [];
  const splits = [];
  const free = [];
  let prior = null;
  spread.forEach((sheet, index) => {
    // (A page of the rest of text blocks holds nothing of the page's own text.)
    const filled = sheet.rest ? { wantedNodes: Array.from({ length: per }, () => []), wide: [], splits: [], freeItems: [], carry: null }
      : fill(sheet.source, sheet.at, sheet.panels, true, sheet.slot, { carry: sheet.carry, prior, beside: index < spread.length - 1, screen: sheets.indexOf(sheet) - sheet.slot });
    filled.wantedNodes.forEach((list, at) => { wantedNodes[sheet.slot * per + at] = list; });
    wide.push(...filled.wide);
    splits.push(...filled.splits);
    free.push(...filled.freeItems, ...(sheet.more ?? []));
    prior = filled.carry?.record ?? null;
  });
  // The free nodes of the pages in view, each where it was put, over the page. (The columns are
  // in the page first: where they are is what a place is measured against.)
  for (const column of columnNodes) if (!column.isConnected) canvas.append(column);
  const freeNodes = layFree(free, { capacity: pageCapacity(), hint: hintFor(source) });
  // Put every node where it belongs without taking it out of the page first. A node that is
  // removed and re-inserted is reset by the browser (a widget's frame reloads and its script
  // starts over; a terminal loses its scroll), so nodes that stay are left alone and nodes
  // that change place are moved in one step.
  // In two passes over the canvas and its columns: first everything moves to where it now
  // belongs, then what is left over goes. Dropping a column before its panels have moved out
  // (fewer columns, or a panel turning wide) would take them out of the page after all.
  const top = [...columnNodes, ...wide.map(entry => entry.node), ...freeNodes, ...(voiceNode ? [voiceNode] : [])];
  arrange(canvas, top, { prune: false });
  // Each column keeps its two wrap nodes first: the float that makes room for the voice widget.
  const inColumn = columnNodes.map((column, index) => [...wrapNodes(column), ...wantedNodes[index]]);
  columnNodes.forEach((column, index) => arrange(column, inColumn[index], { prune: false }));
  columnNodes.forEach((column, index) => prune(column, inColumn[index]));
  prune(canvas, top);
  layWide(wide, columnNodes);
  lastSplits = splits;
  settleSplits(splits);
  nodeSelection?.refresh();
  textFrame?.redraw();
  setModal(modal);
  renderPages();
  restoreSelection(bookmark);
  // What arrived while its page was not in view is marked now that it is.
  for (const id of arrivedBlocks) {
    const node = blocks.get(id);
    if (node?.isConnected) { arrivedBlocks.delete(id); markArrived(node); }
    else if (!blockIds.has(id)) arrivedBlocks.delete(id);
  }
  // The place the reader is at is kept with the chapter, as a block: the one the page showing
  // begins with, written when the view has gone to another page than the one it names.
  if (writable() && !layoutPreview && !blankPage && pageOf(model.blockId ?? null) !== pageOf(shown.first)) {
    const at = shown.first;
    queueOperation(state => { state.blockId = at; return true; }, false, false);
  }
  scheduleMeasure();
  scheduleWrap();
}

function setModal(shown) {
  modal = shown;
  for (const mount of mounted.values()) mount.view.visible?.(!shown && !recording.open && !menuOpen && mount.node.isConnected);
}

function geometry() {
  if (geometryFrame) return;
  geometryFrame = requestAnimationFrame(() => {
    geometryFrame = null;
    for (const mount of mounted.values()) mount.view.geometry?.();
  });
}

// Draw the page at the size that fits the window: laid out at its own size (scale.mjs), scaled
// by a transform and centred. The page width setting is how much of the room it takes. The
// window's width chooses the scale, and how many pages stand side by side when that is the
// window's to choose; its height is met by stretching the line spacing a little, and every
// height on the page with it, so the page holds the same and fills the window. A narrow window's
// single column is not a fixed page and is not scaled. True: the page has to be laid out again
// (other pages across, or another stretch).
function fitPage() {
  const style = canvas.style;
  if (isNarrow()) {
    setScale(1);
    for (const name of ['transform', 'margin-right', 'margin-bottom', 'min-width', 'min-height', '--page-scale', '--stretch', '--room', '--page-gap']) style.removeProperty(name);
    return false;
  }
  // Not while something is dragged to a size or a place: it has what the drag gives it, and a
  // page laid out again would take that away. The drop lays the page out, and fits it.
  if (fitted.across && (document.body.classList.contains('resizing') || document.body.classList.contains('dragging'))) return false;
  // The page's own size, from its columns and its spacing and not from the room the window
  // gives it. (Taken from the room, the scale fed itself: the margins below change the room,
  // and with every pass the page was drawn a little smaller.)
  // (The page's least size is of the fit before: taken off while the room is measured, so that a
  // page that was larger does not give the window a scrollbar, and the room a narrower width.)
  style.minWidth = '';
  style.minHeight = '';
  const set = getComputedStyle(canvas);
  const number = name => Number.parseFloat(set[name]) || 0;
  const page = { per: perPage(), ...pageSize(config), gutter: number('columnGap'), margin: number('paddingLeft'), padY: number('paddingTop') + number('paddingBottom') };
  const top = canvas.offsetTop;
  const foot = get('strip')?.offsetHeight ?? 0;
  // (A pixel short of the room: a page drawn a fraction of a pixel too tall would give the window
  // a scrollbar, which takes from the width the page was fitted to.)
  const room = { width: document.documentElement.clientWidth, height: Math.max(120, window.innerHeight - top - foot - 1) };
  if (!room.width) return false;
  const stretchable = config.stretchLines !== false;
  const fit = config.autoColumns !== false ? bestFit(room, page, { stretchable })
    : fitFor(room, page, Math.max(1, Math.round(config.columns / perPage())), stretchable);
  // The scale and the stretch are kept to a thousandth, rounded down: the page never comes out
  // larger than the room, and the stretch is the one that fills the height at the scale as kept.
  const share = Math.min(1, (config.pageWidth ?? 100) / 100);
  const k = Math.floor(fit.k * share * 1000) / 1000;
  const r = Math.max(stretchable ? STRETCH.min : 1, Math.floor(stretchFor(room, page, k / share, stretchable) * 1000) / 1000);
  const next = { across: fit.across, r, gap: Math.floor(fit.gap) };
  const before = { across: pagesAcross(), r: fitted.r };
  if (next.r !== fitted.r) {
    // Every height the layout keeps is of the stretch it was measured at.
    const ratio = next.r / fitted.r;
    for (const kept of [heights, estimates]) for (const [id, height] of kept) kept.set(id, height * ratio);
  }
  fitted = next;
  style.setProperty('--stretch', String(next.r));
  style.setProperty('--room', String(Math.round(ownRoom() * 10000) / 10000));
  style.setProperty('--page-gap', next.gap + 'px');
  style.setProperty('--column-height', columnCapacity() + 'px');
  const width = fit.width - (fit.across - 1) * (fit.gap - next.gap);
  const height = page.padY + next.r * page.columnHeight;
  // The page keeps this size whatever its text block's (a smaller block stands in it).
  style.minWidth = width + 'px';
  style.minHeight = height + 'px';
  setScale(k);
  // For what is drawn on the page but must keep its size on the screen (handles, outlines).
  style.setProperty('--page-scale', String(k));
  // Centred both ways: what the window has left over is the same on either side of the page, and
  // above it as below.
  style.transform = 'translate(' + Math.max(0, Math.round((room.width - width * k) / 2)) + 'px, ' + Math.max(0, Math.floor((room.height - height * k) / 2)) + 'px) scale(' + k + ')';
  // The transform does not change the room the page takes in the window's own layout: the
  // margins take the difference back (or give it), so the footer sits under the page as drawn.
  style.marginRight = Math.round(width * (k - 1)) + 'px';
  style.marginBottom = Math.floor(height * (k - 1)) + 'px';
  return pagesAcross() !== before.across || next.r !== before.r;
}

function scheduleMeasure() {
  if (!model || measurementFrame) return;
  measurementFrame = requestAnimationFrame(() => { measurementFrame = null; measurePage(); });
}
// The page as it is laid out is measured: what each column holds and how tall each thing really
// is. True: something was not as tall as the layout took it to be, and the page was laid out again.
function measurePage() {
  // The window fits the page another way than it is laid out for: laid out again first.
  if (fitPage()) { render(); return true; }
  const capacity = columnCapacity();
  canvas.style.setProperty('--column-height', capacity + 'px');
  metrics = { capacity };
  const columns = [...canvas.querySelectorAll(':scope > .column')];
  if (!columns.length) return false;
  // No panel is taller than its column: past it, it is capped and its body scrolls.
  for (const mount of mounted.values()) if (mount.node.isConnected && capPanel(mount.node, capacity, ownRoom())) pendingReflow = true;
  const own = ownRoom();
  const boxes = [];
  const ownHeight = node => node.classList.contains('panel') ? node.dataset.capped !== 'true' : ['image', 'math', 'table'].includes(node.dataset.kind);
  const facts = columns.map((column, index) => {
    const overflow = column.scrollHeight - column.clientHeight > 3;
    column.dataset.overflow = String(overflow);
    // In the page's own pixels, which is what the layout counts in.
    const rect = pageRect(column);
    const items = [];
    // The floats that keep the column's text clear of the free nodes (voice-wrap.mjs), and how
    // wide the text is set. A paragraph beside or around one is taller by what the float takes
    // of it; the layout counts that room by itself (fill: holes), so it is not part of the
    // paragraph's height. (The voice widget's own float is small, and counted as it always was.)
    const wraps = [...column.querySelectorAll(':scope > .voice-wrap:not([hidden])')].filter(wrap => !(wrap.dataset.wrapOf ?? 'voice').split(' ').includes('voice')).map(wrap => pageRect(wrap));
    const set = column.clientWidth - (Number.parseFloat(getComputedStyle(column).paddingLeft) || 0) - (Number.parseFloat(getComputedStyle(column).paddingRight) || 0);
    const taken = box => wraps.reduce((sum, wrap) => sum + Math.max(0, Math.min(box.top + box.height, wrap.bottom) - Math.max(box.top, wrap.top)) * Math.min(1, wrap.width / Math.max(1, set)), 0);
    for (const node of column.querySelectorAll(':scope > .block:not(.block-echo), :scope > .panel, :scope > .panel-space')) {
      const id = node.dataset.blockId ?? node.dataset.panelId ?? node.dataset.spaceFor;
      const slot = node.classList.contains('panel-space');
      const sized = slot ? mounted.get(id)?.node ?? blocks.get(id) ?? node : node;
      const box = slot ? { top: pageRect(node).top, height: pageRect(sized).height } : pageRect(node);
      const style = getComputedStyle(sized);
      // A paragraph cut between two columns counts whole (settleSplits): it is one block.
      const full = (slot ? sized : node).dataset.full;
      let measured = (full ? Number(full) : box.height) + (Number.parseFloat(style.marginBottom) || 0);
      if (wraps.length && !full && !slot && node.classList.contains('block') && !islandNode(node)) measured = Math.max(config.fontSize * config.lineHeight, measured - taken(box));
      // What has a height of its own has room around it, `own` times that height (--box,
      // canvas.css): counted so here whether that room is there yet or not, and given to it
      // below. Laid over its slots it has no room of its own, and the slots get it.
      if (own && ownHeight(sized)) {
        if (slot) measured = box.height * (1 + own);
        else { measured += own * (box.height - (Number.parseFloat(style.getPropertyValue('--box')) || 0)); boxes.push([sized, box.height]); }
      }
      if (estimates.has(id)) {
        if (Math.abs(measured - estimates.get(id)) > 12) pendingReflow = true;
        estimates.delete(id);
      }
      // What is on the sheet was laid out from the heights known then: a block that has grown
      // or shrunk since (text written into it or taken out) may no longer end the sheet where
      // it did, so the sheet is filled again. Not while a panel is being dragged to a size or
      // a place: it has the size the drag gives it, and a redraw would take that away.
      else if (Math.abs(measured - (heights.get(id) ?? measured)) > 1 && !document.body.classList.contains('resizing') && !document.body.classList.contains('dragging')) pendingReflow = true;
      heights.set(id, measured);
      const bounds = node.getBoundingClientRect();
      const clip = column.getBoundingClientRect();
      const visible = bounds.bottom > clip.top && bounds.top < clip.bottom;
      const item = { kind: blocks.has(id) ? 'block' : 'panel', id, visible,
        top: Math.round(box.top - rect.top + column.scrollTop), height: Math.round(box.height) };
      if (visible && item.kind === 'block' && !slot && !islandNode(node)) {
        if (bounds.top < clip.top) item.start = offsetWhere(node, range => range.getBoundingClientRect().bottom <= clip.top);
        if (bounds.bottom > clip.bottom) item.end = offsetWhere(node, range => range.getBoundingClientRect().bottom <= clip.bottom + 1);
      }
      items.push(item);
    }
    // The floating voice card takes room in the columns it reaches into (its wrap float there):
    // that room is taken, so nothing new is placed under or against the card.
    // (So does a free node the text wraps around: `wrap` says its room is not its place.)
    for (const wrap of column.querySelectorAll(':scope > .voice-wrap:not([hidden])')) {
      const float = pageRect(wrap);
      if (!float.height) continue;
      const of = wrap.dataset.wrapOf ?? 'voice';
      items.push({ kind: 'panel', id: of.split(' ').includes('voice') ? voiceId : 'wrap', top: Math.round(float.top - rect.top + column.scrollTop), height: Math.round(float.height) });
    }
    // Columns stretch to full height, so occupancy comes from the last item's bottom edge.
    const used = overflow ? column.scrollHeight : items.reduce((max, item) => Math.max(max, item.top + item.height), 0);
    return { column: index + 1, x: rect.x, y: rect.y, width: rect.width, height: rect.height,
      occupied: used, ...columnSpace(items, capacity), overflow, items };
  });
  // A block that stands free on the page is measured too: its height is what the layout counts
  // with, where it pushes another free node down under it and where the text makes way for it.
  for (const node of canvas.querySelectorAll(':scope > .block[data-free="true"]')) {
    const id = node.dataset.blockId;
    const measured = node.offsetHeight * (Number(getComputedStyle(node).zoom) || 1);
    if (!measured) continue;
    const before = heights.get(id) ?? estimates.get(id) ?? measured;
    estimates.delete(id);
    heights.set(id, measured);
    if (Math.abs(measured - before) > 1 && !document.body.classList.contains('resizing') && !document.body.classList.contains('dragging')) pendingReflow = true;
  }
  const layout = {
    revision, ...(shown?.first ? { blockId: shown.first } : {}), columns: facts, overflow: facts.some(value => value.overflow),
    // The window's pages: the block each canvas of the chapter begins with.
    // A canvas with no block of its own (only boxes of the text) says where it stands in the text.
    pages: screensOf(sheets).filter(([sheet]) => !sheet.blank).map(group => {
      const own = group.some(sheet => sheet.end > sheet.start);
      const lead = own ? group.find(sheet => sheet.end > sheet.start) : group[0];
      return { first: lead.first, ...(own ? {} : { start: group[0].start, end: group[0].start }), ...(lead.carry && lead.first === lead.carry.id ? { rest: true } : {}) };
    }),
    freeSpace: facts.reduce((sum, column) => sum + column.available, 0),
    height: capacity, width: columnWidth() * columns.length,
    // What the host lays a page out with when the window has not drawn it (canvas-places.cjs boxesOf).
    type: { size: config.fontSize * stretch(), line: config.lineHeight, wide: pageArea()?.wide ?? 0, mono: config.font === 'mono' },
    // Where every node that stands free on the page showing is, as the page shows it: its box in
    // hundredths of the page's width and height (x, y: its top left corner).
    nodes: (() => {
      const outer = canvas.getBoundingClientRect();
      const area = pageArea();
      if (!area || !outer.width || !canvas.offsetWidth) return [];
      // (The frame nodes are placed in: the page inside its padding, at the scale it is drawn.)
      const scale = outer.width / canvas.offsetWidth;
      const page = { left: outer.left + area.left * scale, top: outer.top + area.top * scale, width: area.wide * scale, height: area.high * scale };
      if (!page.width || !page.height) return [];
      const share = (value, of) => Math.round(value / of * 1000) / 10;
      // (With the widgets pinned to the view, which stand over whatever page shows: pinned.)
      // (Not the voice card: it is on no canvas, floats over the page and is moved out of the way by the user.)
      const pinned = new Set(model.panels.filter(panel => panel.placement.kind === 'workspace' && panel.kind !== 'voice').map(panel => panel.id));
      return [...canvas.querySelectorAll(':scope > [data-free="true"]'), ...[...canvas.querySelectorAll('[data-panel-id]')].filter(node => pinned.has(node.dataset.panelId))].filter(node => !node.hidden && node.offsetHeight && !node.dataset.echo && !Number(node.dataset.part) && (node.dataset.blockId || node.dataset.textHead || node.dataset.panelId)).map(node => {
        const box = node.getBoundingClientRect();
        // (A text block of several blocks is told of by the block its box is kept with.)
        return { id: node.dataset.blockId ?? node.dataset.textHead ?? node.dataset.panelId, kind: node.dataset.blockId || node.dataset.textHead ? 'block' : 'panel', ...(pinned.has(node.dataset.panelId) ? { pinned: true } : {}),
          x: share(box.left - page.left, page.width), y: share(box.top - page.top, page.height), width: share(box.width, page.width), height: share(box.height, page.height),
          // (content: how tall what it holds is, where a height it was given holds it to less.)
          content: share(node.dataset.sized && node.clientHeight ? box.height * node.scrollHeight / node.clientHeight : box.height, page.height) };
      });
    })(),
  };
  for (const [node, height] of boxes) {
    if (Math.abs((Number.parseFloat(node.style.getPropertyValue('--box')) || 0) - height) > .25) node.style.setProperty('--box', Math.round(height * 100) / 100 + 'px');
  }
  if (measureTexts()) pendingReflow = true;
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
    return true;
  }
  // (Not the page as it would be: the host is told of the page as it is.)
  if (!queue.length && !saving && !layoutPreview) {
    call('canvas.measure', layout).catch(() => {});
  }
  geometry();
  return false;
}
// The page is laid out, measured and laid out again until it holds, all before it is drawn: a
// layout made from guessed heights (after the text's size or face changed) is never seen, only
// the one that came of the measured ones.
function settleNow() {
  if (!model || model.locked) return;
  for (let pass = 0; pass < 4; pass++) {
    cancelAnimationFrame(wrapFrame);
    wrapVoice();
    cancelAnimationFrame(measurementFrame);
    measurementFrame = null;
    if (!measurePage()) break;
  }
}

// `where` is a column number or a { column, top } place from the page menu. options: savePanel's
// (record: false for a panel the app opens by itself, which is not a step of the user's to undo).
function addPanel(kind, config, id = key(), where, options) {
  const column = typeof where === 'number' ? where : undefined;
  const existing = panelById(id);
  if (existing) {
    const anchor = existing.placement.blockId ?? model.blocks[0]?.id ?? null;
    if (existing.placement.kind === 'page' && (model.blank || pageOf(anchor) !== renderedPage())) jump(anchor, null, false);
    const node = mounted.get(id)?.node;
    node?.querySelector('button')?.focus();
    return;
  }
  let at = { column: column || 1, top: 0 };
  const edited = !where && lastEdit && blocks.get(lastEdit);
  if (where && typeof where === 'object') at = where;
  else if (edited?.isConnected) {
    const col = edited.closest('.column');
    const bottom = unscaled(edited.getBoundingClientRect().bottom - col.getBoundingClientRect().top) + col.scrollTop;
    at = { column: Number(col.dataset.column) || 1, top: Math.min(.9, bottom / (metrics?.capacity ?? col.clientHeight)) };
  }
  // On the page it is a box in the text (boxPlace): after the block being written in, at the
  // place the menu was opened at or the top of the column named, and otherwise after the page's text.
  const node = [...canvas.querySelectorAll(':scope > .column')][at.column - 1];
  const given = (where || edited?.isConnected) && node;
  const place = given ? boxPlace(at.column, edited?.isConnected && !where ? edited.getBoundingClientRect().bottom - 1 : node.getBoundingClientRect().top + at.top * columnCapacity() * scale())
    : shown ? boxPlace(shown.slot * perPage() + perPage(), Infinity) : null;
  return savePanel(null, { id, kind, config, placement: { ...placement(at.column, Math.round(at.top * 1000) / 1000), ...place?.placement } }, options);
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

function openBrowser(place = 2) {
  form('Open browser', [{ key: 'url', label: 'Address' }], ({ url }) => addPanel('browser', { url: webAddress(url) }, undefined, place), setModal);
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
  settleNow();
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
  paintLayout(canvas, layoutConfig());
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
    if (!found.block || isBlank(found.block)) continue;   // gone again already, or only an empty line
    // On a page that is in view it is marked now. On one that is not it is marked when that
    // page is shown.
    if (blocks.get(id)?.isConnected) fresh.push(blocks.get(id));
    else {
      arrivedBlocks.add(id);
      if (pageOf(id) !== here) { arrivedPages.add(id); elsewhere = true; }
    }
  }
  for (const id of added?.panels ?? []) {
    const panel = panelById(id);
    if (!panel) continue;
    const anchor = panel.placement.blockId ?? null;
    if (panel.placement.kind !== 'page' || pageOf(anchor) === here) fresh.push(mounted.get(id)?.node);
    else if (!anchor || findBlock(model, anchor).block) { arrivedPages.add(anchor ?? model.blocks[0]?.id); elsewhere = true; }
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
  recording.event(event);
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
  if (type === 'theme.requested') notice('A theme named ' + payload.name + ' was offered for this book' + (payload.replaces ? ' (it would replace the ' + payload.replaces + ' theme of that name)' : '') + '. Look at it and approve or decline it in Settings, Canvas.', 12000);
  if (type === 'library.requested') notice('Widget library ' + payload.library + ' was asked for by ' + payload.requestedBy + '. Approve or decline it in Settings, Widgets.', 12000);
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
  if (address.surface === 'activity' && effect === 'show') {
    if (writable() && openActivity({ subscribe, setModal }) && event.ack)
      await call('ui.ack', { effectId: id });
    return;
  }
  const blockId = address.blockId ?? (address.element?.kind === 'block' ? address.element.id : undefined);
  const panelId = address.panelId ?? (address.element?.kind === 'panel' ? address.element.id : undefined);
  // What it points at may have been written a moment ago (an agent writes, then shows what it
  // wrote), and this window may not have that revision yet: it catches up first, instead of
  // letting the effect go because its target is not here.
  // (Its revision says how far: the document as it was when the effect was asked for.)
  const known = () => (!panelId || Boolean(panelById(panelId))) && (!blockId || Boolean(findBlock(model, blockId).block)) &&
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
  // (payload.page: the block the reader was at then, or '#blank' for the empty page after the last.)
  const askedOn = payload.page === '#blank' ? 'blank' : pageOf(payload.page);
  const movedOn = payload.stay === true || (typeof payload.page === 'string' && askedOn !== (model.blank ? 'blank' : renderedPage()));
  const targetPanel = panelId && panelById(panelId);
  if (panelId && !targetPanel) return;
  if (targetPanel && !definitions[targetPanel.kind]?.effects.includes(effect)) return;
  if (targetPanel?.placement.kind === 'page') {
    const anchor = targetPanel.placement.blockId ?? model.blocks[0]?.id ?? null;
    if (movedOn && pageOf(anchor) !== renderedPage()) return;
    jump(anchor, null, true);
  }
  if (blockId) {
    if (!findBlock(model, blockId).block) return;
    if (movedOn && pageOf(blockId) !== renderedPage()) return;
    showBlock(blockId);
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
  // Written in, a cut paragraph is cut again: its copy shows its part of the text as it now is.
  canvas.addEventListener('input', () => { if (lastSplits.some(item => item.id === currentBlock()?.dataset.blockId)) settleSplits(lastSplits); });
  canvas.addEventListener('pointerdown', pressEcho, true);
  let following = 0;
  document.addEventListener('selectionchange', () => { cancelAnimationFrame(following); following = requestAnimationFrame(followCaret); });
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
    if (!windowOwnsKey(event, canvas, document) || event.target !== canvas) return;
    const action = actionOf(event);
    const native = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && ['KeyB', 'KeyI', 'KeyU'].includes(event.code);
    const handled = writable() && formats.key(action);
    if (handled || native) event.preventDefault();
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
    if (event.isTrusted && event.button !== 2) { event.preventDefault(); return; }
    if (event.target.closest('.panel.voice')) { event.preventDefault(); openVoiceMenu(event).catch(notice); return; }
    const browserPanel = event.target.closest('.panel[data-kind=browser]');
    if (browserPanel && !event.target.closest('input, textarea')) {
      event.preventDefault();
      showMenu(event.clientX, event.clientY, [mounted.get(browserPanel.dataset.panelId)?.view.actions?.() ?? []]);
      return;
    }
    if (!onPage(event) || event.target.closest('input, textarea, select')) return;
    event.preventDefault();
    // (The book's widgets, for Widget ▸, are asked for first: the menu opens with them.)
    const node = blockOf(event.target);
    call('widget.list', { book: true }).catch(() => []).then(list => { bookWidgets = Array.isArray(list) ? list : []; openPageMenu(event, node); });
  });
  document.addEventListener('selectionchange', reportSelection);
  // The selection before each change, for undo to put back: kept as it changes, and read again
  // as a key goes down (before the key changes anything).
  document.addEventListener('selectionchange', () => { selectionMark = selectionNow(); });
  canvas.addEventListener('pointerdown', () => history.seal());
  canvas.addEventListener('keydown', crossSpan);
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
  // Delete with nodes selected (not while writing): they are taken away.
  document.addEventListener('keydown', event => {
    if (!['Delete', 'Backspace'].includes(event.key) || editing || !writable() || !nodeSelection?.ids().length) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"]:not(#canvas)')) return;
    event.preventDefault();
    deleteNodes(nodeSelection.ids());
  });
  document.addEventListener('keydown', event => {
    // The bound keys (keys.mjs; search's is taken in search.mjs, before a panel sees it).
    const action = actionOf(event);
    if (!windowOwnsKey(event, canvas, document)) return;
    if (action === 'chapter.rename' && writable()) {
      event.preventDefault();
      renameCurrentChapter();
    } else if (action === 'goto') {
      // (Never the browser's own print dialog, which Ctrl+P would otherwise open.)
      event.preventDefault();
      openGoto({ setModal });
    } else if (action === 'processes') {
      event.preventDefault();
      if (writable()) openActivity({ subscribe, setModal });
    } else if ((action === 'undo' || action === 'redo') && !event.target.closest?.('.panel')) {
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
    if (!behaviourNow().wheelTurnsPages || event.ctrlKey || event.metaKey || event.shiftKey || layoutHeld(event) || sizeHeld(event) || !event.deltaY || !writable() || get('dialog').open || !get('context').hidden) return;
    if (!canvas.contains(event.target) || wheelIsTaken(event.target, canvas, { scrolls: scrollsNow, owns: '.terminal-surface, .xterm, iframe, .browser-surface' })) return;
    const turn = turnOf(wheelPixels(event), performance.now());
    if (!turn) return;
    turnSheet(turn);
  }, { passive: true });
  installSearch({ openSession: runId => openActivity({ subscribe, setModal, runId }) });
  installTables({ canvas, model: () => model, findBlock, queueOperation, readRuns, writeRuns });
  installMoves({
    canvas, model: () => model, renderedPage, queueOperation, changePanel, droppedPlacement, previewLayout, panelById, isNarrow, closeMenu,
    // The block the next canvas of the page begins with (null: this is its last).
    sheetNext: () => spread.at(-1)?.next ?? shown?.next ?? null,
    // The sheet in view that owns a column of the view ({ first, next }), and that column's
    // number on its page.
    sheetAt: column => spread[Math.floor((Math.max(1, column) - 1) / perPage())] ?? null, pageColumn, boxPlace,
    // The blocks a selection reaches over, when text is selected.
    selectedBlockIds: () => chosenBlockIds(),
    // Every node selected on the canvas, blocks and panels alike, and where each is shown.
    selectedNodeIds: () => nodeSelection?.ids() ?? [],
    displayedPlace, freeSpot, clearGuides, besideText, textPlaces,
    capacity: () => metrics?.capacity,
  });
  nodeSelection = installNodeSelection({
    canvas, editing: () => editing, stopEditing: () => { if (editing) stopEditing(); },
    exists: id => Boolean(findBlock(model, id).block || model.panels.some(panel => panel.id === id)),
  });
  // The text block is a node: moved by its tab and sized by its sides, with the layout key held.
  textFrame = installFrame({
    canvas, box: freeBox, rect: () => frameRect(), lines: () => frameLines(), frameFor: rect => frameFor(rect),
    preview: frame => previewCanvasLayout(frame === undefined ? undefined : { frame }),
    save: frame => setCanvasLayout(viewCanvas, { frame }),
    showGuides, clearGuides, scale, isNarrow, snapping: () => config.alignGuides !== false,
  });
  installEdges({
    canvas, perPage, setWide: setSpan, panelById, previewLayout, isNarrow,
    groupCells, resizedCells, setCells, freeEdge, clearGuides, withTracks, units: FREE_UNITS,
    resizePanel: (id, { column, columnSpan }) => changePanel(id, item => ({ ...item, placement: { ...item.placement, column, columnSpan } }), { show: false }),
    selectedIds: () => chosenBlockIds(),
  });
  installOutlines({
    canvas, config: () => config, panelOf: panelById,
    previewConfig: applyConfig,
    saveConfig: patch => call('workspace.configure', patch).catch(notice),
    // (The scale of one of the nodes selected: of all of them.)
    previewPanel: (id, node, key, value) => { if (key === 'scale') { paintScales(groupOf(id), value); return; } const panel = panelById(id); if (panel) paintPanelSize(node, { ...panel.placement, [key]: value }); },
    savePanel: (id, key, value) => (key === 'scale' ? setNodeScale(groupOf(id), value) : changePanel(id, item => ({ ...item, placement: { ...item.placement, [key]: value } }), { show: false })),
    canvasValue: key => layoutOf()[key] ?? (key === 'columns' ? PER_PAGE : config[key] ?? (key === 'columnPadding' ? 0 : 1)),
    // The layout key and Shift with the wheel over a free node turns it, and what is
    // selected with it, a step a notch.
    turn: {
      step: TURN_STEP,
      of: id => { const block = findBlock(model, id).block; const record = block ?? panelById(id); return record ? nodeTurn(block ? 'block' : 'panel', record) : null; },
      preview: (id, turn) => { for (const each of groupOf(id)) { const node = blocks.get(each) ?? mounted.get(each)?.node; if (node) { node.style.transform = turnCss(turn); node.dataset.turned = 'true'; } } },
      save: (id, degrees) => setTurn(groupOf(id), { to: degrees }),
    },
    // A free picture is as wide as it is made: the wheel makes it wider or narrower
    // by a twentieth of the page, from where it starts.
    widenCell: {
      count: () => FREE_UNITS, step: FREE_UNITS / 20,
      of: node => drawnCell(node) ?? { col: 1, span: 1 },
      group: groupCells,
      save: (group, id, col, span, was) => setCells(resizedCells(group, id, { col, colSpan: was }, { col, colSpan: span })),
    },
    previewCanvas: patch => previewCanvasLayout(patch),
    saveCanvas: patch => setCanvasLayout(viewCanvas, patch),
    blockValue: (id, key) => findBlock(model, id).block?.[key],
    previewBlock: (id, node, key, value) => { if (key === 'scale') paintScales(groupOf(id), value); },
    saveBlock: (id, key, value) => { if (key === 'scale') setNodeScale(groupOf(id), value); },
  });
  // The wrap follows the widget's real shape: its log growing, emptying or expanding, a column
  // scrolling under it.
  new MutationObserver(records => { if (records.some(record => record.target.closest?.('.voice-log, .voice-control'))) scheduleWrap(); })
    .observe(canvas, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-expanded', 'data-show', 'data-log'] });
  canvas.addEventListener('scroll', event => { if (event.target.classList?.contains('column')) scheduleWrap(); }, true);
  // The page has its own size: a window of another size shows it at another scale, and only a
  // change between the narrow single column and the fixed page lays the text out again.
  new ResizeObserver(() => { if (model) scheduleMeasure(); }).observe(canvas);
  window.addEventListener('resize', () => {
    if (!model) return;
    const narrow = isNarrow();
    if (observedWidth !== narrow) { observedWidth = narrow; heights.clear(); render(); }
    else if (fitPage()) render(); else scheduleMeasure();
    geometry();
  });
  document.addEventListener('scroll', geometry, true);
  model = await call('canvas.read');
  // Where the reader was: the block the chapter remembers.
  viewBlock = model.blockId ?? null;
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
