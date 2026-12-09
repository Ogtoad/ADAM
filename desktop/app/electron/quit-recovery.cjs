async function saveBeforeQuit(books, dialog) {
  let recoveryFile;
  for (;;) {
    try { await books.close(recoveryFile); break; }
    catch (error) {
      recoveryFile = undefined;
      const buttons = books.unsealed ? ['Retry save', 'Save encrypted copy…'] : ['Retry save'];
      const answer = await dialog.showMessageBox({ type: 'error', message: 'Adam could not finish saving the book.',
        detail: error.message, buttons, defaultId: 0, cancelId: 0 });
      if (answer.response === 1) {
        const choice = await dialog.showSaveDialog({ title: 'Save the recovered encrypted book', filters: [{ name: 'Adam book', extensions: ['librorum'] }] });
        if (!choice.canceled) recoveryFile = choice.filePath;
      }
    }
  }
}

module.exports = { saveBeforeQuit };
