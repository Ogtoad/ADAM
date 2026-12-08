// The Models settings pane: which provider and model each role runs on, and for every provider what it
// needs before it can answer (sign-in, CLI, key), with a live status, a model list and a test.
import { button, call, commandList, element, notice } from './ui.mjs';

// The routes: which provider and model each job runs on.
const ROLES = [
  ['assistant', 'Helper model', 'The model that follows the call in either workflow.'],
  ['worker', 'Default dispatch model', 'Used for new worker assignments. A helper can override the model and effort when it dispatches work.'],
  ['wake', 'Triggers and waking', 'The turns a trigger or a waking signal starts, with nobody talking; a cheaper model is often enough'],
];
const PROVIDERS = [
  ['codex', 'Codex', 'Your signed-in ChatGPT account through the Codex app-server.'],
  ['claude', 'Claude', 'Your signed-in Claude Code CLI in print mode.'],
  ['openai', 'OpenAI-compatible endpoint', 'OpenAI, Anthropic’s compatible endpoint, or any server that speaks chat completions. On this one Adam runs the tool loop itself, so every step of a run is Adam’s own and in its log.'],
];

// Builds the pane for the settings dialog: { node, save }. `leave` closes the dialog when a
// sign-in has to continue in a terminal panel.
export async function modelsPane({ runInTerminal, leave }, legacyThreadOptions = null) {
  const current = await call('models.read');
  const helpers = Boolean(legacyThreadOptions);
  const voice = helpers ? await window.voice.settings() : null;
  if (voice?.saved?.backendModel && current.routes.assistant.provider === 'codex' && !current.routes.assistant.model)
    current.routes.assistant.model = voice.saved.backendModel;
  const error = element('p', 'error quiet h-notice h-bad');
  const lists = new Map();            // provider -> Promise of models
  const modelsOf = provider => {
    if (!lists.has(provider)) lists.set(provider, call(helpers ? 'models.options' : 'models.list', { provider }).catch(() => []));
    return lists.get(provider);
  };

  // ----- routes: provider and model per role
  const routes = element('section', 'model-routes');
  if (!helpers) routes.append(element('h3', '', 'Routes'));
  const routeControls = {};
  const refreshers = [];   // read the routes' model lists again
  for (const [role, label, hint] of ROLES.filter(([role]) => helpers === (role !== 'wake'))) {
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
    provider.value = current.routes[role].provider;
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
    let wanted = current.routes[role].model ?? '';
    const effort = element('select', 'h-select');
    effort.dataset.setting = 'effort-' + role;
    effort.setAttribute('aria-label', label + ' reasoning effort');
    let offered = [], level = current.routes[role].effort || '';
    const updateEffort = () => {
      const match = offered.find(item => item.id === wanted || item.aliases?.includes(wanted)) ?? (!wanted && offered.find(item => item.isDefault || item.aliases?.includes('default')));
      const levels = match?.efforts ?? (provider.value === 'openai' ? ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] : []);
      effort.replaceChildren(new Option('Model default', ''), ...[...new Set([...levels, ...(level ? [level] : [])])].map(v => new Option(v, v)));
      effort.value = level;
    };
    effort.onchange = () => { level = effort.value; };
    updateEffort();
    const refresh = async () => {
      const kind = provider.value;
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
        note.textContent = kind === 'openai' ? 'Enter a model ID or check the endpoint under Settings → Models.' : 'The models could not be read; type one, or leave it empty for the default.';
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
      steps.replaceChildren(...(kind === 'openai' ? [new Option('Adam runs the steps', 'own')]
        : [new Option(name + ' runs its own steps, with its file and command tools', ''), new Option('Adam runs the steps (workspace tools only)', 'own')]));
      steps.value = kind === 'openai' || loop === 'own' ? 'own' : '';
      steps.disabled = kind === 'openai';
    };
    let loop = current.routes[role].loop ?? '';
    steps.onchange = () => { loop = steps.value; };
    provider.onchange = () => { wanted = ''; level = ''; offered = []; updateEffort(); refresh(); offerSteps(); };
    offerSteps();
    refresh();
    refreshers.push(refresh);
    const choice = element('div', 'model-route-model');
    choice.append(picked, typed);
    if (helpers) {
      const field = element('label', 'h-field', 'Reasoning effort');
      field.append(effort);
      choice.append(field);
    }
    choice.append(steps, note);
    row.append(name, provider, choice);
    routes.append(row);
    routeControls[role] = { provider, model, steps, effort };
  }

  const selectedRoutes = () => Object.fromEntries(Object.entries(routeControls).map(([role, c]) => [role, {
    provider: c.provider.value, model: c.model.value, loop: c.steps.value,
    ...(helpers && c.effort.value ? { effort: c.effort.value } : {})
  }]));
  if (helpers) {
    const { saved = {} } = voice;
    const legacy = voice.codexEmbeddedAvailable === false ? await legacyThreadOptions(saved, current.routes.assistant) : null;
    const workflow = element('select', 'h-select');
    workflow.dataset.setting = 'helperMode';
    workflow.append(new Option('Mitosis', 'shadow'), new Option('Orchestrator', 'orchestrator'));
    workflow.value = saved.helperMode ?? 'shadow';
    const field = element('label', 'h-field', 'ChatGPT voice helper workflow');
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
    const showSteps = () => { routeControls.assistant.steps.hidden = workflow.value === 'orchestrator'; };
    workflow.onchange = showSteps;
    showSteps();
    const thinking = element('select', 'h-select');
    thinking.dataset.setting = 'thinking';
    thinking.append(new Option('Speaking model', 'speaker'), new Option('Helper model', 'route'));
    thinking.value = saved.thinking ?? 'speaker';
    const realtime = element('label', 'h-field', 'Who handles requests in API-key realtime calls');
    realtime.append(thinking);
    const node = element('div', 'settings-pane');
    node.append(field, explanation, routes, realtime);
    if (legacy) node.append(legacy.node);
    return { node, async save() {
      await call('models.save', { routes: selectedRoutes() });
      const next = { ...(await window.voice.settings()).saved, thinking: thinking.value };
      delete next.backendModel;
      legacy?.apply(next);
      if (workflow.value === 'shadow') delete next.helperMode;
      else next.helperMode = workflow.value;
      await window.voice.saveSettings(next);
    } };
  }

  // ----- providers: status, connection settings, sign-in, test
  const providers = element('section', 'model-providers');
  providers.append(element('h3', '', 'Providers'));
  const cards = {};
  const baseUrl = element('input', 'h-input');
  baseUrl.type = 'url';
  baseUrl.value = current.providers.openai.baseUrl;
  const apiKey = element('input', 'h-input');
  apiKey.type = 'password';
  apiKey.autocomplete = 'off';
  apiKey.placeholder = current.providers.openai.hasKey ? 'Key is set — leave blank to keep it, "-" to clear' : 'API key';
  const connection = () => ({ providers: { openai: { baseUrl: baseUrl.value, apiKey: apiKey.value } } });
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
        if (started.terminal) {
          leave();
          await runInTerminal(started.terminal, label + ' sign-in');
          notice('Finish signing in to ' + label + ' in the terminal panel, then reopen Settings.');
        } else result.textContent = 'Finish signing in in your browser, then press Check.';
      } catch (err) { result.textContent = err.message; }
    });
    signIn.hidden = true;
    const test = button('Test', async () => {
      test.disabled = true;
      result.dataset.ok = '';
      result.textContent = 'Testing…';
      try {
        if (kind === 'openai') await call('models.save', connection());
        const outcome = await call('models.test', { provider: kind, model: modelFor(kind) });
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
      const key = element('label', 'h-field', 'API key');
      key.append(apiKey);
      card.append(url, key);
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
  title.append(element('p', 'quiet', 'Which provider and model each job runs on.'), button('Check', check, 'h-button-quiet'));
  const node = element('div', 'settings-pane');
  node.append(title, routes, providers, cacheSection(), error);
  check();
  return {
    node,
    async save() {
      await call('models.save', { ...connection(),
        routes: selectedRoutes() });
      apiKey.value = '';
    },
  };
}

// ----- prompt caching: what the providers reused, per route and kind of request (counts only)
const percent = value => value == null ? '—' : Math.round(value * 100) + '%';
function cacheSection() {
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
