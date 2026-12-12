// What the page's blocks do beyond running text: list items that nest (Tab, Shift+Tab) and
// tables. main.mjs renders the page and owns the document; these take what they need from it.
import { actionOf } from '../../ui/keys.mjs';
import { levelOf, nextLevel } from './lists.mjs';

// Nest the list items (nodes) one level deeper (step 1) or shallower (-1). An item never goes
// more than one level below the item before it in its block of text (the node it is in).
export function indentItems(nodes, step, { model, findBlock, changeBlock, readRuns, render }) {
  let changed = false;
  for (const node of nodes) {
    const found = findBlock(model, node.dataset.blockId);
    if (!found.block || found.block.kind !== 'listItem') continue;
    const prior = found.list.slice(0, found.index).findLast(block => block.node === found.block.node);
    const before = prior ? levelOf(prior) : -1;
    const level = nextLevel(levelOf(found.block), step, before);
    if (level === levelOf(found.block)) continue;
    changeBlock(node, readRuns(node), { level });
    changed = true;
  }
  if (changed) render();
  return changed;
}

// ---------- tables ----------
// A table block: { kind: 'table', rows: [[runs per cell]] (the first row its header), aligns }.
// It is a block of its own on the page: its cells are edited one at a time (double-click a cell;
// Enter or leaving keeps, Escape puts it back, Tab and Shift+Tab go on to the next cell), its rows
// and columns from the page menu. Each cell may take up to a comfortable measure (canvas.css); a
// table wider than its block scrolls sideways in it.
const keyOf = block => JSON.stringify([block.rows, block.aligns ?? null]);
const widthOf = rows => Math.max(1, ...rows.map(row => row.length));

export function renderTable(node, block, { element, writeRuns }) {
  node.contentEditable = 'false';
  const key = keyOf(block);
  // A cell being written in keeps its place until it is left.
  if (node.tableKey === key || node.querySelector('.cell[contenteditable="true"]')) return node;
  node.tableKey = key;
  const table = element('table', 'h-table');
  const rows = block.rows ?? [];
  const columns = widthOf(rows);
  rows.forEach((row, r) => {
    const tr = element('tr');
    for (let c = 0; c < columns; c++) {
      const cell = element(r === 0 ? 'th' : 'td');
      const align = block.aligns?.[c];
      if (align === 'right') cell.classList.add('h-right');
      if (align === 'center') cell.classList.add('h-center');
      if (r === 0) cell.scope = 'col';
      const content = element('div', 'cell');
      content.dataset.row = String(r);
      content.dataset.column = String(c);
      writeRuns(content, row[c] ?? []);
      // A number reads as one: equal-width digits, right-aligned unless the column says otherwise.
      const text = content.textContent.trim();
      if (r > 0 && text && /^[-+−]?[\d.,\s%]+$/.test(text)) cell.classList.add('h-cell-number');
      cell.append(content);
      tr.append(cell);
    }
    (r === 0 ? (table.tHead ?? table.createTHead()) : (table.tBodies[0] ?? table.createTBody())).append(tr);
  });
  node.replaceChildren(table);
  return node;
}

// Edits of a table: one cell's runs, or a row or column added or taken away.
function editTable(ctx, id, change) {
  const found = ctx.findBlock(ctx.model(), id);
  if (!found.block || found.block.kind !== 'table') return false;
  const before = structuredClone(found.block);
  const after = structuredClone(before);
  if (change(after) === false) return false;
  return ctx.queueOperation(state => {
    const target = ctx.findBlock(state, id);
    if (!target.block || JSON.stringify(target.block) !== JSON.stringify(before)) return false;
    target.list[target.index] = structuredClone(after);
    return true;
  }, true);
}

const cellOf = target => (target?.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement)?.closest?.('.block[data-kind="table"] .cell') ?? null;

// ctx: { canvas, model(), findBlock, queueOperation, readRuns, writeRuns }
export function installTables(ctx) {
  const { canvas } = ctx;
  let editing = null;   // { cell, id, row, column, before }
  const finish = keep => {
    if (!editing) return;
    const { cell, id, row, column, before } = editing;
    editing = null;
    cell.removeAttribute('contenteditable');
    const runs = ctx.readRuns(cell);
    if (!keep) { ctx.writeRuns(cell, before); return; }
    if (JSON.stringify(runs) === JSON.stringify(before)) return;
    editTable(ctx, id, block => {
      if (!block.rows[row]) return false;
      block.rows[row][column] = runs;
    });
  };
  const start = cell => {
    const node = cell.closest('.block');
    const row = Number(cell.dataset.row);
    const column = Number(cell.dataset.column);
    const found = ctx.findBlock(ctx.model(), node.dataset.blockId);
    if (!found.block) return;
    editing = { cell, id: node.dataset.blockId, row, column, before: structuredClone(found.block.rows[row]?.[column] ?? []) };
    cell.contentEditable = 'true';
    // Chromium needs a line box to accept typing in an empty nested editing host.
    if (!cell.hasChildNodes()) cell.append(document.createElement('br'));
    cell.focus();
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(!cell.textContent);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  };
  const neighbour = (cell, step) => {
    const cells = [...cell.closest('table').querySelectorAll('.cell')];
    return cells[cells.indexOf(cell) + step] ?? null;
  };
  canvas.addEventListener('dblclick', event => {
    const cell = cellOf(event.target);
    if (!cell || cell.isContentEditable) return;
    event.preventDefault();
    event.stopPropagation();
    finish(true);
    start(cell);
  }, true);
  canvas.addEventListener('keydown', event => {
    const cell = cellOf(event.target);
    if (event.isComposing || event.defaultPrevented) return;
    const action = actionOf(event);
    if (action?.startsWith('table.')) {
      const selection = getSelection();
      const target = cell ?? (event.target === canvas && selection?.isCollapsed ? cellOf(selection.focusNode) : null);
      const entry = target && tableEntries(target.closest('.block'), target, ctx).find(item => item.id === action);
      if (entry) {
        event.preventDefault();
        event.stopPropagation();
        finish(true);
        entry.run();
        return;
      }
    }
    if (!cell || !editing || editing.cell !== cell) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); finish(false); cell.blur(); }
    else if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); finish(true); cell.blur(); }
    else if (event.key === 'Tab') {
      event.preventDefault();
      const next = neighbour(cell, event.shiftKey ? -1 : 1);
      finish(true);
      if (next?.isConnected) start(next);
      else cell.blur();
    }
  }, true);
  // Only text goes into a cell: a paste is its plain text, a new paragraph is not taken.
  canvas.addEventListener('beforeinput', event => {
    const cell = cellOf(event.target);
    if (!cell) return;
    if (event.inputType === 'insertFromPaste' || event.inputType === 'insertFromDrop') {
      event.preventDefault();
      const text = (event.dataTransfer?.getData('text/plain') ?? '').replace(/\s*\n\s*/g, ' ');
      if (text) document.execCommand('insertText', false, text);
    } else if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') event.preventDefault();
  }, true);
  canvas.addEventListener('focusout', event => { if (editing && event.target === editing.cell) finish(true); });
}

// The page menu's entries for a table, at the cell that was right-clicked.
export function tableEntries(node, target, ctx) {
  const id = node.dataset.blockId;
  const found = ctx.findBlock(ctx.model(), id);
  if (!found.block || found.block.kind !== 'table') return [];
  const cell = cellOf(target);
  const row = cell ? Number(cell.dataset.row) : -1;
  const column = cell ? Number(cell.dataset.column) : -1;
  const rows = found.block.rows.length;
  const columns = widthOf(found.block.rows);
  const at = (value, fallback) => (value >= 0 ? value : fallback);
  return [
    { id: 'table.add-row', label: 'Add row below', run: () => editTable(ctx, id, block => { block.rows.splice(at(row, rows - 1) + 1, 0, Array.from({ length: columns }, () => [])); }) },
    { id: 'table.add-column', label: 'Add column after', run: () => editTable(ctx, id, block => {
      const index = at(column, columns - 1) + 1;
      block.rows.forEach((cells, r) => cells.splice(index, 0, r === 0 ? [{ text: 'Column ' + (columns + 1), marks: [] }] : []));
      if (block.aligns) block.aligns.splice(index, 0, 'left');
    }) },
    ...(row > 0 && rows > 2 ? [{ id: 'table.delete-row', label: 'Delete row', run: () => editTable(ctx, id, block => { block.rows.splice(row, 1); }) }] : []),
    ...(column >= 0 && columns > 1 ? [{ id: 'table.delete-column', label: 'Delete column', run: () => editTable(ctx, id, block => {
      block.rows.forEach(cells => cells.splice(column, 1));
      if (block.aligns) block.aligns.splice(column, 1);
    }) }] : []),
  ];
}

