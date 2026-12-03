// The settings dialog behind the cog: how the workspace looks, the voice and the models.
// Workspace appearance applies as you change it; the other panes are saved with Save.
import { DEFAULT_THEME } from './theme.mjs';
import { button, call, commandList, element, get, notice } from './ui.mjs';
import { attachScrollbar } from './scrollbar.mjs';
import { languageName } from './spelling.mjs';
import { modelsPane } from './models.mjs';
import { librariesPane } from './libraries-pane.mjs';
import { mcpPane, sharingPane } from './mcp-settings.mjs';
import { ACTIONS, DEFAULT_KEYS, MAX_BINDINGS, actionFor, bindingOf, isMac, layoutKeyName, refusal, resolveKeys, shown } from './keys.mjs';

const FONTS = [['serif', 'Serif'], ['sans', 'Sans-serif'], ['mono', 'Monospace']];

function labelled(text, control, hint) {
  const label = element('label', 'setting h-field', text);
  label.append(control);
  if (hint) label.append(element('span', 'quiet setting-hint', hint));
  return label;
}
function textInput(value = '', placeholder = '') {
  const input = element('input', 'h-input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.value = value ?? '';
  input.placeholder = placeholder;
  return input;
}
function textArea(value = '', placeholder = '') {
  const input = element('textarea', 'h-textarea');
  input.value = value ?? '';
  input.placeholder = placeholder;
  return input;
}
function selectInput(options, value) {
  const input = element('select', 'h-select');
  for (const [id, label] of options) {
    const option = element('option', '', label);
    option.value = id;
    input.append(option);
  }
  input.value = value ?? options[0][0];
  return input;
}
function checkbox(text, checked, hint) {
  const label = element('label', 'setting-check');
  const input = element('input');
  input.type = 'checkbox';
  input.checked = checked === true;
  const words = element('span', '', text);
  if (hint) words.append(element('span', 'quiet setting-hint', hint));
  label.append(input, words);
  return { label, input };
}

// ----- workspace: appearance, applied live
async function workspacePane({ current, preview }) {
  const node = element('div', 'settings-pane');
  let config = { ...current() };
  let timer;
  let pending = {};
  const status = element('p', 'error quiet h-notice h-bad');
  const push = patch => {
    config = { ...config, ...patch };
    pending = { ...pending, ...patch };
    // Only the look: the keys and how the window behaves are the Keys pane's, which may have
    // changed them since this pane read them (a stale voiceInput here would open the microphone).
    const { keys, layoutKey, wheelTurnsPages, voiceInput, globalTalk, ...look } = config;
    preview(look);
    clearTimeout(timer);
    timer = setTimeout(flush, 180);
  };
  async function flush() {
    clearTimeout(timer);
    const patch = pending;
    pending = {};
    if (!Object.keys(patch).length) return;
    try { status.textContent = ''; await call('workspace.configure', patch); }
    catch (err) { status.textContent = err.message; }
  }
  const setters = [];
  const slider = (label, key, min, max, step, show) => {
    const row = element('label', 'setting setting-range h-field', label);
    const input = element('input');
    input.type = 'range';
    Object.assign(input, { min, max, step });
    const output = element('output');
    const set = () => { input.value = config[key]; output.textContent = show(Number(input.value)); };
    input.oninput = () => { output.textContent = show(Number(input.value)); push({ [key]: Number(input.value) }); };
    setters.push(set);
    set();
    row.append(input, output);
    return row;
  };
  const picker = (label, key) => {
    const input = selectInput(FONTS, config[key]);
    input.onchange = () => push({ [key]: input.value });
    setters.push(() => { input.value = config[key]; });
    return labelled(label, input);
  };
  const toggle = (label, key) => {
    const box = checkbox(label, config[key]);
    box.input.onchange = () => push({ [key]: box.input.checked });
    setters.push(() => { box.input.checked = config[key]; });
    return box.label;
  };
  // The theme (built-in or the book's own) and the density: the whole look, page and widgets.
  const { themes = [], pending: offeredThemes = [] } = await call('theme.list').catch(() => ({}));
  const look = element('section', 'settings-group');
  const lookPair = element('div', 'settings-pair');
  const themeInput = selectInput((themes.length ? themes : [{ name: config.theme ?? DEFAULT_THEME }]).map(theme => [theme.name, theme.name + (theme.source === 'book' ? ' (this book)' : '')]), config.theme);
  themeInput.onchange = () => push({ theme: themeInput.value });
  setters.push(() => { themeInput.value = config.theme; });
  const densityInput = selectInput([['regular', 'Regular'], ['compact', 'Compact']], config.density ?? 'regular');
  densityInput.onchange = () => push({ density: densityInput.value });
  setters.push(() => { densityInput.value = config.density ?? 'regular'; });
  lookPair.append(labelled('Theme', themeInput), labelled('Density', densityInput));
  look.append(element('h3', '', 'Theme'), lookPair);
  // Themes an agent offered: they restyle everything, so each waits here for a yes or a no.
  for (const offered of offeredThemes) {
    const entry = element('div', 'h-stack-tight settings-entry');
    const row = element('div', 'h-row h-between');
    const text = element('span', 'h-text', offered.name + (offered.replaces ? ', replacing the ' + offered.replaces + ' theme of that name' : '') + ' · waiting for your approval');
    // Its stylesheet, to read before deciding.
    const sheet = element('details', 'disclosure h-disclosure');
    sheet.append(element('summary', '', 'View stylesheet'));
    sheet.addEventListener('toggle', async () => {
      if (!sheet.open || sheet.querySelector('pre')) return;
      try { sheet.append(element('pre', 'output', (await call('theme.read', { name: offered.name, pending: true })).css)); } catch (error) { notice(error); }
    });
    const approve = button('Approve', async () => {
      await call('theme.approve', { name: offered.name });
      if (![...themeInput.options].some(option => option.value === offered.name)) themeInput.add(new Option(offered.name + ' (this book)', offered.name));
      entry.remove();
      notice('Theme ' + offered.name + ' approved. Choose it under Theme to use it.');
    });
    const decline = button('Decline', async () => { await call('theme.decline', { name: offered.name }); entry.remove(); });
    const actions = element('span', 'h-row');
    actions.append(approve, decline);
    row.append(text, actions);
    entry.append(row, sheet);
    look.append(entry);
  }
  const layout = element('section', 'settings-group');
  layout.append(element('h3', '', 'Layout'), slider('Columns', 'columns', 1, 6, 1, value => String(value)));
  const type = element('section', 'settings-group');
  const fonts = element('div', 'settings-pair');
  fonts.append(picker('Text', 'font'), picker('Headings', 'headingFont'));
  type.append(element('h3', '', 'Type'), fonts,
    slider('Text size', 'fontSize', 11, 28, 1, value => value + ' px'),
    slider('Heading size', 'headingScale', 0.7, 1.6, 0.05, value => Math.round(value * 100) + '%'));
  const format = element('section', 'settings-group');
  const flags = element('div', 'settings-pair');
  flags.append(toggle('Justify text', 'justify'), toggle('Hyphenate', 'hyphenate'));
  format.append(element('h3', '', 'Formatting'),
    slider('Line height', 'lineHeight', 1.1, 2.2, 0.02, value => value.toFixed(2)),
    slider('Paragraph spacing', 'paragraphSpacing', 0, 2.5, 0.05, value => value.toFixed(2) + ' em'), flags);
  // Spelling: on or off, and the languages checked together while writing (kept with the book).
  const spelling = element('section', 'settings-group');
  const available = (await call('workspace.config').catch(() => ({}))).spellLanguagesAvailable ?? [];
  const chosen = element('ul', 'settings-list spelling-languages');
  const adder = element('select', 'h-select');
  const paintLanguages = () => {
    const languages = config.spellLanguages ?? [];
    chosen.replaceChildren(...languages.map(code => {
      const row = element('li', 'h-row h-between');
      row.append(element('span', '', languageName(code)), button('Remove', () => { push({ spellLanguages: (config.spellLanguages ?? []).filter(other => other !== code) }); paintLanguages(); }, 'h-button-quiet'));
      return row;
    }));
    if (!languages.length) chosen.append(element('li', 'quiet', 'The system language'));
    adder.replaceChildren(new Option('Add a language…', ''), ...available.filter(code => !languages.includes(code))
      .map(code => [languageName(code), code]).sort(([a], [b]) => a.localeCompare(b)).map(([name, code]) => new Option(name, code)));
    adder.disabled = languages.length >= 5;
    adder.setAttribute('aria-label', 'Add a spelling language');
  };
  adder.onchange = () => {
    if (!adder.value) return;
    push({ spellLanguages: [...(config.spellLanguages ?? []), adder.value] });
    paintLanguages();
  };
  setters.push(paintLanguages);
  paintLanguages();
  spelling.append(element('h3', '', 'Spelling'), toggle('Check spelling while writing', 'spellcheck'),
    element('div', 'setting h-field', 'Languages'), chosen, adder,
    element('p', 'quiet settings-note', 'Misspelled words are underlined while you write; right-click one for suggestions. A language’s dictionary is fetched from Google’s dictionary server the first time it is used.'));
  const folder = element('section', 'settings-group');
  folder.append(element('h3', '', 'Folder'), commandList('settings-actions',
    button('Open another workspace…', () => call('workspace.open').catch(notice)),
    button('Reset appearance', async () => {
      clearTimeout(timer);
      pending = {};
      try {
        config = await call('workspace.configure', { reset: true });
        preview(config);
        for (const set of setters) set();
      } catch (err) { status.textContent = err.message; }
    })));
  node.append(look, layout, type, format, spelling, folder, status,
    element('p', 'quiet settings-note', 'Changes here apply at once. The agent can change them too when you ask.'));
  return { node, live: true, close: flush };
}

// ----- keys: which keys run which action, and the key held to move and resize; applied live
async function keysPane({ current, preview }) {
  const node = element('div', 'settings-pane');
  let config = { ...current() };
  config.globalTalkStatus = (await call('workspace.config').catch(() => ({}))).globalTalkStatus ?? null;
  const status = element('p', 'error quiet h-notice h-bad');
  status.setAttribute('role', 'status');
  let capture = null;   // { action, stop } while the next key pressed becomes a binding
  const save = async patch => {
    try {
      status.textContent = '';
      const { keys = {}, layoutKey = 'auto', wheelTurnsPages = true, voiceInput = 'open', globalTalk = 'off' } = await call('workspace.configure', patch);
      // Which keys the system gave the global talk key is the host's to say.
      const { globalTalkStatus = null } = await call('workspace.config').catch(() => ({}));
      config = { ...config, keys, layoutKey, wheelTurnsPages, voiceInput, globalTalk, globalTalkStatus };
      preview({ keys, layoutKey, wheelTurnsPages, voiceInput, globalTalk });
    } catch (err) { status.textContent = err.message; }
    paint();
  };
  const label = action => ACTIONS.find(([id]) => id === action)[1];
  // One action's keys; the host stores only what differs from the defaults, so a later change of
  // a default reaches the book.
  const setKeys = (action, bindings) => save({ keys: { [action]: bindings } });
  const layoutInput = selectInput([
    ['auto', 'Automatic (' + layoutKeyName('auto') + ')'], ['ctrl', 'Ctrl'], ['alt', layoutKeyName('alt')], ['meta', layoutKeyName('meta')],
  ], config.layoutKey ?? 'auto');
  layoutInput.onchange = () => save({ layoutKey: layoutInput.value });
  const moving = element('section', 'settings-group');
  moving.append(element('h3', '', 'Moving and resizing'),
    labelled('Key held to move and resize', layoutInput, 'Held while dragging a block, a panel, a page number or the voice card, and while turning the wheel over a container. Automatic is Cmd on a Mac and Ctrl elsewhere.'));
  // How the window behaves, beside its keys.
  const wheelInput = Object.assign(document.createElement('input'), { type: 'checkbox', checked: config.wheelTurnsPages !== false });
  wheelInput.onchange = () => save({ wheelTurnsPages: wheelInput.checked });
  const wheelLabel = element('label', 'setting-check');
  wheelLabel.dataset.setting = 'wheelTurnsPages';
  wheelLabel.append(wheelInput, element('span', '', 'The wheel turns the page'));
  const voiceInput = selectInput([['open', 'Open through the call'], ['hold', 'Only while the talk key is held']], config.voiceInput ?? 'open');
  voiceInput.dataset.setting = 'voiceInput';
  voiceInput.onchange = () => save({ voiceInput: voiceInput.value });
  const voiceHint = element('p', 'quiet settings-note');
  const globalInput = selectInput([['off', 'Only in Adam’s window'], ['hold', 'Everywhere, while held'], ['toggle', 'Everywhere, each press turns it on or off']], config.globalTalk ?? 'off');
  globalInput.dataset.setting = 'globalTalk';
  globalInput.onchange = () => save({ globalTalk: globalInput.value });
  const globalHint = element('p', 'quiet settings-note');
  const behaving = element('section', 'settings-group');
  behaving.append(element('h3', '', 'Behaviour'), wheelLabel,
    element('p', 'quiet settings-note', 'Over a part of the page that does not scroll by itself. Off, the page turns only by its numbers and the keys.'),
    labelled('Microphone in a voice call', voiceInput), voiceHint,
    labelled('Where the talk key works', globalInput), globalHint);
  const list = element('ul', 'settings-list key-bindings');
  const shortcuts = element('section', 'settings-group');
  function listen(action, control) {
    capture?.stop();
    control.textContent = 'Press the keys… (Esc to cancel)';
    status.textContent = '';
    const onKey = event => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') { capture.stop(); paint(); return; }
      const binding = bindingOf(event);
      if (!binding) return;   // only modifiers so far
      capture.stop();
      const keys = resolveKeys(config.keys);
      const owner = actionFor(keys, binding);
      const why = refusal(binding) || (owner && owner !== action ? shown(binding) + ' is the key of “' + label(owner) + '”. Remove it there first.' : '');
      if (why) { status.textContent = why; paint(); return; }
      if (owner === action) { paint(); return; }
      setKeys(action, [...keys[action], binding]);
    };
    window.addEventListener('keydown', onKey, true);
    capture = { action, stop: () => { window.removeEventListener('keydown', onKey, true); capture = null; } };
  }
  function paint() {
    const keys = resolveKeys(config.keys);
    layoutInput.value = config.layoutKey ?? 'auto';
    wheelInput.checked = config.wheelTurnsPages !== false;
    voiceInput.value = config.voiceInput ?? 'open';
    globalInput.value = config.globalTalk ?? 'off';
    const given = config.globalTalkStatus;
    globalHint.textContent = (config.globalTalk ?? 'off') === 'off' ? 'Everywhere means while another program has the keyboard too. The key is then taken from every other program.'
      : given?.detail ? given.detail
      : given?.refused?.length ? 'The system would not give ' + given.refused.join(', ') + ' (another program has it, or this desktop does not allow global keys). Choose another talk key below.'
      : config.globalTalk === 'hold' ? 'Held outside Adam, the microphone closes about a third of a second after you let go. If it closes while you still hold the key, this desktop does not repeat a held global key: choose the other way.'
      : 'Each press outside Adam turns the microphone on or off. In Adam’s own window the key is taken the same way.';
    const talk = keys.talk.map(binding => shown(binding)).join(' or ');
    voiceHint.textContent = !talk ? 'The talk action has no key: give it one below, or the microphone cannot be opened by a key.'
      : config.voiceInput === 'hold' ? 'A call starts muted. Hold ' + talk + ' while you speak; let go and it is muted again.'
      : 'When you have muted the microphone, holding ' + talk + ' opens it for as long as you hold.';
    list.replaceChildren(...ACTIONS.map(([action, name]) => {
      const row = element('li', 'h-row h-between');
      row.dataset.action = action;
      const bound = element('span', 'h-row');
      for (const binding of keys[action]) {
        const chip = button(shown(binding) + '  ×', () => setKeys(action, keys[action].filter(other => other !== binding)), 'h-button-quiet key-binding');
        chip.dataset.binding = binding;
        chip.title = 'Remove ' + shown(binding);
        chip.setAttribute('aria-label', 'Remove ' + shown(binding) + ' from ' + name);
        bound.append(chip);
      }
      if (!keys[action].length) bound.append(element('span', 'quiet', 'No key'));
      const add = button('Add…', () => listen(action, add), 'h-button-quiet key-add');
      add.disabled = keys[action].length >= MAX_BINDINGS;
      add.setAttribute('aria-label', 'Add a key for ' + name);
      bound.append(add);
      row.append(element('span', '', name), bound);
      return row;
    }));
  }
  paint();
  shortcuts.append(element('h3', '', 'Shortcuts'), list, commandList('settings-actions',
    button('Reset keys', () => { capture?.stop(); return save({ keys: Object.fromEntries(ACTIONS.map(([action]) => [action, [...DEFAULT_KEYS[action]]])), layoutKey: 'auto' }); })));
  node.append(moving, behaving, shortcuts, status,
    element('p', 'quiet settings-note', 'Changes here apply at once and are kept with the book. An action can have up to ' + MAX_BINDINGS + ' keys. ' +
      (isMac() ? 'Copy, paste, cut and select all keep their own keys.' : 'Copy, paste, cut and select all keep their own keys, and in a terminal the search key needs Shift added.')));
  return { node, live: true, close: () => capture?.stop() };
}

// ----- voice: what the realtime voice and the helper behind it run with
async function voicePane() {
  const node = element('div', 'settings-pane');
  if (!window.voice?.settings) {
    node.append(element('p', 'quiet', 'The voice service is unavailable in this window.'));
    return { node, live: true };
  }
  const { saved = {}, voices = [], defaultVoice, memoryLimits: limits } = await window.voice.settings();
  const voice = selectInput([['', defaultVoice ? 'Default (' + defaultVoice + ')' : 'Default'], ...voices.map(name => [name, name])], saved.voice ?? '');
  const autoStart = checkbox('Start voice when Adam opens', saved.autoStart !== false);
  const greeting = checkbox('Greet when a call starts', saved.greetingEnabled);
  const transcripts = checkbox('Show transcripts in the activity log', saved.showTranscripts);
  const continuity = checkbox('Remember across calls', saved.memory !== false, 'Keeps the conversation and the assistant’s notes in this workspace and starts each call from them.');
  // How much of the memory a call starts with. The limits and defaults come from the host.
  const limit = Object.fromEntries((limits ?? [['historyItems', 12, 1, 40], ['historyChars', 1200, 100, 4000], ['briefingTurns', 30, 0, 200], ['briefingChars', 6000, 1000, 24000]])
    .map(([key, fallback, min, max]) => [key, { fallback, min, max }]));
  const amount = key => {
    const input = textInput(saved[key] ?? limit[key].fallback);
    input.type = 'number';
    Object.assign(input, { min: limit[key].min, max: limit[key].max });
    return input;
  };
  const range = key => limit[key].min.toLocaleString() + ' to ' + limit[key].max.toLocaleString();
  const historyItems = amount('historyItems');
  const historyChars = amount('historyChars');
  const briefingTurns = amount('briefingTurns');
  const briefingChars = amount('briefingChars');
  const replay = element('div', 'settings-pair');
  replay.append(labelled('Spoken turns replayed to the voice', historyItems, range('historyItems') + '. What the speaking model hears of earlier calls.'),
    labelled('Characters per replayed turn', historyChars, range('historyChars') + '. The replay stops at about 8,000 tokens in all.'));
  const brief = element('div', 'settings-pair');
  brief.append(labelled('Recent entries in the helper’s briefing', briefingTurns, range('briefingTurns') + '. Things said or done, newest kept.'),
    labelled('Briefing size in characters', briefingChars, range('briefingChars') + '. Notes, recent entries and a workspace snapshot.'));
  const history = element('div', 'settings-memory');
  history.append(replay, brief);
  const syncHistory = () => { history.hidden = !continuity.input.checked; };
  continuity.input.addEventListener('change', syncHistory);
  syncHistory();
  const call_ = element('section', 'settings-group');
  call_.append(element('h3', '', 'Call'), labelled('Voice', voice), autoStart.label, greeting.label, transcripts.label, continuity.label, history);

  const backendModel = textInput(saved.backendModel, 'Codex default');
  const backendEffort = selectInput([['', 'Default'], ['minimal', 'Minimal'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], saved.backendEffort ?? '');
  if (saved.backendEffort && backendEffort.value !== saved.backendEffort) {
    const option = element('option', '', saved.backendEffort);
    option.value = saved.backendEffort;
    backendEffort.append(option);
    backendEffort.value = saved.backendEffort;
  }
  const helperPair = element('div', 'settings-pair');
  helperPair.append(labelled('Model', backendModel), labelled('Reasoning effort', backendEffort));
  const helperInstructions = textArea(saved.realtimeStartInstructions, 'Built-in helper instructions');
  const helper = element('section', 'settings-group');
  helper.append(element('h3', '', 'Helper'),
    element('p', 'quiet settings-note', 'The model behind the voice. It answers, uses the workspace tools and writes what the voice speaks.'),
    helperPair,
    labelled('Instructions', helperInstructions, 'Replaces the built-in helper instructions. The tool guide is always added.'));

  const model = textInput(saved.model, 'Realtime default');
  const prompt = textArea(saved.prompt, 'Realtime default');
  const endInstructions = textArea(saved.realtimeEndInstructions);
  const baseInstructions = textArea(saved.baseInstructions);
  const developerInstructions = textArea(saved.developerInstructions);
  const handoff = selectInput([['', 'Default'], ['thinking', 'Thinking'], ['commentary', 'Commentary'], ['bemTags', 'Channel tags']], saved.codexResponseHandoffMode ?? '');
  const filler = selectInput([['', 'Default'], ['on', 'On'], ['off', 'Off']],
    saved.delegationAckFiller === true ? 'on' : saved.delegationAckFiller === false ? 'off' : '');
  const startupContext = checkbox('Include startup context', saved.includeStartupContext);
  const reasoningStatus = checkbox('Report helper reasoning status', saved.backendReasoningStatus);
  const flushTail = checkbox('Flush the transcript tail when a call ends', saved.flushTranscriptTailOnSessionEnd);
  const advancedPair = element('div', 'settings-pair');
  advancedPair.append(labelled('Handoff mode', handoff), labelled('Filler line while the helper works', filler));
  const advanced = element('details', 'settings-group settings-advanced');
  advanced.append(element('summary', '', 'Advanced'),
    labelled('Realtime model', model),
    labelled('Voice prompt', prompt, 'What the speaking model is told about itself.'),
    labelled('Instructions at call end', endInstructions),
    labelled('Helper base instructions', baseInstructions),
    labelled('Helper developer instructions', developerInstructions),
    advancedPair, startupContext.label, reasoningStatus.label, flushTail.label);
  // What the assistant has stored about this workspace, for the user to see and remove.
  const remembered = element('section', 'settings-group');
  async function loadMemory() {
    const { notes, turns, since, capacity } = await call('memory.summary');
    const list = element('ul', 'rows');
    for (const note of notes) {
      const line = element('li', 'row row-pair');
      line.dataset.allowed = 'true';
      line.append(element('span', 'row-name', note.text), commandList('settings-actions',
        button('Remove', () => call('memory.forget', { id: note.id }).then(loadMemory).catch(notice))));
      list.append(line);
    }
    remembered.replaceChildren(element('h3', '', 'Memory'),
      element('p', 'quiet settings-note', (turns ? turns.toLocaleString() + ' things said or done are stored from earlier calls, since ' + new Date(since).toLocaleDateString() + '.' : 'No earlier conversation is stored.')
        + (capacity ? ' The workspace keeps up to ' + capacity.turns.toLocaleString() + ' entries of ' + capacity.turnChars.toLocaleString() + ' characters and ' + capacity.notes + ' notes of ' + capacity.noteChars + '; the oldest entries are dropped first.' : '')),
      notes.length ? list : element('p', 'quiet', 'The assistant has saved no notes yet.'),
      commandList('settings-actions',
        button('Clear conversation', () => call('memory.clear', { what: 'history' }).then(loadMemory).catch(notice)),
        button('Clear everything', () => call('memory.clear', { what: 'all' }).then(loadMemory).catch(notice))));
  }
  await loadMemory().catch(() => remembered.replaceChildren());
  node.append(call_, remembered, helper, advanced, element('p', 'quiet settings-note', 'Voice settings take effect on the next call.'));
  return {
    node,
    async save() {
      // Start from what is stored so settings this pane does not show are kept.
      const next = { ...saved };
      const text = { voice: voice.value, backendModel: backendModel.value, backendEffort: backendEffort.value,
        realtimeStartInstructions: helperInstructions.value, model: model.value, prompt: prompt.value,
        realtimeEndInstructions: endInstructions.value, baseInstructions: baseInstructions.value,
        developerInstructions: developerInstructions.value, codexResponseHandoffMode: handoff.value };
      for (const [key, value] of Object.entries(text)) {
        if (value.trim()) next[key] = value.trim();
        else delete next[key];
      }
      // An explicitly empty voice prompt is a setting of its own; keep it unless text replaces it.
      if (!prompt.value.trim() && saved.prompt === '') next.prompt = '';
      if (filler.value) next.delegationAckFiller = filler.value === 'on';
      else delete next.delegationAckFiller;
      if (autoStart.input.checked) delete next.autoStart;
      else next.autoStart = false;
      Object.assign(next, { greetingEnabled: greeting.input.checked, showTranscripts: transcripts.input.checked,
        includeStartupContext: startupContext.input.checked,
        backendReasoningStatus: reasoningStatus.input.checked, flushTranscriptTailOnSessionEnd: flushTail.input.checked });
      delete next.continuityEnabled;
      if (continuity.input.checked) {
        delete next.memory;
        Object.assign(next, { historyItems: Number(historyItems.value), historyChars: Number(historyChars.value),
          briefingTurns: Number(briefingTurns.value), briefingChars: Number(briefingChars.value) });
      }
      else next.memory = false;
      await window.voice.saveSettings(next);
      Object.keys(saved).forEach(key => delete saved[key]);
      Object.assign(saved, next);
    },
  };
}

// ----- secrets: the wallet. Values go in here and never come back out.
const SECRET_KINDS = [['api-key', 'API key'], ['token', 'Access token'], ['login', 'Username and password']];
async function secretsPane() {
  const node = element('div', 'settings-pane');
  const status = element('p', 'error quiet h-notice h-bad');
  const guard = fn => async () => { status.textContent = ''; try { await fn(); } catch (err) { status.textContent = err.message; } };
  function editor(credential, done) {
    const box = element('section', 'settings-group wallet-editor');
    const name = textInput(credential?.name, 'GitHub token');
    const kind = selectInput(SECRET_KINDS, credential?.kind ?? 'api-key');
    const username = textInput(credential?.username);
    const secret = textInput('', credential ? 'Leave blank to keep the stored value' : '');
    secret.type = 'password';
    secret.autocomplete = 'new-password';
    const allow = textArea((credential?.allow ?? []).join('\n'), 'browser:https://github.com\napi:github\nprogram:open-issues\nshell');
    const userRow = labelled('Username', username);
    const sync = () => { userRow.hidden = kind.value !== 'login'; };
    kind.onchange = sync;
    sync();
    const pair = element('div', 'settings-pair');
    pair.append(labelled('Name', name), labelled('Kind', kind));
    box.append(element('h3', '', credential ? 'Replace ' + credential.name : 'New credential'), pair, userRow,
      labelled(kind.value === 'login' ? 'Password' : 'Secret', secret),
      labelled('May be used by', allow, 'One per line: browser:https://host for signing in on that site, api:<connection>, program:<program>, or shell for commands.'),
      commandList('settings-actions', button('Cancel', done), button(credential ? 'Replace' : 'Add', guard(async () => {
        await call('wallet.save', { ...(credential ? { id: credential.id } : {}), name: name.value, kind: kind.value, username: kind.value === 'login' ? username.value : '',
          ...(secret.value ? { secret: secret.value } : {}), allow: allow.value.split(/[\n,]+/).map(use => use.trim()).filter(Boolean) });
        secret.value = '';
        await load();
      }))));
    return box;
  }
  // Sign-ins typed into the embedded browser, saved as logins of their site. Off by default.
  function saveLogins(options) {
    const box = checkbox('Save sign-ins from the embedded browser', options.saveLogins === true,
      'When you sign in on a site in a browser panel, the account name and password are saved here as a login of that site, and updated when they change. They are used for that site only.');
    box.input.onchange = guard(async () => { await call('wallet.setOptions', { saveLogins: box.input.checked }); });
    return box.label;
  }
  async function load() {
    const [{ protection, credentials }, options] = await Promise.all([call('wallet.list'), call('wallet.options')]);
    const list = element('ul', 'rows');
    for (const credential of credentials) {
      const line = element('li', 'row wallet-row');
      line.dataset.allowed = 'true';
      const what = element('span', 'row-name', credential.name);
      const tools = commandList('settings-actions',
        button('Replace', () => node.replaceChildren(editor(credential, () => load().catch(notice)), status)),
        button('Remove', guard(async () => { await call('wallet.remove', { id: credential.id }); await load(); })));
      line.append(what, element('span', 'access-state', SECRET_KINDS.find(([id]) => id === credential.kind)?.[1] ?? credential.kind),
        element('span', 'quiet row-detail', [credential.username, credential.site ? 'site ' + credential.site : credential.allow.join(', ') || 'not allowed anywhere yet'].filter(Boolean).join(' · ')), tools);
      list.append(line);
    }
    const group = element('section', 'settings-group');
    group.append(element('h3', '', 'Secrets Wallet'),
      element('p', 'quiet settings-note', 'API keys, tokens and logins that Adam supplies at runtime. Agents see names only; values are kept out of chat, logs and widgets. '
        + (protection === 'os-keyring' ? 'Values are encrypted with your system keyring.' : 'No system keyring was found, so values are protected only by the file’s permissions.')),
      credentials.length ? list : element('p', 'quiet', 'No credentials yet.'),
      saveLogins(options),
      commandList('settings-actions', button('Add credential', () => node.replaceChildren(editor(null, () => load().catch(notice)), status))));
    node.replaceChildren(group, status);
  }
  await load();
  return { node, live: true };
}

// ----- connections: API contracts drafted by agents, and the programs that call them
async function connectionsPane() {
  const node = element('div', 'settings-pane');
  const status = element('p', 'error quiet h-notice h-bad');
  const guard = fn => async () => { status.textContent = ''; try { await fn(); await load(); } catch (err) { status.textContent = err.message; } };
  async function load() {
    const { apis, programs } = await call('api.list');
    // Outside feeds: what was live is reconnected at startup; what you switched off stays off.
    const linked = await call('connections.list');
    const feeds = element('section', 'settings-group');
    feeds.append(element('h3', '', 'Sources'),
      element('p', 'quiet settings-note', 'Feeds, mailboxes, CI and connectors the workspace is connected to. Live ones reconnect when Adam starts; one you disconnect stays off until you reconnect it. A connector is a command the book runs itself to fetch something: it runs only once you have approved it here.'));
    for (const connection of linked) {
      const card = element('article', 'entry');
      const head = element('header');
      const connector = connection.kind === 'command';
      const state = element('span', 'entry-state', { connected: connector ? (connection.running ? 'Running' : 'Waiting for its next run') : 'Connected', degraded: 'Folder missing',
        disconnected: 'Disconnected', failed: 'Needs attention', unapproved: 'Needs your approval' }[connection.status] ?? connection.status);
      if (connection.status !== 'disconnected') state.dataset.ready = String(connection.status === 'connected');
      head.append(element('h4', '', connection.id), state);
      const when = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      card.append(head, element('p', 'quiet', [connector ? 'connector' : connection.kind, connection.url ?? connection.path,
        connector && connection.every ? 'every ' + (connection.every % 60 ? connection.every + ' s' : connection.every / 60 + ' min') : '', connection.sourceId].filter(Boolean).join(' · ')));
      if (connector) {
        // What it runs and what it is given, in full: this is what the approval is for.
        card.append(element('pre', 'shell-command', connection.command),
          element('p', 'quiet', [connection.credentials?.length ? 'Given from the wallet: ' + connection.credentials.join(', ') : 'Given nothing from the wallet',
            connection.lastRun ? 'last ended ' + when(connection.lastRun.at) : '', connection.nextRun ? 'next run ' + when(connection.nextRun) : ''].filter(Boolean).join(' · ')));
      }
      card.append(...(connection.error ? [element('p', 'result', connection.error)] : []),
        commandList('settings-actions',
          ...(connection.status === 'unapproved' ? [button('Approve and run', guard(() => call('connections.approve', { id: connection.id })), 'primary')] : []),
          ...(connector && connection.processId && (connection.running || connection.lastRun) ? [button('Show output', guard(() => call('shell.show', { processId: connection.processId })))] : []),
          connection.status === 'connected'
            ? button('Disconnect', guard(() => call('connections.disconnect', { id: connection.id })))
            : connection.status === 'unapproved' ? '' : button(connection.status === 'disconnected' ? 'Reconnect' : 'Try again', guard(() => call('connections.reconnect', { id: connection.id }))),
          button('Remove', guard(() => call('connections.remove', { id: connection.id })))));
      const failure = card.querySelector('.result');
      if (failure) failure.dataset.ok = 'false';
      feeds.append(card);
    }
    if (!linked.length) feeds.append(element('p', 'quiet h-empty', 'None yet. Ask the assistant to follow a feed, your mail or CI.'));
    const contracts = element('section', 'settings-group');
    contracts.append(element('h3', '', 'API contracts'),
      element('p', 'quiet settings-note', 'Drafted by an agent from a browser session’s recorded traffic. Review a contract before approving it: programs can only call what it lists.'));
    for (const api of apis) {
      const card = element('article', 'entry');
      const head = element('header');
      const state = element('span', 'entry-state', api.status === 'approved' ? 'Approved' : 'Draft, needs review');
      state.dataset.ready = String(api.status === 'approved');
      head.append(element('h4', '', api.name), state);
      const auth = api.auth.type === 'none' ? 'no authentication' : api.auth.type + ' with wallet credential “' + api.auth.credential + '”';
      const review = element('details', 'disclosure h-disclosure');
      const rows = element('ul', 'rows');
      for (const endpoint of api.endpoints) {
        const line = element('li', 'row');
        line.dataset.allowed = 'true';
        line.append(element('span', 'row-name', endpoint.id), element('span', 'quiet', endpoint.method),
          element('span', 'quiet row-detail', endpoint.path + (endpoint.query.length ? ' ?' + endpoint.query.join('&') : '') + (endpoint.description ? ' · ' + endpoint.description : '')));
        rows.append(line);
      }
      review.append(element('summary', 'quiet', api.endpoints.length + ' endpoints'), rows);
      card.append(head, element('p', 'quiet', api.baseUrl + ' · ' + auth), review, commandList('settings-actions',
        button(api.status === 'approved' ? 'Unapprove' : 'Approve', guard(() => call('api.approve', { id: api.id, approved: api.status !== 'approved' }))),
        button('Remove', guard(() => call('api.remove', { id: api.id })))));
      contracts.append(card);
    }
    if (!apis.length) contracts.append(element('p', 'quiet h-empty', 'None yet. Ask the assistant to draft one after using a web app in a browser panel.'));
    const progs = element('section', 'settings-group');
    progs.append(element('h3', '', 'Utilities'),
      element('p', 'quiet settings-note', 'Reusable workflows over an approved contract: inputs, one or more calls, a result. Read-only ones are ready when the contract is approved; one that changes data waits for your approval. Adam makes the requests and takes the credential from the wallet.'));
    for (const program of programs) {
      const card = element('article', 'entry');
      const head = element('header');
      const changes = program.permissions?.changesData === true;
      const state = element('span', 'entry-state', program.status === 'enabled' ? (changes ? 'Approved' : 'Ready') : changes ? 'Changes data, needs your approval' : 'Waiting for its contract');
      state.dataset.ready = String(program.status === 'enabled');
      head.append(element('h4', '', program.name), state);
      const last = program.lastRun ? 'Last run ' + new Date(program.lastRun.at).toLocaleString() + (program.lastRun.ok ? ' · ok' + (program.lastRun.entries != null ? ' · ' + program.lastRun.entries + ' entries' : '') : ' · failed: ' + program.lastRun.error) : 'Not run yet';
      const result = element('p', 'result', last);
      if (program.lastRun) result.dataset.ok = String(program.lastRun.ok);
      const calls = (program.steps ?? [{ call: program.call }]).map(step => step.call).join(' → ');
      const inputs = (program.inputs ?? []).map(input => input.name + (input.required ? '' : '?')).join(', ');
      card.append(head, ...(program.description ? [element('p', 'quiet', program.description)] : []),
        element('p', 'quiet', [program.api + ' › ' + calls, inputs ? 'inputs: ' + inputs : 'no inputs', (program.permissions?.methods ?? []).join(', '),
          program.permissions?.credential ? 'uses “' + program.permissions.credential + '”' : '', program.schedule ? 'cron ' + program.schedule.cron + ' (UTC)' : 'on demand',
          program.sourceId ? 'publishes to ' + program.sourceId : ''].filter(Boolean).join(' · ')), result, commandList('settings-actions',
        button(program.status === 'enabled' ? (changes ? 'Withdraw approval' : 'Disable') : changes ? 'Approve' : 'Enable', guard(() => call('program.enable', { id: program.id, enabled: program.status !== 'enabled' }))),
        ...(program.status === 'enabled' && !(program.inputs ?? []).some(input => input.required) ? [button('Run now', guard(() => call('program.run', { id: program.id })))] : []),
        button('Remove', guard(() => call('program.remove', { id: program.id })))));
      progs.append(card);
    }
    if (!programs.length) progs.append(element('p', 'quiet h-empty', 'None yet.'));
    // Triggers: a connector event that wakes the assistant. Each has its own switch.
    const { triggers, history, approved } = await call('trigger.list');
    const wake = element('section', 'settings-group');
    wake.append(element('h3', '', 'Triggers'),
      element('p', 'quiet settings-note', 'When a connector changes and a trigger matches, Adam starts an assistant turn if the workspace is idle, or hands the signal to the turn or call already running.'));
    for (const trigger of triggers) {
      const card = element('article', 'entry');
      const head = element('header');
      const state = element('span', 'entry-state', trigger.enabled ? 'On' : 'Off');
      state.dataset.ready = String(trigger.enabled);
      head.append(element('h4', '', trigger.name), state);
      const when = [trigger.on.join(' or ') + ' in ' + trigger.sourceId,
        ...trigger.where.map(clause => clause.field + (clause.equals !== undefined ? ' is ' + JSON.stringify(clause.equals) : ' contains “' + clause.contains + '”'))].join(' · ');
      const last = history.find(item => item.triggerId === trigger.id);
      card.append(head, element('p', 'quiet', when), element('p', 'quiet', 'Then: ' + trigger.instruction),
        ...(last ? [element('p', 'result', 'Last: ' + last.outcome + (last.detail ? ' · ' + last.detail : '') + ' · ' + new Date(last.at).toLocaleString())] : []),
        commandList('settings-actions',
          button(trigger.enabled ? 'Turn off' : 'Turn on', guard(() => call('trigger.enable', { id: trigger.id, enabled: !trigger.enabled }))),
          button('Remove', guard(() => call('trigger.remove', { id: trigger.id })))));
      wake.append(card);
    }
    if (!triggers.length) wake.append(element('p', 'quiet', approved.length ? 'None yet.' : 'None yet. A trigger needs a connected feed, mailbox, CI or an enabled program to watch.'));
    if (approved.length) {
      const name = textInput('', 'New mail from the team');
      const source = selectInput(approved.map(id => [id, id]));
      const contains = textInput('', 'optional, e.g. subject:urgent');
      const instruction = textArea('', 'What the assistant should do when it fires');
      const pair = element('div', 'settings-pair');
      pair.append(labelled('Name', name), labelled('Connector', source));
      const adder = element('details', 'disclosure h-disclosure');
      adder.append(element('summary', 'quiet', 'Add a trigger'), pair, labelled('Only when a field contains', contains, 'Written as field:text. Leave empty for every new entry.'),
        labelled('Instruction', instruction), commandList('settings-actions', button('Add', guard(() => {
          const [field, ...rest] = contains.value.split(':');
          return call('trigger.save', { id: name.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40), name: name.value, sourceId: source.value,
            where: contains.value.trim() ? [{ field: field.trim(), contains: rest.join(':').trim() }] : [], instruction: instruction.value });
        }))));
      wake.append(adder);
    }
    // Other agent hosts whose sessions the book follows (host/ahp-follow.cjs): Adam only listens.
    const followed = await call('sessions.hosts').catch(() => ({ hosts: [] }));
    const hosts = element('section', 'settings-group');
    hosts.append(element('h3', '', 'Agent hosts'),
      element('p', 'quiet settings-note', 'Other agent hosts whose sessions this book follows, such as Harness2 for a repository. Their sessions appear under Processes and in the journal as session signals; the voice tells you when one waits for your approval. Adam only listens there.'));
    for (const host of followed.hosts) {
      const card = element('article', 'entry');
      const head = element('header');
      const state = element('span', 'entry-state', { following: 'Following', connecting: 'Connecting', waiting: 'Not reachable, trying again', closed: 'Off' }[host.state] ?? host.state);
      state.dataset.ready = String(host.state === 'following');
      head.append(element('h4', '', host.name), state);
      card.append(head, element('p', 'quiet', [host.socket, host.state === 'following' ? host.sessions + (host.sessions === 1 ? ' session' : ' sessions') : host.detail].filter(Boolean).join(' · ')),
        element('p', 'quiet', host.wake ? 'Wakes the assistant when a session there waits for you or ends.' : 'Does not wake the assistant.'),
        commandList('settings-actions',
          button(host.wake ? 'Stop waking' : 'Wake the assistant', guard(() => call('sessions.host.wake', { name: host.name, wake: !host.wake }))),
          button('Remove', guard(() => call('sessions.host.remove', { name: host.name })))));
      hosts.append(card);
    }
    if (!followed.hosts.length) hosts.append(element('p', 'quiet', 'None yet.'));
    // What the assistant was last woken for by a flagged session (host/wake-listener.cjs).
    const woken = history.find(item => item.triggerId === 'sessions');
    if (woken) hosts.append(element('p', 'result', 'Last waking: ' + woken.outcome + (woken.detail ? ' · ' + woken.detail : '') + ' · ' + new Date(woken.at).toLocaleString()));
    {
      const name = textInput('', 'harness');
      const where = textInput('', '/path/to/the/repository, or the path of an AHP socket');
      const pair = element('div', 'settings-pair');
      pair.append(labelled('Name', name), labelled('Repository or socket', where, 'A repository folder is taken as one Harness2 hosts; a path ending in .sock as the socket itself.'));
      const adder = element('details', 'disclosure h-disclosure');
      adder.append(element('summary', 'quiet', 'Follow a host'), pair, commandList('settings-actions', button('Follow', guard(() => {
        const path = where.value.trim();
        return call('sessions.host.add', { name: name.value.trim(), ...(/\.sock(et)?$/.test(path) ? { socket: path } : { worktree: path }) });
      }))));
      hosts.append(adder);
    }
    // Started with ADAM_REHEARSE: a made-up session through the real journal, for trying things by hand.
    if (followed.rehearsal) hosts.append(commandList('settings-actions', button('Rehearse a session', guard(() => call('dev.rehearse', {}))),
      button('Rehearse, waking the assistant', guard(() => call('dev.rehearse', { wake: true })))));
    node.replaceChildren(feeds, contracts, progs, wake, hosts, status);
  }
  await load();
  return { node, live: true };
}

// ----- access: what the voice assistant and dispatched helpers can do, read from the host
async function accessPane() {
  const node = element('div', 'settings-pane');
  // Whether agents may run local commands through Adam. Applies at once.
  const MODE_LABELS = { ask: 'Ask me for each command', allow: 'Allow', off: 'Off' };
  async function permissionsGroup() {
    const { commands, options } = await call('permissions.read');
    const group = element('section', 'settings-group access-permissions');
    const pair = element('div', 'settings-pair');
    for (const [who, label] of [['voice', 'Voice assistant'], ['worker', 'Dispatched helpers']]) {
      const input = selectInput(options[who].map(mode => [mode, MODE_LABELS[mode]]), commands[who]);
      input.onchange = async () => {
        try { await call('permissions.set', { commands: { [who]: input.value } }); await load(); }
        catch (err) { notice(err); }
      };
      pair.append(labelled(label, input));
    }
    group.append(element('h3', '', 'Local commands'),
      element('p', 'quiet settings-note', 'Commands an agent runs through Adam appear in a shell widget on the canvas, where you can follow them, type into them and stop them.'), pair);
    return group;
  }
  const load = async () => {
    const [permissions, ...reports] = await Promise.all([permissionsGroup(), ...['voice', 'worker'].map(agent => call('access.report', { agent }))]);
    node.replaceChildren(permissions, ...reports.map(card), commandList('settings-actions', button('Refresh', () => load().catch(notice))));
  };
  const row = (label, state, detail) => {
    const line = element('li', 'row');
    line.dataset.allowed = String(Boolean(state));
    line.append(element('span', 'row-name', label), element('span', 'access-state', state ? 'Allowed' : 'Not allowed'));
    if (detail) line.append(element('span', 'quiet row-detail', detail));
    return line;
  };
  const permission = value => [value?.permitted === true, value?.permitted ? [value.scope, value.via].filter(Boolean).join(' · ') : value?.why];
  function card(report) {
    const section = element('section', 'settings-group access-card');
    const list = element('ul', 'rows');
    const canvas = Object.entries({ read: 'read', write: 'write', widgets: 'widgets', panels: 'panels', appearance: 'appearance' })
      .filter(([key]) => report.canvas[key]).map(([, word]) => word);
    list.append(
      row('Canvas', canvas.length > 0, canvas.join(', ')),
      row('Read files', ...permission(report.files?.read)),
      row('Create files', ...permission(report.files?.create)),
      row('Edit files', ...permission(report.files?.edit)),
      row('Own shell', ...permission(report.commands)),
      row('Commands in a shell widget', report.shell?.permitted === true, report.shell?.permitted
        ? (report.shell.approval === 'none' ? 'runs without asking' : report.shell.approval) : report.shell?.why),
      row('Network', ...permission(report.network)),
      row('Connect outside feeds', report.connections.manage, report.connections.manage ? report.connections.kinds.join(', ') : ''),
      row('Dispatch work', report.dispatch),
      row('Switch, lock or import books', report.books?.switch?.permitted === true, report.books?.switch?.why ?? ''),
      row('MCP server tools', (report.mcpTools ?? []).some(tool => tool.permitted), (report.mcpTools ?? []).length
        ? (report.mcpTools ?? []).filter(tool => tool.permitted).length + ' of ' + report.mcpTools.length + ' · ' + report.mcpTools.map(tool => tool.tool + (tool.permitted ? '' : ' (off)')).join(', ')
        : 'No MCP servers connected (Settings, MCP)'));
    const sources = element('ul', 'rows');
    for (const source of report.sources) {
      const line = element('li', 'row');
      line.dataset.allowed = String(source.available);
      const can = [source.read && 'read', source.subscribe && 'subscribe'].filter(Boolean).join(', ') || 'no access';
      line.append(element('span', 'row-name', source.sourceId), element('span', 'access-state', source.status),
        element('span', 'quiet row-detail', [can, source.error, source.warning].filter(Boolean).join(' · ')));
      sources.append(line);
    }
    const tools = element('details', 'disclosure h-disclosure');
    const missing = report.tools.filter(tool => !tool.available);
    tools.append(element('summary', 'quiet', report.tools.length + ' tools' + (missing.length ? ' · ' + missing.length + ' unavailable' : '')),
      element('p', 'quiet', report.tools.map(tool => tool.tool + (tool.available ? '' : ' (unavailable)')).join(', ')));
    section.append(element('h3', '', report.agent === 'voice' ? 'Voice assistant' : 'Dispatched helpers'),
      element('p', 'quiet settings-note', report.description), list, element('h4', 'access-heading', 'Sources'), sources, tools);
    return section;
  }
  await load();
  return { node, live: true };
}

const TABS = [['workspace', 'Workspace', workspacePane], ['keys', 'Keys', keysPane], ['voice', 'Voice', voicePane], ['models', 'Models', modelsPane], ['secrets', 'Secrets', secretsPane], ['connections', 'Connections', connectionsPane], ['mcp', 'MCP', mcpPane], ['sharing', 'Sharing', sharingPane], ['libraries', 'Libraries', librariesPane], ['access', 'Access', accessPane]];

export function openSettings({ onVisibility = () => {}, runInTerminal, current, preview, tab = 'workspace' }) {
  const dialog = get('dialog');
  if (dialog.open) return;
  const body = get('dialog-form');
  dialog.dataset.settings = 'true';
  const panes = new Map();   // id -> { holder, pane?, dirty }
  const error = element('p', 'error quiet h-notice h-bad');
  const save = button('Save');
  save.type = 'submit';
  const tabs = element('nav', 'settings-tabs h-tabs');
  tabs.setAttribute('role', 'tablist');
  const content = element('div', 'settings-content');
  const dirty = () => [...panes.values()].filter(entry => entry.dirty && entry.pane?.save);
  const refresh = () => {
    const waiting = dirty();
    save.disabled = !waiting.length;
  };
  const context = { runInTerminal, leave: () => dialog.close(), current, preview };
  let closed = false;
  function show(id) {
    for (const control of tabs.children) {
      control.setAttribute('aria-selected', String(control.dataset.tab === id));
      control.classList.toggle('is-active', control.dataset.tab === id);
    }
    if (!panes.has(id)) {
      const holder = element('section', 'settings-holder');
      holder.setAttribute('role', 'tabpanel');
      const entry = { holder, dirty: false };
      panes.set(id, entry);
      holder.append(element('p', 'quiet', 'Loading…'));
      content.append(holder);
      TABS.find(([name]) => name === id)[2](context).then(pane => {
        // A pane that was still loading when the dialog closed is let go at once (its timers with it).
        if (closed) { pane.close?.(); return; }
        entry.pane = pane;
        holder.replaceChildren(pane.node);
        if (!pane.live) {
          const mark = () => { entry.dirty = true; refresh(); };
          holder.addEventListener('input', mark);
          holder.addEventListener('change', mark);
        }
      }).catch(err => holder.replaceChildren(element('p', 'error h-notice h-bad', err.message)));
    }
    for (const [name, entry] of panes) entry.holder.hidden = name !== id;
  }
  for (const [id, label] of TABS) {
    const control = button(label, () => show(id), 'h-tab');
    control.dataset.tab = id;
    control.setAttribute('role', 'tab');
    tabs.append(control);
  }
  const head = element('header', 'settings-head');
  head.append(element('h2', 'h-title', 'Settings'), tabs);
  body.replaceChildren(head, content, error, commandList('actions', button('Close', () => dialog.close()), save));
  attachScrollbar(content, { label: 'Settings' });
  body.onsubmit = async event => {
    event.preventDefault();
    save.disabled = true;
    error.textContent = '';
    try {
      for (const entry of dirty()) {
        await entry.pane.save();
        entry.dirty = false;
      }
      notice('Settings saved');
    } catch (err) { error.textContent = err.message; }
    refresh();
  };
  dialog.addEventListener('close', () => {
    delete dialog.dataset.settings;
    closed = true;
    for (const entry of panes.values()) entry.pane?.close?.();
    onVisibility(false);
  }, { once: true });
  refresh();
  show(tab);
  dialog.showModal();
  onVisibility(true);
}
