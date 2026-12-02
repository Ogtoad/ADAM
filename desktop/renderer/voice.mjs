import { AudioCall, wireLabel } from './media.mjs';
import { lineDriver } from './scope.mjs';
import { call, element, notice } from './ui.mjs';
import { follower } from './voice-log.mjs';
import { attachScrollbar } from './scrollbar.mjs';
import { attention, rank } from './attention.mjs';
import { TIMING } from './voice-eye.mjs';
import { pointing } from './pointing.mjs';

// How much of the activity log is shown. Each line has a level; a setting shows its own level
// and everything more important.
// None hides the log altogether.
export const SHOW_LEVELS = [['none', 'None'], ['essential', 'Essential'], ['status', 'Status'], ['debug', 'Debug']];
const RANK = { none: -1, essential: 0, status: 1, debug: 2 };
const PROGRESS = /^(Opening mic|Connecting|Listening|Speaking|Muted|Heard |Helper is working|Helper interrupted|Tool · |Speaking a result|Call ended|Signed in$)/;
// Replies, errors and anything that needs the user are essential; progress is status; the rest
// (transcript marks, notes to the voice, wire events) is diagnostic.
export function lineLevel(text, tone = '') {
  if (tone === 'warn' || /^Helper answered|without an answer|needs your answer|^Sign in /i.test(text)) return 'essential';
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
    const reply = /^Helper answered · (.+)$/.exec(line.text);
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
  // A helper working on what was asked: the eye stops wandering and looks only where work is.
  let working = false;
  const setWorking = next => { if (next !== working) { working = next; line.call(callState()); } };
  const callState = () => ({ Idle: 'none', 'Opening mic': 'connecting', Connecting: 'connecting', Muted: 'muted' })[state] ?? (working ? 'thinking' : 'listening');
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
  }
  // What is pointed out on the page while the voice speaks of it (pointing.mjs) has a tick on the
  // card's rim towards it: while it speaks the line is the waveform, and there is no eye to look.
  const stopPointing = pointing.on(nodes => {
    const target = nodes.at(-1);
    const from = root.getBoundingClientRect();
    const rect = target?.isConnected && !target.contains(root) ? target.getBoundingClientRect() : null;
    if (!rect || !from.width) { delete root.dataset.pointing; return; }
    const angle = Math.atan2(rect.top + Math.min(rect.height / 2, 60) - (from.top + from.height / 2), rect.left + rect.width / 2 - (from.left + from.width / 2));
    root.style.setProperty('--point-angle', angle.toFixed(3) + 'rad');
    root.dataset.pointing = 'true';
  });
  function status(next, source = 'none') {
    if (next !== state && next !== 'Idle') say(next);
    if ((next === 'Speaking') !== (state === 'Speaking')) pointing.speech(next === 'Speaking');
    state = next;
    line.call(callState());
    root.dataset.input = source;
    caption.textContent = next === 'Idle' ? (signed || !window.voice ? 'Voice' : 'Signed out') : next;
    caption.dataset.live = String(next !== 'Idle');
    wave.dataset.input = source;
  }
  function waveform(frame, next = state, source = 'none', heard = 0) {
    // The audio first: a call's first frame of speech must not open the eye on its way.
    line.audio(frame);
    status(next, source);
    line.hear(heard);
  }
  async function account() {
    if (!window.voice) return;
    try { signed = await window.voice.account(); status(state); } catch (err) { notice(err); }
  }
  async function signIn() {
    try { await window.voice.login(); } catch (err) { notice(err); }
  }
  async function mute() {
    const muted = !track.muted;
    track.mute(muted);
    status(muted ? 'Muted' : 'Listening', muted ? 'none' : 'microphone');
    await call('voice.mute', { muted }).catch(() => {});
  }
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
      const current = new AudioCall(audio, (label, at) => {
        if (processingStates[label]) observe({ kind: processingStates[label], at });
      }, connection => {
        if (connection === 'connected') {
          connected = true;
          clearTimeout(deadline);
        }
        if (['failed', 'playback failed'].includes(connection)) stop('Voice connection ended');
      }, (frame, next, source, heard) => {
        if (track === current && connected) waveform(frame, next, source, heard);
      }, observe);
      track = current;
      status('Connecting');
      deadline = setTimeout(() => stop('Voice connection timed out'), 60000);
      const offer = await current.offer();
      if (track !== current) return;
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
    clearTimeout(deadline);
    track?.close?.();
    track = null;
    starting = false;
    connected = false;
    // The host is told whether the user ended the call or it was cut off (a reason given).
    if (window.voice && key) window.voice.stop(reason ? 'lost' : 'user').catch(() => {});
    key = null;
    const wasActive = state !== 'Idle';
    working = false;
    waveform(null, 'Idle');
    if (reason) { say(reason, 'warn'); notice(reason); }
    else if (wasActive) say('Call ended');
  }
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
      if (/^Helper is working/.test(event.label ?? '')) setWorking(true);
      if (/^(Helper answered|Helper interrupted|Call ended)|without an answer/i.test(event.label ?? '')) setWorking(false);
    }
    if (event.kind === 'routing') say({ work: 'Heard a request', replace: 'Heard a correction · cancelling earlier work', cancel: 'Heard a cancellation', hold: 'Heard a correction', presentation: 'Heard a request', conversation: 'Heard you' }[event.decision] ?? 'Heard you');
    if (event.kind === 'speechRequest') say('Speaking a result');
    if (!track || !key) return;
    if (event.kind === 'answer') {
      try { await track.answer(event.sdp); } catch (err) { stop(err.message); }
    }
    if (event.kind === 'ended') stop(event.label);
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
    end() { if (!track) { working = false; waveform(null, 'Idle'); } },
    work: setWorking,
  } });
  paint();
  return { root, actions, event: hostEvent, configure(next) { setShow(next?.show ?? 'essential'); setExpanded(next?.logExpanded === true); },
    dispose() { line.dispose(); logSize.disconnect(); stopAttending(); stopPointing(); pointing.speech(false); document.removeEventListener('pointerdown', clicked, true); detach?.(); stop(); } };
}
