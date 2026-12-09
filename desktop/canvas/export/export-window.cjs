// The app's side of exporting: the save dialog, and PDF printing in a hidden window.
const fs = require('node:fs');
const path = require('node:path');

// A name valid on Windows, Linux and macOS alike (platform.cjs).
const fileName = (title) => require('../../runtime/platform.cjs').portableFileName(title, { fallback: 'Export', max: 100, replace: ' ' });

function createExporter({ window, app, dialog, BrowserWindow, session, verifyDir = null }) {
  let printing = null;
  // A partition of its own that loads nothing from anywhere: an export's HTML is self-contained.
  const printSession = () => {
    if (printing) return printing;
    printing = session.fromPartition('adam-export');
    printing.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !/^(about|data):/i.test(details.url) }));
    printing.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    return printing;
  };
  return {
    async choose({ title, extension, label }) {
      if (verifyDir) {
        fs.mkdirSync(verifyDir, { recursive: true });
        return path.join(verifyDir, fileName(title) + '.' + extension);
      }
      const result = await dialog.showSaveDialog(window(), {
        title: 'Export',
        defaultPath: path.join(app.getPath('documents'), fileName(title) + '.' + extension),
        filters: [{ name: label, extensions: [extension] }],
        properties: ['createDirectory', 'showOverwriteConfirmation'],
      });
      return result.canceled || !result.filePath ? null : result.filePath;
    },
    // The HTML is written into a blank page of a hidden, sandboxed window and printed to A4.
    async printToPDF(html) {
      const win = new BrowserWindow({ show: false, width: 900, height: 1200,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, session: printSession() } });
      try {
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        win.webContents.on('will-navigate', (event) => event.preventDefault());
        await win.loadURL('about:blank');
        await win.webContents.executeJavaScript('document.open();document.write(' + JSON.stringify(html) + ');document.close();' +
          'Promise.all([...document.images].map((image) => image.decode().catch(() => {}))).then(() => document.fonts.ready).then(() => true)', true);
        return await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: false });
      } finally {
        win.destroy();
      }
    },
  };
}

module.exports = { createExporter };
