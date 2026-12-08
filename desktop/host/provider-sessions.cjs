// The provider sessions a book created, and removing them where the providers keep them.
//
// For a book without a password Adam keeps a helper's conversation with its provider for related
// follow-ups, and the voice helper's thread for resuming (agents.cjs providerSession, the
// voice-helper-thread document). Those conversations are stored by the provider's own client, in
// plaintext, outside the book:
//  - Codex: a rollout file per thread in the Codex profile (CODEX_HOME/sessions/YYYY/MM/DD/
//    rollout-<time>-<threadId>.jsonl, or archived_sessions/ once archived). The app-server's own
//    thread/delete removes a thread by id, wherever it is kept, with what the app-server indexes
//    about it; it answers "no rollout found for thread id …" for one it does not have.
//  - Claude Code: a transcript per session in its config folder (CLAUDE_CONFIG_DIR, or
//    ~/.claude): projects/<the working folder, made a name>/<sessionId>.jsonl, a folder beside it
//    of the same name (subagent transcripts, large tool results), and per session file-history/
//    <id>/, tasks/<id>/, session-env/<id>/ and todos/<id>-*.json. The CLI has no command that
//    deletes one session (claude purge deletes a whole project folder's data, the user's own
//    sessions there included), so Adam deletes exactly those paths, named by the id.
// When a book is protected (or a protected book is deleted) every session it created is removed,
// found only by the ids Adam stored in the book: nothing else in those folders is touched.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HELPER_DOC = 'voice-helper-thread';
const CALL_DOC = 'call-sessions';
const LABELS = { codex: 'Codex thread', claude: 'Claude Code session' };

// The sessions a book's database names: each helper run's, and the voice helper's thread.
// [{ provider, id, owner: 'run <runId>' | 'voice helper', runId? }], one entry per session.
function collect(db) {
  const found = new Map();
  const add = (entry) => { const key = entry.provider + ' ' + entry.id; if (!found.has(key)) found.set(key, entry); };
  let rows = [];
  try { rows = db.prepare('SELECT body FROM runs').all(); } catch {}
  for (const { body } of rows) {
    let run;
    try { run = JSON.parse(body); } catch { continue; }
    const session = run?.providerSession;
    if (session && typeof session.id === 'string' && session.id && LABELS[session.provider])
      add({ provider: session.provider, id: session.id, owner: 'run ' + run.runId, runId: run.runId });
  }
  try {
    const row = db.prepare('SELECT body FROM documents WHERE name = ?').get(HELPER_DOC);
    const record = row ? JSON.parse(row.body) : null;
    if (record && typeof record.threadId === 'string' && record.threadId) add({ provider: 'codex', id: record.threadId, owner: 'voice helper' });
  } catch {}
  // The sessions kept for a call that is going on, or was when Adam stopped (models.cjs).
  try {
    const row = db.prepare('SELECT body FROM documents WHERE name = ?').get(CALL_DOC);
    const kept = row ? JSON.parse(row.body) : null;
    for (const provider of ['codex', 'claude']) for (const id of Array.isArray(kept?.[provider]) ? kept[provider] : []) if (typeof id === 'string' && id) add({ provider, id, owner: 'a voice call' });
  } catch {}
  return [...found.values()];
}

// Forget the ids in the book, so nothing tries to resume them: the runs' providerSession and the
// helper-thread record. Answers how many records changed.
function clear(db) {
  let changed = 0;
  let rows = [];
  try { rows = db.prepare('SELECT id, body FROM runs').all(); } catch {}
  const put = rows.length ? db.prepare('UPDATE runs SET body = ? WHERE id = ?') : null;
  for (const { id, body } of rows) {
    let run;
    try { run = JSON.parse(body); } catch { continue; }
    if (!run?.providerSession) continue;
    delete run.providerSession;
    put.run(JSON.stringify(run), id);
    changed++;
  }
  try {
    if (db.prepare('SELECT 1 FROM documents WHERE name = ?').get(HELPER_DOC)) {
      db.prepare('UPDATE documents SET body = ?, modified = ? WHERE name = ?').run('null', new Date().toISOString(), HELPER_DOC);
      changed++;
    }
  } catch {}
  try {
    if (db.prepare('SELECT 1 FROM documents WHERE name = ?').get(CALL_DOC)) {
      db.prepare('UPDATE documents SET body = ?, modified = ? WHERE name = ?').run(JSON.stringify({ codex: [], claude: [] }), new Date().toISOString(), CALL_DOC);
      changed++;
    }
  } catch {}
  return changed;
}

// codexClient(): a Codex app-server client on the profile the threads were made in ({ initialize,
// request, close }). claudeHome: Claude Code's config folder.
function createSessionPurge({ codexClient = null, claudeHome = require('./platform.cjs').current.claudeHome() } = {}) {
  async function codex(entries, report) {
    if (!entries.length) return;
    let server;
    try {
      if (!codexClient) throw Error('Codex is not available here');
      server = codexClient();
      await server.initialize();
    } catch (error) {
      for (const entry of entries) report.failed.push({ ...entry, error: 'Codex could not be reached: ' + error.message });
      try { await server?.close?.(); } catch {}
      return;
    }
    try {
      for (const entry of entries) {
        try { await server.request('thread/delete', { threadId: entry.id }); report.removed.push(entry); }
        catch (error) {
          if (/no rollout found/i.test(error.message)) report.gone.push(entry);
          else report.failed.push({ ...entry, error: error.message.slice(0, 300) });
        }
      }
    } finally { try { await server.close(); } catch {} }
  }
  function claude(entries, report) {
    for (const entry of entries) {
      // Only an id Adam made can name a path here.
      if (!UUID.test(entry.id)) { report.failed.push({ ...entry, error: 'not a Claude Code session id' }); continue; }
      try {
        const paths = [];
        const projects = path.join(claudeHome, 'projects');
        for (const project of fs.existsSync(projects) ? fs.readdirSync(projects) : []) {
          paths.push(path.join(projects, project, entry.id + '.jsonl'), path.join(projects, project, entry.id));
        }
        for (const folder of ['file-history', 'tasks', 'session-env']) paths.push(path.join(claudeHome, folder, entry.id));
        const todos = path.join(claudeHome, 'todos');
        if (fs.existsSync(todos)) for (const name of fs.readdirSync(todos)) if (name.startsWith(entry.id + '-') && name.endsWith('.json')) paths.push(path.join(todos, name));
        let hit = 0;
        for (const target of paths) {
          if (!fs.existsSync(target)) continue;
          fs.rmSync(target, { recursive: true, force: true });
          if (fs.existsSync(target)) throw Error('could not delete ' + target);
          hit++;
        }
        (hit ? report.removed : report.gone).push(entry);
      } catch (error) { report.failed.push({ ...entry, error: error.message.slice(0, 300) }); }
    }
  }
  // entries: from collect(). Answers { removed, gone (the provider had none by that id), failed
  // (each with its error) }.
  async function purge(entries) {
    const report = { removed: [], gone: [], failed: [] };
    await codex(entries.filter((entry) => entry.provider === 'codex'), report);
    claude(entries.filter((entry) => entry.provider === 'claude'), report);
    for (const entry of entries.filter((item) => !LABELS[item.provider])) report.failed.push({ ...entry, error: 'unknown provider' });
    return report;
  }
  return { purge, claudeHome };
}

// The outcome in a line for the user.
function describe(report) {
  const total = report.removed.length + report.gone.length + report.failed.length;
  if (!total) return 'No conversations of this book were kept with Codex or Claude Code.';
  const removed = report.removed.length + report.gone.length;
  const what = (n) => n + (n === 1 ? ' conversation' : ' conversations');
  return (removed ? 'Removed ' + what(removed) + ' of this book that Codex or Claude Code kept outside it' + (report.gone.length ? ' (' + report.gone.length + ' already gone)' : '') + '.' : '') +
    (report.failed.length ? (removed ? ' ' : '') + 'Could not remove ' + report.failed.map((entry) => LABELS[entry.provider] + ' ' + entry.id + ' (' + entry.owner + '): ' + entry.error).join('; ') + '.' : '');
}

module.exports = { collect, clear, createSessionPurge, describe, UUID };
