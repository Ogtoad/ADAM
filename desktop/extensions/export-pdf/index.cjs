const { port } = require('../document-renderer.cjs');

const extension = {
  id: 'export-pdf',
  activate(ctx, { htmlRef, printToPDF }) {
    const html = ctx.bind(htmlRef, port);
    if (html.mediaType !== 'text/html') throw Error('PDF export needs an HTML renderer');
    ctx.provide('pdf', { ...port, value: Object.freeze({
      mediaType: 'application/pdf', extension: 'pdf', label: 'PDF document', menuLabel: 'PDF (.pdf)',
      // (Each page of the book is a section of the HTML, with a page break after it in print.)
      async render(doc) {
        if (!printToPDF) throw Error('PDF export needs the desktop app');
        return Buffer.from(await printToPDF((await html.render(doc)).toString('utf8')));
      },
    }) });
  },
};

module.exports = { extension };
