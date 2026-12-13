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
import { capPanel, paintPanelSize } from '../../canvas/layout/layout.mjs';
import { installOutlines } from '../../canvas/views/outlines.mjs';
import { settle } from '../../canvas/views/settle.mjs';
import { wordAt } from '../../ui/spelling.mjs';
import { wheelTurner, wheelPixels, wheelIsTaken } from '../../canvas/views/page-wheel.mjs';
import { addToContext, contextSection } from '../../agents/memory/context-links.mjs';
import { applyVoiceShape, voiceShape, voiceSize } from '../../agents/voice/voice-log.mjs';
import { clearSpot } from '../../agents/voice/voice-spot.mjs';
import { renderLocked } from '../../books/books.mjs';
import { exportDocument } from '../../canvas/export/export.mjs';
import { selectionBlocks } from '../../canvas/export/selection.mjs';
import { renderFooter, renameCurrentChapter } from '../../books/chapters.mjs';
import { installMoves } from '../../canvas/views/moves.mjs';
import { History, apply as applyChange, capture, diff, placeOf } from '../../canvas/editing/history.mjs';
import { branches, levelOf, paintBranches } from '../../canvas/blocks/lists.mjs';
import { installEdges } from '../../canvas/views/edges.mjs';
import { installNodeSelection } from '../../canvas/views/node-selection.mjs';
import { TURN_STEP, turnCss, turnOf, turned } from '../../canvas/layout/placements.mjs';
import { SNAP, lines as guideLines, snapMove, snapSide, within } from '../../canvas/layout/guides.mjs';
import { RUN_STYLES } from '../../canvas/blocks/text-styles.mjs';
import { indentItems, installTables, renderTable, tableEntries } from '../../canvas/blocks/page-blocks.mjs';
import { attachScrollbar, scrollbarOf } from '../../ui/scrollbar.mjs';
import { cssPlace, toShare, typeScale, viewportOf } from '../../canvas/layout/scale.mjs';
import { ALIGN_SIDES, COLUMN_GAP, EPS, LEAST_HEIGHT, LEAST_WIDTH, PINNED_HEIGHT, alignNodes, blocksOf, boxOf, clashes, estimateHeight, freeSpot, makeWay, newNodeId, newPageId, nodeOfBlock, nodesOn, onPage, readingOrder, roomBelow, round, typeAt, FONT_SIZES } from '../../canvas/blocks/nodes.mjs';
import { appendRun, colourOf, styleOf, styleRuns, cursorOffset, inputEffect, isBlank, length, linkUrl, newBlock, pasteLines, placeCursor, readRuns, renderMath, selectAcross, selectionFor, splitRuns, textColours, writeRuns } from '../../canvas/blocks/document.mjs';

// The window draws the page showing (model.pageId) as a canvas of nodes, called blocks
// (canvas/blocks/nodes.mjs, dev_docs/block-canvas-contract.md): each stands where it was put, in
// shares of the page, and none lies over another: what is in the way of a block put, moved or
// grown makes way (nodes.mjs makeWay), and so do blocks under a widget pinned over the page. The
// page is the canvas element, which fills the window whatever its shape; type is as much larger or
// smaller than at REFERENCE size as the page is, by the side it is smaller on (scale.mjs typeScale).
// A block's width is set; its height is what it holds, measured here and written back
// (measurePage). What would make a block run past the page's foot does not go in.
const canvas = get('canvas');
const processes = 'workspace.processes';
const voiceId = 'panel.voice';
const mounted = new Map();
const blocks = new Map();      // a block's element, by its id
const nodeEls = new Map();     // a node's element, by its id
// Pages that something new from somebody else was put on while another page was showing (see
// announce): marked in the footer until they are turned to.
const arrivedPages = new Set();
// Blocks put on a page that was not in view, to be marked as new when they are first shown.
const arrivedBlocks = new Set();
const seenEffects = new Set();
let model;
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
// A new block of text about to begin (drawn out on bare page, sized first: startSizing; or
// beginDraft): drawn, with what is in its way making way, and kept once something is typed in it
// (commitSpot). { node, block, insert(state), sizing? }.
let pendingSpot;
function commitSpot() {
  const spot = pendingSpot;
  pendingSpot = null;
  if (spot && currentBlock()?.dataset.blockId === spot.block.id) queueOperation(spot.insert);
}
// A new page turned to with + is put after the page that was showing, once something is put on it.
let newPageAfter = null;
let voiceSpot = null;   // where the floating voice widget's centre is, for dragging it
// Workspace appearance: read from the host at boot, changed from Settings or by an agent.
let config = { font: 'serif', headingFont: 'serif', fontSize: 16, lineHeight: 1.58,
  paragraphSpacing: .78, headingScale: 1, justify: false, hyphenate: true };
const key = () => crypto.randomUUID();
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isImage = block => block?.kind === 'image';
const isFormula = block => block?.kind === 'math';
const isTable = block => block?.kind === 'table';
// Blocks that are drawn, not typed into: an image, a displayed formula, a table (its cells are
// written in one at a time, page-blocks.mjs). A formula or a table stands among a text node's
// paragraphs (in an older book, in a node of its own); an image is a node of its own.
const isIsland = block => isImage(block) || isFormula(block) || isTable(block);
const islandNode = node => ['image', 'math', 'table'].includes(node?.dataset.kind);
const plainText = block => block.runs.reduce((text, run) => text + run.text, '');
const IMAGE_SOURCE = /^data:image\/(svg\+xml|png|jpeg|gif|webp)[;,]/i;
const panelById = id => model.panels.find(panel => panel.id === id);
const nodeById = (id, state = model) => (state?.nodes ?? []).find(node => node.id === id) ?? null;
// A block of the chapter: the list it is in (the chapter's blocks), its index there, and itself.
const findBlock = (state, id) => {
  const index = state.blocks.findIndex(block => block.id === id);
  return index === -1 ? {} : { list: state.blocks, index, block: state.blocks[index] };
};
// The page a block, a node or a widget is on (null: none, or pinned to the view).
function pageOf(id, state = model) {
  if (!id || !state) return null;
  const node = nodeById(id, state) ?? nodeOfBlock(state, id);
  return node?.page ?? null;
}
// The pages of the chapter as the footer numbers them: those with something on them, and the page
// showing (a new one, after the page it was opened from, until something is put on it).
function pagesShown() {
  if (!model?.pages) return [];
  const used = new Set(model.nodes.map(node => node.page));
  const list = model.pages.filter(page => used.has(page.id) || page.id === model.pageId).map(page => ({ id: page.id }));
  if (model.pageId && !list.some(page => page.id === model.pageId)) {
    const after = list.findIndex(page => page.id === newPageAfter);
    list.splice(after === -1 ? list.length : after + 1, 0, { id: model.pageId, fresh: true });
  }
  return list;
}
const pageNumberOf = pageId => pagesShown().findIndex(page => page.id === pageId) + 1;
const renderedPage = () => pageNumberOf(model?.pageId) || 1;
// A page put into a document when something is put on it: after the page a new one was opened
// from (newPageAfter), or at the end.
function ensurePage(state, pageId) {
  if (!pageId || state.pages.some(page => page.id === pageId)) return;
  const after = state.pages.findIndex(page => page.id === newPageAfter);
  state.pages.splice(after === -1 ? state.pages.length : after + 1, 0, { id: pageId });
}
// A document as the window keeps it: the page showing is one of its pages, or a new one.
function settled(doc) {
  if (!doc || doc.locked) return doc;
  doc.pages ??= [];
  doc.nodes ??= [];
  doc.blocks ??= [];
  doc.panels ??= [];
  if (!doc.pageId) doc.pageId = doc.pages[0]?.id ?? newPageId();
  return doc;
}

// Widgets pinned to the view stand over every page: blocks make way for them, and nothing is put
// or grows where they are. Their boxes, from placement { x, y, width, height } (nodes.mjs units).
const pinnedPlaced = placement => ['x', 'y', 'width'].every(key => Number.isFinite(placement[key]));
function pinnedBoxes(state = model) {
  return (state?.panels ?? []).filter(panel => panel.placement.kind === 'workspace' && panel.id !== voiceId && pinnedPlaced(panel.placement))
    .map(panel => ({ id: '', x: panel.placement.x, y: panel.placement.y, width: panel.placement.width, height: Number.isFinite(panel.placement.height) ? panel.placement.height : PINNED_HEIGHT }));
}
// What stands on a page, for finding room on it: its blocks and the pinned widgets.
const takenOn = (pageId, state = model) => [...pinnedBoxes(state), ...nodesOn(state, pageId)];
// The blocks of a page in the way of `fixed` (just put, moved or grown) make way (nodes.mjs).
function makeRoom(state, pageId, fixed = []) {
  ensurePage(state, pageId);
  return makeWay(state, pageId, { fixed, obstacles: pinnedBoxes(state) });
}
// Several blocks changed at once (a selection made larger, blocks grown): each keeps its place in
// turn, in reading order, and what is in its way makes way, another of them too, so that no two of
// them are left lying over each other.
function makeRoomEach(state, ids) {
  const changed = readingOrder(ids.map(id => nodeById(id, state)).filter(Boolean));
  for (const { id } of changed) { const node = nodeById(id, state); if (node) makeRoom(state, node.page, [id]); }
}
// Every page's blocks make way for the widgets pinned over them. Returns whether any moved.
function makeRoomEverywhere(state) {
  let moved = false;
  for (const page of [...state.pages]) moved = makeWay(state, page.id, { obstacles: pinnedBoxes(state) }).moved.length > 0 || moved;
  return moved;
}
// A chapter opened: its blocks make way for the widgets pinned over every page, which may have
// been pinned, moved or sized while another chapter showed. Once as it opens, and a step of the
// layout, not one of the user's to undo.
let chapterOpened = null;
function openChapter() {
  if (!writable()) return;
  const key = model.bookId + '/' + model.chapterId;
  if (key === chapterOpened) return;
  chapterOpened = key;
  queueOperation(makeRoomEverywhere, true, 'layout');
}

// record: the change is the user's and can be undone (history.mjs); false for what the app does
// by itself (the voice card put back, a height measured): the steps that touched the same thing
// take that along (history.mjs absorb). 'history' for undo and redo themselves.
// A locked book shows a placeholder, not a document: nothing is changed in it.
const writable = () => Boolean(model) && !model.locked;
function queueOperation(operation, redraw = false, record = true) {
  if (!writable()) return false;
  const before = record === 'history' || record === 'layout' ? null : capture(model);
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
// is refused and dropped, with a notice. A change on another page shows that page. Blocks that
// have come to stand where the step puts its own back make way, as for any put.
function undo(redo = false) {
  if (!model || model.locked) return;
  const step = history.peek(redo);
  if (!step) { notice(redo ? 'Nothing to redo' : 'Nothing to undo'); return; }
  const name = history.label(step);
  const side = redo ? 'after' : 'before';
  closeMenu();
  // What the step puts back keeps its place, and what stands there now makes way for it.
  const back = state => {
    if (!applyChange(state, step.change, side).ok) return false;
    const byPage = new Map();
    for (const [id, entry] of step.change.nodes ?? []) {
      const node = entry[side] ? state.nodes.find(item => item.id === id) : null;
      if (node) byPage.set(node.page, [...(byPage.get(node.page) ?? []), id]);
    }
    for (const [pageId, fixed] of byPage) makeRoom(state, pageId, fixed);
    if (step.change.panels?.size) makeRoomEverywhere(state);
    return true;
  };
  if (!queueOperation(back, true, 'history')) {
    history.refused(step, redo);
    notice((redo ? 'Could not redo ' : 'Could not undo ') + name + ': it has been changed since, by an agent or another window.');
    return;
  }
  history.applied(step, redo);
  // Where the change was: the page that holds what was selected, or what it changed.
  const mark = redo ? step.after : step.before;
  const marked = [mark?.start?.[0], mark?.end?.[0]].find(id => id && findBlock(model, id).block);
  const place = placeOf(step.change, side);
  const page = marked ? pageOf(marked) : place?.page ?? (place?.node ? pageOf(place.node) : null);
  if (page && page !== model.pageId) showPage(page);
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
      const current = settled(await call('canvas.read'));
      // (Changes made to another chapter than the one now showing are not made to this one.)
      const pending = current.chapterId === snapshot.chapterId && current.bookId === snapshot.bookId ? [...operations, ...queue] : [];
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
      read: async () => settled(await call('canvas.read')),
      save: async next => { const committed = await call('canvas.save', { baseRevision: next.revision, canvas: next }); return (committed?.canvas ?? committed).revision; },
      pending,
    });
  } catch (readError) {
    // The host cannot be read either: nothing is known to be saved, and the changes wait.
    queue.unshift(...pending);
    notice('Changes are not being saved: ' + readError.message, 0);
    return;
  }
  model = settled(result.document);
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
    const next = settled(await call('canvas.read'));
    if (next.revision > revision && !queue.length && !saving) {
      const bookmark = rememberSelection();
      // The page was turned from outside (an agent showed a page, a jump to a search result).
      if (model && next.pageId !== model.pageId) { lastEdit = null; pendingSpot = null; }
      model = next;
      revision = next.revision;
      render(bookmark);
    }
  } finally {
    reading = false;
    if (!saving && !queue.length && newestRevision > revision) setTimeout(() => syncCanvas().catch(notice), 100);
  }
}

// ---------- fitting: what a block holds, and the room it has ----------
// A block grows down as far as the page's foot (or a widget pinned over the page), and what is
// under it makes way (measurePage). Typing, a paste, a new line, a larger size or a narrower width
// that would make it run past the foot does not go in. A block that does not fit this window's
// shape at all is drawn clipped (measurePage) and may still change, as long as it does not grow.
const clipped = new Set();       // the nodes drawn clipped
const contentOf = new Map();     // how tall each node's content was when last measured (a share)
let refusedAt = 0;
function noRoom(text = 'No room for more here: the block would run past the foot of the page.') {
  if (Date.now() - refusedAt > 1500) notice(text, 4500);
  refusedAt = Date.now();
}
const contentHeight = node => (node.dataset.clipped ? node.scrollHeight : node.offsetHeight);
// A block's element as it would be drawn, for a probe: nothing about it is kept.
function probeBlock(block) {
  const node = element('div', 'block');
  node.dataset.kind = block.kind;
  node.dataset.align = block.align;
  if (levelOf(block) > 0) node.dataset.level = String(levelOf(block));
  if (Number.isFinite(block.scale)) node.style.setProperty('--block-scale', String(block.scale));
  if (isTable(block)) return renderTable(node, block, { element, writeRuns });
  if (isFormula(block)) { renderMath(node, plainText(block), true); return node; }
  if (isImage(block)) { const image = element('img'); image.src = IMAGE_SOURCE.test(block.src) ? block.src : ''; node.append(image); return node; }
  writeRuns(node, block.runs);
  return node;
}
// How tall a node would be (a share of the page's height) at a width (a share of the page's) and
// holding these blocks (by default what it holds now). null when that cannot be known here (a
// widget: its frame cannot be drawn twice).
function probeHeight(node, { width = node.width, blocks: list = null, columns = node?.columns, fontSize = node?.fontSize } = {}) {
  const high = canvas.clientHeight;
  if (!node || !high || node.type === 'widget') return null;
  const own = nodeEls.get(node.id);
  // A picture is as tall as its width makes it.
  if (node.type === 'image' && !list) {
    const image = own?.querySelector('img');
    if (image?.naturalWidth) return round(Math.max(width * canvas.clientWidth * image.naturalHeight / image.naturalWidth / high, node.minHeight ?? 0));
  }
  let copy;
  if (list) { copy = element('div', 'node'); copy.dataset.type = node.type; for (const block of list) copy.append(probeBlock(block)); }
  else if (own) copy = own.cloneNode(true);
  else return null;
  for (const inner of copy.querySelectorAll('[data-block-id]')) delete inner.dataset.blockId;
  delete copy.dataset.nodeId;
  delete copy.dataset.clipped;
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  Object.assign(copy.style, { left: '0', top: '0', width: width * 100 + '%', height: 'auto', transform: 'none', visibility: 'hidden', overflow: 'visible' });
  paintColumns(copy, node.type === 'text' ? columns : undefined);
  paintFontSize(copy, node.type === 'text' ? fontSize : undefined);
  copy.style.minHeight = '';
  canvas.append(copy);
  const height = copy.offsetHeight;
  copy.remove();
  return round(Math.max(height / high, node.minHeight ?? 0));
}
// Whether a node would fit as tall as that, where it stands or with another x and width.
function fitsHeight(node, height, geometry = {}) {
  const at = { ...node, ...geometry, height };
  if (onPage(boxOf(at)) && !clashes(pinnedBoxes(), boxOf(at)).length) return true;
  // (One already clipped may change as long as it does not grow.)
  return clipped.has(node.id) && !geometry.width && height <= (contentOf.get(node.id) ?? 0) + EPS;
}
// Whether a node of text would still fit with one of its blocks replaced by others.
function fitsWith(nodeId, blockId, replacement) {
  const node = nodeById(nodeId);
  if (!node) return true;
  const list = blocksOf(model, nodeId).flatMap(block => (block.id === blockId ? replacement : [block]));
  const height = probeHeight(node, { blocks: list });
  return height === null || fitsHeight(node, height);
}

function changeBlock(node, runs, overrides = {}) {
  const id = node.dataset.blockId;
  const match = findBlock(model, id);
  if (!match.block) return;
  const previous = structuredClone(match.block);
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

// The blocks of a node of text, in order, and where one of them is among them.
function siblings(blockId) {
  const block = findBlock(model, blockId).block;
  if (!block) return { list: [], at: -1 };
  const list = blocksOf(model, block.node);
  return { list, at: list.findIndex(item => item.id === blockId), block };
}

// Enter in a block of text: a new paragraph in the same block of the page, which grows down.
function splitBlock(node, offsets) {
  const target = findBlock(model, node.dataset.blockId);
  if (!target.block || !offsets) return;
  const before = structuredClone(target.block);
  const [head] = splitRuns(before.runs, offsets[0]);
  const [, tail] = splitRuns(before.runs, offsets[1]);
  const continued = {
    ...newBlock(), node: before.node, kind: before.kind === 'listItem' && head.length ? 'listItem' : 'paragraph',
    align: before.align, runs: tail, ...(before.kind === 'listItem' && head.length && before.level ? { level: before.level } : {}),
  };
  const replaced = [{ ...before, runs: head }, continued];
  if (!fitsWith(before.node, before.id, replaced)) { noRoom(); return; }
  lastEdit = continued.id;
  queueOperation(state => {
    const old = findBlock(state, before.id);
    if (!equal(old.block, before)) return false;
    old.list.splice(old.index, 1, ...structuredClone(replaced));
    return true;
  }, true);
  const next = blocks.get(continued.id);
  if (next?.isConnected) placeCursor(next, 0);
}

// Backspace at the start of a block: it joins the block before it in the same block of the page.
// At the start of the first, nothing joins (a block of the page never merges into another); an
// empty block of text with nothing else in it goes. True: the browser's own edit is not wanted.
function joinPrevious(node) {
  const { list, at, block } = siblings(node.dataset.blockId);
  if (!block) return false;
  if (at < 1) {
    if (list.length === 1 && isBlank(block) && !isIsland(block)) deleteNodes([block.node], { quiet: true });
    return true;
  }
  const current = structuredClone(block);
  const previous = structuredClone(list[at - 1]);
  if (isIsland(current) || isIsland(previous)) return true;
  const runs = structuredClone(previous.runs);
  for (const run of current.runs) appendRun(runs, structuredClone(run));
  lastEdit = previous.id;
  queueOperation(state => {
    const one = findBlock(state, previous.id);
    const two = findBlock(state, current.id);
    if (!equal(one.block, previous) || !equal(two.block, current)) return false;
    state.blocks[one.index] = { ...previous, runs: structuredClone(runs) };
    state.blocks.splice(two.index, 1);
    return true;
  }, true);
  const merged = blocks.get(previous.id);
  if (merged?.isConnected) placeCursor(merged, length(previous.runs));
  return true;
}
// Delete at the end of a block: the next block of the same block of the page joins it. At the end
// of the last, nothing joins.
function joinNext(node) {
  const { list, at, block } = siblings(node.dataset.blockId);
  if (!block) return false;
  const following = list[at + 1];
  const nextNode = following && blocks.get(following.id);
  return nextNode?.isConnected ? joinPrevious(nextNode) : true;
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

// The scale of a block's content (the layout key and the wheel; canvas.css --block-scale).
function paintScale(node, block) {
  const scale = Number.isFinite(block.scale) ? String(block.scale) : '';
  if (node.style.getPropertyValue('--block-scale') === scale) return;
  if (scale) node.style.setProperty('--block-scale', scale); else node.style.removeProperty('--block-scale');
}
function renderBlock(block, placeholder) {
  // (A block of a page made from a design template says what goes in it until it is written in.)
  placeholder ||= block.hint;
  const node = blocks.get(block.id) ?? element('div', 'block');
  blocks.set(block.id, node);
  node.dataset.blockId = block.id;
  node.dataset.kind = block.kind;
  node.dataset.align = block.align;
  if (placeholder && isBlank(block)) node.dataset.placeholder = placeholder;
  else delete node.dataset.placeholder;
  // (A template's place for a figure, framed while it is empty: canvas.css.)
  if (block.slot && isBlank(block)) node.dataset.slot = block.slot; else delete node.dataset.slot;
  if (block.kind === 'code' && block.lang) node.dataset.lang = block.lang;
  else delete node.dataset.lang;
  if (levelOf(block) > 0) node.dataset.level = String(levelOf(block));
  else delete node.dataset.level;
  if (isTable(block)) { paintScale(node, block); return renderTable(node, block, { element, writeRuns }); }
  if (isFormula(block)) {
    // A displayed formula: typeset from the block's text, which is its TeX.
    node.contentEditable = 'false';
    const tex = plainText(block);
    if (node.dataset.tex !== tex || !node.firstChild) renderMath(node, tex, true);
    paintScale(node, block);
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
      // Its height is only known once it has loaded: its block is measured again then.
      image.onload = () => scheduleMeasure();
      node.replaceChildren(image);
    }
    const src = IMAGE_SOURCE.test(block.src) ? block.src : '';
    if (image.getAttribute('src') !== src) image.src = src;
    image.alt = block.alt ?? '';
    if (block.alt) image.title = block.alt;
    // (A picture a mount drew, a diagram: a theme may set how it is shown, canvas.css.)
    if (block.drawn?.by) node.dataset.drawn = block.drawn.by; else delete node.dataset.drawn;
    return node;
  }
  if (!equal(readRuns(node), block.runs.filter(run => run.text))) { writeRuns(node, block.runs); delete node.dataset.painted; }
  if (block.kind === 'code' || node.dataset.painted) paintCode(node, block);
  paintScale(node, block);
  return node;
}

// The canvas is one editing host, so a selection can span blocks. Blocks are in the nodes of the
// page; panels are non-editable islands. Edits that would cross a block boundary are intercepted
// here and applied to the model instead of letting the browser merge nodes.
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

// Delete everything between two positions in different blocks of one block of the page, keeping
// the first. Across two blocks of the page nothing is deleted: each is its own.
function deleteAcross({ start, end, startOffset, endOffset }) {
  const first = structuredClone(findBlock(model, start.dataset.blockId).block);
  const last = structuredClone(findBlock(model, end.dataset.blockId).block);
  if (!first || !last || isIsland(first) || isIsland(last)) return false;
  if (first.node !== last.node) { notice('Select within one block to delete: blocks of the page are deleted one by one.', 4000); return false; }
  const [head] = splitRuns(first.runs, startOffset);
  const [, tail] = splitRuns(last.runs, endOffset);
  const runs = structuredClone(head);
  for (const run of tail) appendRun(runs, structuredClone(run));
  const order = blocksOf(model, first.node).map(block => block.id);
  const between = order.slice(order.indexOf(first.id) + 1, order.indexOf(last.id) + 1);
  if (order.indexOf(last.id) <= order.indexOf(first.id)) return false;
  intend({ label: 'delete' });
  const done = queueOperation(state => {
    const from = findBlock(state, first.id);
    const to = findBlock(state, last.id);
    if (!from.block || !to.block || !equal(from.block, first) || !equal(to.block, last)) return false;
    state.blocks[from.index] = { ...first, runs: structuredClone(runs) };
    state.blocks = state.blocks.filter(block => !between.includes(block.id));
    return true;
  }, true);
  if (!done) return false;
  lastEdit = first.id;
  const node = blocks.get(first.id);
  if (node?.isConnected) placeCursor(node, startOffset);
  return true;
}

// A caret found outside every block (in a block of the page between its blocks, or on the bare
// page) goes to the end of the last block of the block of the page it is in.
function parkCaret() {
  const anchor = getSelection()?.anchorNode;
  const node = (anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement)?.closest?.('#canvas .node');
  const home = node ? [...node.querySelectorAll(':scope > .block:not([data-kind="image"], [data-kind="math"], [data-kind="table"])')].at(-1) : null;
  if (home) placeCursor(home, home.textContent.length);
}

// ---------- the page nodes stand on ----------
// A node's box on the screen, in pixels from the page's top left.
function pixelBox(node, view = viewportOf(canvas)) {
  return { left: (node.x + 0.5) * view.width, top: (node.y + 0.5) * view.height, width: node.width * view.width, height: node.height * view.height };
}
// The lines a moved or sized node can come to rest on (guides.mjs): the page's, and those of the
// nodes that stay (not `moving`).
function offeredLines(moving, view = viewportOf(canvas)) {
  const others = nodesOn(model, model.pageId).filter(node => !moving.includes(node.id)).map(node => pixelBox(node, view));
  return guideLines({ width: view.width, height: view.height }, others);
}
// The guides of the lines taken, drawn over the page while the node is held.
const guideLayer = document.createElement('div');
guideLayer.className = 'guide-layer';
guideLayer.dataset.overlay = 'true';
function showGuides(guides, view = viewportOf(canvas)) {
  if (!guides?.length) { guideLayer.remove(); return; }
  guideLayer.replaceChildren(...guides.map(guide => {
    const line = document.createElement('div');
    line.className = 'guide-line';
    line.dataset.axis = guide.axis;
    line.dataset.of = guide.of;
    if (guide.axis === 'x') Object.assign(line.style, { left: Math.round(guide.at) + 'px', top: (guide.whole ? 0 : Math.round(guide.from)) + 'px', height: (guide.whole ? view.height : Math.round(guide.to - guide.from)) + 'px' });
    else Object.assign(line.style, { top: Math.round(guide.at) + 'px', left: (guide.whole ? 0 : Math.round(guide.from)) + 'px', width: (guide.whole ? view.width : Math.round(guide.to - guide.from)) + 'px' });
    return line;
  }));
  if (guideLayer.parentElement !== canvas) canvas.append(guideLayer);
}
const clearGuides = () => guideLayer.remove();
// Where a node comes to rest that is let go at a rectangle (pixels from the page's top left):
// drawn to a line near it, and the line shown. moving: the ids that move with it.
function snapRect(rect, moving) {
  const view = viewportOf(canvas);
  const page = { width: view.width, height: view.height };
  const asked = within(rect, page);
  // (With the guides off, in Settings, it goes exactly where it is let go.)
  const { rect: rest, guides } = config.alignGuides === false ? { rect: asked, guides: [] } : snapMove(asked, offeredLines(moving, view), SNAP);
  showGuides(guides, view);
  return within(rest, page);
}
// Where a side that is dragged comes to rest: the pointer's place across the page, drawn to a line
// near it (a share of the page's width).
function edgeAt(clientX, moving, id) {
  const view = viewportOf(canvas);
  const node = nodeById(id) ?? pinnedBox(id);
  const own = node ? pixelBox(node, view) : { top: 0, height: 0 };
  const at = Math.max(0, Math.min(view.width, clientX - view.left));
  const { rect, guides } = config.alignGuides === false ? { rect: { left: at }, guides: [] }
    : snapSide({ left: at, top: own.top, width: view.width, height: own.height }, 'left', offeredLines(moving, view), SNAP, 0);
  showGuides(guides, view);
  return rect.left / view.width - 0.5;
}

// ---------- new blocks ----------
// How tall a line of text is, as a share of the page's height.
// The type as this page sets it (its size in pixels).
const typeNow = () => typeAt(config, canvas.clientWidth && canvas.clientHeight ? { width: canvas.clientWidth, height: canvas.clientHeight } : null);
const lineHeight = (width = 0.4) => estimateHeight(typeNow(), [{ kind: 'paragraph', runs: [] }], width);
// The editing state of a new block of text: drawn and projected (what is in its way makes way, as
// it would), kept once something is typed in it.
function spotOf(node, block) {
  return { node, block, insert: state => {
    ensurePage(state, node.page);
    if (state.nodes.some(item => item.id === node.id)) return false;
    state.nodes.push(structuredClone(node));
    state.blocks.push(structuredClone(block));
    makeRoom(state, node.page, [node.id]);
    return true;
  } };
}
// Begin writing in a block of text that is kept once something is typed in it.
function beginDraft(draft) {
  const { node, block } = draft;
  lastEdit = block.id;
  pendingSpot = spotOf(node, block);
  render(null);
  startEditing(blocks.get(block.id));
}
// New ▸ Text: a new block of text begins where the page was right-clicked, its top left there, and
// is sized at once: as wide and as tall as the pointer, which it follows (no button held). The
// height is the least it is (node.minHeight); it grows past that with what it holds. A click sets
// its size and starts writing in it (so does Enter); Esc drops it, and so does a click elsewhere
// later with nothing written.
// The blocks in its way make way as it is sized (the projection of drawn()).
function startSizing(at) {
  if (!writable()) return;
  if (editing || pendingSpot) stopEditing();
  nodeSelection?.clear();
  const node = { id: newNodeId(), type: 'text', page: model.pageId, x: round(at.x), y: round(at.y), width: LEAST_WIDTH, height: round(lineHeight()) };
  if (!onPage(boxOf(node)) || clashes(pinnedBoxes(), boxOf(node)).length) { notice('No room for a block of text there.', 2500); return; }
  pendingSpot = { ...spotOf(node, { ...newBlock(), node: node.id }), sizing: true };
  lastEdit = null;
  render(null);
  followSize(node, size => {
    if (!pendingSpot?.sizing || pendingSpot.node !== node) return false;
    node.width = size.width;
    node.height = size.height;
    if (size.tall) node.minHeight = size.height; else delete node.minHeight;
    render(null);
    return true;
  }, done => { if (done && pendingSpot?.sizing && pendingSpot.node === node) writeInDraft(); else if (!done && pendingSpot?.node === node) stopEditing(); });
}
// Something new sized by following the pointer from its top left (a box of the page, shares): each
// move sizes it (resize(size) → false when it is no longer being sized); a click sets it
// (end(true)), Esc or another button drops it (end(false)). The click that sets it is not a click
// on the page.
function followSize(node, resize, end) {
  document.body.classList.add('sizing-new');
  const size = ev => draftSizeAt({ x: ev.clientX, y: ev.clientY }, node);
  const move = ev => { if (!resize(size(ev))) finish(null); };
  const press = ev => {
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.button !== 0) { finish(false); return; }
    if (!resize(size(ev))) { finish(null); return; }
    const swallow = click => { click.preventDefault(); click.stopImmediatePropagation(); };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true), 600);
    finish(true);
  };
  const key = ev => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); finish(false); }
    else if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); ev.stopImmediatePropagation(); finish(true); }
  };
  function finish(done) {
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerdown', press, true);
    window.removeEventListener('keydown', key, true);
    document.body.classList.remove('sizing-new');
    if (done !== null) end(done);
  }
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerdown', press, true);
  window.addEventListener('keydown', key, true);
}
// Something other than text new at a place (New ▸ Image…): sized by following the pointer as
// text is (an outline of it shown), then made at that width (create({ width, height })).
function sizeThen(at, create) {
  if (!writable()) return;
  if (editing || pendingSpot) stopEditing();
  const node = { x: round(at.x), y: round(at.y), width: LEAST_WIDTH, height: round(lineHeight()) };
  if (!onPage(boxOf(node)) || clashes(pinnedBoxes(), boxOf(node)).length) { notice('No room for it there.', 2500); return; }
  const outline = element('div', 'new-box');
  outline.dataset.overlay = 'true';
  const paint = () => Object.assign(outline.style, { left: (node.x + 0.5) * 100 + '%', top: (node.y + 0.5) * 100 + '%', width: node.width * 100 + '%', height: node.height * 100 + '%' });
  paint();
  canvas.append(outline);
  followSize(node, size => { node.width = size.width; node.height = size.height; paint(); return true; }, done => { outline.remove(); if (done) create({ width: node.width, height: node.height }); });
}
// The size of the block being sized for a pointer on the page: to the pointer, at least the least a
// block is wide and a line tall, at most to the page's edge and foot, or a widget pinned there.
function draftSizeAt(point, node = pendingSpot.node) {
  const view = viewportOf(canvas);
  const at = toShare(view, point);
  const line = round(lineHeight());
  let wide = 0.5 - node.x;
  for (const box of pinnedBoxes()) if (box.x >= node.x - EPS && box.y < node.y + line && box.y + box.height > node.y) wide = Math.min(wide, box.x - node.x);
  const width = round(Math.max(LEAST_WIDTH, Math.min(wide, at.x - node.x)));
  let high = 0.5 - node.y;
  for (const box of pinnedBoxes()) if (box.y >= node.y - EPS && box.x < node.x + width && box.x + box.width > node.x) high = Math.min(high, box.y - node.y);
  const height = round(Math.max(line, Math.min(high, at.y - node.y)));
  return { width, height, tall: height > line + EPS };
}
// Writing begins in the block that was being sized.
function writeInDraft(point = null) {
  if (!pendingSpot?.sizing) return;
  pendingSpot.sizing = false;
  lastEdit = pendingSpot.block.id;
  render(null);
  startEditing(blocks.get(pendingSpot.block.id), point);
}
// Where something new goes on the page showing: at a point (shares), where what is in the way
// makes way for it (put: true), unless a pinned widget stands there or it would pass the page's
// edge; otherwise in free room (nodes.mjs freeSpot: under `near` when there is room right there,
// else the highest, then leftmost free place); else on the next page; else on a new page after
// this one. { page, x, y, put? } or null (too large for a page).
function spotFor(size, { at = null, near = null, pageId = model.pageId } = {}) {
  const here = takenOn(pageId);
  if (at) {
    const box = { x0: at.x, y0: at.y, x1: at.x + size.width, y1: at.y + size.height };
    if (onPage(box) && !clashes(pinnedBoxes(), box).length) return { page: pageId, x: round(at.x), y: round(at.y), put: true };
  }
  const spot = freeSpot(here, size, { near });
  if (spot) return { page: pageId, ...spot };
  const index = model.pages.findIndex(page => page.id === pageId);
  const next = index === -1 ? null : model.pages[index + 1];
  if (next) { const there = freeSpot(takenOn(next.id), size); if (there) return { page: next.id, ...there }; }
  const fresh = freeSpot(pinnedBoxes(), size);
  if (!fresh) return null;
  newPageAfter = pageId;
  return { page: newPageId(), ...fresh };
}
// A new block of the page holding one block (a picture, a formula, a table) or a widget (panel:
// its panel, which the node's id is), put where spotFor says. The view goes to its page.
function insertNode(type, block, { at = null, near = null, width = 0.3, panel = null, record = true } = {}) {
  const id = panel?.id ?? newNodeId();
  const held = block ? { ...structuredClone(block), id: block.id ?? key(), node: id } : null;
  const height = round(Math.min(1, estimateHeight(typeNow(), held ? [held] : [], width, type)));
  const spot = spotFor({ width, height }, { at, near });
  if (!spot) { notice('There is no room for it on a page: it is larger than a page.'); return null; }
  const node = { id, type, page: spot.page, x: spot.x, y: spot.y, width: round(width), height };
  intend({ label: panel ? 'add panel' : 'insert' });
  const done = queueOperation(state => {
    if (state.nodes.some(item => item.id === id) || (panel && state.panels.some(item => item.id === panel.id))) return false;
    ensurePage(state, node.page);
    state.nodes.push(structuredClone(node));
    if (held) state.blocks.push(structuredClone(held));
    if (panel) state.panels.push(structuredClone(panel));
    if (spot.put) makeRoom(state, node.page, [id]);
    if (node.page !== state.pageId) state.pageId = node.page;
    return true;
  }, true, record);
  return done ? node : null;
}

// Enter while reading: writing goes on in the last block of text of the page when it ends empty,
// otherwise in a new block of text where there is room (under the last, when it fits there; on
// the next page when this one is full).
function writeAtEnd() {
  const here = readingOrder(nodesOn(model, model.pageId));
  const last = here.at(-1) ?? null;
  const tail = last?.type === 'text' ? blocksOf(model, last.id).at(-1) : null;
  if (tail && isBlank(tail)) { lastEdit = tail.id; startEditing(blocks.get(tail.id)); return; }
  const width = last?.type === 'text' ? last.width : 0.4;
  const line = round(lineHeight(width));
  // (With no room on this page it goes on the next, made when there is none: spotFor.)
  const spot = spotFor({ width, height: line }, { near: last });
  if (!spot) { notice('No room for a new block of text: it is larger than a page.'); return; }
  if (spot.page !== model.pageId) showPage(spot.page);
  const node = { id: newNodeId(), type: 'text', page: spot.page, x: spot.x, y: spot.y, width, height: line };
  beginDraft({ node, block: { ...newBlock(), node: node.id } });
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
  // A caret outside every block is first put into the text; what was typed is then written
  // there, not dropped.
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

// Text put in at a place in one block, as much of it as fits (cut at a word end; the user is told
// the rest did not fit). One line goes in through the browser, whose own insertion keeps the marks
// at the caret. Several lines are put into the document (document.mjs pasteLines): the browser
// would split the block's node, and all but the last line would be lost.
function putText(node, from, to, text) {
  if (!text) return;
  const found = findBlock(model, node?.dataset.blockId);
  if (!found.block || isIsland(found.block)) return;
  const previous = structuredClone(found.block);
  const follow = before => ({ ...newBlock(), node: before.node, kind: before.kind === 'listItem' ? 'listItem' : 'paragraph', align: before.align,
    ...(before.kind === 'listItem' && before.level ? { level: before.level } : {}) });
  const fits = count => fitsWith(previous.node, previous.id, pasteLines(previous, from, to, text.slice(0, count), follow).blocks);
  let count = text.length;
  if (!fits(count)) {
    // The most of it that fits, cut at the end of a word.
    const ends = [];
    for (let at = 1; at < text.length; at++) if (/\s/.test(text[at]) && !/\s/.test(text[at - 1])) ends.push(at);
    let low = 0, high = ends.length - 1, best = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (fits(ends[mid])) { best = ends[mid]; low = mid + 1; } else high = mid - 1;
    }
    count = best;
    if (!count) { noRoom('None of it fits here: the block would run past the foot of the page.'); return; }
    notice('Only part of it fit here: ' + (text.length - count) + ' characters did not (the block would run past the foot of the page).', 7000);
  }
  const piece = text.slice(0, count);
  if (!/[\r\n]/.test(piece)) { document.execCommand('insertText', false, piece); return; }
  const { blocks: next, caret } = pasteLines(previous, from, to, piece, follow);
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
      // block: the block is then taken from its first character, or to its last.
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
    const said = JSON.stringify(report);
    if (said === reportedSelection) return;
    reportedSelection = said;
    call('canvas.selectionReport', report).catch(() => {});
  }, 250);
}

// What the browser typed is kept when its block still fits; otherwise it is taken out again and
// the caret put back (growth is never forced).
function onInput(event) {
  if (event.target !== canvas) return;
  commitSpot();
  const node = currentBlock();
  if (!node || islandNode(node)) return;
  const id = node.dataset.blockId;
  const block = findBlock(model, id).block;
  const record = block && nodeById(block.node);
  const element = record && nodeEls.get(record.id);
  if (element?.isConnected && !event.isComposing && canvas.clientHeight) {
    const height = contentHeight(element) / canvas.clientHeight;
    if (!fitsHeight(record, height)) {
      writeRuns(node, block.runs);
      putSelection(selectionMark);
      noRoom();
      return;
    }
  }
  // Typing in one block is one step until a pause (history.mjs).
  const deleting = event.inputType?.startsWith('delete');
  intend({ group: (deleting ? 'deleting:' : 'typing:') + id, label: deleting ? 'delete' : 'typing' });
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
    const block = findBlock(model, node.dataset.blockId).block;
    if (!block) continue;
    if (!fitsWith(block.node, block.id, [{ ...block, kind, runs: readRuns(node) }])) { noRoom(); continue; }
    node.dataset.kind = kind;
    changeBlock(node, readRuns(node), { kind });
  }
}
function setAlign(nodes, align) {
  for (const node of nodes) { node.dataset.align = align; changeBlock(node, readRuns(node), { align }); }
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
// ('' for the block's own). A larger size that would not fit is not taken.
function styleSelection(key, value) {
  const ends = selectionEnds();
  const ranges = selectedRanges();
  if (!ends || !ranges.length) return;
  for (const { node, runs, from, to } of ranges) {
    const next = styleRuns(runs, from, to, key, value);
    const block = findBlock(model, node.dataset.blockId).block;
    if (block && key !== 'color' && !fitsWith(block.node, block.id, [{ ...block, runs: next }])) { noRoom(); continue; }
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
  const mark = (on, label) => (on ? '✓ ' : ' ') + label;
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
// The page is read-only until the user asks to edit: a right click opens the page menu, a click
// (or Enter) goes straight to the text. Esc or a click outside the page ends it. The text tools
// (style, alignment, marks, link) are in the page menu, on the text they apply to.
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
  const target = node?.isConnected ? node : [...canvas.querySelectorAll('.node .block:not([data-kind="image"], [data-kind="math"], [data-kind="table"])')].at(-1);
  if (!target) return;
  if (islandNode(target)) return;
  // (Writing, nothing is selected as a block: the caret is where the user is.)
  nodeSelection?.clear();
  placeCursor(target, point ? offsetAtPoint(target, point) : target.textContent.length);
  lastEdit = target.dataset.blockId;
}
function stopEditing() {
  const had = Boolean(pendingSpot);
  pendingSpot = null;
  if (!editing) { if (had) render(null); return; }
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
// A new formula: inline at the caret, or displayed as a block of its own, under the block it was
// asked for at (where there is room) or at a place of the page.
function insertFormula(node, inline, at = null) {
  // The caret is read now: the form takes the focus and the selection with it.
  const selection = getSelection();
  const offset = node && inline && selection?.rangeCount && node.contains(selection.anchorNode)
    ? cursorOffset(selection.getRangeAt(0).startContainer, selection.getRangeAt(0).startOffset, node) : node ? length(readRuns(node)) : 0;
  const restore = node ? captureMenuTarget([node], logicalPoint(node.dataset.blockId, offset)) : null;
  form(inline ? 'Inline formula' : 'Formula', [{ key: 'tex', label: 'TeX', multiline: true }], ({ tex }) => {
    const source = tex.trim();
    if (!source) throw Error('Enter the formula in TeX, for example \\frac{a}{b}');
    const current = restore ? restore(false) : null;
    if (restore && !current) throw Error('The block moved or changed. Open the menu again.');
    if (inline) {
      const [head, tail] = splitRuns(readRuns(current.node), current.offset);
      const runs = [...head, { text: source, marks: ['math'] }, ...tail];
      const block = findBlock(model, current.node.dataset.blockId).block;
      if (block && !fitsWith(block.node, block.id, [{ ...block, runs }])) throw Error('There is no room for it here: the block would run past the foot of the page.');
      writeRuns(current.node, runs);
      changeBlock(current.node, runs);
      return;
    }
    // A displayed formula is text: it goes under the paragraph, in the same block of text.
    const owner = current && findBlock(model, current.node.dataset.blockId).block;
    if (!owner) throw Error('Right-click a paragraph to put a formula under it.');
    insertBelow(current.node, { id: key(), kind: 'math', align: 'center', runs: [{ text: source, marks: [] }], node: owner.node });
  }, setModal, 'Insert');
}

// A new paragraph under a block: in the same block of text, or, under a picture, a table or a
// formula, a new block of text under it where there is room.
function insertBelow(node, given) {
  const target = findBlock(model, node.dataset.blockId);
  if (!target.block) return;
  const previous = structuredClone(target.block);
  const owner = nodeById(previous.node);
  if (!owner) return;
  if (owner.type !== 'text') {
    const line = round(lineHeight(owner.width));
    const spot = spotFor({ width: owner.width, height: line }, { near: owner });
    if (!spot) { notice('No room for a new block of text: it is larger than a page.'); return; }
    if (spot.page !== model.pageId) showPage(spot.page);
    const fresh = { id: newNodeId(), type: 'text', page: spot.page, x: spot.x, y: spot.y, width: owner.width, height: line };
    beginDraft({ node: fresh, block: { ...newBlock(), node: fresh.id } });
    return;
  }
  const next = given ?? { ...newBlock(), node: previous.node, kind: previous.kind === 'listItem' ? 'listItem' : 'paragraph', align: previous.align, ...(previous.kind === 'listItem' && previous.level ? { level: previous.level } : {}) };
  if (!fitsWith(previous.node, previous.id, [previous, next])) { noRoom(); return; }
  const done = queueOperation(state => {
    const old = findBlock(state, previous.id);
    if (!old.block) return false;
    old.list.splice(old.index + 1, 0, structuredClone(next));
    return true;
  }, true);
  if (done && !given) startEditing(blocks.get(next.id));
}
// A block taken away: from its block of text, or with its block of the page when it was the last.
function removeBlock(node) {
  const target = findBlock(model, node.dataset.blockId);
  if (!target.block) return;
  const previous = structuredClone(target.block);
  if (blocksOf(model, previous.node).length <= 1) { deleteNodes([previous.node]); return; }
  queueOperation(state => {
    const old = findBlock(state, previous.id);
    if (!equal(old.block, previous)) return false;
    old.list.splice(old.index, 1);
    return true;
  }, true);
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
      // (A submenu in a submenu: New ▸ Widget ▸.)
      if (child.submenu) { nested.append(parent(child)); continue; }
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
    ...(moved ? [{ label: 'Move back to its place', run: () => changePanel(voiceId, item => { const { x: _x, y: _y, ...placement } = item.placement; return { ...item, placement }; }, { show: false }) }] : []),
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
    if (!current || ids.some((id, index) => !equal(findBlock(current, id).block, expected[index]))) {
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
// The design templates (template.list: the app's own and the user's), asked for as the menu opens.
let bookTemplates = [];
// A new page of a design template, after the page showing; the page showing saved as one (where
// its text blocks stand and how each is set), or one the user saved deleted.
function templateEntries() {
  const own = bookTemplates.filter(item => !item.builtIn);
  const textHere = nodesOn(model, model.pageId).some(node => node.type === 'text');
  return [
    ...(bookTemplates.length ? [{ label: 'New page from template', submenu: bookTemplates.map(item => ({ label: item.name, run: () => call('page.new', { template: item.name }).catch(notice) })) }] : []),
    ...(textHere ? [{ label: 'Save page as template…', run: () => form('Save page as template', [{ key: 'name', label: 'Name' }], ({ name }) => call('template.save', { name }).then(done => notice((done.replaced ? 'Replaced the template “' : 'Saved the template “') + name.trim() + '”', 4000)), setModal, 'Save') }] : []),
    ...(bookTemplates.length ? [{ label: 'Default template', submenu: [{ name: 'Blank' }, ...bookTemplates].map(item => ({
      label: ((item.name === 'Blank' ? !bookTemplates.some(other => other.default) : item.default) ? '✓ ' : ' ') + item.name,
      run: () => call('template.default', { name: item.name }).then(() => notice('New pages are made from ' + (item.name === 'Blank' ? 'nothing: they start empty' : 'the template “' + item.name + '”'), 4000)).catch(notice) })) }] : []),
    ...(own.length ? [{ label: 'Delete template', submenu: own.map(item => ({ label: item.name, run: () => call('template.delete', { name: item.name }).then(() => notice('Deleted the template “' + item.name + '”', 4000)).catch(notice) })) }] : []),
  ];
}
const newTable = () => ({ kind: 'table', align: 'left', runs: [], rows: [[[{ text: 'Column 1', marks: [] }], [{ text: 'Column 2', marks: [] }]], [[], []]], aligns: ['left', 'left'] });
// Something new at a place of the page (shares), right-clicked, sized at once from there: a block
// of text (formulas and tables are written in text: its menu), a picture, or a widget the book has
// (made earlier, on any page or chapter, or closed since: widget.list { book }), as another view of
// it, its state shared (widget.mount). The browser opens over the page (Browser…), not on it.
function newEntries(at) {
  return [{ label: 'New', submenu: [
    { label: 'Text', run: () => startSizing(at) },
    { label: 'Image…', run: () => pickImage(src => sizeThen(at, ({ width }) => insertNode('image', { kind: 'image', align: 'left', runs: [], src }, { at, width }))) },
    { label: 'Widget', submenu: bookWidgets.length ? bookWidgets.slice(0, 40).map(widget => ({
      label: widget.title || 'Untitled widget',
      // (Where it was right-clicked: its top left, in the page's units, nodes.mjs.)
      run: () => call('widget.mount', { widgetId: widget.widgetId, place: { x: round(at.x), y: round(at.y) } }).catch(notice),
    })) : [{ label: 'No widgets in this book yet', disabled: true }] },
  ] }];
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
  const point = { x: event.clientX, y: event.clientY };
  const at = toShare(viewportOf(canvas), point);
  const nodeId = event.target.closest?.('#canvas .node')?.dataset.nodeId ?? null;
  const s = getSelection();
  const range = s?.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null;
  const inSelection = range && [...range.getClientRects()].some(rect =>
    event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom);
  // (Blocks of the page selected, the one right-clicked among them: what the menu acts on.)
  const selectedNodes = nodeId && nodeSelection.has(nodeId) ? nodeSelection.ids() : [];
  const chosen = inSelection ? selectedBlocks() : [];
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
  // (Text selected where it was right-clicked: the menu formats it, whatever blocks are selected too.)
  if (selectedNodes.length && !chosen.length) {
    sections.push([
      ...alignEntry(selectedNodes),
      ...nodeEntries(nodeId),
      { label: selectedNodes.length > 1 ? 'Delete ' + selectedNodes.length + ' blocks' : 'Delete', run: () => deleteNodes(selectedNodes) },
    ]);
  } else if (chosen.length) {
    const marked = formats.entries(chosen, () => restore()?.nodes);
    sections.push([
      ...(marked.length ? [{ row: marked }] : []),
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
    if (editing) sections.push([{ label: 'Done editing', run: stopEditing, hint: 'Esc' }]);
  } else if (islandNode(node)) {
    sections.push([
      ...(node.dataset.kind === 'math' ? [{ label: 'Edit formula…', run: withTarget(({ node }) => editFormula(node)) }, { label: 'Copy TeX', run: withTarget(({ node }) => copyText(node.dataset.tex ?? '')) }] : []),
      ...(node.dataset.kind === 'table' ? tableEntries(node, event.target, { model: () => model, findBlock, queueOperation }).map(entry => ({ ...entry, run: withTarget(entry.run) })) : []),
      { label: 'Text below', run: withTarget(({ node }) => insertBelow(node)) },
      { row: ALIGNS.map(([label, align]) => ({ label, run: withTarget(({ node }) => setAlign([node], align)), current: node.dataset.align === align })) },
      { label: 'Delete', run: withTarget(({ node }) => removeBlock(node)) },
    ]);
    if (nodeId) sections.push(nodeEntries(nodeId));
  } else if (node) {
    sections.push([
      editing ? { label: 'Done editing', run: stopEditing, hint: 'Esc' } : { label: 'Edit', run: withTarget(({ node, offset }) => { startEditing(node); placeCursor(node, offset); }), hint: 'double-click' },
      { label: 'Insert below', run: withTarget(({ node }) => insertBelow(node)) },
      ...(formula ? [{ label: 'Edit formula…', run: withTarget(({ node, offset }) => editFormula(node, formula, offset)) }] : []),
      { label: editing ? 'Insert formula here…' : 'Formula below…', run: withTarget(({ node }) => insertFormula(node, editing)) },
      { label: 'Table below', run: withTarget(({ node }) => { const owner = findBlock(model, node.dataset.blockId).block; if (owner) insertBelow(node, { ...newTable(), id: key(), node: owner.node }); }) },
      ...(link ? [{ label: 'Open link', run: withTarget(() => openLink(link, nodeId)) }] : []),
    ]);
    const spelling = spellingEntries(node, point);
    if (spelling.length) sections.push(spelling);
    const marked = editing ? formats.entries([node], () => restore()?.nodes) : [];
    sections.push([
      ...(marked.length ? [{ row: marked }] : []),
      { row: KINDS.map(([label, kind]) => ({ label, run: withTarget(({ node }) => setKind([node], kind)), current: node.dataset.kind === kind })) },
      { row: ALIGNS.map(([label, align]) => ({ label, run: withTarget(({ node }) => setAlign([node], align)), current: node.dataset.align === align })) },
    ]);
    sections.push([
      { label: 'Copy text', run: withTarget(({ node }) => copyText(node.textContent)) },
      { label: 'Delete paragraph', run: withTarget(({ node }) => removeBlock(node)) },
      { label: 'Export…', run: () => exportDocument({ what: 'page', page: renderedPage(), setModal }) },
    ]);
    if (nodeId) sections.push(nodeEntries(nodeId));
    sections.push([{ label: 'Browser…', run: () => openBrowserOverlay({ form, setModal }) }]);
  } else {
    sections.push([
      ...(editing ? [{ label: 'Done editing', run: stopEditing, hint: 'Esc' }] : []),
      ...newEntries(at),
      { label: 'New page', run: () => newPage() },
      ...templateEntries(),
      { label: 'Export…', run: () => exportDocument({ what: 'page', page: renderedPage(), setModal }) },
    ]);
    // The browser over the window, with tabs, recording what it does from the start.
    sections.push([{ label: 'Browser…', run: () => openBrowserOverlay({ form, setModal }) }]);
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
// A link opened in a browser panel, under the block it is in where there is room.
function openLink(url, nodeId) {
  return addPanel('browser', { url }, undefined, null, { near: nodeById(nodeId) });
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

// ---------- pages ----------
// Turn to a page of the chapter (or to a new one, not kept until something is put on it). The page
// showing is the document's (pageId): it is saved as such, so the host, and every assistant asking
// where the user is, has the page the user is looking at. It is not a step of the user's to undo.
// A book that cannot be written to (locked) turns in this window only.
function showPage(pageId) {
  if (!model || !pageId) return;
  if (pendingSpot || editing) stopEditing();
  if (pageId === model.pageId) return;
  lastEdit = null;
  nodeSelection?.clear();
  // (A turn queued in one chapter is not made in another, should it be tried again after a conflict.)
  const chapterId = model.chapterId;
  if (!queueOperation(state => { if (state.chapterId !== chapterId) return false; state.pageId = pageId; return true; }, true, false)) { model.pageId = pageId; render(); }
}
// New page: a page after the one showing, made by the host from the book's default template
// (page.new). With the Blank template it is an empty page, kept once something is put on it.
function newPage() {
  if (!model || model.locked) return;
  const current = model.pageId;
  // The page showing is a new one already, with nothing on it: it is where writing goes.
  if (!model.pages.some(page => page.id === current) && !nodesOn(model, current).length) return;
  newPageAfter = current;
  if (pendingSpot || editing) stopEditing();
  // Blank: a new page here, as it always was. A template: the host makes the page, once the
  // window's own changes are saved (a turn still waiting to be saved would turn away from it).
  call('template.list').catch(() => []).then(async list => {
    if (!Array.isArray(list) || !list.some(item => item.default)) { showPage(newPageId()); return; }
    clearTimeout(saveTimer);
    for (const until = Date.now() + 3000; (queue.length || saving) && Date.now() < until;) { if (!saving) flush(); await new Promise(resolve => setTimeout(resolve, 40)); }
    await call('page.new', {});
  }).catch(notice);
}
// First init: a chapter with nothing on it yet is given a first page of the book's default
// template as soon as it shows (once per chapter), so that writing starts in its blocks.
const initialised = new Set();
function initChapter() {
  if (!model || model.locked || !writable() || model.nodes.length || model.pages.length || initialised.has(model.chapterId)) return;
  initialised.add(model.chapterId);
  call('page.new', { init: true }).catch(() => initialised.delete(model.chapterId));
}
// Turn to the page before or after the one showing (-1, 1).
function turnSheet(by) {
  const list = pagesShown();
  const at = list.findIndex(page => page.id === model.pageId);
  const next = list[at + by];
  if (next) showPage(next.id);
}
// Blocks of the page to another page: there, where there is room (nodes.mjs freeSpot), or to a new
// page after this one (pageId null). What finds no room there goes on a new page after it, as the
// host's move does (book-store.cjs moveNodes). One step to undo.
function moveNodesToPage(ids, pageId) {
  const moving = readingOrder(ids.map(id => nodeById(id)).filter(Boolean));
  if (!moving.length) return;
  const made = [];   // the new pages, each after another page
  const fresh = after => { const id = newPageId(); made.push({ id, after }); return id; };
  const target = pageId ?? fresh(model.pageId);
  let page = target;
  let there = takenOn(page).filter(node => !ids.includes(node.id));
  const placed = [];
  for (const node of moving) {
    let spot = freeSpot(there, node);
    if (!spot) {
      page = fresh(page);
      there = pinnedBoxes();
      spot = freeSpot(there, node);
      if (!spot) { notice('It is larger than a page.'); return; }
    }
    const moved = { ...node, page, ...spot };
    placed.push(moved);
    there.push(moved);
  }
  intend({ label: 'move' });
  queueOperation(state => {
    for (const { id, after } of made) {
      if (state.pages.some(item => item.id === id) || !placed.some(node => node.page === id)) continue;
      const at = state.pages.findIndex(item => item.id === after);
      state.pages.splice(at === -1 ? state.pages.length : at + 1, 0, { id });
    }
    ensurePage(state, target);
    for (const node of placed) { const at = state.nodes.findIndex(item => item.id === node.id); if (at !== -1) state.nodes[at] = structuredClone(node); }
    return true;
  }, true);
  nodeSelection?.clear();
  const spread = page !== target ? ' and a new page after it' : '';
  notice((placed.length === 1 ? 'Moved to page ' + pageNumberOf(page) : 'Moved ' + placed.length + ' blocks to page ' + pageNumberOf(target) + spread), 4000);
}
// The chapter's pages in another order: one before another (null: at the end).
function reorderPages(pageId, beforeId) {
  intend({ label: 'page order' });
  queueOperation(state => {
    const from = state.pages.findIndex(page => page.id === pageId);
    if (from === -1) return false;
    const [page] = state.pages.splice(from, 1);
    const at = beforeId ? state.pages.findIndex(item => item.id === beforeId) : state.pages.length;
    state.pages.splice(at === -1 ? state.pages.length : at, 0, page);
    return true;
  }, true);
}

// What the footer controls (chapters.mjs) need of this window.
const footer = {
  showMenu: (...args) => showMenu(...args), closeMenu: () => closeMenu(), setModal: shown => setModal(shown),
  model: () => model, page: () => renderedPage(), pages: () => pagesShown().length,
  pageId: () => model.pageId,
  // The revision the view was read at, when nothing here is waiting to be saved.
  revision: () => queue.length || saving ? undefined : revision,
  panelsIn: chapterId => chapterId === model.chapterId ? model.panels.filter(panel => panel.placement.kind === 'page').length : undefined,
};

function renderPages() {
  const pages = get('pages').querySelector('ol');
  pages.replaceChildren();
  renderFooter(model, footer);
  if (model.locked) return;
  // The runs whose widgets are on a page, by that page.
  const runsOn = new Map();
  for (const panel of model.panels) {
    const id = panel.config?.runId;
    const page = id && panel.placement.kind === 'page' ? pageOf(panel.id) : null;
    if (page) runsOn.set(page, [...(runsOn.get(page) ?? []), id]);
  }
  for (const [index, page] of pagesShown().entries()) {
    const current = page.id === model.pageId;
    const nav = button(String(index + 1), () => showPage(page.id));
    nav.setAttribute('aria-label', 'Page ' + (index + 1));
    nav.dataset.page = String(index + 1);
    if (page.fresh) nav.dataset.newPage = 'true'; else nav.dataset.pageId = page.id;
    if (current) { nav.setAttribute('aria-current', 'page'); arrivedPages.delete(page.id); }
    // Something was put on this page while another was showing.
    else if (arrivedPages.has(page.id)) { nav.dataset.arrived = 'true'; nav.title = 'New on this page'; }
    const runs = runsOn.get(page.id) ?? [];
    if (runs.length) {
      nav.dataset.active = String(runs.some(id => running(findRun(id))));
      nav.dataset.finished = String(runs.some(id => findRun(id) && !running(findRun(id))));
    }
    pages.append(listItem(nav));
  }
  const more = button('+', () => newPage());
  more.setAttribute('aria-label', 'New page');
  more.title = 'New page: a page of the default template after this one';
  pages.append(listItem(more));
}

// ---------- panels ----------
// A widget on a page is a block of the page (a node of type widget, with the panel's id); a panel
// pinned to the view floats over every page, at its placement { x, y, width } (shares, nodes.mjs),
// and is no block of any page.
async function savePanel(previous, next, { redraw = true, show = true, record = true } = {}) {
  const page = show && next?.placement.kind === 'page' && writable() ? pageOf(next.id) : null;
  return queueOperation(state => {
    const index = state.panels.findIndex(panel => panel.id === (previous?.id || next?.id));
    if (!previous && index !== -1) return false;
    if (previous && !equal(state.panels[index], previous)) return false;
    if (previous && !next) {
      state.panels.splice(index, 1);
      // (Its block of the page goes with it.)
      state.nodes = state.nodes.filter(node => node.id !== previous.id);
    } else if (index === -1) state.panels.push(structuredClone(next));
    else state.panels[index] = structuredClone(next);
    if (page && page !== state.pageId) state.pageId = page;
    return true;
  }, redraw, record);
}

function changePanel(id, update, options) {
  const previous = panelById(id);
  if (!previous) return;
  return savePanel(structuredClone(previous), update(structuredClone(previous)), options);
}

function sizePanel(node, panel, definition, width) {
  const minimum = definition.size.minimum;
  const usable = Math.max(minimum.width, width || minimum.width);
  paintPanelSize(node, panel.placement);
  node.style.setProperty('--panel-height', Math.max(minimum.height, Math.min(370, Math.floor(usable / definition.size.widthToHeight))) + 'px');
}

let reflowTimer;
function reflowSoon() {
  clearTimeout(reflowTimer);
  reflowTimer = setTimeout(() => { if (model && !document.body.classList.contains('dragging')) render(); }, 90);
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
            { sessionId: args.runId, interactive: true, title: run.label }, 'panel.terminal.' + args.runId);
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
    menu: (x, y) => showMenu(x, y, [mounted.get(panel.id)?.view.actions?.() ?? [], nodeById(panel.id) ? nodeEntries(panel.id) : []].filter(section => section.length)),
    respond: (action, values) => call('widget.respond', { panelId: panel.id, action, values }),
    script: (name, args) => call('widget.call', { panelId: panel.id, name, args }),
    display: mode => showFull(panel.id, mode === 'full'),
    copy: text => copyText(text),
    invoke: (element, event, itemId, value) => call('widget.invoke', { panelId: panel.id, element, event, ...(itemId !== undefined ? { itemId } : {}), ...(value !== undefined ? { value } : {}) }),
    // The voice widget changes its own settings (collapsing its log) through its panel.
    configure: patch => changePanel(panel.id, item => ({ ...item, config: { ...item.config, ...patch } }), { show: false, record: false }),
  };
}

// A widget over the whole window, for as long as the user wants it there: its script asked
// (adam.display("full"), after a click or a key in it) and the user leaves with Escape or the
// button it gets. Its element goes to the top layer where it is, so its frame keeps running and
// its block of the page keeps its place and size. One at a time.
let fullPanel = null;
function showFull(id, on) {
  const mount = mounted.get(id);
  if (!on) {
    if (fullPanel !== id) return true;
    fullPanel = null;
    if (mount) {
      try { mount.node.hidePopover(); } catch {}
      mount.node.removeAttribute('popover');
      delete mount.node.dataset.full;
      mount.node.querySelector(':scope > .panel-leave')?.remove();
      mount.view.display?.('page');
    }
    scheduleMeasure();
    return true;
  }
  if (!mount?.node.isConnected || mount.kind !== 'widget') return false;
  if (fullPanel === id) return true;
  if (fullPanel) showFull(fullPanel, false);
  const leave = button('Leave full page', () => showFull(id, false), 'panel-leave h-button');
  leave.title = 'Escape';
  mount.node.dataset.full = 'true';
  mount.node.setAttribute('popover', 'manual');
  mount.node.prepend(leave);
  mount.node.showPopover();
  fullPanel = id;
  mount.view.display?.('full');
  return true;
}
// (A page turn or a redraw can take the element off the page: it is then no longer over the window.)
const fullStillShown = () => { if (fullPanel && !mounted.get(fullPanel)?.node.matches(':popover-open')) showFull(fullPanel, false); };

// A panel's element, made once and kept (a widget's frame and a terminal keep running). width:
// how wide it is drawn, in pixels.
function getPanel(panel, width = 0) {
  const definition = definitions[panel.kind];
  if (!definition || !definition.validate(panel.config)) return null;
  let mount = mounted.get(panel.id);
  // The voice card holds a live call, so a change to its settings is handed to it in place.
  if (mount?.kind === 'voice' && panel.kind === 'voice' && !equal(mount.config, panel.config)) {
    mount.config = structuredClone(panel.config);
    mount.view.configure?.(panel.config);
  }
  if (mount && (mount.kind !== panel.kind || (panel.kind !== 'browser' && !equal(mount.config, panel.config)))) {
    showFull(panel.id, false);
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
    // A panel's body scrolls when the panel is held to the room it has.
    if (panel.kind !== 'voice') attachScrollbar(view.root, { label: (view.title ?? panel.kind) + ' panel', onContent: () => scheduleMeasure() });
    if (view.foot?.length) {
      const foot = element('footer', 'panel-foot h-panel-footer');
      foot.append(...view.foot);
      node.append(foot);
    }
    mount = { node, tools, view, kind: panel.kind, config: structuredClone(panel.config) };
    mounted.set(panel.id, mount);
    // A panel that grows or shrinks (a widget gaining rows, a frame fitting its content) changes
    // how tall its block of the page is: it is measured again.
    if (panel.kind !== 'voice') {
      mount.sizes = new ResizeObserver(() => scheduleMeasure());
      mount.sizes.observe(node);
    }
  }
  sizePanel(mount.node, panel, definition, width);
  updatePanelTools(panel, mount);
  return mount.node;
}

// A widget pinned to the view, from the block of the page it is in, at the place it stands; or back
// onto the page showing, as a block of it, where it stood when it fits there, else where there is room.
function pinPanel(id) {
  const panel = panelById(id);
  const node = nodeById(id);
  if (!panel || !node) return;
  const { kind: _kind, ...kept } = panel.placement;
  intend({ label: 'pin' });
  queueOperation(state => {
    const index = state.panels.findIndex(item => item.id === id);
    if (index === -1) return false;
    state.panels[index] = { ...state.panels[index], placement: { ...kept, kind: 'workspace', x: node.x, y: node.y, width: node.width, height: node.height } };
    state.nodes = state.nodes.filter(item => item.id !== id);
    // (The blocks of every page under it make way for it; nothing comes back when it is unpinned.)
    makeRoomEverywhere(state);
    return true;
  }, true);
}
function unpinPanel(id) {
  const panel = panelById(id);
  if (!panel) return;
  const element = mounted.get(id)?.node;
  const { x = null, y = null, width = 0.3, height: _height, kind: _kind, ...kept } = panel.placement;
  const height = round(Math.min(1, Math.max(LEAST_HEIGHT, (element?.offsetHeight ?? 0) / (canvas.clientHeight || 1)) || 0.3));
  const size = { width: Math.max(LEAST_WIDTH, Math.min(1, width)), height };
  const spot = spotFor(size, { at: Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null });
  if (!spot) { notice('There is no room for it on a page.'); return; }
  const node = { id, type: 'widget', page: spot.page, x: spot.x, y: spot.y, width: round(size.width), height };
  intend({ label: 'unpin' });
  queueOperation(state => {
    const index = state.panels.findIndex(item => item.id === id);
    if (index === -1 || state.nodes.some(item => item.id === id)) return false;
    state.panels[index] = { ...state.panels[index], placement: { ...kept, kind: 'page' } };
    ensurePage(state, node.page);
    state.nodes.push(node);
    if (spot.put) makeRoom(state, node.page, [id]);
    if (node.page !== state.pageId) state.pageId = node.page;
    return true;
  }, true);
}

function updatePanelTools(panel, mount) {
  const controls = mount.tools;
  if (!controls) return;
  controls.replaceChildren();
  // Dragged through the one drag mechanism (moves.mjs), as is the header with Ctrl held.
  const pinned = panel.placement.kind === 'workspace';
  controls.append(button(pinned ? 'Unpin' : 'Pin', () => (pinned ? unpinPanel(panel.id) : pinPanel(panel.id))));
  if (panel.config?.runId && !pinned) controls.append(button(panel.leaveBehind ? 'Carry' : 'Leave', () =>
    changePanel(panel.id, item => ({ ...item, leaveBehind: !item.leaveBehind }))));
  if (panel.kind === 'widget') controls.append(button('Add view', () => call('widget.mount', { panelId: panel.id }).catch(notice)));
  const close = button('×', () => savePanel(structuredClone(panelById(panel.id)), null));
  close.setAttribute('aria-label', 'Close panel');
  controls.append(close);
  for (const node of controls.querySelectorAll('button')) buttonRole(node, 'panel-tools');
  controls.replaceChildren(...[...controls.children].map(node => listItem(node)));
}

// The voice card floats over the page. Its home is where it was put (its centre, as fractions of
// the page's width and height), by default at the right edge, halfway down. It takes no room of
// the page and nothing makes way for it: it makes way itself, flying to the nearest place where
// nothing written or drawn is under it, and home again once home is clear (voice-spot.mjs).
function placeVoice(node, panel) {
  const span = canvas.clientWidth || window.innerWidth;
  const high = canvas.clientHeight || window.innerHeight;
  const size = voiceSize(span);
  const gap = 6;
  node.dataset.floating = 'true';
  const shape = voiceShape(size, { expanded: panel?.config?.logExpanded === true, show: panel?.config?.show, room: high - 2 * gap });
  applyVoiceShape(node, shape);
  const radius = size / 2 + gap;
  const below = radius + shape.tail;
  const place = panel?.placement ?? {};
  const free = Number.isFinite(place.x) && Number.isFinite(place.y);
  const cx = Math.min(span - radius, Math.max(radius, free ? place.x * span : span - radius - 12));
  const cy = Math.min(high - below, Math.max(radius, free ? place.y * high : high / 2));
  voiceSpot = { cx, cy, radius, below, high, span, home: { cx, cy }, node };
  settleVoice();
}
// What is written or drawn on the page showing, as boxes in the page's pixels: the lines of each
// block that holds something (not a hint in an empty one), pictures, tables, widgets and panels.
function contentRects() {
  const base = canvas.getBoundingClientRect();
  const rects = [];
  const add = el => { for (const r of el.getClientRects()) if (r.width > 1 && r.height > 1) rects.push({ left: r.left - base.left, top: r.top - base.top, right: r.right - base.left, bottom: r.bottom - base.top }); };
  for (const el of canvas.children) {
    if (el.classList.contains('voice') || el.hidden) continue;
    const blocks = el.querySelectorAll(':scope > .block');
    if (!blocks.length || el.dataset.type === 'image' || el.dataset.type === 'widget') { if (el.classList.contains('node') || el.classList.contains('panel') || el.querySelector('.panel')) add(el); continue; }
    for (const block of blocks) if (block.childNodes.length) add(block);
  }
  return rects;
}
// Put the voice card where it is clear of the page's content, as near its home as there is room.
// (Not while it is dragged: it is put down where the user lets go, and settles from there.)
function settleVoice() {
  const spot = voiceSpot;
  if (!spot?.node || spot.node.dataset.dragging === 'true') return;
  const at = clearSpot(spot.home, spot, spot, contentRects());
  spot.cx = at.cx; spot.cy = at.cy;
  const left = Math.round(at.cx) + 'px', top = Math.round(at.cy) + 'px';
  if (spot.node.style.left !== left) spot.node.style.left = left;
  if (spot.node.style.top !== top) spot.node.style.top = top;
}

// Drag the voice widget to wherever it is out of the way. Its place is kept with the widget, as
// fractions of the page, so it holds through resizes.
function dragVoice(event, node) {
  // Like every move on the page, it needs the layout key held (keys.mjs).
  if (event.button !== 0 || !layoutHeld(event) || !voiceSpot || event.target.closest('.voice-log[data-expanded="true"]')) return;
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
    at = { cx: Math.min(start.span - start.radius, Math.max(start.radius, start.cx + dx)), cy: Math.min(start.high - start.below, Math.max(start.radius, start.cy + dy)) };
    node.style.left = Math.round(at.cx) + 'px';
    node.style.top = Math.round(at.cy) + 'px';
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
    const y = Math.round(at.cy / start.high * 1000) / 1000;
    changePanel(voiceId, item => ({ ...item, placement: { ...item.placement, x, y } }), { show: false });
  }
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerup', stop, true);
  document.addEventListener('pointercancel', stop, true);
}

// Make parent's children exactly `children`, in order, keeping in place whatever already is.
// (What is drawn over the page while the layout key is held stays: edges.mjs, outlines.mjs.)
function arrange(parent, children) {
  const keep = new Set(children);
  for (const child of [...parent.children]) if (!keep.has(child) && child.dataset?.overlay !== 'true') child.remove();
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

// ---------- blocks of the page turned, mirrored, sized and taken away ----------
// What a change to one node applies to: the nodes selected with it, else that node alone.
const groupOf = id => (nodeSelection?.has(id) ? nodeSelection.ids() : [id]);
// Nodes turned or mirrored together (placements.mjs turned). One step to undo.
function setTurn(ids, change) {
  intend({ label: 'turn' });
  queueOperation(state => {
    let changed = false;
    for (const id of ids) {
      const at = state.nodes.findIndex(item => item.id === id);
      if (at === -1) continue;
      const next = turned('block', state.nodes[at], change);
      if (equal(turnOf('block', next), turnOf('block', state.nodes[at]))) continue;
      state.nodes[at] = next;
      changed = true;
    }
    return changed;
  }, true);
}
// A node's own entries in its menu: turned, mirrored, or moved to a new page.
function nodeEntries(id) {
  const node = nodeById(id);
  if (!node) return [];
  const ids = groupOf(id);
  const now = turnOf('block', node);
  const mark = (on, label) => (on ? '✓ ' : ' ') + label;
  const texts = ids.map(each => nodeById(each)).filter(item => item?.type === 'text');
  const all = test => texts.every(test);
  return [
    // (Font size and Columns are for every block of text selected with it; the others are skipped.)
    ...(texts.length ? [{ label: 'Font size', submenu: [null, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64].map(size => ({
      label: mark(all(item => (item.fontSize ?? null) === size), size ? size + ' px' : 'The book’s (' + config.fontSize + ' px)'), current: all(item => (item.fontSize ?? null) === size), run: () => setFontSize(ids, size) })) }] : []),
    ...(texts.length ? [{ label: 'Columns', submenu: [1, 2, 3, 4].map(count => ({ label: mark(all(item => (item.columns ?? 1) === count), String(count)), current: all(item => (item.columns ?? 1) === count), run: () => setColumns(ids, count) })) }] : []),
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
    { label: 'Move to a new page', run: () => moveNodesToPage(ids, null) },
  ];
}
// The content of a block scaled (the layout key with the wheel over it), when it still fits.
function setBlockScale(id, value) {
  const block = findBlock(model, id).block;
  if (!block) return;
  const next = { ...block, scale: value };
  if (value > (block.scale ?? 1) && !fitsWith(block.node, id, [next])) { noRoom('No room for it at that size: the block would run past the foot of the page.'); render(); return; }
  intend({ label: 'size' });
  queueOperation(state => {
    const found = findBlock(state, id);
    if (!found.block || found.block.scale === value) return false;
    state.blocks[found.index] = { ...found.block, scale: value };
    return true;
  }, true);
}
// The layout key's wheel over one of several blocks selected: what each of them holds is scaled by
// as much as the one under the pointer (a block of text's paragraphs, a formula, a table: their
// scale; a picture: its width; a widget: its content's scale), within each one's bounds. Their
// places and (but a picture's) widths stay; what is in their way makes way. None may pass the
// page's edge or foot (then none is changed). One step to undo.
const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
function contentScaled(ids, factor) {
  const changes = [];
  for (const id of ids) {
    const node = nodeById(id);
    if (!node) continue;
    if (node.type === 'widget') {
      const scale = Math.round(clamp(scaleOfPanel(id) * factor, PANEL_SCALE.least, PANEL_SCALE.most) * 100) / 100;
      if (scale !== scaleOfPanel(id)) changes.push({ id, panel: scale });
    } else if (node.type === 'image') {
      const width = round(clamp(node.width * factor, 0.05, Math.min(1, 0.5 - node.x)));
      if (width !== node.width) changes.push({ id, width, height: probeHeight(node, { width }) ?? node.height });
    } else {
      const held = blocksOf(model, id);
      const next = held.map(block => ({ ...block, scale: Math.round(clamp((block.scale ?? 1) * factor, BLOCK_SCALE.least, BLOCK_SCALE.most) * 100) / 100 }));
      if (next.every((block, index) => block.scale === (held[index].scale ?? 1))) continue;
      changes.push({ id, scales: new Map(next.map(block => [block.id, block.scale])), height: probeHeight(node, { blocks: next }) ?? node.height });
    }
  }
  return changes;
}
function scaleContents(ids, factor) {
  const changes = contentScaled(ids, factor);
  if (!changes.length) { render(); return; }
  for (const change of changes) {
    const node = nodeById(change.id);
    if (change.height === undefined || (change.height <= node.height + EPS && !change.width)) continue;
    if (!fitsHeight(node, change.height, change.width ? { width: change.width } : {})) { noRoom('No room for them at that size: a block would run past the edge or the foot of the page.'); render(); return; }
  }
  intend({ label: 'size' });
  queueOperation(state => {
    const done = [];
    for (const change of changes) {
      const at = state.nodes.findIndex(item => item.id === change.id);
      if (at === -1) continue;
      if (change.panel !== undefined) {
        const index = state.panels.findIndex(panel => panel.id === change.id);
        if (index === -1) continue;
        state.panels[index] = { ...state.panels[index], placement: { ...state.panels[index].placement, scale: change.panel } };
      } else {
        if (change.scales) state.blocks = state.blocks.map(block => (change.scales.has(block.id) ? { ...block, scale: change.scales.get(block.id) } : block));
        state.nodes[at] = { ...state.nodes[at], ...(change.width ? { width: change.width } : {}), height: round(Math.max(LEAST_HEIGHT, change.height)) };
      }
      done.push(change.id);
    }
    makeRoomEach(state, done);
    return done.length > 0;
  }, true);
}
// The selected blocks drawn as the wheel would leave them, until it is saved (the one under the
// pointer is drawn by outlines.mjs).
function previewContents(ids, factor, but) {
  for (const change of contentScaled(ids, factor)) {
    const el = nodeEls.get(change.id);
    if (!el || change.id === but) continue;
    if (change.width) el.style.width = change.width * 100 + '%';
    for (const [blockId, scale] of change.scales ?? []) blocks.get(blockId)?.style.setProperty('--block-scale', String(scale));
  }
}
// ---------- scaled by the corner (edges.mjs) ----------
// A block scaled by a factor about its top left: its box and what it holds together, so its text
// keeps its lines: a text block's font size, a formula's or a table's scale, a widget's content
// scale (its placement's), a picture by its width alone (its height follows).
const BLOCK_SCALE = { least: 0.2, most: 4 }, PANEL_SCALE = { least: 0.5, most: 3 };
const scaleOfPanel = id => panelById(id)?.placement?.scale ?? 1;
// The factors the blocks may be scaled by: each stays on the page and within its sizes' bounds.
function scaleBounds(ids) {
  let least = 0, most = Infinity;
  const within = (now, bounds) => { least = Math.max(least, bounds.least / now); most = Math.min(most, bounds.most / now); };
  for (const id of ids) {
    const node = nodeById(id) ?? pinnedBox(id);
    if (!node) continue;
    least = Math.max(least, LEAST_WIDTH / node.width);
    most = Math.min(most, (0.5 - node.x) / node.width, (0.5 - node.y) / Math.max(LEAST_HEIGHT, node.height));
    if (node.type === 'text') within(node.fontSize ?? config.fontSize, FONT_SIZES);
    else if (node.type === 'widget') within(scaleOfPanel(id), PANEL_SCALE);
    else if (node.type === 'math' || node.type === 'table') for (const block of blocksOf(model, id)) within(block.scale ?? 1, BLOCK_SCALE);
  }
  return { least: Math.min(1, least), most: Math.max(1, most) };
}
const scaledSize = (size, factor) => Math.round(size * factor * 10) / 10;
function scaledNode(node, factor) {
  const next = { ...node, width: round(node.width * factor), height: round(Math.min(1, node.height * factor)) };
  if (Number.isFinite(node.minHeight)) next.minHeight = round(Math.min(next.height, node.minHeight * factor));
  if (node.type === 'text') {
    const size = scaledSize(node.fontSize ?? config.fontSize, factor);
    if (size === config.fontSize) delete next.fontSize; else next.fontSize = size;
  }
  return next;
}
const scaledBlocks = (ids, factor) => list => list.map(block => {
  const node = nodeById(block.node);
  return node && ids.includes(node.id) && (node.type === 'math' || node.type === 'table') ? { ...block, scale: Math.round((block.scale ?? 1) * factor * 100) / 100 } : block;
});
const scaledPanels = (ids, factor) => list => list.map(panel => (ids.includes(panel.id) && nodeById(panel.id)?.type === 'widget'
  ? { ...panel, placement: { ...panel.placement, scale: Math.round(scaleOfPanel(panel.id) * factor * 100) / 100 } } : panel));
// Whether the blocks scaled stay on the page and off the widgets pinned over it.
function scaleFits(ids, factor) {
  const others = pinnedBoxes();
  return ids.every(id => { const node = nodeById(id); if (!node) return true; const box = boxOf(scaledNode(node, factor)); return onPage(box) && !clashes(others, box).length; });
}
// The page drawn with the blocks scaled (null: as it is); whether they fit there.
function previewScale(ids, factor) {
  if (!factor) { previewLayout(null); return true; }
  if (pinnedBox(ids[0])) return previewPinned(ids[0], scaledPinned(ids[0], factor));
  const ok = scaleFits(ids, factor);
  previewLayout({ key: 'scale:' + ids.join(',') + '@' + factor, ids, invalid: !ok, fixed: ids, each: true,
    nodes: list => list.map(node => (ids.includes(node.id) ? scaledNode(node, factor) : node)),
    blocks: scaledBlocks(ids, factor), panels: scaledPanels(ids, factor) });
  return ok;
}
// The blocks scaled, when they fit; what is in their way makes way. One step to undo.
function keepScale(ids, factor, fits = true) {
  if (pinnedBox(ids[0])) { sizePinned(ids[0], scaledPinned(ids[0], factor)); return; }
  if (!fits || !scaleFits(ids, factor)) { noRoom('Not at that size: it would run past the page\'s edge or foot, or under a pinned widget.'); render(); return; }
  intend({ label: 'scale' });
  queueOperation(state => {
    const here = ids.filter(id => state.nodes.some(node => node.id === id));
    if (!here.length) return false;
    state.nodes = state.nodes.map(node => (here.includes(node.id) ? scaledNode(node, factor) : node));
    state.blocks = scaledBlocks(here, factor)(state.blocks);
    state.panels = scaledPanels(here, factor)(state.panels);
    makeRoomEach(state, here);
    return true;
  }, true);
}
// Whether nodes would fit at other widths (and places across): each as tall as it would then be.
function widthsFit(next) {
  const others = pinnedBoxes();
  const heights = new Map();
  let ok = true;
  for (const item of next) {
    const node = nodeById(item.id);
    if (!node) continue;
    const height = probeHeight(node, { width: item.width }) ?? node.height;
    heights.set(item.id, Math.max(LEAST_HEIGHT, height));
    const at = { ...node, x: item.x, width: item.width, height };
    if (!onPage(boxOf(at)) || clashes(others, boxOf(at)).length) ok = false;
  }
  return { ok, heights };
}
function keepWidths(next, fits = true) {
  if (pinnedBox(next[0]?.id)) { sizePinned(next[0].id, { x: next[0].x, width: next[0].width }); return; }
  const { ok, heights } = widthsFit(next);
  if (!fits || !ok) { noRoom('Not at that width: it would run past the page\'s edge or foot, or under a pinned widget.'); render(); return; }
  intend({ label: 'resize' });
  queueOperation(state => {
    let changed = false;
    for (const item of next) {
      const at = state.nodes.findIndex(node => node.id === item.id);
      if (at === -1) continue;
      const node = state.nodes[at];
      if (node.x === item.x && node.width === item.width) continue;
      state.nodes[at] = { ...node, x: item.x, width: item.width, height: round(heights.get(item.id) ?? node.height) };
      changed = true;
    }
    if (changed) makeRoomEach(state, next.map(item => item.id));
    return changed;
  }, true);
}
// Nodes where a drag let them go; what is in their way makes way. One step to undo.
function placeNodes(moves) {
  intend({ label: 'move' });
  queueOperation(state => {
    let changed = false;
    for (const move of moves) {
      const at = state.nodes.findIndex(node => node.id === move.id);
      if (at === -1 || (state.nodes[at].x === move.x && state.nodes[at].y === move.y)) continue;
      state.nodes[at] = { ...state.nodes[at], x: move.x, y: move.y };
      changed = true;
    }
    if (changed) makeRoom(state, state.nodes.find(node => node.id === moves[0].id)?.page ?? state.pageId, moves.map(move => move.id));
    return changed;
  }, true);
}

// Blocks of the page selected together, lined up by a side (nodes.mjs alignNodes): each as close
// to the line as it can get without lying over another. One step to undo.
const ALIGN_NAMES = { left: 'Left edges', right: 'Right edges', top: 'Tops', bottom: 'Bottoms', center: 'Centres across', middle: 'Middles down' };
function alignEntry(ids) {
  const here = ids.filter(id => nodeById(id)?.page === model.pageId);
  if (here.length < 2) return [];
  return [{ label: 'Align', submenu: ALIGN_SIDES.map(side => ({ label: ALIGN_NAMES[side] ?? side, run: () => alignSelected(here, side) })) }];
}
function alignSelected(ids, side) {
  intend({ label: 'align' });
  queueOperation(state => {
    const page = state.nodes.filter(node => node.page === state.pageId);
    return alignNodes(page, ids, side, { obstacles: pinnedBoxes(state) }).length > 0;
  }, true);
}

// ---------- nodes selected on the canvas (node-selection.mjs) ----------
let nodeSelection = null;
// Take blocks of the page away, with what they hold (a widget's panel too, but never the voice card).
function deleteNodes(ids, { quiet = false } = {}) {
  const gone = new Set(ids);
  if (!gone.size) return;
  intend({ label: 'delete' });
  queueOperation(state => {
    const before = state.nodes.length;
    state.nodes = state.nodes.filter(node => !gone.has(node.id));
    state.blocks = state.blocks.filter(block => !gone.has(block.node));
    state.panels = state.panels.filter(panel => !gone.has(panel.id) || panel.id === voiceId || panel.placement.kind === 'workspace');
    return state.nodes.length !== before;
  }, true);
  nodeSelection?.clear();
  if (!quiet && editing && !canvas.querySelector('.block:focus-within')) stopEditing();
}

// ---------- the page as it would be (a drag or a resize under way) ----------
// While a block is dragged, or made wider or narrower by its side, the page is drawn as it would be
// if it were let go there: the block where it would land (marked where it cannot go: invalid), and
// the blocks in its way where they would make way to (nodes.mjs makeWay on a copy of the
// document, the block `fixed`), gliding there; those that would go on to the next page fade where
// they are, marked. The drop applies the same rule to the same document, so what was shown is
// what is kept. Nothing is stored until it is let go; let go elsewhere, or Esc, and the page is
// drawn as it is. preview: { key, nodes?(nodes) → nodes, panels?(panels) → panels, ids?: what
// moves or changes, fixed?: the blocks that keep their place (each: sized together, each in turn
// as makeRoomEach has it), invalid? }. key: what the preview
// is, so the same one is not drawn twice.
let layoutPreview = null;
// What the preview showed making way: { moving: ids that move on the page, leaving: the blocks
// that would go on to the next page, as they stand now }.
let previewWay = { moving: new Set(), leaving: [] };
function previewLayout(next) {
  if ((next?.key ?? null) === (layoutPreview?.key ?? null) && Boolean(next?.invalid) === Boolean(layoutPreview?.invalid)) return;
  layoutPreview = next;
  canvas.dataset.preview = String(Boolean(next));
  render();
}
// The document as it is drawn: the model, with the block of text a click is about to begin
// (pendingSpot) and the page as a drag or a resize would leave it (layoutPreview).
function drawn() {
  previewWay = { moving: new Set(), leaving: [] };
  if (!pendingSpot && !layoutPreview) return model;
  const state = { ...model, pages: model.pages.slice(), nodes: model.nodes.map(node => ({ ...node })), blocks: model.blocks.slice(), panels: model.panels.slice() };
  if (pendingSpot) {
    pendingSpot.insert(state);
    for (const node of state.nodes) {
      const was = nodeById(node.id);
      if (!was || was.page !== state.pageId) continue;
      if (node.page !== was.page) previewWay.leaving.push(was);
      else if (node.x !== was.x || node.y !== was.y) previewWay.moving.add(node.id);
    }
  }
  if (!layoutPreview) return state;
  if (layoutPreview.nodes) state.nodes = layoutPreview.nodes(state.nodes);
  if (layoutPreview.blocks) state.blocks = layoutPreview.blocks(state.blocks);
  if (layoutPreview.panels) state.panels = layoutPreview.panels(state.panels.map(panel => ({ ...panel, placement: { ...panel.placement } })));
  if (!layoutPreview.invalid && (layoutPreview.fixed || layoutPreview.panels)) {
    const fixed = layoutPreview.fixed ?? [];
    ensurePage(state, state.pageId);
    if (layoutPreview.each) makeRoomEach(state, fixed);
    else makeWay(state, state.pageId, { fixed, obstacles: pinnedBoxes(state) });
    for (const node of state.nodes) {
      const was = nodeById(node.id);
      if (!was || fixed.includes(node.id) || was.page !== state.pageId) continue;
      if (node.page !== was.page) previewWay.leaving.push(was);
      else if (node.x !== was.x || node.y !== was.y) previewWay.moving.add(node.id);
    }
  }
  return state;
}
// The page last shown, and the revision of the document when it was turned to: an effect asked
// for before that (an agent showing what it wrote) does not turn the window away from it.
let shownPage = null, turnedAt = 0;
function render(...args) {
  if (model && model.pageId !== shownPage) { shownPage = model.pageId; turnedAt = Math.max(revision ?? 0, newestRevision); }
  const drawnNow = renderNow(...args);
  queueMicrotask(initChapter);
  queueMicrotask(openChapter);
  return drawnNow;
}

// Type is the book's size on a page of REFERENCE pixels, and as much larger or smaller as the page
// is, by the side it is smaller on (nodes.mjs typeScaleOf; canvas.css --text-size).
function paintType() {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const k = typeScale(width, height);
  canvas.style.setProperty('--type-scale', String(Math.round(k * 10000) / 10000));
  canvas.style.setProperty('--text-size', Math.round(config.fontSize * k * 100) / 100 + 'px');
}

// A block of text sets its text in columns of its own (node.columns, 2 to nodes.mjs MAX_COLUMNS),
// balanced, COLUMN_GAP of its width apart; its height is the balanced height, measured.
function paintColumns(el, columns, share) {
  const count = Number.isInteger(columns) && columns > 1 ? String(columns) : '';
  if (el.style.columnCount !== count) el.style.columnCount = count;
  const gap = count ? (Number.isFinite(share) ? share : COLUMN_GAP) * 100 + '%' : '';
  if (el.style.columnGap !== gap) el.style.columnGap = gap;
}
// A block of text in a size of its own (node.fontSize, pixels at REFERENCE size): its --text-size,
// scaled with the page as the book's is (paintType); headings keep their proportion to it.
function paintFontSize(el, fontSize) {
  const size = Number.isFinite(fontSize) ? 'calc(var(--type-scale, 1) * ' + fontSize + 'px)' : '';
  if (el.style.getPropertyValue('--text-size') !== size) { if (size) el.style.setProperty('--text-size', size); else el.style.removeProperty('--text-size'); }
}
// Blocks of text set in a size of their own (null: the book's): each is as tall as that makes it,
// and what is under it makes way; none passes the page's foot (then none is changed). Blocks that
// are not text are skipped. One step to undo, however many blocks.
function setFontSize(ids, size) {
  setOfText(ids, 'fontSize', size ?? undefined, node => (node.fontSize ?? null) === size, 'font size',
    'Not at that size: a block would run past the foot of the page.');
}
// Blocks of text set in another number of columns (1: none of their own), the same way. Not a
// change of what they hold, but one step to undo.
function setColumns(ids, count) {
  setOfText(ids, 'columns', count > 1 ? count : undefined, node => (node.columns ?? 1) === count, 'columns',
    'Not in ' + count + (count === 1 ? ' column' : ' columns') + ': a block would run past the foot of the page.');
}
function setOfText(ids, key, value, same, label, refusal) {
  const changes = [];
  for (const id of [].concat(ids)) {
    const node = nodeById(id);
    if (!node || node.type !== 'text' || same(node)) continue;
    const height = probeHeight(node, { [key]: value }) ?? node.height;
    if (!fitsHeight(node, height)) { noRoom(refusal); return; }
    changes.push({ id, height: round(Math.max(LEAST_HEIGHT, height)) });
  }
  if (!changes.length) return;
  intend({ label });
  queueOperation(state => {
    const done = [];
    for (const { id, height } of changes) {
      const at = state.nodes.findIndex(item => item.id === id);
      if (at === -1) continue;
      const { [key]: _old, ...rest } = state.nodes[at];
      state.nodes[at] = { ...rest, ...(value === undefined ? {} : { [key]: value }), height };
      done.push(id);
    }
    makeRoomEach(state, done);
    return done.length > 0;
  }, true);
}
// A block of the page: an element where it stands (scale.mjs cssPlace), turned as it is, and in it
// what it holds: its blocks of text in order, its one picture, table or formula, or its widget.
function nodeElement(node, state, placeholder) {
  const el = nodeEls.get(node.id) ?? element('div', 'node');
  nodeEls.set(node.id, el);
  el.dataset.nodeId = node.id;
  el.dataset.type = node.type;
  const place = cssPlace(node);
  for (const name of ['left', 'top', 'width']) if (el.style[name] !== place[name]) el.style[name] = place[name];
  const turn = turnCss(turnOf('block', node));
  if (turn) { el.style.transform = turn; el.dataset.turned = 'true'; }
  else if (el.dataset.turned) { el.style.removeProperty('transform'); delete el.dataset.turned; }
  // A block that does not fit this window's shape is drawn clipped at its height, and marked.
  if (clipped.has(node.id)) { el.style.height = node.height * 100 + '%'; el.dataset.clipped = 'true'; }
  else if (el.dataset.clipped) { el.style.removeProperty('height'); delete el.dataset.clipped; }
  if (layoutPreview?.ids?.includes(node.id)) { el.dataset.previewed = 'true'; if (layoutPreview.invalid) el.dataset.invalid = 'true'; else delete el.dataset.invalid; }
  else { delete el.dataset.previewed; delete el.dataset.invalid; }
  if (previewWay.moving.has(node.id)) el.dataset.makingWay = 'true'; else delete el.dataset.makingWay;
  if (pendingSpot?.sizing && pendingSpot.node.id === node.id) el.dataset.sizing = 'true'; else delete el.dataset.sizing;
  if (previewWay.leaving.some(item => item.id === node.id)) el.dataset.leaving = 'true'; else delete el.dataset.leaving;
  paintColumns(el, node.type === 'text' ? node.columns : undefined, node.columnGap);
  paintFontSize(el, node.type === 'text' ? node.fontSize : undefined);
  // (The least it is tall, when it was made so: it grows past that with what it holds.)
  const least = Number.isFinite(node.minHeight) ? node.minHeight * 100 + '%' : '';
  if (el.style.minHeight !== least) el.style.minHeight = least;
  // (What is not text takes no caret: a picture, a table, a formula, a widget.)
  if (node.type === 'text') el.removeAttribute('contenteditable'); else el.contentEditable = 'false';
  let children = [];
  if (node.type === 'widget') {
    const panel = state.panels.find(item => item.id === node.id);
    const view = panel && getPanel(panel, node.width * (canvas.clientWidth || window.innerWidth));
    if (view?.dataset.pinned) { delete view.dataset.pinned; for (const name of ['left', 'top', 'width', 'transform']) view.style.removeProperty(name); }
    if (view) children = [view];
  } else {
    const list = blocksOf(state, node.id);
    const branched = branches(list.map(levelOf));
    children = list.map((block, index) => {
      const item = renderBlock(block, placeholder);
      paintBranches(item, branched[index]);
      return item;
    });
  }
  arrange(el, children);
  return el;
}
// A pinned widget moved: the blocks of every page under it make way. One step to undo.
function movePinned(id, { x, y }) {
  intend({ label: 'panel move' });
  queueOperation(state => {
    const index = state.panels.findIndex(item => item.id === id);
    if (index === -1) return false;
    state.panels[index] = { ...state.panels[index], placement: { ...state.panels[index].placement, x, y } };
    makeRoomEverywhere(state);
    return true;
  }, true);
}
// Where a panel pinned to the view stands: its placement's top left, as wide as it was made (with
// none kept: the top right corner).
function pinnedPlace(placement) {
  const { x, y, width } = placement;
  const wide = Number.isFinite(width) ? Math.max(LEAST_WIDTH, Math.min(1, width)) : 0.3;
  return { x: Number.isFinite(x) ? x : 0.5 - wide - 0.012, y: Number.isFinite(y) ? y : -0.488, width: wide };
}
// A widget pinned to the view as a box, like a block's, for its grips (edges.mjs): null for what
// is not one (a block of a page, the voice card).
function pinnedBox(id) {
  const panel = id && id !== voiceId ? panelById(id) : null;
  if (panel?.placement.kind !== 'workspace') return null;
  return { id, type: 'widget', ...pinnedPlace(panel.placement), height: Number.isFinite(panel.placement.height) ? panel.placement.height : PINNED_HEIGHT };
}
// A pinned widget's place and size scaled about its top left, with what it holds (its content's scale).
function scaledPinned(id, factor) {
  const box = pinnedBox(id);
  return { x: box.x, y: box.y, width: round(box.width * factor), height: round(Math.min(1, box.height * factor)), scale: Math.round(scaleOfPanel(id) * factor * 100) / 100 };
}
// The page drawn with a pinned widget at another size, the blocks under it making way.
function previewPinned(id, size) {
  previewLayout({ key: 'pinned:' + id + '~' + JSON.stringify(size), ids: [id],
    panels: list => list.map(item => (item.id === id ? { ...item, placement: { ...item.placement, ...size } } : item)) });
  return true;
}
// A pinned widget sized by a grip: the blocks of every page under it make way. One step to undo.
function sizePinned(id, size) {
  intend({ label: 'panel size' });
  queueOperation(state => {
    const index = state.panels.findIndex(item => item.id === id);
    if (index === -1 || state.panels[index].placement.kind !== 'workspace') return false;
    state.panels[index] = { ...state.panels[index], placement: { ...state.panels[index].placement, ...size } };
    makeRoomEverywhere(state);
    return true;
  }, true);
}
function placePinned(el, panel) {
  const { x, y, width: wide } = pinnedPlace(panel.placement);
  el.dataset.pinned = 'true';
  el.style.left = (x + 0.5) * 100 + '%';
  el.style.top = (y + 0.5) * 100 + '%';
  el.style.width = wide * 100 + '%';
  const turn = turnCss(turnOf('panel', panel));
  if (turn) el.style.transform = turn; else el.style.removeProperty('transform');
}

function renderNow(bookmark = rememberSelection()) {
  if (!model) return;
  if (model.locked) recording.close();
  // The undo stack is the open book's and chapter's; another one, or a lock, starts it again.
  history.scope(model.locked ? null : model.bookId + '/' + model.chapterId);
  for (const [id, mount] of mounted) {
    if (!panelById(id)) { showFull(id, false); mount.view.dispose?.(); mount.sizes?.disconnect(); mounted.delete(id); }
  }
  // A locked book shows no pages until it is unlocked; every book has the voice card.
  if (model.locked) { blocks.clear(); nodeEls.clear(); renderLocked(canvas, model, setModal); renderPages(); return; }
  canvas.querySelector(':scope > .book-locked')?.remove();
  if (!panelById(voiceId)) setTimeout(() => ensureVoice(true));
  paintType();
  const state = drawn();
  // (With the blocks that a preview shows going on to the next page, where they stand now.)
  const here = readingOrder([...nodesOn(state, state.pageId), ...previewWay.leaving]);
  canvas.dataset.empty = String(!here.length);
  canvas.dataset.preview = String(Boolean(layoutPreview || pendingSpot?.sizing));
  // (In the order they are read: the caret goes from one to the next as it reads.)
  const children = here.map(node => nodeElement(node, state, ''));
  const shownNodes = new Set(here.map(node => node.id));
  const shownBlocks = new Set(state.blocks.filter(block => shownNodes.has(block.node)).map(block => block.id));
  for (const id of nodeEls.keys()) if (!shownNodes.has(id)) nodeEls.delete(id);
  for (const id of blocks.keys()) if (!shownBlocks.has(id)) blocks.delete(id);
  // Panels pinned to the view float over every page; so does the voice card.
  for (const panel of state.panels) {
    if (panel.placement.kind !== 'workspace' || panel.id === voiceId) continue;
    const width = (Number.isFinite(panel.placement.width) ? panel.placement.width : 0.3) * (canvas.clientWidth || window.innerWidth);
    const el = getPanel(panel, width);
    if (!el) continue;
    placePinned(el, panel);
    children.push(el);
  }
  const voicePanel = state.panels.find(panel => panel.id === voiceId);
  const voiceNode = voicePanel ? getPanel(voicePanel) : null;
  if (voiceNode) { placeVoice(voiceNode, voicePanel); children.push(voiceNode); }
  arrange(canvas, children);
  nodeSelection?.refresh();
  setModal(modal);
  renderPages();
  restoreSelection(bookmark);
  // What arrived while its page was not in view is marked now that it is.
  for (const id of arrivedBlocks) {
    const node = blocks.get(id) ?? nodeEls.get(id);
    if (node?.isConnected) { arrivedBlocks.delete(id); markArrived(node); }
    else if (!findBlock(model, id).block && !nodeById(id)) arrivedBlocks.delete(id);
  }
  scheduleMeasure();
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

function scheduleMeasure() {
  if (!model || measurementFrame) return;
  measurementFrame = requestAnimationFrame(() => { measurementFrame = null; measurePage(); });
}
// The page as it is drawn is measured: how tall what each block of it holds is. A block whose
// content is not as tall as its stored height has its height written back (not a step of the
// user's), and what is under a block that grew makes way (nodes.mjs makeWay); one that would run
// past the page's foot in this window's shape is drawn clipped, and marked, and nothing of it is
// moved or rewritten. A pinned widget's height is written back too, with the place it is drawn at
// when none was kept with it (pinnedPlace). The host is told (canvas.measure).
let lastReport = '';
// (A block that grew pushes others: the page is drawn again to show where they went.)
const grownRender = writes => writes.some(write => write[2]);
function measurePage() {
  if (!model || model.locked) return;
  fullStillShown();
  const wide = canvas.clientWidth, high = canvas.clientHeight;
  if (!wide || !high) return;
  const busy = Boolean(layoutPreview) || Boolean(pendingSpot?.sizing) || document.body.classList.contains('dragging') || document.body.classList.contains('resizing');
  const state = drawn();
  const here = nodesOn(state, state.pageId);
  const writes = [];
  const report = [];
  for (const node of here) {
    const el = nodeEls.get(node.id);
    if (!el?.isConnected) continue;
    // (A widget over the whole window is out of its block for now: the block keeps its height.)
    if (node.id === fullPanel) continue;
    // A widget is held to the room it has: past it, its body scrolls.
    const room = roomBelow(pinnedBoxes(state), node);
    if (node.type === 'widget') { const panel = el.querySelector(':scope > .panel'); if (panel) capPanel(panel, room * high); }
    // (A picture not loaded yet has no height.)
    if ([...el.querySelectorAll('img')].some(image => !image.complete)) continue;
    // (Never less than the least it was made: node.minHeight.)
    const content = round(Math.max(LEAST_HEIGHT, node.minHeight ?? 0, contentHeight(el) / high));
    contentOf.set(node.id, content);
    const fits = content <= room + EPS && content <= 1;
    if (fits) {
      if (clipped.delete(node.id)) { el.style.removeProperty('height'); delete el.dataset.clipped; }
      if (Math.abs(content - node.height) > 0.0015 && nodeById(node.id)) writes.push([node.id, content, content > node.height]);
    } else if (!clipped.has(node.id)) {
      clipped.add(node.id);
      el.style.height = node.height * 100 + '%';
      el.dataset.clipped = 'true';
    }
    report.push({ id: node.id, height: fits ? content : node.height, content });
  }
  // How tall each pinned widget is, kept with it: blocks make way for that much of the page.
  const pinnedWrites = [];
  for (const panel of state.panels) {
    if (panel.placement.kind !== 'workspace' || panel.id === voiceId) continue;
    const el = mounted.get(panel.id)?.node;
    if (!el?.isConnected || panel.id === fullPanel) continue;
    const height = round(Math.max(LEAST_HEIGHT, Math.min(1, el.offsetHeight / high)));
    if (!pinnedPlaced(panel.placement) || !Number.isFinite(panel.placement.height) || Math.abs(height - panel.placement.height) > 0.0015) pinnedWrites.push([panel.id, height]);
  }
  if ((writes.length || pinnedWrites.length) && !busy && writable()) {
    queueOperation(doc => {
      let changed = false;
      const grown = [];
      for (const [id, height, grew] of writes) {
        const node = doc.nodes.find(item => item.id === id);
        if (node && node.height !== height) { node.height = height; changed = true; if (grew) grown.push(id); }
      }
      let pinned = false;
      for (const [id, height] of pinnedWrites) {
        const panel = doc.panels.find(item => item.id === id);
        if (!panel || panel.placement.kind !== 'workspace') continue;
        const placed = pinnedPlaced(panel.placement);
        pinned ||= !placed || !(panel.placement.height >= height);
        panel.placement = { ...panel.placement, ...(placed ? {} : pinnedPlace(panel.placement)), height };
        changed = true;
      }
      if (grown.length) makeRoomEach(doc, grown);
      if (pinned) makeRoomEverywhere(doc);
      return changed;
    }, grownRender(writes), false);
  }
  if (!queue.length && !saving && !busy && writable()) {
    const said = { revision, pageId: model.pageId, viewport: { width: Math.round(wide), height: Math.round(high) }, type: typeAt(config, { width: wide, height: high }), nodes: report };
    const text = JSON.stringify(said);
    if (text !== lastReport) { lastReport = text; call('canvas.measure', said).catch(() => {}); }
  }
  // (What is drawn may have come under the voice card, or left its home clear.)
  if (!busy) settleVoice();
  geometry();
}

// `where`: a place of the page (shares) from the page menu; options: savePanel's (record: false
// for a panel the app opens by itself, which is not a step of the user's to undo), near: a block
// of the page to stand under when there is room right there.
function addPanel(kind, config, id = key(), where = null, options = {}) {
  const existing = panelById(id);
  if (existing) {
    const page = existing.placement.kind === 'page' ? pageOf(id) : null;
    if (page && page !== model.pageId) showPage(page);
    mounted.get(id)?.node?.querySelector('button')?.focus();
    return;
  }
  const at = where && Number.isFinite(where.x) && Number.isFinite(where.y) ? where : null;
  const editedNode = !at && lastEdit ? nodeOfBlock(model, lastEdit) : null;
  const near = options.near ?? (editedNode?.page === model.pageId ? editedNode : null);
  const width = kind === 'terminal' ? 0.45 : 0.32;
  return insertNode('widget', null, { at, near, width, panel: { id, kind, config, placement: { kind: 'page' } }, record: options.record ?? true });
}

async function showRun(runId) {
  if (!runId) return;
  const result = await call('agent.status', { runId });
  const run = result?.runs?.find(run => run.runId === runId || run.id === runId) ?? result?.run ?? result;
  if (!run || !runId) return;
  const sessionId = run.terminalSessionId || run.sessionId || run.runId || runId;
  return addPanel('terminal', { sessionId, runId, title: run.label || run.prompt || 'Managed worker', interactive: false },
    'panel.run.' + runId);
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
  paintType();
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
// was showing carries a mark in the page strip until it is turned to. The page also says where:
// the first new thing has arrived, or else the first rewritten block is where work is.
async function announce({ revision: at, by, added, changed }) {
  if (!by || by.kind === 'user' || (!added && !changed)) return;
  // This window may not have that revision yet (it was saving, or reading): it catches up first.
  for (const until = Date.now() + 2500; revision < at && Date.now() < until;) {
    await syncCanvas().catch(() => {});
    if (revision < at) await new Promise(resolve => setTimeout(resolve, 120));
  }
  if (!model || model.locked) return;
  const fresh = [];
  let elsewhere = false;
  const mark = (id, node) => {
    const page = pageOf(id);
    if (node?.isConnected) fresh.push(node);
    else {
      arrivedBlocks.add(id);
      if (page && page !== model.pageId) { arrivedPages.add(page); elsewhere = true; }
    }
  };
  for (const id of added?.blocks ?? []) {
    const found = findBlock(model, id);
    if (!found.block || isBlank(found.block)) continue;   // gone again already, or only an empty line
    mark(id, blocks.get(id));
  }
  for (const id of added?.panels ?? []) {
    const panel = panelById(id);
    if (!panel) continue;
    if (panel.placement.kind !== 'page') fresh.push(mounted.get(id)?.node);
    else mark(id, nodeEls.get(id));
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
    addPanel('terminal', { sessionId: runId, runId, title: payload.label || 'Managed worker', interactive: false }, 'panel.run.' + runId, null, { record: false });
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
  const known = () => (!panelId || Boolean(panelById(panelId))) && (!blockId || Boolean(findBlock(model, blockId).block || nodeById(blockId))) &&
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
  // (payload.page: the page the reader was at then.)
  const movedOn = payload.stay === true || (typeof payload.page === 'string' && payload.page !== model.pageId) ||
    (Number.isSafeInteger(payload.revision) && Math.max(turnedAt, model.turnedAt ?? 0) > payload.revision);
  const targetPanel = panelId && panelById(panelId);
  if (panelId && !targetPanel) return;
  if (targetPanel && !definitions[targetPanel.kind]?.effects.includes(effect)) return;
  const page = targetPanel ? (targetPanel.placement.kind === 'page' ? pageOf(targetPanel.id) : null) : blockId ? pageOf(blockId) : null;
  if (page && page !== model.pageId) {
    if (movedOn) return;
    showPage(page);
  }
  const node = targetPanel ? mounted.get(targetPanel.id)?.node : blockId ? blocks.get(blockId) ?? nodeEls.get(blockId) : canvas;
  if (!node?.isConnected) return;
  if (effect === 'focus') {
    if (node.classList.contains('block')) startEditing(node, null), placeCursor(node, 0);
    else {
      const focusable = node.querySelector('button,input,[tabindex]') ?? node;
      if (!focusable.matches('button,input,[tabindex]')) focusable.tabIndex = -1;
      focusable.focus();
    }
  } else if (effect === 'select' && blockId && node.classList.contains('block')) {
    placeCursor(node, 0, node.textContent.length);
  } else if (effect === 'point') {
    // Pointed out to be talked about: it stays marked while the voice speaks of it (pointing.mjs).
    pointing.point(node);
  } else if (effect === 'show' || effect === 'highlight') {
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
    state.panels.push({ id: voiceId, kind: 'voice', config: {}, placement: { kind: 'workspace' } });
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
        const block = findBlock(model, node.dataset.blockId).block;
        if (block && !fitsWith(block.node, block.id, [{ ...block, runs }])) { noRoom(); return; }
        writeRuns(node, runs);
        changeBlock(node, runs);
        placeCursor(node, before.length + 1);
      }
    } else splitBlock(ends.start, [ends.startOffset, ends.endOffset]);
  });
  // Reading: a right click opens the page menu (New ▸ makes something new, sized at once:
  // startSizing, sizeThen). A click on a block selects it (as a block of the page:
  // node-selection.mjs), and a drag moves it (moves.mjs); a double click goes into its text, the
  // caret where it was clicked. A click on bare page lets go of the selection and ends writing, and
  // a drag there selects what it touches; neither makes anything.
  // While writing, a click in the block written in moves the caret and a drag selects text, as in
  // any editor; a click on another block ends writing and selects it.
  const onPage = event => !event.target.closest('.panel');
  let editedNode = null;
  canvas.addEventListener('pointerdown', event => {
    if (editing) editedNode = currentBlock()?.closest('.node')?.dataset.nodeId ?? null;
  }, true);
  canvas.addEventListener('click', event => {
    if (event.target.closest('.block a')) event.preventDefault();
    if (!onPage(event) || event.detail > 1 || event.shiftKey || layoutHeld(event)) return;
    const nodeEl = event.target.closest('#canvas > .node');
    // The block just begun, nothing typed in it yet: a click elsewhere drops it.
    if (pendingSpot && !pendingSpot.sizing && blockOf(event.target)?.dataset.blockId !== pendingSpot.block.id) stopEditing();
    if (!nodeEl) { if (editing) stopEditing(); nodeSelection?.clear(); return; }
    if (editing && editedNode === nodeEl.dataset.nodeId) return;
    if (editing) stopEditing();
    nodeSelection?.set([nodeEl.dataset.nodeId]);
  });
  canvas.addEventListener('dblclick', event => {
    // (The press held the pointer for a move (moves.mjs), so the event may name the whole block box:
    // the paragraph is the one under the pointer.)
    const under = document.elementFromPoint(event.clientX, event.clientY);
    const target = canvas.contains(under) ? under : event.target;
    const node = blockOf(target) ?? (target.classList?.contains('node') && target.dataset.type === 'text' ? [...target.querySelectorAll(':scope > .block')].at(-1) : null);
    if (editing || pendingSpot || !onPage(event) || !node || islandNode(node)) return;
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
      showMenu(event.clientX, event.clientY, [mounted.get(browserPanel.dataset.panelId)?.view.actions?.() ?? [], nodeById(browserPanel.dataset.panelId) ? nodeEntries(browserPanel.dataset.panelId) : []]);
      return;
    }
    if (!onPage(event) || event.target.closest('input, textarea, select')) return;
    event.preventDefault();
    // (The book's widgets, for Widget ▸, are asked for first: the menu opens with them.)
    const node = blockOf(event.target);
    Promise.all([call('widget.list', { book: true }).catch(() => []), call('template.list').catch(() => [])]).then(([list, kept]) => {
      bookWidgets = Array.isArray(list) ? list : [];
      bookTemplates = Array.isArray(kept) ? kept : [];
      openPageMenu(event, node);
    });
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
  // Delete with blocks of the page selected (not while writing): they are taken away.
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
    else if (event.key === 'Escape' && fullPanel) showFull(fullPanel, false);
    else if (event.key === 'Escape' && editing && !get('dialog').open) stopEditing();
  });
  window.addEventListener('blur', closeMenu);
  // The wheel over a part of the page that does not scroll turns the page (page-wheel.mjs). With
  // the layout key it adjusts a block instead (outlines.mjs); in a dialog or a menu it is theirs.
  const turnOfWheel = wheelTurner();
  const scrollsNow = element => {
    const bar = scrollbarOf(element);
    if (bar) return bar.scrollable;
    if (element.scrollHeight <= element.clientHeight + 1) return false;
    const overflow = getComputedStyle(element).overflowY;
    return overflow === 'auto' || overflow === 'scroll';
  };
  window.addEventListener('wheel', event => {
    if (!behaviourNow().wheelTurnsPages || event.ctrlKey || event.metaKey || event.shiftKey || layoutHeld(event) || sizeHeld(event) || !event.deltaY || !model || model.locked || get('dialog').open || !get('context').hidden) return;
    if (!canvas.contains(event.target) || wheelIsTaken(event.target, canvas, { scrolls: scrollsNow, owns: '.terminal-surface, .xterm, iframe, .browser-surface' })) return;
    const turn = turnOfWheel(wheelPixels(event), performance.now());
    if (!turn) return;
    turnSheet(turn);
  }, { passive: true });
  installSearch({ openSession: runId => openActivity({ subscribe, setModal, runId }) });
  installTables({ canvas, model: () => model, findBlock, queueOperation, readRuns, writeRuns });
  installMoves({
    canvas, model: () => model, closeMenu,
    selectedNodeIds: () => nodeSelection?.ids() ?? [],
    snapMove: (rect, moving) => snapRect(rect, moving), clearGuides, previewLayout, placeNodes,
    // A plain drag moves a block too: any block but the one being written in (there it selects
    // text), and a widget by its head (its body is its own to use).
    grabbable: (event, element) => {
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || !writable()) return false;
      if (event.target.closest('.panel')) return Boolean(event.target.closest('.panel-head')) && !event.target.closest('button, a, input, select, textarea, .panel-tools');
      if (pendingSpot?.node.id === element.dataset.nodeId) return false;
      return !(editing && currentBlock()?.closest('.node') === element);
    },
    toPage: (ids, pageId) => moveNodesToPage(ids, pageId),
    reorderPages,
    movePinned, obstacles: () => pinnedBoxes(),
  });
  nodeSelection = installNodeSelection({
    canvas, editing: () => editing, stopEditing: () => { if (editing || pendingSpot) stopEditing(); },
    exists: id => Boolean(nodeById(id)),
  });
  installEdges({
    canvas, model: () => model, selectedIds: () => nodeSelection?.ids() ?? [], edgeAt, clearGuides,
    // The page drawn with the blocks at their new widths, marked when they would not fit.
    previewWidths: next => {
      if (!next) { previewLayout(null); return true; }
      if (pinnedBox(next[0]?.id)) return previewPinned(next[0].id, { x: next[0].x, width: next[0].width });
      const { ok, heights } = widthsFit(next);
      const by = new Map(next.map(item => [item.id, item]));
      previewLayout({ key: 'width:' + next.map(item => item.id + '@' + item.x + '+' + item.width).join(';'), ids: [...by.keys()], invalid: !ok, fixed: [...by.keys()], each: true,
        nodes: list => list.map(node => (by.has(node.id) ? { ...node, x: by.get(node.id).x, width: by.get(node.id).width, height: round(heights.get(node.id) ?? node.height) } : node)) });
      return ok;
    },
    keepWidths, previewScale, keepScale, scaleBounds, pinned: pinnedBox,
  });
  installOutlines({
    canvas, panelOf: panelById,
    previewPanel: (id, node, key, value) => { const panel = panelById(id); if (panel) paintPanelSize(node, { ...panel.placement, [key]: value }); },
    // (The wheel over one of several blocks selected scales what each of them holds: scaleContents.)
    savePanel: (id, key, value) => {
      const group = key === 'scale' && nodeById(id) ? groupOf(id) : [];
      if (group.length > 1) { scaleContents(group, value / scaleOfPanel(id)); return; }
      changePanel(id, item => ({ ...item, placement: { ...item.placement, [key]: value } }), { show: false });
    },
    blockValue: (id, key) => findBlock(model, id).block?.[key],
    previewBlock: (id, node, key, value) => {
      if (key !== 'scale') return;
      node.style.setProperty('--block-scale', String(value));
      const block = findBlock(model, id).block;
      const group = block ? groupOf(block.node) : [];
      if (group.length > 1) previewContents(group, value / (block.scale ?? 1), null);
    },
    saveBlock: (id, key, value) => {
      if (key !== 'scale') return;
      const block = findBlock(model, id).block;
      const group = block ? groupOf(block.node) : [];
      if (group.length > 1) scaleContents(group, value / (block.scale ?? 1)); else setBlockScale(id, value);
    },
    // The layout key and Shift with the wheel over a block of the page turns it, and what is
    // selected with it, a step a notch.
    turn: {
      step: TURN_STEP,
      of: id => { const node = nodeById(id); return node ? turnOf('block', node) : null; },
      preview: (id, turn) => { for (const each of groupOf(id)) { const node = nodeEls.get(each); if (node) { node.style.transform = turnCss(turn); node.dataset.turned = 'true'; } } },
      save: (id, degrees) => setTurn(groupOf(id), { to: degrees }),
    },
    // A picture is as wide as its block: the wheel makes the block wider or narrower.
    widen: {
      of: id => nodeById(id)?.width,
      preview: (id, width) => {
        const node = nodeEls.get(id);
        if (node) node.style.width = width * 100 + '%';
        if (groupOf(id).length > 1 && nodeById(id)) previewContents(groupOf(id), width / nodeById(id).width, id);
      },
      save: (id, width) => {
        const node = nodeById(id);
        if (!node) return;
        if (groupOf(id).length > 1) { scaleContents(groupOf(id), width / node.width); return; }
        const wide = Math.min(width, 0.5 - node.x);
        if (Math.abs(wide - node.width) < 0.0001) { render(); return; }
        keepWidths([{ id, x: node.x, width: round(wide) }]);
      },
    },
  });
  // A window of another size draws the page at another size, and its type with it (paintType):
  // the page keeps its shape, so what a block holds is as tall a share of it as before.
  new ResizeObserver(() => { if (!model) return; paintType(); reflowSoon(); scheduleMeasure(); geometry(); }).observe(canvas);
  document.fonts?.ready?.then(() => scheduleMeasure());
  document.addEventListener('scroll', geometry, true);
  model = settled(await call('canvas.read'));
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
