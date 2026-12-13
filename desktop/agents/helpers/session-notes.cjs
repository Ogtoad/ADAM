// What the journal says reaches the voice call without the assistant's asking, as developer notes,
// for two things it could not otherwise know while it talks:
//
//   ADAM_PAGE {"by":"worker","added":{"blocks":[{"id":"…","kind":"paragraph","text":"…"}],"panels":[{"id":"…","kind":"widget"}]},"note":"…"}
//     Someone other than the assistant and the user (a helper, an outside client, a widget) put
//     something new on the page (canvas.updated with `added`). The assistant learns the ids, so it
//     can point at what arrived when it speaks of it. Saves that come close together are one note.
//     A block of the page that is new as a node only (`added.nodes`: a widget that was open
//     already and now stands on the page, a picture or text put in a block of its own) is told
//     as what it holds: the widget's panel, the blocks in it.
//
//   ADAM_PAGE {"by":"user","moved":[{"node":"…","page":1,"x":-0.4,"y":0.1,"width":0.3,"height":0.2,"text":"…"}],"note":"…"}
//     The user moved or sized blocks of the page by hand (a save by the window that changed places
//     and nothing else: `moved` alone). Whoever acts for the call learns where they stand now, so
//     what it read of the page before is not taken for how it is. Typing is not told (its saves
//     change blocks; the page's history has them), nor what an assistant or helper moved itself.
//
//   ADAM_SESSION {"runId":"…","host":"lab","title":"…","state":"waiting"|"approved"|"declined"|"completed"|"failed"|"cancelled",…,"note":"…"}
//     A session is waiting for the user's approval of a tool call, was answered, or (on another
//     host the book follows) ended. Adam's own helper runs end with an ADAM_RESULT already, and
//     their shell commands are ADAM_COMMAND notes (command-notes.cjs): neither is repeated here.
//     Only sessions that concern the call: one the voice dispatched (it has a dispatch), or one on
//     a followed host.
//
// Who of the call is given a note is the call's own matter (codex-backend.cjs helperNote: the
// sessions that act for it, or the voice model where that has the tools).
// A note is news only while the call is there: nothing is kept for a later call. The same state
// of the same session is told once.
const LIMITS = { blocks: 6, panels: 4, moved: 12, text: 100, title: 120, settleMs: 1500, sessionSettleMs: 300 };
const clip = (text, max) => { const value = String(text ?? '').replace(/\s+/g, ' ').trim(); return value.length > max ? value.slice(0, max) + '…' : value; };

// voice: { active(), note(text) }. readCanvas(): the document now. dispatchOf(runId): the voice
// dispatch a run belongs to ({ dispatchId, assignment }), or null. toolName(operation): the
// assistant's own name for a host operation.
function createSessionNotes({ voice, readCanvas = () => null, dispatchOf = () => null, toolName = (operation) => operation, limits = LIMITS }) {
  const L = { ...LIMITS, ...limits };
  let page = null;               // { by, blocks: Set, panels: Set, nodes: Set, timer }
  let moves = null;              // { nodes: Set, timer }: what the user moved by hand
  const told = new Map();        // runId -> the state last told
  const timers = new Map();      // runId -> { timer, note }
  const send = (text) => { if (voice.active()) Promise.resolve(voice.note(text)).catch(() => {}); };

  function pageNote() {
    const held = page; page = null;
    if (!held || !voice.active()) return;
    let doc = null;
    try { doc = readCanvas(); } catch {}
    const blocks = new Map((doc?.blocks ?? []).map((block) => [block.id, { block }]));
    const panels = new Map((doc?.panels ?? []).map((panel) => [panel.id, panel]));
    // A new node none of whose content was named: a widget's node has its panel's id, any other
    // holds the blocks that say they are in it.
    for (const node of doc?.nodes ?? []) {
      if (!held.nodes.has(node.id)) continue;
      const inside = (doc.blocks ?? []).filter((block) => block.node === node.id).map((block) => block.id);
      if (node.type === 'widget') held.panels.add(node.id);
      else if (!inside.some((id) => held.blocks.has(id))) for (const id of inside) held.blocks.add(id);
    }
    // Only what is still there, and worth pointing at: an empty paragraph is not.
    // A block's text is in its runs (a block of the canvas has no text of its own).
    const textOf = (block) => String(Array.isArray(block.runs) ? block.runs.map((run) => run.text ?? '').join('') : block.text ?? '');
    const addedBlocks = [...held.blocks].map((id) => blocks.get(id)).filter((found) => found && (found.block.kind !== 'paragraph' || textOf(found.block).trim()))
      .map(({ block }) => ({ id: block.id, kind: block.kind, ...(textOf(block) ? { text: clip(textOf(block), L.text) } : {}) }));
    const addedPanels = [...held.panels].map((id) => panels.get(id)).filter(Boolean)
      .map((panel) => ({ id: panel.id, kind: panel.kind, ...(panel.config?.title ? { title: clip(panel.config.title, L.text) } : {}) }));
    if (!addedBlocks.length && !addedPanels.length) return;
    const more = Math.max(0, addedBlocks.length - L.blocks) + Math.max(0, addedPanels.length - L.panels);
    send('ADAM_PAGE ' + JSON.stringify({ by: held.by.kind, ...(held.by.runId ? { runId: held.by.runId } : {}),
      added: { ...(addedBlocks.length ? { blocks: addedBlocks.slice(0, L.blocks) } : {}), ...(addedPanels.length ? { panels: addedPanels.slice(0, L.panels) } : {}) },
      ...(more ? { more } : {}),
      note: 'This is new on the user\'s page, put there just now and marked as new for them. It is for you to know, not something to announce: do not speak because of this note alone. ' +
        'When you next talk about any of it, call ' + toolName('ui.effect') + ' with action point and its id first, so the user sees which part you mean.' }));
  }

  // Where the blocks the user moved stand now.
  function movedNote() {
    const held = moves; moves = null;
    if (!held || !voice.active()) return;
    let doc = null;
    try { doc = readCanvas(); } catch {}
    const pages = (doc?.pages ?? []).map((one) => one.id ?? one);
    const round = (value) => Math.round(value * 1000) / 1000;
    const textOf = (node) => clip((doc.blocks ?? []).filter((block) => block.node === node.id).map((block) => (block.runs ?? []).map((run) => run.text ?? '').join('')).join(' '), L.text);
    const title = (node) => clip((doc.panels ?? []).find((panel) => panel.id === node.id)?.config?.title ?? '', L.text);
    const moved = (doc?.nodes ?? []).filter((node) => held.nodes.has(node.id)).map((node) => {
      const words = node.type === 'widget' ? title(node) : textOf(node);
      return { node: node.id, type: node.type ?? 'text', ...(pages.includes(node.page) ? { page: pages.indexOf(node.page) + 1 } : {}),
        x: round(node.x), y: round(node.y), width: round(node.width), height: round(node.height), ...(words ? { text: words } : {}) };
    });
    if (!moved.length) return;
    send('ADAM_PAGE ' + JSON.stringify({ by: 'user', moved: moved.slice(0, L.moved), ...(moved.length > L.moved ? { more: moved.length - L.moved } : {}),
      note: 'The user moved or sized these blocks of the page by hand just now; this is where they stand (shares of the page, the origin its middle). What you read of the page before this is out of date for them: ' +
        'do not put them back, and place what you write next around them. It is for you to know, not something to announce: do not speak because of this note alone.' }));
  }

  function sessionNote(event) {
    const { type, payload = {} } = event;
    const runId = payload.runId;
    const external = typeof payload.host === 'string';
    const dispatch = external ? null : dispatchOf(runId);
    if (!external && !dispatch) return;
    let state = null;
    if (type === 'session.tool' && ['waiting', 'approved', 'declined'].includes(payload.event)) state = payload.event;
    // Adam's own runs end with an ADAM_RESULT; another host's end is told here.
    else if (type === 'session.ended' && external) state = payload.outcome;
    else if (type === 'session.started' && external) { titles.set(runId, clip(payload.title, L.title)); return; }
    if (!state) return;
    // A decision is news only when the waiting was told.
    if (['approved', 'declined'].includes(state) && told.get(runId) !== 'waiting' && !timers.has(runId)) return;
    const where = external ? 'on the host ' + payload.host : 'in its panel on the canvas';
    const advice = {
      waiting: (external ? 'A session on another agent host the user follows' : 'A helper doing the assignment you dispatched') + ' wants to run a tool that needs the user\'s approval, and waits until they decide ' + where +
        '. Tell the user briefly what is waiting for them. Only the user can approve it: never say you approved it.' + (external ? '' : ' Do not dispatch the work again; the helper carries on once they decide.'),
      approved: 'The user approved it and the session carries on.' + (external ? '' : ' Its result reaches you as usual.'),
      declined: 'The user declined it; the session goes on without that tool call.' + (external ? '' : ' Its result reaches you as usual.'),
      completed: 'A session on another agent host the user follows finished its turn. Mention it briefly if the user is not in the middle of something; you cannot read its result from here.',
      failed: 'A session on another agent host the user follows failed. Tell the user briefly; you cannot read more of it from here.',
      cancelled: 'A session on another agent host the user follows was stopped.',
    }[state];
    if (!advice) return;
    const note = () => 'ADAM_SESSION ' + JSON.stringify({ runId, ...(external ? { host: payload.host } : {}), state,
      ...(titles.get(runId) ? { title: titles.get(runId) } : {}),
      ...(dispatch ? { dispatchId: dispatch.dispatchId, assignment: clip(dispatch.assignment, L.title) } : {}),
      ...(payload.title && type === 'session.tool' ? { asks: clip(payload.title, L.title) } : {}),
      ...(payload.tool ? { tool: clip(payload.tool, 60) } : {}), ...(payload.error ? { error: clip(payload.error, 200) } : {}), note: advice });
    // A change is held for a moment, so waiting followed at once by its answer is one note.
    clearTimeout(timers.get(runId)?.timer);
    const timer = setTimeout(() => {
      timers.delete(runId);
      if (told.get(runId) === state) return;
      told.set(runId, state);
      if (told.size > 200) told.delete(told.keys().next().value);
      send(note());
    }, L.sessionSettleMs);
    timer.unref?.();
    timers.set(runId, { timer });
  }
  const titles = new Map();      // runId -> title, of another host's sessions (their later signals do not repeat it)

  return {
    // A journal event (canvas.updated, session.*).
    observe(event) {
      if (!event || !voice.active()) return;
      if (event.type === 'canvas.updated') {
        const { by, added, changed, removed, moved } = event.payload ?? {};
        if (by?.kind === 'user' && moved?.nodes?.length && !added && !changed && !removed) {
          moves ??= { nodes: new Set(), timer: null };
          for (const id of moved.nodes) moves.nodes.add(id);
          clearTimeout(moves.timer);
          moves.timer = setTimeout(movedNote, L.settleMs);
          moves.timer.unref?.();
          return;
        }
        if (!added || !['worker', 'client', 'widget'].includes(by?.kind)) return;
        page ??= { by, blocks: new Set(), panels: new Set(), nodes: new Set(), timer: null };
        for (const id of added.blocks ?? []) page.blocks.add(id);
        for (const id of added.panels ?? []) page.panels.add(id);
        for (const id of added.nodes ?? []) page.nodes.add(id);
        clearTimeout(page.timer);
        page.timer = setTimeout(pageNote, L.settleMs);
        page.timer.unref?.();
      } else if (event.type?.startsWith('session.')) sessionNote(event);
    },
    pending: () => (page ? 1 : 0) + (moves ? 1 : 0) + timers.size,
    close() { clearTimeout(page?.timer); page = null; clearTimeout(moves?.timer); moves = null; for (const { timer } of timers.values()) clearTimeout(timer); timers.clear(); },
  };
}

module.exports = { createSessionNotes, LIMITS };
