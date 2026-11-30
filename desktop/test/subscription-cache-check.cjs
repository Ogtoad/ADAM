// Live measurement of prompt-cache reuse on the two subscription routes (Codex app-server, Claude
// Code CLI), through Adam's own provider code (host/models.cjs). For each client it runs one
// short task: a first turn, a resumed follow-up in the same thread or session, and a control: a
// fresh thread or session given comparable input (the same conversation restated in one prompt).
// It prints input, cached and cache-write tokens and latency of each, and whether the follow-up
// actually resumed. Codex additionally restarts its app-server and resumes once more.
//
//   node desktop/test/subscription-cache-check.cjs [--only=codex|claude] [--codex-home=DIR]
//        [--codex-model=ID] [--claude-model=ID] [--keep]
//
// It uses the signed-in subscriptions (a handful of short turns). --codex-home defaults to
// ~/.codex, the Codex CLI's own login; never Adam's live voice profile. The threads and
// sessions it creates are deleted at the end unless --keep is given. Quota savings are not
// measured: neither client reports subscription quota per request.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createModels } = require('../host/models.cjs');
const { createCacheMetrics } = require('../host/cache-metrics.cjs');
const { Codex } = require('../voice/codex.cjs');

const flag = (name, fallback) => {
  const found = process.argv.find((arg) => arg.startsWith('--' + name + '='));
  return found ? found.slice(name.length + 3) : process.argv.includes('--' + name) ? true : fallback;
};
const only = flag('only', null);
const codexHome = path.resolve(flag('codex-home', path.join(os.homedir(), '.codex')));
if (/Adam (Voice|Workspace)/.test(codexHome)) throw Error('Refusing to use Adam\'s live profile ' + codexHome + '; give a Codex CLI home');

// A task with enough history to matter: a generated inventory (deterministic), a question on it,
// then a follow-up question that needs the same inventory.
const inventory = Array.from({ length: 220 }, (_, i) => {
  const code = ((i * 7919 + 104729) % 1000003).toString(36).toUpperCase().padStart(4, '0');
  return 'Item ' + String(i + 1).padStart(3, '0') + ': code ' + code + ', bin ' + 'ABCDE'[i % 5] + ', weight ' + ((i * 37) % 90 + 10) + ' g';
}).join('\n');
const target = inventory.split('\n')[137];
const SYSTEM = 'You answer questions about the inventory the user gives you. Answer in one short line.';
const TURN1 = 'Here is the inventory:\n' + inventory + '\n\nHow many items are in bin C?';
const TURN2 = 'Which item has code ' + target.match(/code (\w+)/)[1] + ', and what does it weigh?';
const TURN3 = 'And which bin is that item in?';
const restated = (answer1) => 'Earlier in this task you were asked:\n' + TURN1 + '\nYou answered: ' + answer1 + '\n\nNow: ' + TURN2;

// The Codex client makes an empty working folder in its home; one this check made goes again.
const emptyFolder = path.join(codexHome, 'empty-workspace');
const hadEmptyFolder = fs.existsSync(emptyFolder);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-cache-check-'));
const metrics = createCacheMetrics();
let server = null;
const models = createModels({ stateDir: dir, metrics, codexClient: () => (server = new Codex(codexHome)) });
const created = { codex: new Set(), claude: new Set() };
const rows = [];

async function turn(provider, label, prompt, options = {}) {
  const started = Date.now();
  const reply = await models.complete({ provider, model: options.model ?? '', system: SYSTEM, prompt, maxTokens: 200, keep: true, resume: options.resume ?? null,
    onSession: (s) => created[provider].add(s.id) });
  const u = reply.session?.usage ?? {};
  rows.push({ client: provider, step: label, resumed: reply.session?.resumed ?? false, input: u.inputTokens ?? null, cached: u.cachedInputTokens ?? null,
    cacheWrite: u.cacheWriteTokens ?? null, output: u.outputTokens ?? null, ms: Date.now() - started, ...(reply.session?.fresh ? { fresh: reply.session.fresh } : {}),
    answer: reply.text.trim().slice(0, 70) });
  return reply;
}

async function runClient(provider, model) {
  const one = await turn(provider, '1 first turn', TURN1, { model });
  const two = await turn(provider, '2 resumed follow-up', TURN2, { model, resume: one.session });
  await turn(provider, '2c control: fresh, same history restated', restated(one.text.trim()), { model });
  if (provider === 'codex') {
    // The app-server restarts; the next follow-up loads the thread again with thread/resume.
    server.close();
    await new Promise((resolve) => setTimeout(resolve, 500));
    await turn(provider, '3 resumed after app-server restart', TURN3, { model, resume: two.session });
  } else await turn(provider, '3 resumed follow-up', TURN3, { model, resume: two.session });
}

async function cleanUp() {
  if (flag('keep', false)) return console.log('Kept threads/sessions:', JSON.stringify({ codex: [...created.codex], claude: [...created.claude] }));
  if (created.codex.size) {
    // models.close() stopped the check's app-server; a new one deletes what it made.
    const live = new Codex(codexHome);
    await live.initialize();
    for (const id of created.codex) await live.request('thread/delete', { threadId: id }).catch((e) => console.warn('thread/delete ' + id + ': ' + e.message));
    live.close();
  }
  // Claude Code keeps a session as <id>.jsonl in a folder per working directory.
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  for (const folder of fs.existsSync(projects) ? fs.readdirSync(projects) : []) {
    for (const id of created.claude) fs.rmSync(path.join(projects, folder, id + '.jsonl'), { force: true });
    if (folder.includes('adam-cache-check-')) fs.rmSync(path.join(projects, folder), { recursive: true, force: true });
  }
  fs.rmSync(dir, { recursive: true, force: true });
  if (!hadEmptyFolder) fs.rmSync(emptyFolder, { recursive: true, force: true });
}

(async () => {
  try {
    for (const [provider, model] of [['codex', flag('codex-model', '')], ['claude', flag('claude-model', 'haiku')]]) {
      if (only && only !== provider) continue;
      try { await runClient(provider, model); }
      catch (error) { rows.push({ client: provider, step: 'failed', error: error.message }); }
    }
  } finally {
    models.close();
    await cleanUp();
  }
  console.table(rows.map(({ answer, fresh, ...row }) => row));
  for (const row of rows) if (row.answer || row.fresh) console.log(row.client, row.step, '→', row.answer ?? '', row.fresh ? '(fresh: ' + row.fresh + ')' : '');
  console.log(JSON.stringify(metrics.summary().groups.map(({ route, kind, requests, cachedShare, medianLatencyMs }) => ({ route, kind, requests, cachedShare, medianLatencyMs }))));
  if (rows.some((row) => row.step === 'failed')) process.exitCode = 1;
})();
