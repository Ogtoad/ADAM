// What the window does when the host refuses a save for a reason other than a newer revision
// (a document the host will not take as it is). Left waiting, the refused change would be sent
// again with every later one and refused each time, and the window would show a document that
// the host, and so every agent, does not have. Instead: start from the host's document and try
// each waiting change on its own. What the host takes is kept; what it refuses is given up.
//
// settle({ read, save, pending }) -> { document, refused, reason }
//   read()                    the host's document now
//   save(document)            saves it (at document.revision) and answers its new revision
//   pending                   the waiting changes, each a function that edits a document in place
//                             and answers whether it applied
// A read that fails is thrown: then nothing is known to be saved, and the caller keeps waiting.
const isConflict = error => /conflict|revision/i.test(String(error?.message ?? error));

export async function settle({ read, save, pending }) {
  let document = await read();
  let refused = 0;
  let reason = null;
  for (const change of pending) {
    // Twice at most: once more when somebody else saved in between.
    for (let attempt = 0; ; attempt++) {
      const next = structuredClone(document);
      let applied = false;
      try { applied = Boolean(change(next)); } catch (error) { reason = error; }
      if (!applied) { refused++; break; }
      try {
        const revision = await save(next);
        document = { ...next, revision };
        break;
      } catch (error) {
        if (isConflict(error) && attempt === 0) { document = await read(); continue; }
        refused++;
        reason = error;
        if (isConflict(error)) document = await read();
        break;
      }
    }
  }
  return { document, refused, reason };
}
