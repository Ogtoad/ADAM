// The settings dialog behind the cog, in sections down its side (SECTIONS). Most apply a change at
// once; Voice, Coordination and a scope's workers are saved with Save (the microphone's own controls in Voice apply at once). An open pane
// follows what changes behind it (settingsEvent): the agent's change of a setting, a followed
// host's state.
import { DEFAULT_THEME } from '../../ui/theme.mjs';
import { askFirst, button, call, commandList, element, get, notice } from '../../ui/ui.mjs';
import { attachScrollbar } from '../../ui/scrollbar.mjs';
import { languageName } from '../../ui/spelling.mjs';
import { modelsPane } from '../../agents/providers/models.mjs';
import { librariesPane } from '../../widgets/libraries-pane.mjs';
import { mcpPane, sharingPane } from '../../integrations/mcp-settings.mjs';
import { ACTIONS, DEFAULT_KEYS, MAX_BINDINGS, actionFor, bindingOf, isMac, layoutKeyName, refusal, resolveKeys, shown, sizeKeyName } from '../../ui/keys.mjs';

// The words for the values the host's fixed lists take (workspace.config choices): the lists
// themselves are the host's, so a value added there shows here, by its own name until it has one.
const FONT_NAMES = { serif: 'Serif', sans: 'Sans-serif', mono: 'Monospace' };
const DENSITY_NAMES = { regular: 'Regular', compact: 'Compact' };
const ADJUST_NAMES = { size: 'Its size (page width, column gap, panel height)', padding: 'Its padding (page margin, column padding, panel padding)' };
const named = (values, names) => values.map(value => [value, names[value] ?? value]);
// Controls that apply at once inside a pane that is saved with Save: their changes are not the
// pane's to save.
const applyAtOnce = node => { for (const type of ['input', 'change']) node.addEventListener(type, event => event.stopPropagation()); return node; };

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
  const host = await call('workspace.config').catch(() => ({}));
  const choices = { fonts: Object.keys(FONT_NAMES), densities: Object.keys(DENSITY_NAMES), scrollAdjusts: Object.keys(ADJUST_NAMES), maxSpellLanguages: 5, ...host.choices };
  const push = patch => {
    config = { ...config, ...patch };
    pending = { ...pending, ...patch };
    // Only the look: the keys and how the window behaves are the Keys pane's, which may have
    // changed them since this pane read them (a stale voiceInput here would open the microphone).
    const { keys, layoutKey, sizeKey, wheelTurnsPages, voiceInput, globalTalk, ...look } = config;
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
    const input = selectInput(named(choices.fonts, FONT_NAMES), config[key]);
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
  // The theme (built-in or the book's own), its palette and the density: the whole look, page and widgets.
  const { themes = [], pending: offeredThemes = [] } = await call('theme.list').catch(() => ({}));
  const look = element('section', 'settings-group');
  const lookPair = element('div', 'settings-pair');
  const themeInput = selectInput((themes.length ? themes : [{ name: config.theme ?? DEFAULT_THEME }]).map(theme => [theme.name, theme.name + (theme.source === 'book' ? ' (this book)' : '')]), config.theme);
  // Another theme starts in its own colouring, as the host has it (workspace-config.cjs).
  themeInput.onchange = () => { push({ theme: themeInput.value, palette: '' }); fillPalettes(); };
  setters.push(() => { themeInput.value = config.theme; });
  // A theme's palettes are other colourings of it; '' is its own. Shown only for a theme that has some.
  const palettesOf = new Map(themes.map(theme => [theme.name, theme.palettes ?? []]));
  const paletteInput = selectInput([['', 'Default']], '');
  const paletteField = labelled('Palette', paletteInput);
  const fillPalettes = () => {
    const offered = palettesOf.get(config.theme) ?? [];
    paletteInput.replaceChildren(new Option('Default', ''), ...offered.map(name => new Option(name[0].toUpperCase() + name.slice(1).replace(/-/g, ' '), name)));
    paletteInput.value = offered.includes(config.palette) ? config.palette : '';
    paletteField.hidden = !offered.length;
  };
  paletteInput.onchange = () => push({ palette: paletteInput.value });
  setters.push(fillPalettes);
  fillPalettes();
  const relist = async () => { for (const theme of (await call('theme.list')).themes ?? []) palettesOf.set(theme.name, theme.palettes ?? []); fillPalettes(); };
  const densityInput = selectInput(named(choices.densities, DENSITY_NAMES), config.density ?? 'regular');
  densityInput.onchange = () => push({ density: densityInput.value });
  setters.push(() => { densityInput.value = config.density ?? 'regular'; });
  lookPair.append(labelled('Theme', themeInput), paletteField, labelled('Density', densityInput));
  look.append(element('h3', '', 'Theme'), lookPair);
  const installed = new Set(themes.filter(theme => theme.source === 'book').map(theme => theme.name));
  const removeTheme = askFirst('Remove selected book theme', 'Remove this theme from the book? It can’t be undone', async () => {
    const name = themeInput.value;
    await flush();
    await call('theme.remove', { name });
    installed.delete(name);
    const available = await call('theme.list');
    themeInput.replaceChildren(...available.themes.map(theme => new Option(theme.name + (theme.source === 'book' ? ' (this book)' : ''), theme.name)));
    themeInput.value = available.current;
    for (const theme of available.themes) palettesOf.set(theme.name, theme.palettes ?? []);
    syncRemove();
  });
  const syncRemove = () => { removeTheme.hidden = !installed.has(themeInput.value); };
  themeInput.addEventListener('change', syncRemove);
  setters.push(syncRemove);
  syncRemove();
  look.append(removeTheme);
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
      installed.add(offered.name);
      await relist().catch(notice);
      syncRemove();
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
  const times = value => Math.round(value * 100) + '%';
  // What the wheel does with the size key held is not a setting: it is said here.
  const adjustInput = element('p', 'settings-note', 'changes the layout of the page it is over, for that page alone, which is marked: over a column of the text block, how many columns it has; at a column\'s inner edge, its padding; between two columns, the gap; in the page\'s margin, the margin; beside the page, the scale it is drawn at. What a block or a widget holds is scaled with the move key instead.');
  adjustInput.dataset.setting = 'layoutWheel';
  layout.append(element('h3', '', 'Layout'),
    element('p', 'quiet settings-note', 'These are the book\'s: every page uses them. A page holds nodes. Its text is one of them: a text block, which fills the page until it is moved or sized, sets its text in columns, and goes on in the same block on the next page. Pictures, widgets and blocks of text lifted out of it are nodes of their own, standing where they are put.'),
    toggle('Show as many pages side by side as fit the window best', 'autoColumns'),
    slider('Columns of the text block', 'columns', 1, 6, 1, value => String(value)),
    toggle('Stretch the line spacing so a page fills the window\'s height', 'stretchLines'),
    slider('Page width', 'pageWidth', 40, 100, 1, value => Math.round(value) + '% of the window'),
    slider('Page margin', 'pageMargin', 0, 4, 0.05, times),
    slider('Column gap', 'columnGap', 0, 4, 0.05, times),
    slider('Column padding', 'columnPadding', 0, 80, 1, value => Math.round(value) + ' px'),
    toggle('Line nodes up as they are moved and sized', 'alignGuides'),
    element('p', 'quiet settings-note', 'A node that comes near a line is drawn to it, and the line is shown: the page\'s edges and its middle, a soft grid of twelve columns, and the edges and middles of the other nodes, the text block among them. Off, it goes exactly where it is let go. One page\'s text block can have columns of its own (right-click the page), and so can a block of text that stands by itself.'),
    labelled('The wheel, with ' + sizeKeyName(config.sizeKey ?? 'auto', isMac(), config.layoutKey ?? 'auto') + ' held, over what it marks', adjustInput,
      'The same amounts as the sliders above, set where they show. The key held is chosen under Input.'));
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
  const available = host.spellLanguagesAvailable ?? [];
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
    adder.disabled = languages.length >= choices.maxSpellLanguages;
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
  folder.append(commandList('settings-actions',
    button('Reset appearance', async () => {
      try {
        await flush();
        config = await call('workspace.configure', { reset: true });
        preview(config);
        for (const set of setters) set();
      } catch (err) { status.textContent = err.message; }
    })));
  node.append(look, layout, type, format, spelling, folder, status,
    element('p', 'quiet settings-note', 'Changes here apply at once. The agent can change them too when you ask.'));
  // A change made elsewhere while this pane is open (the agent, the wheel): shown, unless the
  // user is mid-change here, whose own save answers with the settings in effect.
  const changed = (type, payload) => {
    if (type !== 'workspace.config.changed' || Object.keys(pending).length) return;
    config = { ...config, ...payload.config };
    for (const set of setters) set();
  };
  return { node, live: true, close: flush, changed };
}

// ----- keys: which keys run which action, and the key held to move and resize; applied live
async function keysPane({ current, preview }) {
  const node = element('div', 'settings-pane');
  let config = { ...current() };
  const status = element('p', 'error quiet h-notice h-bad');
  status.setAttribute('role', 'status');
  let capture = null;   // { action, stop } while the next key pressed becomes a binding
  const save = async patch => {
    try {
      status.textContent = '';
      const { keys = {}, layoutKey = 'auto', sizeKey = 'auto', wheelTurnsPages = true } = await call('workspace.configure', patch);
      config = { ...config, keys, layoutKey, sizeKey, wheelTurnsPages };
      preview({ keys, layoutKey, sizeKey, wheelTurnsPages });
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
  const sizeInput = selectInput([
    ['auto', 'Automatic'], ['ctrl', 'Ctrl'], ['alt', layoutKeyName('alt')], ['meta', layoutKeyName('meta')],
  ], config.sizeKey ?? 'auto');
  sizeInput.onchange = () => save({ sizeKey: sizeInput.value });
  const moving = element('section', 'settings-group');
  moving.append(element('h3', '', 'Moving and resizing'),
    labelled('Key held to move and resize', layoutInput, 'Held, it outlines the blocks and widgets: drag one to move it, drag its side to make it wider or narrower, or turn the wheel over it to scale what it holds. The text block has a tab to move it by and a grip on each side. A node that stands by itself goes anywhere on the page, a picture is sized by the wheel, and with Shift the wheel turns it. What is selected with it (Shift and a click, or a rectangle drawn from bare page) moves, is sized and turns with it. The page shows where it lands before you let go. Also for page numbers, chapters and the voice card. Automatic is Cmd on a Mac and Ctrl elsewhere.'),
    labelled('Key held to change the layout', sizeInput, 'Held, it marks the region under the pointer; the wheel then changes that page\'s layout there: how many columns its text block has, a margin, a gap or a padding, or the page scale beside the page. Automatic is ' + layoutKeyName('alt') + ' (or the other key, when the move key is ' + layoutKeyName('alt') + '). The two keys must differ.'));
  // How the window behaves, beside its keys.
  const wheelInput = Object.assign(document.createElement('input'), { type: 'checkbox', checked: config.wheelTurnsPages !== false });
  wheelInput.onchange = () => save({ wheelTurnsPages: wheelInput.checked });
  const wheelLabel = element('label', 'setting-check');
  wheelLabel.dataset.setting = 'wheelTurnsPages';
  wheelLabel.append(wheelInput, element('span', '', 'The wheel turns the page'));
  const behaving = element('section', 'settings-group');
  behaving.append(element('h3', '', 'Behaviour'), wheelLabel,
    element('p', 'quiet settings-note', 'Over a part of the page that does not scroll by itself. Off, the page turns only by its numbers and the keys.'),
    element('p', 'quiet settings-note', 'Whether the microphone is open through a call or only while the talk key is held, and whether that key works outside Adam, are under Voice.'));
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
    sizeInput.value = config.sizeKey ?? 'auto';
    sizeInput.options[0].textContent = 'Automatic (' + sizeKeyName('auto', isMac(), config.layoutKey ?? 'auto') + ')';
    wheelInput.checked = config.wheelTurnsPages !== false;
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
    button('Reset keys', () => { capture?.stop(); return save({ keys: Object.fromEntries(ACTIONS.map(([action]) => [action, [...DEFAULT_KEYS[action]]])), layoutKey: 'auto', sizeKey: 'auto' }); })));
  node.append(moving, behaving, shortcuts, status,
    element('p', 'quiet settings-note', 'Changes here apply at once and are kept on this computer: they are the same in every book. An action can have up to ' + MAX_BINDINGS + ' keys. ' +
      (isMac() ? 'Copy, paste, cut and select all keep their own keys.' : 'Copy, paste, cut and select all keep their own keys, and in a terminal the search key needs Shift added.')));
  const changed = (type, payload) => {
    if (type !== 'workspace.config.changed' || capture) return;
    const { keys = {}, layoutKey = 'auto', sizeKey = 'auto', wheelTurnsPages = true } = payload.config;
    config = { ...config, keys, layoutKey, sizeKey, wheelTurnsPages };
    paint();
  };
  return { node, live: true, close: () => capture?.stop(), changed };
}

// ----- voice: what the realtime voice and the assistant behind it run with. The assistant is the
// model that thinks for the call; the helpers it dispatches work to are set under Coordination.
// The microphone in a call: open, or only while the talk key is held, and whether that key works
// outside Adam's window. Kept on this computer, the same in every book (workspace.configure, workspace-config.cjs INPUT), and applied at once, unlike the
// rest of the Voice pane.
async function microphoneGroup({ current, preview }) {
  let config = { ...current() };
  config.globalTalkStatus = (await call('workspace.config').catch(() => ({}))).globalTalkStatus ?? null;
  const status = element('p', 'error quiet h-notice h-bad');
  const voiceInput = selectInput([['open', 'Open through the call'], ['hold', 'Only while the talk key is held']], config.voiceInput ?? 'open');
  voiceInput.dataset.setting = 'voiceInput';
  const voiceHint = element('p', 'quiet settings-note');
  const globalInput = selectInput([['off', 'Only in Adam’s window'], ['hold', 'Everywhere, while held'], ['toggle', 'Everywhere, each press turns it on or off']], config.globalTalk ?? 'off');
  globalInput.dataset.setting = 'globalTalk';
  const globalHint = element('p', 'quiet settings-note');
  function paint() {
    voiceInput.value = config.voiceInput ?? 'open';
    globalInput.value = config.globalTalk ?? 'off';
    const given = config.globalTalkStatus;
    globalHint.textContent = (config.globalTalk ?? 'off') === 'off' ? 'Everywhere means while another program has the keyboard too. The key is then taken from every other program.'
      : given?.detail ? given.detail
      : given?.refused?.length ? 'The system would not give ' + given.refused.join(', ') + ' (another program has it, or this desktop does not allow global keys). Choose another talk key under Input.'
      : config.globalTalk === 'hold' ? 'Held outside Adam, the microphone closes about a third of a second after you let go. If it closes while you still hold the key, this desktop does not repeat a held global key: choose the other way.'
      : 'Each press outside Adam turns the microphone on or off. In Adam’s own window the key is taken the same way.';
    const talk = resolveKeys(config.keys).talk.map(binding => shown(binding)).join(' or ');
    voiceHint.textContent = !talk ? 'The talk action has no key: give it one under Input, or the microphone cannot be opened by a key.'
      : config.voiceInput === 'hold' ? 'A call starts muted. Hold ' + talk + ' while you speak; let go and it is muted again.'
      : 'When you have muted the microphone, holding ' + talk + ' opens it for as long as you hold.';
  }
  const save = async patch => {
    try {
      status.textContent = '';
      const { keys = {}, voiceInput = 'open', globalTalk = 'off' } = await call('workspace.configure', patch);
      // Which keys the system gave the global talk key is the host's to say.
      const { globalTalkStatus = null } = await call('workspace.config').catch(() => ({}));
      config = { ...config, keys, voiceInput, globalTalk, globalTalkStatus };
      preview({ voiceInput, globalTalk });
    } catch (err) { status.textContent = err.message; }
    paint();
  };
  voiceInput.onchange = () => save({ voiceInput: voiceInput.value });
  globalInput.onchange = () => save({ globalTalk: globalInput.value });
  paint();
  const node = applyAtOnce(element('section', 'settings-group'));
  node.append(element('h3', '', 'Microphone'), labelled('Microphone in a voice call', voiceInput), voiceHint,
    labelled('Where the talk key works', globalInput), globalHint, status,
    element('p', 'quiet settings-note', 'These two apply at once and are kept on this computer, the same in every book. The talk key itself is chosen under Input.'));
  const changed = async (type, payload) => {
    if (type !== 'workspace.config.changed') return;
    const { keys = {}, voiceInput: input = 'open', globalTalk = 'off' } = payload.config;
    config = { ...config, keys, voiceInput: input, globalTalk };
    paint();
    config.globalTalkStatus = (await call('workspace.config').catch(() => ({}))).globalTalkStatus ?? null;
    paint();
  };
  return { node, changed };
}

const EFFORT_NAMES = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high' };
const EFFORTS = ['minimal', 'low', 'medium', 'high'];

async function legacyThreadOptions(saved, assistant) {
  const offered = await call('models.list', { provider: 'codex' }).catch(() => []);
  // ----- thinking: which model decides and acts
  const backendEffort = element('select', 'h-select');
  backendEffort.dataset.setting = 'backendEffort';
  const effortField = labelled('Reasoning effort', backendEffort);
  const offerEfforts = wanted => {
    const model = (offered ?? []).find(item => item.id === assistant.model);
    const efforts = model?.efforts?.length ? model.efforts : EFFORTS;
    const choices = [['', model?.defaultEffort ? 'Default (' + (EFFORT_NAMES[model.defaultEffort] ?? model.defaultEffort) + ')' : 'Default'], ...named(efforts, EFFORT_NAMES)];
    // With no model chosen, or none to ask, a stored effort is kept as it is.
    if (wanted && !efforts.includes(wanted) && !model) choices.push([wanted, EFFORT_NAMES[wanted] ?? wanted]);
    backendEffort.replaceChildren(...choices.map(([id, label]) => new Option(label, id)));
    backendEffort.value = choices.some(([id]) => id === wanted) ? wanted : '';
  };
  offerEfforts(saved.backendEffort ?? '');
  const helperInstructions = textArea(saved.realtimeStartInstructions, 'Built-in instructions');
  const instructionsField = labelled('Instructions for the thinking model', helperInstructions, 'Replaces the built-in ones. The tool guide is always added.');
  // ----- the Codex program's own options: what only a call it makes has (its paired thread)
  const endInstructions = textArea(saved.realtimeEndInstructions);
  const baseInstructions = textArea(saved.baseInstructions);
  const developerInstructions = textArea(saved.developerInstructions);
  const handoff = selectInput([['', 'Default'], ['thinking', 'Thinking'], ['commentary', 'Commentary'], ['bemTags', 'Channel tags']], saved.codexResponseHandoffMode ?? '');
  const startupContext = checkbox('Include startup context', saved.includeStartupContext);
  const reasoningStatus = checkbox('Report the thinking model’s reasoning status', saved.backendReasoningStatus);
  const flushTail = checkbox('Flush the transcript tail when a call ends', saved.flushTranscriptTailOnSessionEnd);
  const advancedPair = element('div', 'settings-pair');
  advancedPair.append(labelled('Handoff mode', handoff));
  const advanced = element('details', 'settings-group settings-advanced');
  advanced.append(element('summary', '', 'The Codex program’s own thread'),
    element('p', 'quiet settings-note', 'These options apply when the Codex program uses its own thread to handle a call.'),
    labelled('Instructions at call end', endInstructions),
    labelled('Base instructions of the thinking model', baseInstructions),
    labelled('Developer instructions of the thinking model', developerInstructions),
    effortField, instructionsField, advancedPair, startupContext.label, reasoningStatus.label, flushTail.label);

  return { node: advanced, apply(next) {
    for (const [key, control] of Object.entries({ backendEffort, realtimeStartInstructions: helperInstructions,
      realtimeEndInstructions: endInstructions, baseInstructions, developerInstructions, codexResponseHandoffMode: handoff })) {
      if (control.value.trim()) next[key] = control.value.trim();
      else delete next[key];
    }
    Object.assign(next, { includeStartupContext: startupContext.input.checked, backendReasoningStatus: reasoningStatus.input.checked,
      flushTranscriptTailOnSessionEnd: flushTail.input.checked });
  } };
}

// part: 'call' (who opens it, hearing, speaking, the call) for Voice, or 'memory' (memory across
// calls and what is stored) for Coordination. Each saves only its own settings.
async function voicePane(context, part = 'call') {
  const node = element('div', 'settings-pane');
  const microphone = part === 'call' ? await microphoneGroup(context) : { node: element('div'), changed: () => {} };
  if (!window.voice?.settings) {
    node.append(microphone.node, element('p', 'quiet', 'The voice service is unavailable in this window.'));
    return { node, live: true, changed: microphone.changed };
  }
  let read;
  try { read = await window.voice.settings(); }
  catch (err) {
    node.append(microphone.node, element('p', 'error h-notice h-bad', err.message));
    return { node, live: true, changed: microphone.changed };
  }
  const { saved = {}, voices = [], defaultVoice, memoryLimits: limits, sessions = [{ id: 'codex', label: 'Codex', hint: '' }], realtime = null, pipeline = null, catalogError } = read;
  const picked = (values, stored, names = {}) => {
    const choices = named(values, names);
    if (stored && !values.includes(stored)) choices.push([stored, stored]);
    return choices;
  };

  // ----- session: who opens the call
  const session = selectInput(sessions.map(item => [item.id, item.label]), read.session ?? saved.session ?? 'codex');
  session.dataset.setting = 'session';
  const sessionHint = element('p', 'quiet settings-note');
  const sessionGroup = element('section', 'settings-group');
  const speechServer = textInput(saved.speechBaseUrl, 'The endpoint under Accounts');
  speechServer.dataset.setting = 'speechBaseUrl';
  const speechField = labelled('Speech server', speechServer, 'Where hearing and speaking are done. Empty: the endpoint under Accounts, with its key. A local speech server that speaks the same API can be named instead, such as http://localhost:8000/v1; no key is sent to it.');
  // Who carries the voice connection is not a choice: Adam's own module where the build has
  // it, the Codex program where it has not, which is said. Who thinks is chosen under Coordination.
  const programOnly = element('p', 'quiet settings-note', 'This build has no call module of Adam’s own, so the Codex program carries the voice connection and has to be installed for a call. It does not choose who thinks: that is under Coordination.');
  programOnly.hidden = true;
  sessionGroup.append(element('h3', '', 'Session'), labelled('Who opens the call', session), sessionHint, programOnly, speechField);
  const own = () => session.value === 'realtime';
  // On xAI's voice API: the agent, the voice, and the key, which goes to the Secrets Wallet and is never shown again.
  const onXai = () => session.value === 'xai';
  const xai = read.xai ?? { voices: [], defaultAgent: '', keyFrom: null };
  const xaiAgent = textInput(saved.xaiAgentId, xai.defaultAgent);
  xaiAgent.dataset.setting = 'xaiAgentId';
  const xaiVoice = selectInput([['', 'The agent’s own'], ...xai.voices.map(name => [name, name])], saved.xaiVoice ?? '');
  xaiVoice.dataset.setting = 'xaiVoice';
  // The key is the Secrets Wallet's: typed there, and only named here.
  const xaiKey = element('div', 'h-field');
  xaiKey.append(element('span', '', 'xAI API key'),
    element('p', 'quiet settings-note', xai.keyFrom === 'environment' ? 'Adam was started with XAI_API_KEY, which is used.'
      : xai.keyFrom === 'wallet' ? '“' + xai.keyName + '” in the Secrets Wallet, sent only to xAI.' : 'None yet. Add it to the Secrets Wallet as “' + xai.keyName + '”.'),
    ...(xai.keyFrom === 'environment' ? [] : [commandList('settings-actions', button(xai.keyFrom === 'wallet' ? 'Replace in the Wallet' : 'Add in the Wallet',
      () => context.show?.('wallet', { name: xai.keyName, kind: 'variable', variable: 'XAI_API_KEY', allow: [xai.keyUse] }), 'h-button-quiet'))]));
  const xaiGroup = element('div', 'settings-pair');
  xaiGroup.append(labelled('Agent id', xaiAgent, 'The id of a voice agent saved at xAI. Empty: ' + xai.defaultAgent + '.'), labelled('Voice', xaiVoice), xaiKey);
  sessionGroup.append(xaiGroup);
  const parts = () => session.value === 'pipeline';

  // ----- hearing: the microphone (applied at once) and when a turn ends
  const TURN_NAMES = { server: 'When the service hears a pause', semantic: 'When the service judges you have finished', none: 'Only when the microphone closes (the talk key)' };
  const turnDetection = selectInput(named(realtime?.turnDetections ?? ['server'], TURN_NAMES), saved.turnDetection ?? 'server');
  turnDetection.dataset.setting = 'turnDetection';
  const transcription = selectInput(picked(realtime?.transcriptionModels ?? [], saved.transcriptionModel || realtime?.defaultTranscription), saved.transcriptionModel || realtime?.defaultTranscription || '');
  const turnHint = element('p', 'quiet settings-note');
  const hearingOwn = element('div', 'settings-pair');
  const transcriptionField = labelled('Transcription model', transcription);
  hearingOwn.append(labelled('A turn ends', turnDetection), transcriptionField);
  // With separate services, each is asked for by a model name: picked from the usual ones, or
  // typed when the speech server has names of its own.
  const typedOrPicked = (values, stored, fallback, setting) => {
    const input = textInput(stored || fallback || '');
    input.dataset.setting = setting;
    const list = element('datalist');
    list.id = 'voice-' + setting;
    list.append(...values.map(value => new Option(value, value)));
    input.setAttribute('list', list.id);
    const holder = element('span', 'h-stack-tight');
    holder.append(input, list);
    return { input, holder };
  };
  const hearingModel = typedOrPicked(pipeline?.hearingModels ?? [], saved.hearingModel, pipeline?.defaultHearing, 'hearingModel');
  const speakingModel = typedOrPicked(pipeline?.speakingModels ?? [], saved.speakingModel, pipeline?.defaultSpeaking, 'speakingModel');
  const speakingVoice = typedOrPicked(pipeline?.voices ?? [], saved.speakingVoice, pipeline?.defaultVoice, 'speakingVoice');
  const PARTS_TURN_NAMES = { server: 'When you pause', none: 'Only when the microphone closes (the talk key)' };
  const partsTurn = selectInput(named(['server', 'none'], PARTS_TURN_NAMES), saved.turnDetection === 'none' ? 'none' : 'server');
  partsTurn.dataset.setting = 'partsTurn';
  const hearingParts = element('div', 'settings-pair');
  hearingParts.append(labelled('A turn ends', partsTurn), labelled('Transcription model', hearingModel.holder, 'Pick one, or type the name your speech server uses.'));
  const hearing = element('section', 'settings-group');
  microphone.node.querySelector('h3')?.remove();
  hearing.append(element('h3', '', 'Hearing'), microphone.node, hearingOwn, hearingParts, turnHint);

  // ----- speaking: the voice and the model that hears and speaks
  const voice = selectInput([['', defaultVoice ? 'Default (' + defaultVoice + ')' : 'Default'], ...voices.map(name => [name, name])], saved.voice ?? '');
  const voiceField = labelled('Voice', voice, catalogError ? 'The voices could not be read: ' + catalogError : '');
  const ownVoice = selectInput(picked(realtime?.voices ?? [], saved.realtimeVoice || realtime?.defaultVoice), saved.realtimeVoice || realtime?.defaultVoice || '');
  ownVoice.dataset.setting = 'realtimeVoice';
  const ownVoiceField = labelled('Voice', ownVoice);
  const ownModel = selectInput(picked(realtime?.models ?? [], saved.realtimeModel || realtime?.defaultModel), saved.realtimeModel || realtime?.defaultModel || '');
  ownModel.dataset.setting = 'realtimeModel';
  const ownModelField = labelled('Speaking model', ownModel, 'The endpoint has no list of these to ask for; these are the documented ones.');
  const prompt = textArea(saved.prompt, 'Built-in');
  const greeting = checkbox('Greet when a call starts', saved.greetingEnabled);
  const speakingPair = element('div', 'settings-pair');
  const partsVoiceField = labelled('Voice', speakingVoice.holder);
  const partsModelField = labelled('Speech model', speakingModel.holder);
  // On the ChatGPT sign-in: the speaking model by name, and whether it says a line while the work is done.
  const model = textInput(saved.model, 'Default');
  const signInModelField = labelled('Speaking model', model, 'The service offers no list of these, so it is typed; leave it empty for the default.');
  const filler = selectInput([['', 'Default'], ['on', 'On'], ['off', 'Off']],
    saved.delegationAckFiller === true ? 'on' : saved.delegationAckFiller === false ? 'off' : '');
  const fillerField = labelled('Filler line while the thinking model works', filler);
  speakingPair.append(voiceField, signInModelField, fillerField, ownVoiceField, ownModelField, partsVoiceField, partsModelField);
  const speaking = element('section', 'settings-group');
  speaking.append(element('h3', '', 'Speaking'), speakingPair, labelled('What the speaking model is told about itself', prompt), greeting.label);

  // ----- the call itself, and memory
  const autoStart = checkbox('Start voice when Adam opens', saved.autoStart !== false);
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
  brief.append(labelled('Recent entries in the briefing', briefingTurns, range('briefingTurns') + '. Things said or done, newest kept.'),
    labelled('Briefing size in characters', briefingChars, range('briefingChars') + '. Notes, recent entries and a workspace snapshot.'));
  const history = element('div', 'settings-memory');
  history.append(replay, brief);
  const syncHistory = () => { history.hidden = !continuity.input.checked; };
  continuity.input.addEventListener('change', syncHistory);
  syncHistory();
  const call_ = element('section', 'settings-group');
  call_.append(element('h3', '', 'Call'), autoStart.label, transcripts.label);
  const memoryGroup = element('section', 'settings-group');
  memoryGroup.append(element('h3', '', 'Memory across calls'), continuity.label, history);

  // What shows follows who opens the call: each function names what that adapter lets be chosen.
  const sync = () => {
    const mine = own();
    const split = parts();
    const chosen = sessions.find(item => item.id === session.value);
    sessionHint.textContent = (chosen?.hint ?? '') + (mine ? ' The endpoint is under Accounts, its key in the Wallet.' : '');
    speechField.hidden = !split;
    hearingParts.hidden = !split;
    partsVoiceField.hidden = !split;
    partsModelField.hidden = !split;
    turnHint.textContent = split ? (partsTurn.value === 'none' ? 'A turn is what you say while the microphone is open. Use it with “Only while the talk key is held” above: letting go hands the turn over, and pressing again interrupts the answer.'
        : 'Adam listens for you to start and to pause, on this machine. Speaking while the answer is read interrupts it; in a noisy room, prefer the talk key.')
      : onXai() ? (turnDetection.value === 'none' ? 'A turn is what you say while the microphone is open. Use it with “Only while the talk key is held” above: letting go hands the turn over, and pressing again interrupts the answer.' : 'xAI hears the pause itself (it has one way of doing so). Speaking while the assistant talks interrupts it.')
      : !mine ? 'The service decides when a turn ends on this sign-in: its session does not let that be chosen.'
      : turnDetection.value === 'none' ? 'A turn is what you say while the microphone is open. Use it with “Only while the talk key is held” above: letting go hands the turn over, and pressing again interrupts the answer.'
      : 'Speaking while the assistant talks interrupts it.';
    const codexOpens = !mine && !split && !onXai();
    xaiGroup.hidden = !onXai();
    hearingOwn.hidden = !mine && !onXai();
    transcriptionField.hidden = onXai();
    replay.hidden = !codexOpens;
    voiceField.hidden = !codexOpens;
    programOnly.hidden = !codexOpens || read.codexEmbeddedAvailable === true;
    signInModelField.hidden = !codexOpens;
    fillerField.hidden = !codexOpens;
    ownVoiceField.hidden = !mine;
    ownModelField.hidden = !mine;
  };
  for (const control of [session, turnDetection, partsTurn]) control.addEventListener('change', sync);
  sync();

  // What the assistant has stored about this workspace, for the user to see and remove.
  const remembered = element('section', 'settings-group');
  async function loadMemory() {
    const { notes, turns, since, capacity } = await call('memory.summary');
    const list = element('ul', 'rows');
    for (const note of notes) {
      const line = element('li', 'row row-pair');
      line.dataset.allowed = 'true';
      line.append(element('span', 'row-name', note.text), commandList('settings-actions',
        askFirst('Remove', 'Forget this note? It can’t be undone', () => call('memory.forget', { id: note.id }).then(loadMemory).catch(notice))));
      list.append(line);
    }
    const transcript = element('details', 'disclosure h-disclosure');
    transcript.append(element('summary', '', 'Read stored conversation'));
    const entries = element('ol', 'rows');
    let before, loading = false;
    const earlier = button('Read earlier entries', readConversation);
    async function readConversation() {
      if (loading) return;
      loading = true;
      try {
        const page = await call('memory.summary', { includeConversation: true, ...(before && { before }) });
        entries.prepend(...page.conversation.map(turn => element('li', '', new Date(turn.at).toLocaleString() + ' · ' + turn.role + ' — ' + turn.text)));
        before = page.before;
        earlier.hidden = !before;
        transcript.append(earlier, entries);
      } catch (error) { notice(error); }
      finally { loading = false; }
    }
    transcript.addEventListener('toggle', () => { if (transcript.open && !entries.parentNode) readConversation(); });
    remembered.replaceChildren(element('h3', '', 'Memory'),
      element('p', 'quiet settings-note', (turns ? turns.toLocaleString() + ' things said or done are stored from earlier calls, since ' + new Date(since).toLocaleDateString() + '.' : 'No earlier conversation is stored.')
        + (capacity ? ' The workspace keeps up to ' + capacity.turns.toLocaleString() + ' entries of ' + capacity.turnChars.toLocaleString() + ' characters and ' + capacity.notes + ' notes of ' + capacity.noteChars + '; the oldest entries are dropped first.' : '')),
      ...(turns ? [transcript] : []),
      notes.length ? list : element('p', 'quiet', 'The assistant has saved no notes yet.'),
      commandList('settings-actions',
        askFirst('Clear conversation', 'Clear every earlier call? It can’t be undone', () => call('memory.clear', { what: 'history' }).then(loadMemory).catch(notice)),
        askFirst('Clear everything', 'Clear the calls and all notes? It can’t be undone', () => call('memory.clear', { what: 'all' }).then(loadMemory).catch(notice))));
  }
  if (part === 'memory') {
    await loadMemory().catch(() => remembered.replaceChildren());
    node.append(memoryGroup, remembered);
  } else node.append(sessionGroup, hearing, speaking, call_,
    element('p', 'quiet settings-note', 'Changes apply at once. A call in progress reconnects to take them up.'));
  return {
    node,
    changed: microphone.changed,
    async save() {
      // Start from what is stored so settings this pane does not show are kept.
      const next = { ...(await window.voice.settings()).saved };
      const before = { ...next };
      if (part === 'memory') {
        if (continuity.input.checked) delete next.memory;
        else next.memory = false;
        // The amounts stay with memory off, so switching it on again brings them back.
        Object.assign(next, { historyItems: Number(historyItems.value), historyChars: Number(historyChars.value),
          briefingTurns: Number(briefingTurns.value), briefingChars: Number(briefingChars.value) });
        await window.voice.saveSettings(next);
        if (!sameSettings(before, next)) window.dispatchEvent(new Event('adam:voice-settings-saved'));
        return;
      }
      const text = { voice: voice.value, model: model.value, prompt: prompt.value,
        session: session.value, turnDetection: parts() ? partsTurn.value : turnDetection.value,
        realtimeVoice: ownVoice.value, realtimeModel: ownModel.value, transcriptionModel: transcription.value,
        xaiAgentId: xaiAgent.value, xaiVoice: xaiVoice.value,
        speechBaseUrl: speechServer.value, hearingModel: hearingModel.input.value, speakingModel: speakingModel.input.value, speakingVoice: speakingVoice.input.value };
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
      Object.assign(next, { greetingEnabled: greeting.input.checked, showTranscripts: transcripts.input.checked });
      delete next.continuityEnabled;   // read by nothing; dropped from files that still carry it
      const changed = !sameSettings(before, next);
      await window.voice.saveSettings(next);
      if (changed) window.dispatchEvent(new Event('adam:voice-settings-saved'));
      Object.keys(saved).forEach(key => delete saved[key]);
      Object.assign(saved, next);
    },
  };
}

// ----- secrets: the wallet. Values go in here and never come back out.
// The kinds the wallet offers (wallet.cjs), and any other secret.
const SECRET_KINDS = [['variable', 'Environment variable'], ['oauth', 'OAuth sign-in'], ['cookies', 'Session cookies'], ['account', 'Account'], ['secret', 'Other secret']];
const KIND_HINTS = {
  variable: 'A name and a value, such as GITHUB_TOKEN. Commands, programs and extensions you allow get it under that name.',
  oauth: 'A sign-in to a service. You sign in once in your browser; Adam keeps the tokens and renews them.',
  cookies: 'One site’s session. Kept from a browser panel where you signed in, or pasted. Interfaces and panels on that site use it.',
  account: 'One site’s username and password. Adam alone uses them, to sign in there again when its session runs out.',
  secret: 'Anything else. Give it a variable name if commands should get it as one.',
};
const OLD_KINDS = { 'api-key': 'variable', token: 'variable', login: 'account' };
// What a wallet entry may be used by, as choices: what exists to use one (the endpoint, xAI's
// voice, web app interfaces and their programs, extensions, commands) and the sites it is a
// login for. A use already given that is none of these stays, under its own name.
async function walletUses(given = []) {
  const [{ apis = [], programs = [] } = {}, servers = []] = await Promise.all([call('api.list').catch(() => ({})), call('mcp.servers').catch(() => [])]);
  const known = [['api:models', 'The OpenAI-compatible endpoint (Accounts)'], ['api:xai', 'Calls on xAI’s voice (Voice)'], ['shell', 'Commands in shell widgets'],
    ...apis.map(api => ['api:' + api.id, 'Web app interface: ' + api.name]), ...programs.map(program => ['program:' + program.id, 'Program: ' + program.name]),
    ...servers.map(server => [(server.transport === 'http' ? 'api:' : 'program:') + 'mcp-' + server.id, 'Extension: ' + server.name])];
  const box = element('div', 'wallet-uses');
  const chosen = new Set(given);
  const option = (use, label) => {
    const row = checkbox(label, chosen.has(use));
    row.input.dataset.use = use;
    return row.label;
  };
  for (const [use, label] of known) box.append(option(use, label));
  for (const use of given.filter(use => !known.some(([id]) => id === use))) box.append(option(use, use.startsWith('browser:') ? 'Sign-in on ' + use.slice(8) : use));
  return { node: [box], value() {
    return [...box.querySelectorAll('input[data-use]')].filter(input => input.checked).map(input => input.dataset.use);
  } };
}

async function secretsPane(context = {}) {
  const node = element('div', 'settings-pane');
  const status = element('p', 'error quiet h-notice h-bad');
  const guard = fn => async () => { status.textContent = ''; try { await fn(); } catch (err) { status.textContent = err.message; } };
  const changed = () => context.stale?.(['accounts', 'voice', 'extensions']);
  const originOf = (address) => {
    const text = String(address ?? '').trim();
    if (!text) return '';
    try { return new URL(/^https?:\/\//.test(text) ? text : 'https://' + text).origin; } catch { throw Error('Enter the site as an address, such as https://example.com'); }
  };
  // One form for every kind: what it asks for follows the kind chosen.
  async function editor(credential, done, given = null) {
    const box = element('section', 'settings-group wallet-editor');
    const kindOf = OLD_KINDS[credential?.kind ?? given?.kind] ?? credential?.kind ?? given?.kind ?? 'variable';
    const kind = selectInput(SECRET_KINDS, kindOf);
    kind.dataset.setting = 'walletKind';
    kind.disabled = Boolean(credential);
    const hint = element('p', 'quiet settings-note');
    const name = textInput(credential?.name ?? given?.name, 'GitHub token');
    const variable = textInput(credential?.variable ?? given?.variable ?? '', 'GITHUB_TOKEN');
    const site = textInput(credential?.site ?? given?.site ?? '', 'https://example.com');
    const username = textInput(credential?.username ?? '');
    const secret = textInput('', credential ? 'Leave blank to keep what is kept' : '');
    secret.type = 'password';
    secret.autocomplete = 'new-password';
    const cookies = textArea('', credential ? 'Leave blank to keep what is kept' : 'name=value; other=value');
    const until = textInput(credential?.expiresAt ? credential.expiresAt.slice(0, 10) : '', '');
    until.type = 'date';
    const service = credential?.service ?? given?.service ?? {};
    const authorizeUrl = textInput(service.authorizeUrl ?? '', 'https://example.com/oauth/authorize');
    const tokenUrl = textInput(service.tokenUrl ?? '', 'https://example.com/oauth/token');
    const clientId = textInput(service.clientId ?? '');
    const scopes = textInput((service.scopes ?? []).join(' '), 'read write');
    const note = textInput(credential?.note ?? '', 'What it is for');
    const allow = await walletUses(credential?.allow ?? given?.allow ?? []);
    const fields = {
      name: labelled('Name', name), variable: labelled('Variable name', variable), site: labelled('Site', site, 'Its address.'),
      username: labelled('Username', username), secret: labelled('Value', secret), cookies: labelled('Cookies', cookies, 'As the site sends them: name=value, separated by ;'),
      until: labelled('Runs out on', until, 'Optional. The wallet says when the session has run out.'),
      authorizeUrl: labelled('Sign-in address', authorizeUrl), tokenUrl: labelled('Token address', tokenUrl), clientId: labelled('Client id', clientId), scopes: labelled('Scopes', scopes, 'Separated by spaces.'),
      note: labelled('Note', note), allow: Object.assign(element('div', 'wallet-allow'), {}),
    };
    fields.allow.append(element('div', 'h-field', 'May be used by'), ...allow.node);
    const SHOWN = { variable: ['name', 'variable', 'secret', 'note', 'allow'], oauth: ['name', 'authorizeUrl', 'tokenUrl', 'clientId', 'scopes', 'note', 'allow'],
      cookies: ['site', 'cookies', 'until', 'name', 'allow'], account: ['site', 'username', 'secret', 'name'], secret: ['name', 'secret', 'variable', 'note', 'allow'] };
    const sync = () => {
      hint.textContent = KIND_HINTS[kind.value];
      // Shown in the order that kind is filled in: a site first where the entry is a site's.
      holder.replaceChildren(...SHOWN[kind.value].map(key => fields[key]));
      fields.secret.firstChild.textContent = kind.value === 'account' ? 'Password' : 'Value';
      fields.variable.querySelector('.setting-hint')?.remove();
      if (kind.value === 'secret') fields.variable.append(element('span', 'quiet setting-hint', 'Optional.'));
      name.placeholder = { variable: 'GitHub token', oauth: 'GitHub sign-in', cookies: 'Taken from the site when empty', account: 'Taken from the site when empty', secret: 'Signing key' }[kind.value];
    };
    const holder = element('div', 'wallet-fields');
    kind.onchange = sync;
    sync();
    const save = async () => {
      const chosen = kind.value;
      const origin = originOf(site.value);
      const label = name.value.trim() || (origin ? new URL(origin).hostname + (chosen === 'cookies' ? ' session' : ' account') : '');
      const entry = { ...(credential ? { id: credential.id } : {}), name: label, kind: chosen };
      if (['variable', 'secret'].includes(chosen)) Object.assign(entry, { variable: variable.value.trim(), ...(secret.value ? { secret: secret.value } : {}), note: note.value.trim(), allow: allow.value() });
      if (chosen === 'oauth') Object.assign(entry, { service: { authorizeUrl: authorizeUrl.value.trim(), tokenUrl: tokenUrl.value.trim(), clientId: clientId.value.trim(), scopes: scopes.value }, note: note.value.trim(), allow: allow.value() });
      if (chosen === 'cookies') Object.assign(entry, { site: origin, ...(cookies.value.trim() ? { secret: cookies.value.trim() } : {}), expiresAt: until.value ? new Date(until.value + 'T23:59:59').toISOString() : '', allow: allow.value() });
      if (chosen === 'account') Object.assign(entry, { site: origin, username: username.value.trim(), ...(secret.value ? { secret: secret.value } : {}) });
      await call('wallet.save', entry);
      secret.value = '';
      cookies.value = '';
      changed();
      await load();
    };
    const pair = element('div', 'settings-pair');
    pair.append(labelled('Kind', kind));
    box.append(element('h3', '', credential ? 'Replace ' + credential.name : 'New entry'), pair, hint, holder,
      commandList('settings-actions', button('Cancel', done), button(credential ? 'Replace' : 'Add', guard(save))));
    return box;
  }
  // Sign-ins typed into the embedded browser, saved as the site's account and session. Off by default.
  function saveLogins(options) {
    const box = checkbox('Keep sign-ins from browser panels', options.saveLogins === true,
      'When you sign in on a site in a browser panel, its account and its session are kept here, and updated when they change. They are used for that site only.');
    box.input.onchange = guard(async () => { await call('wallet.setOptions', { saveLogins: box.input.checked }); });
    return box.label;
  }
  // The session of a site open in a browser panel, kept at once.
  async function fromPanel() {
    const open = await call('browser.sessions').catch(() => []);
    const sites = [...new Map(open.filter(item => /^https?:/.test(item.url)).map(item => [new URL(item.url).origin, item.sessionId])).entries()];
    if (!sites.length) return element('p', 'quiet settings-note', 'To keep a site’s session, open it in a browser panel and sign in; it then shows here.');
    const pick = selectInput(sites.map(([origin, id]) => [id, origin]), sites[0][1]);
    const row = element('div', 'settings-pair');
    row.append(labelled('Keep the session of a browser panel', pick), commandList('settings-actions', button('Keep session', guard(async () => {
      const kept = await call('browser.saveSession', { sessionId: pick.value });
      notice(kept.saved ? 'Kept the session of ' + kept.site : 'Nothing kept: ' + kept.reason);
      changed();
      await load();
    }))));
    return row;
  }
  const detail = (credential) => {
    const when = credential.expiresAt ? (credential.expired ? 'ran out ' : 'runs out ') + new Date(credential.expiresAt).toLocaleDateString() : '';
    const where = credential.kind === 'variable' || (credential.kind === 'secret' && credential.variable) ? 'as ' + credential.variable
      : credential.site ? credential.site : '';
    const state = credential.kind === 'oauth' ? (credential.hasSecret ? 'signed in' : 'not signed in') : '';
    return [where, credential.username, state, when, credential.note].filter(Boolean).join(' · ');
  };
  async function load() {
    const [{ protection, credentials }, options] = await Promise.all([call('wallet.list'), call('wallet.options')]);
    const list = element('ul', 'rows');
    for (const credential of credentials) {
      const line = element('li', 'row wallet-row');
      line.dataset.allowed = String(!credential.expired);
      const oauth = credential.kind === 'oauth' ? [credential.hasSecret
        ? button('Sign out', guard(async () => { await call('wallet.signOut', { name: credential.name }); await load(); }))
        : button('Sign in', guard(async () => { await call('wallet.signIn', { name: credential.name }); notice('Sign in to ' + credential.name + ' in your browser; the wallet shows it when it is done.'); }))] : [];
      const tools = commandList('settings-actions', ...oauth,
        button('Replace', async () => node.replaceChildren(await editor(credential, () => load().catch(notice)), status)),
        askFirst('Remove', 'Remove ' + credential.name + '? What uses it stops working; it can’t be undone', guard(async () => { await call('wallet.remove', { id: credential.id }); changed(); await load(); })));
      line.append(element('span', 'row-name', credential.name), element('span', 'access-state', SECRET_KINDS.find(([id]) => id === credential.kind)?.[1] ?? credential.kind),
        element('span', 'quiet row-detail', detail(credential)), tools);
      list.append(line);
    }
    const group = element('section', 'settings-group');
    group.append(element('h3', '', 'Secrets Wallet'),
      element('p', 'quiet settings-note', 'Environment variables, sign-ins, site sessions and accounts, and any other secret. Agents see names only; values are kept out of chat, logs and widgets. '
        + (protection === 'os-keyring' ? 'Values are encrypted with your system keyring.' : 'No system keyring was found, so values are protected only by the file’s permissions.')),
      credentials.length ? list : element('p', 'quiet', 'Nothing kept yet.'),
      commandList('settings-actions', button('Add', async () => node.replaceChildren(await editor(null, () => load().catch(notice)), status))),
      await fromPanel(), saveLogins(options));
    node.replaceChildren(group, status);
  }
  await load();
  // Another section's “Add in the Wallet”: the entry it names, ready to be typed.
  const focus = async (wanted) => {
    if (!wanted?.name) return;
    const { credentials } = await call('wallet.list');
    const existing = credentials.find(item => item.name === wanted.name);
    node.replaceChildren(await editor(existing ?? null, () => load().catch(notice), existing ? null : wanted), status);
  };
  // An OAuth sign-in finished in the browser, or an entry kept from elsewhere, shows at once.
  const changedOutside = (type) => { if (type === 'wallet.changed' && !node.querySelector('.wallet-editor')) load().catch(() => {}); };
  return { node, live: true, focus, changed: changedOutside };
}

// ----- connections: API contracts drafted by agents, and the programs that call them
// only: the groups shown: feeds (sources), contracts, progs (utilities), wake (triggers), hosts (agent hosts).
async function connectionsPane(_context, only = ['feeds', 'contracts', 'progs', 'wake', 'hosts']) {
  const node = element('div', 'settings-pane');
  const status = element('p', 'error quiet h-notice h-bad');
  const guard = fn => async () => { status.textContent = ''; try { await fn(); await load(); } catch (err) { status.textContent = err.message; } };
  let generation = 0;
  async function load() {
    const version = ++generation;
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
          askFirst('Remove', 'Remove this source? It can’t be undone', guard(() => call('connections.remove', { id: connection.id })))));
      const failure = card.querySelector('.result');
      if (failure) failure.dataset.ok = 'false';
      feeds.append(card);
    }
    if (!linked.length) feeds.append(element('p', 'quiet h-empty', 'None yet. Ask the assistant to follow a feed, your mail or CI.'));
    const contracts = element('section', 'settings-group');
    contracts.append(element('h3', '', 'Web app interfaces'),
      element('p', 'quiet settings-note', 'What a web app can be asked, drafted by a session from what a browser panel recorded. Review one before approving it: programs can only ask what it lists.'));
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
        askFirst('Remove', 'Remove this interface and its programs? It can’t be undone', guard(() => call('api.remove', { id: api.id })))));
      contracts.append(card);
    }
    if (!apis.length) contracts.append(element('p', 'quiet h-empty', 'None yet. Ask the assistant to draft one after using a web app in a browser panel.'));
    const progs = element('section', 'settings-group');
    progs.append(element('h3', '', 'Programs'),
      element('p', 'quiet settings-note', 'Small programs that use an approved interface: they take inputs, make one or more requests and give a result. One that only reads is ready when its interface is approved; one that changes data waits for your approval. Adam makes the requests, with the sign-in from the Wallet.'));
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
        askFirst('Remove', 'Remove this program? It can’t be undone', guard(() => call('program.remove', { id: program.id })))));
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
          askFirst('Remove', 'Remove this trigger? It can’t be undone', guard(() => call('trigger.remove', { id: trigger.id })))));
      wake.append(card);
    }
    if (!triggers.length) wake.append(element('p', 'quiet', approved.length ? 'None yet.' : 'None yet. A trigger needs a connected feed, mailbox, CI or an enabled program to watch.'));
    if (approved.length || node.querySelector('textarea')) {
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
            where: contains.value.trim() ? [{ field: field.trim(), contains: rest.join(':').trim() }] : [], instruction: instruction.value }).then(() => { name.value = contains.value = instruction.value = ''; adder.open = false; });
        }))));
      wake.append(adder);
    }
    // Other agent hosts whose sessions the book follows (host/ahp-follow.cjs): Adam only listens.
    const followed = await call('sessions.hosts').catch(() => ({ hosts: [] }));
    const hosts = element('section', 'settings-group');
    hosts.append(element('h3', '', 'Agent hosts'),
      element('p', 'quiet settings-note', 'Other agent programs whose sessions this book follows, such as another Adam on a repository. Their sessions show under Activity, and the voice tells you when one waits for you. Adam only listens.'));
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
          askFirst('Remove', 'Stop following ' + host.name + '?', guard(() => call('sessions.host.remove', { name: host.name })))));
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
      pair.append(labelled('Name', name), labelled('Repository or socket', where, 'A repository folder, or the path of the program’s socket (ending in .sock).'));
      const adder = element('details', 'disclosure h-disclosure');
      adder.append(element('summary', 'quiet', 'Follow a host'), pair, commandList('settings-actions', button('Follow', guard(() => {
        const path = where.value.trim();
        return call('sessions.host.add', { name: name.value.trim(), ...(/\.sock(et)?$/.test(path) ? { socket: path } : { worktree: path }) }).then(() => { name.value = where.value = ''; adder.open = false; });
      }))));
      hosts.append(adder);
    }
    // Started with ADAM_REHEARSE: a made-up session through the real journal, for trying things by hand.
    if (followed.rehearsal) hosts.append(commandList('settings-actions', button('Rehearse a session', guard(() => call('dev.rehearse', {}))),
      button('Rehearse, waking the assistant', guard(() => call('dev.rehearse', { wake: true })))));
    if (version !== generation) return;
    const shown = only.map(name => ({ feeds, contracts, progs, wake, hosts })[name]);
    if (!node.children.length) { node.append(...shown, status); return; }
    for (const [index, section] of shown.entries()) {
      const current = node.children[index];
      const draft = current.querySelector(':scope > details');
      const fresh = section.querySelector(':scope > details');
      if (!draft || !fresh) { current.replaceWith(section); continue; }
      const source = draft.querySelector('select');
      if (source) {
        const selected = source.value;
        source.replaceChildren(...fresh.querySelector('select').options);
        if ([...source.options].some(option => option.value === selected)) source.value = selected;
        draft.querySelector('button').disabled = !source.options.length;
      }
      for (const child of [...current.children]) if (child !== draft) child.remove();
      for (const child of [...section.children]) {
        if (child === fresh) continue;
        if (child.compareDocumentPosition(fresh) & Node.DOCUMENT_POSITION_FOLLOWING) current.insertBefore(child, draft);
        else current.append(child);
      }
    }
  }
  await load();
  // What changes behind the pane (a source's state, a trigger, a followed host) is shown, soon
  // after and once for a burst.
  let again;
  const changed = type => {
    if (!['connections.changed', 'triggers.changed', 'trigger.finished', 'sessions.host.changed'].includes(type)) return;
    clearTimeout(again);
    again = setTimeout(() => load().catch(() => {}), 400);
  };
  return { node, live: true, changed, close: () => clearTimeout(again) };
}

// ----- access: what the voice assistant and dispatched helpers can do, read from the host
async function accessPane() {
  const node = element('div', 'settings-pane');
  // Whether the sessions of a call and the helpers they start may run commands. Applies at once.
  // The voice itself only talks and hands over, so it has no control here.
  const MODE_LABELS = { ask: 'Ask me for each command', allow: 'Allow', off: 'Off' };
  async function permissionsGroup() {
    const { commands, options } = await call('permissions.read');
    const group = element('section', 'settings-group access-permissions');
    const input = selectInput(options.worker.map(mode => [mode, MODE_LABELS[mode]]), commands.worker);
    input.dataset.setting = 'commands';
    input.onchange = async () => {
      try { await call('permissions.set', { commands: { worker: input.value } }); await load(); }
      catch (err) { notice(err); }
    };
    group.append(element('h3', '', 'Commands'), labelled('Commands a session runs', input),
      element('p', 'quiet settings-note', 'Every command: in a shell widget on the canvas, and with Codex’s or Claude’s own shell. With Ask or Off their own shell is off, and each command goes through a shell widget, where you can follow it, type into it and stop it.'));
    return group;
  }
  const load = async () => {
    const [permissions, report] = await Promise.all([permissionsGroup(), call('access.report', { agent: 'worker' })]);
    node.replaceChildren(permissions, card(report));
  };
  const row = (label, state, detail) => {
    const line = element('li', 'row');
    line.dataset.allowed = String(Boolean(state));
    line.append(element('span', 'row-name', label), element('span', 'access-state', state === true ? 'Allowed' : state || 'Not allowed'));
    if (detail) line.append(element('span', 'quiet row-detail', detail));
    return line;
  };
  // Where it may do it, in a few words; the technical how is in Details.
  const where = value => value?.permitted ? (value.scope ? 'in ' + value.scope : '') : (value?.why ?? '');
  function card(report) {
    const section = element('section', 'settings-group access-card');
    const list = element('ul', 'rows');
    const canvas = Object.entries({ read: 'read', write: 'write', widgets: 'widgets', panels: 'panels', appearance: 'appearance' })
      .filter(([key]) => report.canvas[key]).map(([, word]) => word);
    const commands = report.commands?.permitted ? 'Allowed' : report.shell?.permitted ? (report.shell.approval === 'none' ? 'Allowed' : 'Asks you') : 'Off';
    const mcp = report.mcpTools ?? [];
    list.append(
      row('Canvas', canvas.length > 0, canvas.join(', ')),
      row('Read files', report.files?.read?.permitted === true, where(report.files?.read)),
      row('Create and edit files', report.files?.edit?.permitted === true, where(report.files?.edit)),
      row('Commands', commands === 'Off' ? false : commands, commands === 'Asks you' ? 'each one, in its shell widget' : ''),
      row('Network', report.network?.permitted === true, report.network?.permitted ? 'for the commands it runs' : ''),
      row('Connect outside feeds', report.connections.manage, report.connections.manage ? report.connections.kinds.join(', ') : ''),
      row('Tools from extensions', mcp.some(tool => tool.permitted), mcp.length ? mcp.filter(tool => tool.permitted).length + ' of ' + mcp.length : 'none connected'));
    // The rest is for when something does not work: the sources, the tools, and how each is reached.
    const details = element('details', 'disclosure h-disclosure');
    const sources = element('ul', 'rows');
    for (const source of report.sources) {
      const line = element('li', 'row');
      line.dataset.allowed = String(source.available);
      const can = [source.read && 'read', source.subscribe && 'follow'].filter(Boolean).join(', ') || 'no access';
      const state = element('span', 'access-state', source.status);
      if (source.error) state.title = source.error;
      line.append(element('span', 'row-name', source.sourceId), state, element('span', 'quiet row-detail', [can, source.warning].filter(Boolean).join(' · ')));
      sources.append(line);
    }
    const missing = report.tools.filter(tool => !tool.available);
    details.append(element('summary', 'quiet', 'Details'), element('p', 'quiet settings-note', report.description),
      element('h4', 'access-heading', 'Sources'), sources,
      element('h4', 'access-heading', 'Tools' + (missing.length ? ' · ' + missing.length + ' unavailable' : '')),
      element('p', 'quiet', report.tools.map(tool => tool.tool + (tool.available ? '' : ' (unavailable)')).join(', ')),
      commandList('settings-actions', button('Refresh', () => load().catch(notice))));
    section.append(element('h3', '', 'What sessions may do'), list, details);
    return section;
  }
  await load();
  return { node, live: true };
}

// Whether two stored settings say the same, whatever the order of their keys.
const sameSettings = (a, b) => { const flat = (v) => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([m], [n]) => m < n ? -1 : 1)) : x); return flat(a) === flat(b); };
// A section made of parts (the panes above, or pieces of them), shown one after the other: it is
// saved with Save if any part is, and a part that applies at once keeps doing so inside it.
const compose = (...builders) => async context => {
  const settled = await Promise.allSettled(builders.map(build => build(context)));
  const parts = settled.filter(result => result.status === 'fulfilled').map(result => result.value);
  const live = parts.every(part => part.live || !part.save);
  const node = element('div', 'settings-pane');
  for (const result of settled) {
    if (result.status === 'rejected') { node.append(element('p', 'error h-notice h-bad', result.reason?.message ?? String(result.reason))); continue; }
    const part = result.value;
    node.append(!live && (part.live || !part.save) ? applyAtOnce(part.node) : part.node);
  }
  return { node, live,
    ...(live ? {} : { async save() { for (const part of parts) if (part.save && !part.live) await part.save(); } }),
    changed: (type, payload) => { for (const part of parts) part.changed?.(type, payload); },
    close: () => { for (const part of parts) part.close?.(); },
    focus: wanted => parts.find(part => part.focus)?.focus(wanted) };
};
// A short line on what a section is for, at its head.
const lead = text => async () => ({ node: element('p', 'quiet settings-lead', text), live: true });
// Settings follows how Adam works: the call (the voice, and how its work is coordinated), the
// scopes a session works in, what reaches Adam from outside, and what is the user's own.
const SECTIONS = [
  ['The call', [
    ['voice', 'Voice', context => voicePane(context, 'call')],
    ['coordination', 'Coordination', compose(lead('How a call’s work is coordinated: who follows the call, what the sessions it starts run on, and what it remembers.'),
      context => modelsPane(context, { call: true, roles: ['assistant', 'worker', 'wake'], scopes: ['research'], legacyThreadOptions }),
      context => voicePane(context, 'memory'), context => connectionsPane(context, ['hosts']))],
  ]],
  ['Where work is done', [
    ['canvas', 'Canvas', compose(workspacePane, context => modelsPane(context, { scopes: ['page'] }))],
    ['widgets', 'Widgets', compose(librariesPane, context => modelsPane(context, { scopes: ['widgets'] }))],
    ['connections', 'Web apps and connections', compose(context => connectionsPane(context, ['feeds', 'contracts', 'progs', 'wake']), context => modelsPane(context, { scopes: ['browser'] }))],
    ['system', 'System', compose(accessPane, context => modelsPane(context, { scopes: ['system'] }))],
  ]],
  ['Outside', [
    ['extensions', 'Extensions', compose(lead('Extensions add to what Adam can do. For now they are MCP servers: other programs whose tools Adam, its helpers and your clients can use. Other kinds of extension will be listed here.'), mcpPane)],
    ['sharing', 'Sharing', sharingPane],
  ]],
  ['Yours', [
    ['wallet', 'Wallet', secretsPane],
    ['accounts', 'Accounts', context => modelsPane(context, { providers: true })],
    ['input', 'Input', keysPane],
    ['diagnostics', 'Diagnostics', context => modelsPane(context, { caching: true })],
  ]],
];
const TABS = SECTIONS.flatMap(([, tabs]) => tabs);

// A host event, for the panes of an open dialog that follow it (pane.changed).
let follow = null;
export function settingsEvent(type, payload) { follow?.(type, payload); }

export function openSettings({ onVisibility = () => {}, runInTerminal, current, preview, tab = 'canvas' }) {
  const dialog = get('dialog');
  if (dialog.open) return;
  const body = get('dialog-form');
  dialog.dataset.settings = 'true';
  const panes = new Map();   // id -> { holder, pane?, dirty }
  const error = element('p', 'error quiet h-notice h-bad');
  const tabs = element('nav', 'settings-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-orientation', 'vertical');
  const content = element('div', 'settings-content');
  // Every section applies a change as it is made: a pane with a save of its own is saved a moment
  // after a control of it changes (a text field when it is left), and once more when the dialog closes.
  const dirty = () => [...panes.values()].filter(entry => entry.dirty && entry.pane?.save);
  let saving = Promise.resolve();
  const saveNow = entry => {
    clearTimeout(entry.timer);
    if (!entry.dirty || !entry.pane?.save) return saving;
    entry.dirty = false;
    saving = saving.then(async () => {
      try { await entry.pane.save(); error.textContent = ''; }
      catch (err) { error.textContent = err.message; }
    });
    return saving;
  };
  const context = { runInTerminal, leave: () => dialog.close(), current, preview, show: (id, wanted) => show(id, wanted),
    // Sections that show what another one changed are built again when next shown.
    stale: ids => { for (const id of ids) { const entry = panes.get(id); if (!entry || entry.holder.hidden === false) continue; saveNow(entry); entry.pane?.close?.(); entry.holder.remove(); panes.delete(id); } } };
  let closed = false;
  // wanted: what another section asked this one to open (the Wallet's entry to add), given to its focus.
  function show(id, wanted) {
    if (!TABS.some(([name]) => name === id)) id = TABS[0][0];
    for (const control of tabs.querySelectorAll('[data-tab]')) {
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
      entry.ready = TABS.find(([name]) => name === id)[2](context);
      entry.ready.then(pane => {
        // A pane that was still loading when the dialog closed is let go at once (its timers with it).
        if (closed) { pane.close?.(); return; }
        entry.pane = pane;
        holder.replaceChildren(pane.node);
        if (!pane.live) holder.addEventListener('change', () => {
          entry.dirty = true;
          clearTimeout(entry.timer);
          entry.timer = setTimeout(() => saveNow(entry), 300);
        });
      }).catch(err => holder.replaceChildren(element('p', 'error h-notice h-bad', err.message)));
    }
    for (const [name, entry] of panes) entry.holder.hidden = name !== id;
    if (wanted) panes.get(id).ready?.then(pane => pane.focus?.(wanted)).catch(() => {});
    // The section chosen has the focus, so the list shows one place, not the first tab focused on opening.
    tabs.querySelector('[data-tab="' + id + '"]')?.focus({ preventScroll: true });
    content.scrollTop = 0;
  }
  for (const [group, entries] of SECTIONS) {
    tabs.append(Object.assign(element('p', 'settings-tabs-group', group), { role: 'presentation' }));
    for (const [id, label] of entries) {
      const control = button(label, () => show(id), 'h-tab');
      control.dataset.tab = id;
      control.setAttribute('role', 'tab');
      tabs.append(control);
    }
  }
  const head = element('header', 'settings-head');
  head.append(element('h2', 'h-title', 'Settings'));
  const main = element('div', 'settings-main');
  main.append(tabs, content);
  body.replaceChildren(head, main, error, commandList('actions', button('Close', () => dialog.close())));
  attachScrollbar(content, { label: 'Settings' });
  body.onsubmit = event => { event.preventDefault(); for (const entry of dirty()) saveNow(entry); };
  follow = (type, payload) => { for (const entry of panes.values()) { try { Promise.resolve(entry.pane?.changed?.(type, payload)).catch(() => {}); } catch {} } };
  dialog.addEventListener('close', () => {
    delete dialog.dataset.settings;
    closed = true;
    follow = null;
    for (const entry of dirty()) saveNow(entry);
    for (const entry of panes.values()) entry.pane?.close?.();
    onVisibility(false);
  }, { once: true });
  show(tab);
  dialog.showModal();
  onVisibility(true);
}
