// The Models settings pane: which provider and model each role runs on, and for every provider what it
// needs before it can answer (sign-in, CLI, key), with a live status, a model list and a test.
import { button, call, commandList, element, notice } from './ui.mjs';

const ROLES = [['worker', 'Helpers', 'Do the assignment and use the tools']];
const PROVIDERS = [
  ['codex', 'Codex', 'Your signed-in ChatGPT account through the Codex app-server.'],
  ['claude', 'Claude', 'Your signed-in Claude Code CLI in print mode.'],
  ['openai', 'OpenAI-compatible endpoint', 'OpenAI, Anthropic’s compatible endpoint, or any server that speaks chat completions.'],
];

// Builds the pane for the settings dialog: { node, save }. `leave` closes the dialog when a
// sign-in has to continue in a terminal panel.
export async function modelsPane({ runInTerminal, leave }) {
  const current = await call('models.read');
  const error = element('p', 'error quiet h-notice h-bad');
  const lists = new Map();            // provider -> Promise of models
  const modelsOf = provider => {
    if (!lists.has(provider)) lists.set(provider, call('models.list', { provider }).catch(() => []));
    return lists.get(provider);
  };

  // ----- routes: provider and model per role
  const routes = element('section', 'model-routes');
  routes.append(element('h3', '', 'Routes'));
  const routeControls = {};
  for (const [role, label, hint] of ROLES) {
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
    const model = element('input', 'h-input');
    model.type = 'text';
    model.autocomplete = 'off';
    model.setAttribute('aria-label', label + ' model');
    model.value = current.routes[role].model;
    const options = element('datalist');
    options.id = 'models-' + role;
    model.setAttribute('list', options.id);
    const refresh = async () => {
      const kind = provider.value;
      model.placeholder = kind === 'openai' ? 'Model id (required)' : 'Provider default';
      const found = await modelsOf(kind);
      if (provider.value !== kind) return;
      options.replaceChildren(...found.filter(item => item.id).map(item => {
        const option = element('option', '', item.label === item.id ? '' : item.label);
        option.value = item.id;
        return option;
      }));
    };
    provider.onchange = () => { model.value = ''; refresh(); };
    refresh();
    row.append(name, provider, model, options);
    routes.append(row);
    routeControls[role] = { provider, model };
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
  const modelFor = kind => Object.values(routeControls).find(route => route.provider.value === kind && route.model.value.trim())?.model.value.trim() ?? '';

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
        if (kind === 'openai' && outcome.ok) { lists.delete('openai'); check(); }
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
  title.append(element('p', 'quiet', 'Which provider and model each role runs on.'), button('Check', check, 'h-button-quiet'));
  const node = element('div', 'settings-pane');
  node.append(title, routes, providers, cacheSection(), error);
  check();
  return {
    node,
    async save() {
      await call('models.save', { ...connection(),
        routes: Object.fromEntries(Object.entries(routeControls).map(([role, c]) => [role, { provider: c.provider.value, model: c.model.value }])) });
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
