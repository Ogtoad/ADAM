const { port } = require('../document-renderer.cjs');

const extension = {
  id: 'export-pdf',
  activate(ctx, { htmlRef, printToPDF }) {
    const html = ctx.bind(htmlRef, port);
    if (html.mediaType !== 'text/html') throw Error('PDF export needs an HTML renderer');
    ctx.provide('pdf', { ...port, value: Object.freeze({
      mediaType: 'application/pdf', extension: 'pdf', label: 'PDF document', menuLabel: 'PDF (.pdf)',
      prepare(doc) {
        // PDF prints each chapter as a continuous flow and paginates it for the paper size.
        return { ...doc, chapters: doc.chapters.map(chapter => ({
          ...chapter, pages: [{ id: chapter.id, blocks: chapter.pages.flatMap(page => page.blocks) }],
        })) };
      },
      async render(doc) {
        if (!printToPDF) throw Error('PDF export needs the desktop app');
        return Buffer.from(await printToPDF((await html.render(doc)).toString('utf8')));
      },
    }) });
  },
};

module.exports = { extension };
