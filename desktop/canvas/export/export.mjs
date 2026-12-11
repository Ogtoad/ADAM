import { call, form, notice } from '../../ui/ui.mjs';

const FORMATS = [{ id: 'markdown', label: 'Markdown (.md)' }, { id: 'html', label: 'HTML (.html)' }, { id: 'pdf', label: 'PDF (.pdf)' }];
const WHAT = [{ id: 'page', label: 'This page' }, { id: 'chapter', label: 'This chapter' }, { id: 'book', label: 'The whole book' }];

// page: the number of the page showing (as the footer numbers it).
export function exportDocument({ what = 'chapter', page, chapterId, resolveSelection, setModal }) {
  const formatField = { key: 'format', label: 'Format', options: FORMATS, value: 'markdown' };
  const report = result => notice(result.cancelled ? 'Export cancelled; nothing was written.' : 'Exported to ' + result.saved, 9000);
  if (what === 'selection') {
    form('Export selection', [formatField], async ({ format }) => {
      const selection = await resolveSelection();
      report(await call('document.export', { what, format, ...selection }));
    }, setModal, 'Export…');
    return;
  }
  form('Export', [{ key: 'what', label: 'What', options: WHAT, value: what }, formatField], async ({ what: chosen, format }) => {
    report(await call('document.export', { what: chosen, format,
      ...(chosen === 'page' && page ? { page } : {}), ...(chosen === 'chapter' && chapterId ? { chapterId } : {}) }));
  }, setModal, 'Export…');
}
