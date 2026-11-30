// Tables in the document: a block { kind: 'table', align, runs: [], rows, aligns }. rows is the
// table's rows, the first being its header; each row is its cells and each cell is runs, as a
// paragraph's text is (marks, links, colour, inline maths). aligns is each column's alignment.
// Markdown is how they come in and go out (GitHub's pipe tables):
//
//   | Name | Count |
//   | ---- | ----: |
//   | beta |    22 |
//
// This file reads and writes that text; the cells' inline Markdown is read by canvas-write.cjs
// (inlineRuns) and written by whoever exports them (a function given to tableMarkdown).
const LIMITS = { rows: 200, columns: 20 };
const ALIGNS = ['left', 'center', 'right'];

// A row's cells: split at the pipes that are not escaped and not inside `code`; the outer pipes
// are optional.
function splitRow(line) {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells = [];
  let cell = '';
  let code = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '\\' && text[i + 1] === '|') { cell += '|'; i++; continue; }
    if (char === '`') code = !code;
    if (char === '|' && !code) { cells.push(cell.trim()); cell = ''; continue; }
    cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

const SEPARATOR = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const isSeparator = (line) => SEPARATOR.test(line.trim()) && line.includes('-');
const looksLikeRow = (line) => line.includes('|');

// Does a table start at lines[index]? A row, then the separator line with as many columns.
function tableAt(lines, index) {
  const head = lines[index];
  const separator = lines[index + 1];
  if (head === undefined || separator === undefined || !looksLikeRow(head) || !isSeparator(separator)) return false;
  return splitRow(head).length === splitRow(separator).length;
}

// Read the table starting at lines[index]: { rows (cells as text), aligns, next (the line after it) }.
function readTable(lines, index) {
  const header = splitRow(lines[index]);
  const width = Math.min(LIMITS.columns, header.length);
  const aligns = splitRow(lines[index + 1]).slice(0, width).map((spec) => {
    const left = spec.startsWith(':');
    const right = spec.endsWith(':');
    return left && right ? 'center' : right ? 'right' : 'left';
  });
  const fit = (cells) => Array.from({ length: width }, (_, column) => cells[column] ?? '');
  const rows = [fit(header)];
  let next = index + 2;
  while (next < lines.length && lines[next].trim() && looksLikeRow(lines[next]) && rows.length < LIMITS.rows) {
    rows.push(fit(splitRow(lines[next])));
    next++;
  }
  return { rows, aligns, next };
}

const cellText = (runs = []) => runs.map((run) => run.text).join('');
// The table as plain text: cells apart by " | ", one row per line (search, previews).
const tablePlain = (block) => (block.rows ?? []).map((row) => row.map(cellText).join(' | ')).join('\n');

// The table as Markdown; cell(runs) writes one cell's inline Markdown.
function tableMarkdown(block, cell = cellText) {
  const rows = block.rows ?? [];
  if (!rows.length) return '';
  const width = rows[0].length;
  const escape = (text) => text.replace(/\n/g, ' ').replace(/\|/g, '\\|');
  const line = (row) => '| ' + Array.from({ length: width }, (_, column) => escape(cell(row[column] ?? [])) || ' ').join(' | ') + ' |';
  const rule = '| ' + Array.from({ length: width }, (_, column) => ({ center: ':---:', right: '---:' }[block.aligns?.[column]] ?? '---')).join(' | ') + ' |';
  return [line(rows[0]), rule, ...rows.slice(1).map(line)].join('\n');
}

// Is a block's table well formed? (canvas.cjs checks every save with it.) runsValid checks a cell.
function validTable(block, runsValid) {
  const { rows, aligns } = block;
  if (!Array.isArray(rows) || !rows.length || rows.length > LIMITS.rows) return false;
  const width = rows[0]?.length;
  if (!Number.isInteger(width) || width < 1 || width > LIMITS.columns) return false;
  if (!rows.every((row) => Array.isArray(row) && row.length === width && row.every(runsValid))) return false;
  if (aligns !== undefined && (!Array.isArray(aligns) || aligns.length !== width || !aligns.every((align) => ALIGNS.includes(align)))) return false;
  return Array.isArray(block.runs) && block.runs.length === 0;
}

module.exports = { LIMITS, splitRow, isSeparator, tableAt, readTable, tablePlain, tableMarkdown, validTable };
