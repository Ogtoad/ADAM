// Model settings, in the sections of Settings they belong to (settings.mjs): which provider and
// model each role runs on (Coordination), what each scope's workers run on (that scope's
// section), and for every provider what it needs before it can answer (Accounts), with a live
// status, a model list and a test. Keys are never typed here: they are the Secrets Wallet's.
import { button, call, commandList, element, notice } from '../../ui/ui.mjs';

// The routes: which provider and model each job runs on.
const ROLES = [
  ['assistant', 'Helper model', 'The model that follows the call in either workflow.'],
  ['worker', 'Default dispatch model', 'Used for new worker assignments. A helper can override the model and effort when it dispatches work.'],
  ['wake', 'Turns nobody started by talking', 'When a trigger fires or a followed session needs you; a cheaper model is often enough.'],
];
// The scopes a session is started for (helpers/call-roles.cjs), each of which may run on a model of its own.
export const SCOPE_LABELS = { canvas: 'Canvas workers', widgets: 'Widget workers', research: 'Research workers', browser: 'Web app and connection workers', system: 'System workers' };
const PROVIDERS = [
  ['codex', 'Codex', 'Your signed-in ChatGPT account through the Codex app-server.'],
  ['claude', 'Claude', 'Your signed-in Claude Code CLI in print mode.'],
  ['openai', 'OpenAI-compatible endpoint', 'OpenAI, Anthropic’s compatible endpoint, or any server that speaks chat completions. On this one Adam runs the tool loop itself, so every step of a run is Adam’s own and in its log.'],
];

// Builds a part of a settings section: { node, save }. What it holds:
//   roles: the routes shown (assistant, worker, wake); scopes: the scopes whose workers' model is
//   shown; call: the call's workflow, request filter and who handles API-key calls (with
//   threadEffort, the effort of the Codex program's own thread where that answers); providers:
//   sign-ins and the endpoint; caching: what the providers reused. `leave` closes the dialog when a
//   sign-in has to continue in a terminal panel; `show` opens another section (the Wallet).
export async function modelsPane({ runInTerminal, leave, show = () => {} }, { roles = [], scopes = [], call: forCall = false, providers: withProviders = false, caching = false, threadEffort = null } = {}) {
  const current = await call('models.read');
  const helpers = roles.some(role => role !== 'wake') || scopes.length > 0 || forCall;
  const voice = forCall ? await window.voice.settings() : null;
  if (voice?.saved?.backendModel && current.routes.assistant.provider === 'codex' && !current.routes.assistant.model)
    current.routes.assistant.model = voice.saved.backendModel;
  const error = element('p', 'error quiet h-notice h-bad');
  const lists = new Map();            // provider -> Promise of models
  const modelsOf = provider => {
    if (!lists.has(provider)) lists.set(provider, call(helpers ? 'models.options' : 'models.list', { provider }).catch(() => []));
    return lists.get(provider);
  };

  // ----- routes: provider and model per role
  const routes = element('section', 'model-routes settings-group');
  const routeControls = {};
  const scopeControls = {};
  const refreshers = [];   // read the routes' model lists again
  const rows = [...ROLES.filter(([role]) => roles.includes(role)),
    ...scopes.map(scope => ['scope:' + scope, SCOPE_LABELS[scope] ?? scope, 'What a session started for this kind of task runs on, unless the helper that starts it names a model.'])];
  for (const [role, label, hint] of rows) {
    const scope = role.startsWith('scope:') ? role.slice(6) : null;
    const given = scope ? (current.scopes?.[scope] ?? { provider: '', model: '' }) : current.routes[role];
    const row = element('div', 'model-route');
    const name = element('div', 'model-route-name');
    name.append(element('strong', '', label), element('span', 'quiet', hint));
    const provider = element('select', 'h-select');
    provider.setAttribute('aria-label', label + ' provider');
    for (const kind of current.kinds) {
      const option = element('option', '', kind.label);
      option.value = kind.id;
      provider.append(option);
    }
    if (scope) provider.prepend(new Option('Same as the dispatch model', ''));
    provider.value = given.provider;
    // The model is picked from what the provider offers. Only when the provider gives no list
    // (an endpoint without a key yet, or one that lists nothing) is it typed.
    const picked = element('select', 'h-select');
    picked.setAttribute('aria-label', label + ' model');
    const typed = element('input', 'h-input');
    typed.type = 'text';
    typed.autocomplete = 'off';
    typed.setAttribute('aria-label', label + ' model');
    typed.hidden = true;
    const model = { get value() { return wanted; } };
    const note = element('span', 'quiet');
    let wanted = given.model ?? '';
    const effort = element('select', 'h-select');
    effort.dataset.setting = 'effort-' + role;
    effort.setAttribute('aria-label', label + ' reasoning effort');
    let offered = [], level = given.effort || '';
    const updateEffort = () => {
      const match = offered.find(item => item.id === wanted || item.aliases?.includes(wanted)) ?? (!wanted && offered.find(item => item.isDefault || item.aliases?.includes('default')));
      const levels = match?.efforts ?? (provider.value === 'openai' ? ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] : []);
      // (The helper of a call and its workers run at low effort unless one is chosen: models.cjs LOW_BY_DEFAULT.)
      effort.replaceChildren(new Option(role === 'wake' ? 'Model default' : 'Default (low, where the model takes it)', ''), ...[...new Set([...levels, ...(level ? [level] : [])])].map(v => new Option(v, v)));
      effort.value = level;
    };
    effort.onchange = () => { level = effort.value; };
    updateEffort();
    const refresh = async () => {
      const kind = provider.value;
      if (scope) choice.hidden = !kind;
      if (!kind) return;
      picked.replaceChildren(new Option('Reading the models…', wanted));
      const found = await modelsOf(kind);
      if (provider.value !== kind) return;
      offered = found;
      updateEffort();
      typed.hidden = found.length > 0;
      picked.hidden = !typed.hidden;
      if (!found.length) {
        typed.value = wanted;
        typed.placeholder = kind === 'openai' ? 'Model id (required)' : 'Provider default';
        note.textContent = kind === 'openai' ? 'Enter a model ID or check the endpoint under Settings → Accounts.' : 'The models could not be read; type one, or leave it empty for the default.';
        return;
      }
      note.textContent = '';
      const choices = found.map(item => [item.id, item.label === item.id ? item.id : item.label + (item.id ? ' (' + item.id + ')' : '')]);
      // A provider with no default of its own needs a choice; a stored model it no longer lists stays.
      if (!found.some(item => item.id === '') && (kind !== 'openai' || !wanted)) choices.unshift(['', kind === 'openai' ? 'Choose a model…' : 'Provider default']);
      if (wanted && !found.some(item => item.id === wanted)) choices.push([wanted, found.some(item => item.aliases?.includes(wanted)) ? wanted : wanted + ' (not offered now)']);
      picked.replaceChildren(...choices.map(([id, text]) => new Option(text, id)));
      picked.value = wanted;
    };
    picked.onchange = () => { wanted = picked.value; level = ''; updateEffort(); };
    typed.oninput = () => { wanted = typed.value.trim(); level = ''; updateEffort(); };
    // Who runs the steps between tool calls: on Codex and Claude that tool's own agent, unless
    // the user has Adam run them (then the model has the workspace tools only, and every step is
    // Adam's own and in the run's log). On the endpoint it is always Adam.
    const steps = element('select', 'h-select');
    steps.setAttribute('aria-label', label + ' steps');
    steps.dataset.setting = 'loop-' + role;
    const offerSteps = () => {
      const kind = provider.value;
      const name = current.kinds.find(item => item.id === kind)?.label ?? kind;
      steps.replaceChildren(...(kind === 'openai' ? [new Option('Workspace tools only', 'own')]
        : [new Option('Workspace, files and commands (' + name + '’s own tools)', ''), new Option('Workspace tools only', 'own')]));
      steps.value = kind === 'openai' || loop === 'own' ? 'own' : '';
      steps.disabled = kind === 'openai';
    };
    let loop = given.loop ?? '';
    steps.onchange = () => { loop = steps.value; };
    provider.onchange = () => { wanted = ''; level = ''; offered = []; updateEffort(); refresh(); offerSteps(); };
    const choice = element('div', 'model-route-model');
    offerSteps();
    refresh();
    refreshers.push(refresh);
    choice.append(picked, typed);
    if (helpers) {
      const field = element('label', 'h-field', 'Reasoning effort');
      field.append(effort);
      choice.append(field);
    }
    // A scope's workers are dispatched sessions: who runs their steps is the dispatch model's.
    if (scope) steps.hidden = true;
    choice.append(steps, note);
    row.append(name, provider, choice);
    routes.append(row);
    (scope ? scopeControls : routeControls)[scope ?? role] = { provider, model, steps, effort };
  }

  const selectedRoutes = () => Object.fromEntries(Object.entries(routeControls).map(([role, c]) => [role, {
    provider: c.provider.value, model: c.model.value, loop: c.steps.value,
    ...(helpers && c.effort.value ? { effort: c.effort.value } : {})
  }]));
  const selectedScopes = () => Object.fromEntries(Object.entries(scopeControls).map(([scope, c]) => [scope,
    c.provider.value ? { provider: c.provider.value, model: c.model.value, ...(c.effort.value ? { effort: c.effort.value } : {}) } : null]));
  const saveRoutes = async () => {
    if (!rows.length) return;
    await call('models.save', { routes: selectedRoutes(), ...(scopes.length ? { scopes: selectedScopes() } : {}) });
  };
  if (rows.length) routes.prepend(element('h3', '', forCall ? 'Models' : 'Workers'));
  if (!forCall && !withProviders && !caching) {
    const node = element('div', 'settings-pane');
    node.append(routes);
    return { node, save: saveRoutes };
  }
  if (forCall) {
    const { saved = {} } = voice;
    const legacy = threadEffort && voice.codexEmbeddedAvailable === false ? await threadEffort(saved, current.routes.assistant) : null;
    const workflow = element('select', 'h-select');
    workflow.dataset.setting = 'helperMode';
    workflow.append(new Option('Mitosis: each thing said starts a session', 'shadow'), new Option('Orchestrator: one coordinator hands out the work', 'orchestrator'));
    workflow.value = saved.helperMode ?? 'shadow';
    const field = element('label', 'h-field', 'Workflow');
    field.append(workflow);
    const explanation = element('div', 'quiet');
    explanation.id = 'helper-workflow-descriptions';
    workflow.setAttribute('aria-describedby', explanation.id);
    for (const [name, detail] of [
      ['Mitosis', 'The helper follows the call and handles requests directly. It can delegate part of a task to another helper and keep working alongside it.'],
      ['Orchestrator', 'The coordinator follows the call, delegates tasks to workers, and reports their results. It can steer a worker or fork its work into parallel branches.'],
    ]) {
      const line = element('p');
      line.append(element('strong', '', name), ' — ' + detail);
      explanation.append(line);
    }
    // The request filter: a trial, off unless ticked.
    const gate = element('input');
    gate.type = 'checkbox';
    gate.dataset.setting = 'requestGate';
    gate.checked = saved.requestGate === true;
    const gateField = element('label', 'setting setting-check');
    gateField.append(gate, element('span', '', 'Request filter (trial)'));
    const gateHint = element('p', 'quiet settings-note', 'A small, fast model of the helper model\'s provider decides whether what the user said asks for something; only then does a helper start. Off where that provider cannot answer.');
    const showSteps = () => { if (routeControls.assistant) routeControls.assistant.steps.hidden = workflow.value === 'orchestrator'; };
    workflow.onchange = showSteps;
    showSteps();
    // Calls with separate hearing and speaking have one helper of their own: neither the
    // workflow nor the filter applies to them, so neither is shown while that is the call.
    const pipelineOnly = (voice.session ?? saved.session) === 'pipeline';
    const notHere = element('p', 'quiet settings-note', 'Calls with separate hearing and speaking (Voice) have one helper of their own: the workflow and the request filter apply to the other kinds of call.');
    const node = element('div', 'settings-pane');
    const group = element('section', 'settings-group');
    group.append(element('h3', '', 'The call'), ...(pipelineOnly ? [notHere] : [field, explanation, gateField, gateHint]));
    node.append(group, routes);
    if (legacy) node.append(legacy.node);
    return { node, async save() {
      const routesBefore = JSON.stringify(current.routes);
      await saveRoutes();
      const stored = (await window.voice.settings()).saved;
      const next = { ...stored };
      delete next.backendModel;
      legacy?.apply(next);
      if (workflow.value === 'shadow') delete next.helperMode;
      else next.helperMode = workflow.value;
      if (gate.checked) next.requestGate = true; else delete next.requestGate;
      await window.voice.saveSettings(next);
      // A call in progress read these when it started: it reconnects on what was changed (voice.mjs).
      const flat = (v) => JSON.stringify(Object.entries(v).sort(([m], [n]) => m < n ? -1 : 1));
      const routesAfter = JSON.stringify((await call('models.read')).routes);
      if (flat(stored) !== flat(next) || routesAfter !== routesBefore) window.dispatchEvent(new Event('adam:voice-settings-saved'));
      current.routes = JSON.parse(routesAfter);
    } };
  }

  if (!withProviders) {
    const node = element('div', 'settings-pane');
    node.append(...(rows.length ? [routes] : []), ...(caching ? [cacheSection()] : []));
    return { node, ...(rows.length ? { save: saveRoutes } : { live: true }) };
  }

  // ----- providers: status, connection settings, sign-in, test
  const providers = element('section', 'model-providers');
  providers.append(element('h3', '', 'Providers'));
  const cards = {};
  const baseUrl = element('input', 'h-input');
  baseUrl.type = 'url';
  baseUrl.value = current.providers.openai.baseUrl;
  const connection = () => ({ providers: { openai: { baseUrl: baseUrl.value } } });
  const modelFor = kind => Object.values(routeControls).find(route => route.provider.value === kind && route.model.value)?.model.value || Object.values(current.routes).find(r => r.provider === kind && r.model)?.model || '';

  for (const [kind, label, hint] of PROVIDERS) {
    const card = element('article', 'model-provider');
    card.dataset.kind = kind;
    const head = element('header');
    const state = element('span', 'model-state', 'Checking…');
    head.append(element('h4', '', label), state);
    const result = element('p', 'model-result');
    const actions = [];
    const signIn = button('Sign in', async () => {
      result.textContent = '';
      try {
        const started = await call('models.login', { provider: kind });
        // The sign-in goes on in a terminal panel or the browser; Adam says when it is done.
        const told = () => watchSignIn(kind, label);
        if (started.terminal) {
          leave();
          await runInTerminal(started.terminal, label + ' sign-in');
          notice('Finish signing in to ' + label + ' in the terminal panel. Adam tells you when it is done.');
          told();
        } else { result.textContent = 'Finish signing in in your browser. Adam tells you when it is done.'; told().then(check); }
      } catch (err) { result.textContent = err.message; }
    });
    signIn.hidden = true;
    const test = button('Test', async () => {
      test.disabled = true;
      result.dataset.ok = '';
      result.textContent = 'Testing…';
      try {
        const outcome = await call('models.test', { provider: kind, model: modelFor(kind), ...(kind === 'openai' ? connection().providers.openai : {}) });
        result.dataset.ok = String(outcome.ok);
        result.textContent = outcome.ok
          ? 'Answered “' + outcome.detail + '”' + (outcome.model ? ' with ' + outcome.model : '') + (outcome.ms != null ? ' in ' + (outcome.ms / 1000).toFixed(1) + ' s' : '')
          : outcome.detail;
        if (kind === 'openai' && outcome.ok) { lists.delete('openai'); check(); for (const refresh of refreshers) refresh(); }
      } catch (err) {
        result.dataset.ok = 'false';
        result.textContent = err.message;
      } finally { test.disabled = false; }
    });
    actions.push(signIn, test);
    card.append(head, element('p', 'quiet', hint));
    if (kind === 'openai') {
      const url = element('label', 'h-field', 'Base URL');
      url.append(baseUrl);
      // The key is the Secrets Wallet's: typed there, and only named here.
      const keyName = current.providers.openai.keyName ?? 'OpenAI-compatible endpoint';
      const key = element('p', 'quiet settings-note', current.providers.openai.hasKey
        ? 'API key: “' + keyName + '” in the Secrets Wallet.'
        : 'API key: none yet. Add it to the Secrets Wallet as “' + keyName + '”.');
      const toWallet = button(current.providers.openai.hasKey ? 'Replace in the Wallet' : 'Add in the Wallet',
        () => show('wallet', { name: keyName, kind: 'variable', variable: current.providers.openai.keyVariable ?? 'OPENAI_API_KEY', allow: [current.providers.openai.keyUse ?? 'api:models'] }), 'h-button-quiet');
      card.append(url, key, commandList('settings-actions', toWallet));
    }
    if (actions.length) card.append(commandList('model-actions', ...actions));
    card.append(result);
    providers.append(card);
    cards[kind] = { state, signIn };
  }
  async function check() {
    try {
      const status = await call('models.status');
      for (const [kind, card] of Object.entries(cards)) {
        const s = status[kind];
        if (!s) continue;
        card.state.textContent = s.detail;
        card.state.dataset.ready = String(s.ready);
        card.signIn.hidden = !s.canSignIn;
      }
    } catch (err) { error.textContent = err.message; }
  }
  const title = element('header', 'model-title');
  title.append(element('p', 'quiet', 'What each provider needs before it can answer.'), button('Check', check, 'h-button-quiet'));
  const node = element('div', 'settings-pane');
  node.append(title, ...(rows.length ? [routes] : []), providers, ...(caching ? [cacheSection()] : []), error);
  check();
  return {
    node,
    async save() {
      await call('models.save', { ...connection(), ...(rows.length ? { routes: selectedRoutes(), ...(scopes.length ? { scopes: selectedScopes() } : {}) } : {}) });
    },
  };
}

// A sign-in finished elsewhere (a terminal panel, the browser) is said when the provider is ready,
// whether Settings is still open or not. It gives up after ten minutes.
function watchSignIn(kind, label) {
  const until = Date.now() + 10 * 60 * 1000;
  return new Promise(resolve => {
    const look = async () => {
      const ready = await call('models.status').then(status => status[kind]?.ready === true).catch(() => false);
      if (ready) { notice('Signed in to ' + label + '.'); resolve(true); return; }
      if (Date.now() > until) { resolve(false); return; }
      setTimeout(look, 3000);
    };
    setTimeout(look, 3000);
  });
}

// ----- prompt caching: what the providers reused, per route and kind of request (counts only)
const percent = value => value == null ? '—' : Math.round(value * 100) + '%';
export function cacheSection() {
  const section = element('section', 'model-cache');
  const body = element('div');
  const refresh = async () => {
    try {
      const { groups, endpoints } = await call('cache.metrics', {});
      if (!groups.length) { body.replaceChildren(element('p', 'quiet', 'No requests measured yet.')); return; }
      const table = element('table');
      const head = element('tr');
      for (const label of ['Route', 'Kind', 'Requests', 'Hit rate', 'Cached input', 'Median latency', 'Input cost', 'No counters'])
        head.append(element('th', '', label));
      table.append(head);
      for (const g of groups) {
        const row = element('tr');
        for (const cell of [g.route, g.kind, String(g.requests), percent(g.hitRate), percent(g.cachedShare),
          g.medianLatencyMs == null ? '—' : (g.medianLatencyMs / 1000).toFixed(2) + ' s',
          g.estimatedCost == null ? '—' : Math.round(g.estimatedCost).toLocaleString('en-US') + ' tok-eq',
          String(g.countersMissing)])
          row.append(element('td', '', cell));
        table.append(row);
      }
      const silent = endpoints.filter(e => !e.reportsCounters).map(e => e.key);
      body.replaceChildren(table, ...(silent.length ? [element('p', 'quiet', 'Reports no cache counters: ' + silent.join(', '))] : []));
    } catch (err) { body.replaceChildren(element('p', 'error quiet h-notice h-bad', err.message)); }
  };
  const head = element('header', 'model-title');
  head.append(element('h3', '', 'Prompt caching'), button('Refresh', refresh, 'h-button-quiet'));
  section.append(head, element('p', 'quiet', 'How much of each request’s input the provider reused from its cache. Hit rate counts only requests that reported cache counters and were long enough to be cached; input cost is in uncached-token equivalents.'), body);
  refresh();
  return section;
}
