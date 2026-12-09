// A page number is meaningful inside one view of one chapter. Keep a request's
// document and measured geometry together, even if the user later turns the page.
const { windowPages } = require('./window-pages.cjs');
const { tablePlain } = require('../blocks/tables.cjs');

function blockContent(block) {
  if (block.kind === 'image') return { blockId: block.id, kind: block.kind, alt: block.alt ?? '' };
  if (block.kind === 'table') return { blockId: block.id, kind: block.kind, text: tablePlain(block),
    rows: block.rows.map(row => row.map(cell => cell.map(run => run.text).join(''))) };
  const text = block.runs.map(run => run.text).join('');
  return { blockId: block.id, kind: block.kind, start: 0, end: text.length, text };
}

function panelContent(panel, live) {
  const title = live?.title ?? panel.config?.title ?? panel.config?.url ?? panel.config?.sourceId ?? panel.kind;
  if (panel.kind !== 'widget') return { panelId: panel.id, kind: panel.kind, title };
  // Return the readable elements. Script code, bound actions and browser or
  // terminal session internals have their own inspection tools.
  const elements = (panel.config?.spec?.elements ?? []).map(element => {
    const { kind, key, label } = element;
    const item = { kind, ...(key && { key }), ...(label && { label }) };
    if (kind === 'text') item.text = live?.text?.[key] ?? element.text;
    if (kind === 'table') Object.assign(item, { columns: element.columns, rows: live?.rows?.[key] ?? element.rows });
    if (kind === 'progress') item.value = live?.progress?.[key] ?? element.value;
    if (kind === 'actions') item.buttons = element.buttons.map(button => button.label);
    if (kind === 'list' || kind === 'checklist') item.labels = element.items?.map(entry => entry.label);
    if (key && live?.values && Object.hasOwn(live.values, key)) item.value = live.values[key];
    return item;
  });
  return { panelId: panel.id, widgetId: panel.id, kind: panel.kind, title, elements, status: live?.status ?? '' };
}

function pageReference(doc, geometry, widgets = []) {
  if (doc.locked) throw Error('Unlock the book before reading a page.');
  const measured = geometry?.revision === doc.revision && Array.isArray(geometry.columns) ? geometry : null;
  const showing = measured?.pageId ?? doc.pageId;
  const chapter = doc.chapters.find(ch => ch.id === doc.chapterId);
  const identity = { bookId: doc.bookId, chapterId: doc.chapterId, chapter: chapter.number,
    chapterTitle: chapter.title, revision: doc.revision };
  const panels = new Map(doc.panels.map(panel => [panel.id, panel]));
  const states = new Map(widgets.map(widget => [widget.id, widget]));
  const describePanel = panel => panelContent(panel, states.get(panel.id));
  const pinned = doc.panels.filter(panel => panel.placement.kind === 'workspace').map(describePanel);
  // Automatic overflow already gives every continuation its own fragment id
  // and keeps the original logicalId. Offsets count UTF-16 units, as in the editor.
  const fragments = new Map();
  const whole = new Map();
  for (const page of doc.pages) for (const block of page.blocks) {
    const content = blockContent(block);
    const id = typeof block.logicalId === 'string' && 'text' in content && 'start' in content
      ? block.logicalId : block.id;
    const previous = whole.get(id);
    const base = previous?.end ?? 0;
    fragments.set(block.id, { id, base });
    if (previous) {
      previous.text += content.text;
      previous.end += content.text.length;
    } else {
      whole.set(id, { ...content, blockId: id });
    }
  }
  function excerpt(block, item = {}) {
    const content = blockContent(block);
    const { id, base } = fragments.get(block.id);
    if (content.start === undefined) return content;
    const start = Math.max(0, Math.min(item.start ?? 0, content.text.length));
    const end = Math.max(start, Math.min(item.end ?? content.text.length, content.text.length));
    return { blockId: id, fragmentId: block.id, kind: block.kind,
      start: base + start, end: base + end, text: content.text.slice(start, end) };
  }
  function readBlock(id) {
    const block = whole.get(id) ?? whole.get(fragments.get(id)?.id);
    if (!block) throw Error('Unknown block in the captured chapter: ' + id);
    return { ...identity, ...block };
  }
  const sheets = windowPages(doc, measured?.sheets);
  const showingSheet = sheets.find(sheet => sheet.current && sheet.pageId === showing) ?? sheets.find(sheet => sheet.pageId === showing);
  function readPage(number = showingSheet?.number) {
    const sheet = sheets[number - 1];
    if (!sheet) throw Error('Unknown page ' + number + ' in captured chapter ' + chapter.title + ' (' + sheets.length + ' pages).');
    const page = sheet.page;
    const onScreen = Boolean(measured && sheet === showingSheet);
    const blocks = new Map(sheet.blocks.map(block => [block.id, block]));
    const ownsPanel = panel => panel?.placement.pageId === page.id &&
      (panel.placement.blockId ? blocks.has(panel.placement.blockId) : sheet.start === 0);
    const items = [];
    if (onScreen) {
      const seen = new Set();
      for (const column of measured.columns) {
        for (const item of column.items ?? []) {
          if (item.visible === false) continue;
          const block = blocks.get(item.id);
          if (block) {
            const content = excerpt(block, item);
            const key = JSON.stringify([item.id, content.start, content.end]);
            if (seen.has(key)) continue;
            seen.add(key);
            items.push({ ...content, column: column.column });
          } else {
            const panel = panels.get(item.id);
            if (!ownsPanel(panel) || seen.has(item.id)) continue;
            seen.add(item.id);
            items.push({ ...describePanel(panel), column: column.column });
          }
        }
      }
    } else {
      for (const block of sheet.blocks) items.push({ ...excerpt(block), ...(block.flowColumn && { column: block.flowColumn }) });
      for (const panel of doc.panels) if (ownsPanel(panel)) items.push(describePanel(panel));
    }
    return { ...identity, number, pageId: page.id, layout: onScreen ? 'measured' : 'chapter-page', items, pinned };
  }
  return { readPage, readBlock };
}

function registerPageReads({ add, reader }) {
  const int = { type: 'integer' }, str = { type: 'string' };
  add('read.page', { number: int }, [], ({ number }, caller) => reader(caller).readPage(number),
    'Read the page the user refers to in the captured chapter, in the context of this request. Give its 1-based number or omit for the displayed page. Returns content, ids, text offsets, and pinned objects separately. Does not turn the page.');
  add('read.block', { blockId: str }, ['blockId'], ({ blockId }, caller) => reader(caller).readBlock(blockId),
    'Read the complete block behind a read.page item, by blockId, in the same captured chapter and revision.');
}

module.exports = { pageReference, registerPageReads };
