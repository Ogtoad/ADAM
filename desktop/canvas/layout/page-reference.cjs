// The page the user refers to, as it was when they asked: a request's document is kept with it,
// even if the user later turns the page or the book changes.
const N = require('../blocks/nodes.mjs');
const { tablePlain } = require('../blocks/tables.cjs');

function blockContent(block) {
  if (block.kind === 'image') return { blockId: block.id, kind: block.kind, alt: block.alt ?? '', ...(block.drawn ? { drawn: { by: block.drawn.by, source: block.drawn.source } } : {}) };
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
  const chapter = doc.chapters.find(ch => ch.id === doc.chapterId);
  const identity = { bookId: doc.bookId, chapterId: doc.chapterId, chapter: chapter.number,
    chapterTitle: chapter.title, revision: doc.revision };
  const states = new Map(widgets.map(widget => [widget.id, widget]));
  const describePanel = panel => panelContent(panel, states.get(panel.id));
  const pinned = doc.panels.filter(panel => panel.placement.kind === 'workspace').map(describePanel);
  function readBlock(id) {
    const block = doc.blocks.find(item => item.id === id);
    if (!block) throw Error('Unknown block in the captured chapter: ' + id);
    return { ...identity, ...blockContent(block) };
  }
  // The pages are the chapter's own, in order; a page is read in reading order (top to bottom,
  // then left to right: nodes.mjs readingOrder), each block of a text block in its order.
  const showing = Math.max(1, N.pageNumber(doc, doc.pageId));
  function readPage(number = showing) {
    const page = doc.pages[number - 1];
    if (!page) {
      if (number === showing && !doc.pages.length) return { ...identity, number, items: [], pinned };
      throw Error('Unknown page ' + number + ' in captured chapter ' + chapter.title + ' (' + doc.pages.length + ' pages).');
    }
    const items = [];
    for (const node of N.readingOrder(N.nodesOn(doc, page.id))) {
      if (node.type === 'widget') {
        const panel = doc.panels.find(item => item.id === node.id);
        if (panel) items.push({ ...describePanel(panel), nodeId: node.id });
        continue;
      }
      for (const block of N.blocksOf(doc, node.id)) items.push({ ...blockContent(block), nodeId: node.id });
    }
    return { ...identity, number, pageId: page.id, items, pinned };
  }
  return { readPage, readBlock };
}

function registerPageReads({ add, reader }) {
  const int = { type: 'integer' }, str = { type: 'string' };
  add('read.page', { number: int }, [], ({ number }, caller) => reader(caller).readPage(number),
    'Read the page the user refers to in the captured chapter, in the context of this request. Give its 1-based number or omit for the displayed page. Returns its blocks in reading order (top to bottom, then left to right) with ids and text, its panels, and the panels pinned over every page separately. Does not turn the page.');
  add('read.block', { blockId: str }, ['blockId'], ({ blockId }, caller) => reader(caller).readBlock(blockId),
    'Read the complete block behind a read.page item, by blockId, in the same captured chapter and revision.');
}

module.exports = { pageReference, registerPageReads };
