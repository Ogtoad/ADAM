import { AudioCall, PipelineCall, wireLabel } from './media.mjs';
import { StreamCall } from './xai-call.mjs';
import { lineDriver } from './scope.mjs';
import { call, element, notice } from '../../ui/ui.mjs';
import { follower } from './voice-log.mjs';
import { attachScrollbar } from '../../ui/scrollbar.mjs';
import { attention, rank } from './attention.mjs';
import { TIMING } from './voice-eye.mjs';
import { pointing } from './pointing.mjs';
import { voiceState, published, sessionWork } from './voice-state.mjs';
import { behaviourNow, hint, holdAction, onKeysChanged } from '../../ui/keys.mjs';

// How much of the activity log is shown. Each line has a level; a setting shows its own level
// and everything more important.
// None hides the log altogether.
// A global talk key held: how long without a repeat ends it, before and after the first repeat.
const GLOBAL_HOLD = { firstMs: 1200, repeatMs: 350 };
export const SHOW_LEVELS = [['none', 'None'], ['essential', 'Essential'], ['status', 'Status'], ['debug', 'Debug']];
const RANK = { none: -1, essential: 0, status: 1, debug: 2 };
const PROGRESS = /^(Opening mic|Connecting|Listening|Speaking|Muted|Heard |Helper is working|Helper interrupted|Helper reads the call|Handed to the helper|Thinking on |Tool · |Speaking a result|Call ended|Signed in$)/;
// Replies, errors and anything that needs the user are essential; progress is status; the rest
// (transcript marks, notes to the voice, wire events) is diagnostic.
export function lineLevel(text, tone = '') {
  if (tone === 'warn' || /^Helper answered|^Helper tells you|^Helper failed|^Nothing thinks for this call|nothing thinks for this call$|without an answer|needs your answer|^Sign in /i.test(text)) return 'essential';
  return PROGRESS.test(text) ? 'status' : 'debug';
}

let autoStarted = false;

export function voiceView(callbacks, config = {}) {
  // One object: <div.voice-control> <div.voice-scope> scope + controls </div> <ol.voice-log> </div>
  const root = element('div', 'voice-control');
  const scope = element('div', 'voice-scope');
  const wave = element('canvas');
  wave.setAttribute('aria-hidden', 'true');
  // The card has no buttons: its actions are in its context menu (see actions below).
  const caption = element('p', 'voice-state');
  const audio = element('audio');
  scope.append(wave, caption, audio);
  // What the voice session is doing, oldest first and newest at the bottom, hanging under the
  // circle (its shape is set by voice-log.mjs). Older lines rise towards the line and fade out;
  // the log can be scrolled back, and a foot under it says what arrived meanwhile.
  const log = element('ol', 'voice-log');
  const foot = element('div', 'voice-log-foot');
  const newer = element('button', 'voice-log-newer');
  const collapse = element('button', 'voice-log-collapse', 'Collapse');
  newer.type = collapse.type = 'button';
  foot.append(newer, collapse);
  root.append(scope, log, foot);
  log.setAttribute('aria-live', 'polite');
  log.setAttribute('aria-label', 'Voice activity');
  // Scrolled back while expanded, the log has the scrollbar component (its own follower keeps the end).
  attachScrollbar(log, { when: () => log.dataset.expanded === 'true' });
  let lastLine = '';
  let show = RANK[config.show] === undefined ? 'essential' : config.show;
  const lines = [];   // everything said lately, so a change of level can show what was hidden
  const KEEP = 200;
  const follow = follower(log, ({ following, unseen }) => {
    root.dataset.follow = String(following);
    newer.hidden = !unseen;
    newer.textContent = unseen === 1 ? '1 newer' : unseen + ' newer';
  }, KEEP);
  newer.hidden = true;
  root.dataset.follow = 'true';
  newer.onclick = () => follow.toEnd();
  log.addEventListener('scroll', () => follow.scrolled(), { passive: true });
  // Whether the box or a line in it changes size (a reflow, a font arriving), the end stays in view.
  const logSize = new ResizeObserver(() => follow.settle());
  logSize.observe(log);
  // Dropping the oldest line keeps the reader's place when they are scrolled back.
  const drop = line => {
    const node = line.node;
    if (!node?.isConnected) return;
    const next = node.nextElementSibling;
    const before = next?.offsetTop ?? 0;
    node.remove();
    logSize.unobserve(node);
    if (next) follow.removedAbove(before - next.offsetTop);
  };
  const visible = line => RANK[line.level] <= RANK[show];
  // A reply is shown as what was said, set like a quotation; everything else is a quiet note.
  const row = line => {
    // (A helper on the Models route speaks through call.report: "Helper tells you".)
    const reply = /^Helper (?:answered|tells you) · (.+)$/.exec(line.text);
    const item = element('li', reply ? 'reply' : '', reply ? reply[1] : line.text);
    if (line.tone) item.dataset.tone = line.tone;
    return item;
  };
  function say(text, tone = '', level) {
    const line = String(text ?? '').trim();
    if (!line || line === lastLine) return;
    lastLine = line;
    const entry = { text: line, tone, level: level ?? lineLevel(line, tone) };
    lines.push(entry);
    if (lines.length > KEEP) drop(lines.shift());
    if (!visible(entry)) return;
    entry.node = row(entry);
    log.append(entry.node);
    root.dataset.empty = 'false';
    logSize.observe(entry.node);
    follow.added();
  }
  // Compact, the log is a short tail under the circle. Expanded (kept with the widget), the tail
  // grows to the circle's width and several times its height, and its text can be selected.
  let expanded = config.logExpanded === true;
  collapse.onclick = () => callbacks?.configure?.({ logExpanded: false });
  log.addEventListener('dblclick', event => {
    if (expanded || event.target.closest('a, button')) return;
    callbacks?.configure?.({ logExpanded: true });
  });
  function paint() {
    log.dataset.expanded = String(expanded);
    root.dataset.log = expanded ? 'expanded' : 'compact';
    root.dataset.show = show;
    for (const line of lines) { if (line.node) logSize.unobserve(line.node); line.node = visible(line) ? row(line) : null; }
    log.replaceChildren(...lines.filter(visible).map(line => line.node));
    for (const node of log.children) logSize.observe(node);
    // An empty log has no stem: the widget is the head alone until there is a line to show.
    root.dataset.empty = String(!log.children.length);
    follow.toEnd();
  }
  function setShow(next) {
    if (RANK[next] === undefined || next === show) return;
    show = next;
    paint();
  }
  function setExpanded(next) {
    if (next === expanded) return;
    expanded = next;
    paint();
  }

  let track, starting, connected, deadline, key, state = 'Idle', signed = false;
  // Turn detection is off in this call's session: a turn is what is said while the microphone is open.
  let manualTurns = false;
  let generation = 0;
  // The line: the voice's waveform while it speaks, the listening eye between (scope.mjs,
  // voice-eye.mjs). Its random glances go to something on the page that is in sight.
  const page = () => root.closest('#canvas') ?? document.body;
  const inSight = rect => rect.width > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth;
  const line = lineDriver(wave, { marks: root, glance: () => {
    const rects = [...page().querySelectorAll('.block, .panel')].filter(node => !node.contains(root)).map(node => node.getBoundingClientRect()).filter(inSight);
    const rect = rects[Math.floor(Math.random() * rects.length)];
    return rect && { x: rect.left + rect.width / 2, y: rect.top + Math.min(rect.height / 2, 40) };
  } });
  // The call's state (voice-state.mjs): the call, what comes from the user, the assistant's voice,
  // and a helper's work. The eye shows it: a helper working makes it stop wandering and look only
  // where work is; a sound lifts the lids a little, speech opens them wide, and what was said
  // being understood is a blink. It is written on the card (data-voice-*) and told to the host,
  // which publishes it as the `voice.state` signal, each time it changes.
  const vstate = voiceState();
  let known = vstate.snapshot(), told = JSON.stringify(published(known)), telling = null, settling = null;
  function reflect() {
    clearTimeout(settling);
    const t = performance.now();
    vstate.advance(t);
    const now = vstate.snapshot();
    const before = known;
    known = now;
    line.call({ none: 'none', connecting: 'connecting', muted: 'muted' }[now.call] ?? (now.work !== 'idle' ? 'thinking' : 'listening'));
    if (now.input === 'recognised' && before.input !== 'recognised') line.nod();
    for (const key of ['call', 'input', 'output', 'work']) root.dataset['voice' + key[0].toUpperCase() + key.slice(1)] = now[key];
    // Changes that come together are told as one.
    if (JSON.stringify(published(now)) !== told) telling ??= setTimeout(() => {
      telling = null;
      const next = published(vstate.snapshot());
      if (JSON.stringify(next) === told) return;
      told = JSON.stringify(next);
      if (window.adam) call('voice.status', next).catch(() => {});
    }, 150);
    // Something changes by itself later (a sound let go, `recognised` settling): come back then.
    const wake = vstate.wake();
    if (wake !== null) settling = setTimeout(reflect, Math.max(0, wake - t) + 1);
  }
  const sessions = sessionWork();
  const setWorking = next => { vstate.working(Boolean(next), performance.now()); reflect(); };
  // What the service reports of the user's turn, as it arrives (media.mjs wireStage).
  const heardStage = stage => { vstate.wire(stage, performance.now()); say('Heard · ' + stage, '', 'debug'); reflect(); };
  // Where the eye looks is whatever the page says is happening (attention.mjs): a click, something
  // new or being written, a panel whose process is writing, something pointed out. A click is a
  // quick look; everything else is a look at work. While it looks at something more pressing (a
  // pointing, an arrival) a lesser thing does not take it away; only what is on screen, and not
  // this card itself, is looked at.
  let held = { rank: Infinity, until: 0 };
  const stopAttending = attention.on(({ node, point, kind }) => {
    let target = point;
    if (node) {
      if (!node.isConnected || node.contains(root)) return;
      const rect = node.getBoundingClientRect();
      if (!inSight(rect)) return;
      target = { x: rect.left + rect.width / 2, y: rect.top + Math.min(rect.height / 2, 60) };
    }
    if (!target) return;
    const t = performance.now();
    if (rank(kind) > held.rank && t < held.until) return;
    const look = kind === 'interacted' ? 'click' : 'work';
    line.look(target, look);
    held = { rank: rank(kind), until: t + (look === 'click' ? TIMING.clickMove + TIMING.clickHold : TIMING.workMove + TIMING.workHold) };
  });
  // The user's own clicks on the page (not on this card) are said here: the card is what cares.
  const clicked = event => { if (!root.contains(event.target)) attention.attend({ point: { x: event.clientX, y: event.clientY }, kind: 'interacted', by: { kind: 'user' } }); };
  document.addEventListener('pointerdown', clicked, true);
  function hostEvent(event) {
    const type = event?.type ?? '';
    if (type === 'voice.dispatched' || type === 'worker.dispatched') setWorking(true);
    if (type === 'voice.dispatch.finished') setWorking(false);
    // Every session the voice asked for, as the journal tells it: thinking, in a tool, waiting.
    if (type.startsWith('session.')) { const t = performance.now(); vstate.sessions(sessions.seen(event, t), t); reflect(); }
    if (type === 'talk.global') globalTalk(event.payload?.mode);
  }
  // What is pointed out on the page while the voice speaks of it (pointing.mjs) has a tick on the
  // card's rim towards it: while it speaks the line is the waveform, and there is no eye to look.
  let pointedAt = [], aiming = 0;
  const aim = (nodes = pointedAt) => {
    pointedAt = nodes;
    const target = nodes.at(-1);
    const from = root.getBoundingClientRect();
    const rect = target?.isConnected && !target.contains(root) ? target.getBoundingClientRect() : null;
    if (!rect || !from.width) { delete root.dataset.pointing; return; }
    const angle = Math.atan2(rect.top + Math.min(rect.height / 2, 60) - (from.top + from.height / 2), rect.left + rect.width / 2 - (from.left + from.width / 2));
    root.style.setProperty('--point-angle', angle.toFixed(3) + 'rad');
    root.dataset.pointing = 'true';
  };
  const stopPointing = pointing.on(aim);
  // The page moving under the card moves where the tick should point.
  const scrolled = () => { if (pointedAt.length && !aiming) aiming = requestAnimationFrame(() => { aiming = 0; aim(); }); };
  addEventListener('scroll', scrolled, { capture: true, passive: true });
  addEventListener('resize', scrolled, { passive: true });
  function status(next, source = 'none') {
    if (next !== state && next !== 'Idle') say(next);
    if ((next === 'Speaking') !== (state === 'Speaking')) pointing.speech(next === 'Speaking');
    state = next;
    vstate.status(next, performance.now());
    reflect();
    root.dataset.input = source;
    // The words in a span of their own, so a theme can set text around them (--voice-state-*).
    caption.replaceChildren(element('span', '', next === 'Idle' ? (signed || !window.voice ? 'Voice' : 'Signed out') : next));
    caption.dataset.live = String(next !== 'Idle');
    wave.dataset.input = source;
  }
  function waveform(frame, next = state, source = 'none', heard = 0) {
    // The audio first: a call's first frame of speech must not open the eye on its way.
    line.audio(frame);
    vstate.level(heard, performance.now());
    status(next, source);
    // Speech as the service hears it keeps the eye attending; a sound alone only lifts the lids.
    // (Speech taken from the level alone attends only while there is sound: the eye's own hold
    // covers the gaps between words, and is not added to the state's.)
    if (known.input === 'speech') { if (!vstate.fromLevel() || vstate.loud(heard)) line.hear(1); }
    else if (known.input === 'sound') line.sound(heard);
  }
  async function account() {
    if (!window.voice) return;
    try { signed = await window.voice.account(); status(state); } catch (err) { notice(err); }
  }
  async function signIn() {
    try { await window.voice.login(); } catch (err) { notice(err); }
  }
  const setMuted = muted => {
    if (!track || track.muted === muted) return;
    const wasOpen = track.muted === false;
    track.mute(muted);
    status(muted ? 'Muted' : 'Listening', muted ? 'none' : 'microphone');
    if (!manualTurns) return;
    // Opening the microphone starts a turn afresh and stops the assistant mid-sentence; closing
    // it hands the turn over and asks for the answer.
    if (!muted) for (const type of ['response.cancel', 'output_audio_buffer.clear', 'input_audio_buffer.clear']) track.send({ type });
    else if (wasOpen) for (const type of ['input_audio_buffer.commit', 'response.create']) track.send({ type });
  };
  async function mute() { if (track) setMuted(!track.muted); }
  // Hold to talk (keys.mjs, the talk action): while its key is held the microphone is on, and
  // off again when it comes up. With voiceInput 'hold' a call starts muted, so the key is the
  // only way in; with 'open' the key still lets a muted microphone through for a moment.
  let talking = false;
  const stopHold = holdAction(window, 'talk', {
    start() { if (track?.muted) { talking = true; setMuted(false); } },
    end() { if (talking) { talking = false; setMuted(true); } },
  });
  // The talk key pressed while another program has the keyboard (app/electron/global-talk.cjs). It only
  // ever says "down": toggle turns the microphone over at each press; hold opens it and keeps it
  // open while the key's repeats keep arriving, the first wait being long enough for the
  // system's delay before a held key starts repeating.
  let globalTimer = null, globalPulses = 0;
  const endGlobal = () => { clearTimeout(globalTimer); globalTimer = null; if (talking) { talking = false; setMuted(true); } };
  function globalTalk(mode) {
    if (!track) return;
    if (mode === 'toggle') { endGlobal(); setMuted(!track.muted); return; }
    if (globalTimer === null) {
      if (!track.muted) return;
      talking = true; globalPulses = 0;
      setMuted(false);
    }
    globalPulses += 1;
    clearTimeout(globalTimer);
    globalTimer = setTimeout(endGlobal, globalPulses > 1 ? GLOBAL_HOLD.repeatMs : GLOBAL_HOLD.firstMs);
  }
  // The setting changed during a call: the microphone follows it at once.
  let voiceInput = behaviourNow().voiceInput;
  const stopFollowing = onKeysChanged(() => {
    const next = behaviourNow().voiceInput;
    if (next === voiceInput) return;
    voiceInput = next;
    if (!talking) setMuted(next === 'hold');
  });
  async function start() {
    if (starting) return;
    if (!window.voice) { notice('Voice service is unavailable'); return; }
    const attempt = ++generation;
    let signaling = true;
    const pending = [];
    starting = true;
    status('Opening mic');
    try {
      if (!signed) {
        starting = false;
        status('Idle');
        await signIn();
        return;
      }
      const callKey = crypto.randomUUID();
      key = callKey;
      const observe = event => {
        if (attempt !== generation) return;
        if (signaling) {
          if (pending.length < 256) pending.push(event);
        } else window.voice.observe(callKey, event).catch(() => {});
      };
      // Startup latency is measured from here, the user's start, to the voice session being up.
      observe({ kind: 'begin', at: performance.now() });
      const processingStates = {
        'Microphone active': 'active',
        'Microphone quiet': 'quiet',
        'First incoming audio above threshold': 'audio',
      };
      // A session with no realtime service has nothing to connect to: its call only records and plays.
      const opener = await window.voice.settings().then(read => read.session, () => '');
      const pipeline = opener === 'pipeline';
      if (attempt !== generation) return;
      const current = new (pipeline ? PipelineCall : opener === 'xai' ? StreamCall : AudioCall)(audio, (label, at) => {
        if (processingStates[label]) observe({ kind: processingStates[label], at });
      }, connection => {
        if (connection === 'connected') {
          connected = true;
          clearTimeout(deadline);
        }
        if (['failed', 'playback failed'].includes(connection)) stop('Voice connection ended');
      }, (frame, next, source, heard) => {
        if (track === current && connected) waveform(frame, next, source, heard);
      }, observe, stage => { if (track === current) heardStage(stage); });
      track = current;
      status('Connecting');
      deadline = setTimeout(() => stop('Voice connection timed out'), 60000);
      const offer = await current.offer();
      if (track !== current) return;
      if ((pipeline || behaviourNow().voiceInput === 'hold') && !talking) { current.mute(true); say('Muted · hold ' + (hint('talk') || 'the talk key (none is set)') + ' to talk'); }
      await window.voice.start(offer, callKey);
      if (track !== current) return;
      signaling = false;
      pending.splice(0).forEach(observe);
    } catch (err) {
      if (generation === attempt) stop(err.message);
    } finally {
      if (generation === attempt) {
        starting = false;
        status(track ? state : 'Idle');
      }
    }
  }
  function stop(reason) {
    generation++;
    manualTurns = false;
    clearTimeout(deadline);
    track?.close?.();
    track = null;
    starting = false;
    connected = false;
    // The host is told whether the user ended the call or it was cut off (a reason given).
    if (window.voice && key) window.voice.stop(reason ? 'lost' : 'user').catch(() => {});
    key = null;
    const wasActive = state !== 'Idle';
    waveform(null, 'Idle');
    if (reason) { say(reason, 'warn'); notice(reason); }
    else if (wasActive) say('Call ended');
  }
  // Settings that a call reads when it starts were saved with other values (Settings: Voice,
  // Coordination): a call in progress is ended and started again, so it runs on them.
  window.addEventListener('adam:voice-settings-saved', () => {
    if (state === 'Idle' && !starting) return;
    stop();
    say('Settings changed: reconnecting');
    start();
  });
  const detach = window.voice?.onEvent(async event => {
    if (event.kind === 'login') {
      say(event.success ? 'Signed in' : 'Sign-in did not complete', event.success ? '' : 'warn');
      if (event.success) await account();
      else notice('Voice sign-in did not complete');
      return;
    }
    if (event.callKey && key && event.callKey !== key) return;
    if (event.kind === 'mark' || event.kind === 'adamMark') {
      say(event.label, /fail|error|Dispatch: /i.test(event.label ?? '') ? 'warn' : '');
    }
    // A helper's turn starting and ending, said as such by the host (not read off the log's lines).
    if (event.kind === 'work') setWorking(event.working === true);
    if (!track || !key) return;
    if (event.kind === 'answer') {
      try { await track.answer(event.sdp); } catch (err) { stop(err.message); }
    }
    if (event.kind === 'ended') stop(event.label);
    // A session Adam opened itself: what the host wants sent on its channel, and whether a turn
    // ends when the microphone closes (turn detection off) instead of when the service hears a pause.
    if (event.kind === 'send') for (const item of event.events ?? []) track.send(item);
    if (event.kind === 'session') {
      manualTurns = event.manualTurns === true;
      // A session that hears a pause itself (separate hearing): the microphone opens now, unless
      // the user talks only with the key held.
      track.configure?.(event);
      if (event.detect === true && behaviourNow().voiceInput !== 'hold') setMuted(false);
    }
    if (event.kind === 'play') track.play?.(event);
    if (event.kind === 'hush') track.hush?.();
    // A session whose audio comes through the host (xai-call.mjs): what it says, and what it reports of the turn.
    if (event.kind === 'pcm' || event.kind === 'stage') track.feed?.(event);
    if (event.kind === 'mark' && /^Dispatch: /.test(event.label)) notice(event.label);
    if (event.kind === 'wire') {
      const label = wireLabel(event.type, event.role);
      if (label) say('Wire · ' + label, '', 'debug');
      if (label) root.dataset.lastTurn = label;
    }
  });
  waveform(null, 'Idle');
  // Once per launch: start the call as soon as the account is known, unless that is switched off.
  account().then(async () => {
    if (autoStarted || !signed || !window.voice?.settings) return;
    autoStarted = true;
    try { if ((await window.voice.settings()).autoStart) start(); } catch {}
  });
  if (!window.voice) say('Voice service unavailable', 'warn');
  // What can be done with the card right now, for its context menu.
  function actions() {
    if (!window.voice) return [];
    if (track) return [
      { label: track.muted ? 'Unmute microphone' : 'Mute microphone', run: mute },
      { label: 'End call', run: () => stop() },
    ];
    if (starting) return [{ label: 'Cancel', run: () => stop() }];
    return signed ? [{ label: 'Start voice', run: start }] : [{ label: 'Sign in', run: signIn }];
  }
  // Stands in for a call's audio when there is none, so the line and the eye can be driven and
  // checked without a voice service (the mock bridge, the app's own check): `frame` is what the
  // call would deliver (samples while the assistant speaks, null while it is silent) and `next`
  // the call state it would report. Ignored while a real call is on.
  Object.defineProperty(root, 'voiceProbe', { value: {
    audio(frame, next, heard = 0) { if (!track) waveform(frame, next ?? (frame ? 'Speaking' : 'Listening'), frame ? 'playback' : 'microphone', heard); },
    end() { if (!track) waveform(null, 'Idle'); },
    work: setWorking,
    // What the service would report of the user's turn (voice-state.mjs STAGES).
    stage(name) { if (!track) heardStage(name); },
    // A session signal as the host would send it (session.started, session.tool, session.ended).
    session(event) { hostEvent(event); },
    // The global talk key as the host would send it, for a card with no call: what it would do.
    talk: () => ({ talking, muted: track?.muted ?? null }),
    // A call started and ended as the card's own menu does, once the account is asked again
    // (a check changes who opens the session first).
    start: async () => { await account(); return start(); },
    stop: () => stop(),
    call: () => ({ state, connected: connected === true, manualTurns, speaking: track?.speaking === true, played: track?.played ?? 0, turns: track?.turns ?? 0, peak: track?.peak ?? 0, audioContext: track?.ctx?.state ?? null,
      seen: [...(track?.seen ?? [])], lastError: track?.lastError ?? null, errors: track?.errors ?? 0, updates: track?.updates ?? 0, channel: track?.channel?.readyState ?? null }),
    // A session event sent from this side, for trying what a session accepts.
    send: event => track?.send?.(event),
    // Other limits for hearing a turn's start and end (media.mjs DETECT), for this call.
    tune: limits => track?.tune?.(limits),
  } });
  paint();
  return { root, actions, event: hostEvent, configure(next) { setShow(next?.show ?? 'essential'); setExpanded(next?.logExpanded === true); },
    dispose() { stopHold(); stopFollowing(); clearTimeout(globalTimer); line.dispose(); logSize.disconnect(); stopAttending(); stopPointing(); removeEventListener('scroll', scrolled, { capture: true }); removeEventListener('resize', scrolled); cancelAnimationFrame(aiming); pointing.speech(false); clearTimeout(telling); clearTimeout(settling); document.removeEventListener('pointerdown', clicked, true); detach?.(); stop(); } };
}
