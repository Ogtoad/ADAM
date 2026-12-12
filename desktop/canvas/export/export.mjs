import { call, form, notice } from '../../ui/ui.mjs';

const WHAT = [{ id: 'page', label: 'This page' }, { id: 'chapter', label: 'This chapter' }, { id: 'book', label: 'The whole book' }];

// page: the number of the page showing (as the footer numbers it).
export async function exportDocument({ what = 'chapter', page, chapterId, resolveSelection, setModal }) {
  const returnFocus = document.activeElement;
  let formats;
  try {
    formats = await call('document.export.formats');
    if (!formats.length) throw Error('No document export formats are available.');
  } catch (error) {
    notice(error);
    return;
  }
  const formatField = { key: 'format', label: 'Format', options: formats,
    value: formats.find(({ id }) => id === 'markdown')?.id ?? formats[0].id };
  const report = result => notice(result.cancelled ? 'Export cancelled; nothing was written.' : 'Exported to ' + result.saved, 9000);
  if (what === 'selection') {
    form('Export selection', [formatField], async ({ format }) => {
      const selection = await resolveSelection();
      report(await call('document.export', { what, format, ...selection }));
    }, setModal, 'Export…', returnFocus);
    return;
  }
  form('Export', [{ key: 'what', label: 'What', options: WHAT, value: what }, formatField], async ({ what: chosen, format }) => {
    report(await call('document.export', { what: chosen, format,
      ...(chosen === 'page' && page ? { page } : {}), ...(chosen === 'chapter' && chapterId ? { chapterId } : {}) }));
  }, setModal, 'Export…', returnFocus);
}
