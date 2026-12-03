// The state of the voice call, as four things that change independently:
//
//   call     none | connecting | live | muted
//   input    what is coming from the user:
//              silent       nothing
//              sound        the microphone hears something; not known to be speech (a cough, keys)
//              speech       the user is speaking (the service's voice detection says so)
//              recognising  they stopped; what they said is being transcribed
//              recognised   it has been transcribed
//              routed       what was said has been taken as a request (`decision` says which kind)
//   output   silent | speaking        the assistant's voice
//   work     what the sessions working on what was asked are doing, the most pressing of them:
//              idle | thinking | tool (one is calling a tool) | waiting (one waits for the user's approval)
//
// Listening is not hearing speech: `sound` is the microphone's level alone, `speech` is the
// service's own voice detection (server VAD: input_audio_buffer.speech_started and
// speech_stopped), and `recognised` is its transcription finishing. media.mjs names those events
// (wireStage); the card's eye shows the difference (voice.mjs), and the host publishes the state
// as the `voice.state` signal, without `sound`, which is the window's own.
//
// A service that reports no speech events at all (none seen yet in this call) must not leave the
// eye deaf: until one is seen, sound that lasts (`sustain`) counts as speech, as it did before.
//
// This is the timing alone, on an explicit clock: every input carries the time `t` (ms) at which
// it happens, wake() says when something will next change by itself, and advance(t) lets it.
export const TIMING = {
  level: .015,       // microphone level (RMS) that counts as sound
  dip: 180,          // a dip shorter than this inside sound is not its end
  soundHold: 400,    // sound that is not confirmed as speech within this is let go
  sustain: 350,      // without speech events from the service: sound this long is speech
  speechHold: 700,   // ... and it ends this long after the last sound
  quiet: 650,        // the assistant's voice silent this long has stopped (gaps between words are shorter)
  settle: 1200,      // how long `recognised` and `routed` stand before input is silent again
  stall: 8000,       // transcription that never finishes is given up after this
  longest: 120000,   // speech with no end reported is given up after this
};
export const STAGES = ['speech-started', 'speech-stopped', 'transcribing', 'transcribed', 'turn-started', 'turn-done'];

export const WORK = ['idle', 'thinking', 'tool', 'waiting'];

export function voiceState({ timing = TIMING } = {}) {
  const T = timing;
  let call = 'none', input = 'silent', output = 'silent', work = 'idle', decision = null;
  let session = 'idle';    // what the sessions are doing (sessionWork below); outlives a call
  let reports = false;     // the service has reported speech in this call
  let byLevel = false;     // the present speech was taken from the level alone
  let soundFrom = null, soundAt = -Infinity;
  const timers = new Map();
  const run = {
    unsound: () => { if (input === 'sound') { input = 'silent'; soundFrom = null; } },
    unspeech: () => { if (input === 'speech' && byLevel) { input = 'silent'; byLevel = false; soundFrom = null; } },
    hush: () => { output = 'silent'; },
    settle: () => { if (input === 'recognised' || input === 'routed') { input = 'silent'; decision = null; } },
    stall: () => { if (input === 'recognising' || input === 'speech') { input = 'silent'; byLevel = false; } },
  };
  function advance(t) {
    for (;;) {
      let next = null;
      for (const [name, due] of timers) if (due <= t && (!next || due < next[1])) next = [name, due];
      if (!next) return;
      timers.delete(next[0]);
      run[next[0]]();
    }
  }
  function reset() {
    input = 'silent'; output = 'silent'; work = 'idle'; decision = null;
    reports = byLevel = false; soundFrom = null; soundAt = -Infinity;
    timers.clear();
  }
  return {
    // The card's state line: Idle | Opening mic | Connecting | Listening | Speaking | Muted.
    status(label, t) {
      advance(t);
      const next = { Idle: 'none', 'Opening mic': 'connecting', Connecting: 'connecting', Muted: 'muted' }[label] ?? 'live';
      if (next === 'none' && call !== 'none') reset();
      call = next;
      if (call === 'none') return;
      if (label === 'Speaking') { output = 'speaking'; timers.delete('hush'); }
      else if (output === 'speaking' && !timers.has('hush')) timers.set('hush', t + T.quiet);
    },
    // The microphone's level (RMS; 0 while muted or while the assistant's own voice could be it).
    level(rms, t) {
      advance(t);
      if (call !== 'live') return;
      if (!(rms >= T.level)) { if (t - soundAt >= T.dip) soundFrom = null; return; }
      soundAt = t;
      soundFrom ??= t;
      if (input === 'silent') input = 'sound';
      if (input === 'sound' && !reports && t - soundFrom >= T.sustain) { input = 'speech'; byLevel = true; timers.delete('unsound'); }
      if (input === 'sound') timers.set('unsound', t + T.soundHold);
      if (input === 'speech' && byLevel) timers.set('unspeech', t + T.speechHold);
    },
    // What the service reports of the user's turn (STAGES; media.mjs wireStage).
    wire(stage, t) {
      advance(t);
      if (call === 'none' || !STAGES.includes(stage)) return;
      reports = true;
      if (stage === 'speech-started' || stage === 'turn-started') {
        // A turn that is created only once it is over does not start speech again.
        if (stage === 'turn-started' && !['silent', 'sound'].includes(input) && !byLevel) return;
        input = 'speech'; byLevel = false; decision = null;
        for (const name of ['unsound', 'unspeech', 'settle']) timers.delete(name);
        timers.set('stall', t + T.longest);
      } else if (stage === 'speech-stopped' || stage === 'transcribing') {
        if (stage === 'transcribing' && input === 'speech' && !byLevel) return;   // words arriving while they still speak
        if (['recognised', 'routed'].includes(input)) return;
        input = 'recognising'; byLevel = false;
        timers.delete('unspeech');
        timers.set('stall', t + T.stall);
      } else {
        if (input === 'routed') return;
        input = 'recognised'; byLevel = false;
        timers.delete('stall'); timers.delete('unspeech');
        timers.set('settle', t + T.settle);
      }
    },
    // What was said has been taken as: work | replace | cancel | hold | presentation | conversation.
    routed(kind, t) {
      advance(t);
      if (call === 'none') return;
      input = 'routed'; decision = typeof kind === 'string' ? kind : null; byLevel = false;
      timers.delete('stall');
      timers.set('settle', t + T.settle);
    },
    working(now, t) { advance(t); if (call !== 'none' || !now) work = now ? 'thinking' : 'idle'; },
    // What the sessions are doing now: idle | thinking | tool | waiting (sessionWork).
    sessions(level, t) { advance(t); session = WORK.includes(level) ? level : 'idle'; },
    // The present speech is taken from the microphone's level alone (the service reports none).
    fromLevel() { return input === 'speech' && byLevel; },
    // The microphone hears something now.
    loud(rms) { return rms >= T.level; },
    advance,
    snapshot() { return { call, input, output, work: call === 'none' ? 'idle' : session !== 'idle' ? session : work, ...(input === 'routed' && decision ? { decision } : {}) }; },
    wake() { return timers.size ? Math.min(...timers.values()) : null; },
  };
}

// The state as the host records it (the `voice.state` signal): `sound` is the window's own and is
// not said; everything else is.
export const published = state => ({ ...state, input: state.input === 'sound' ? 'silent' : state.input });

// What the sessions working for the voice are doing, from the session.* signals and
// session.output (sources/session-events.js): one level, the most pressing of them. A session
// counts when the voice asked for it (it has an origin: a dispatch) or one that counts started it.
// One not heard from for `forget` ms is taken as gone: its end was missed.
export function sessionWork({ forget = 600000 } = {}) {
  const runs = new Map();   // runId -> { level, at }
  return {
    seen(event, t) {
      const { type, payload = {} } = event ?? {};
      const id = payload.runId;
      if (!id || !type?.startsWith('session.')) return this.level(t);
      const known = runs.get(id);
      if (!known && !(payload.origin || runs.has(payload.parentRunId))) return this.level(t);
      if (type === 'session.ended') runs.delete(id);
      else if (type === 'session.tool') runs.set(id, { level: { started: 'tool', waiting: 'waiting' }[payload.event] ?? 'thinking', at: t });
      else if (type === 'session.command') runs.set(id, { level: { started: 'tool', approved: 'tool', waiting: 'waiting' }[payload.event] ?? 'thinking', at: t });
      else if (type === 'session.started' || type === 'session.child') runs.set(id, { level: known?.level ?? 'thinking', at: t });
      else if (known) known.at = t;   // session.output: still here
      return this.level(t);
    },
    level(t) {
      let most = 0;
      for (const [id, run] of runs) { if (t - run.at > forget) runs.delete(id); else most = Math.max(most, WORK.indexOf(run.level)); }
      return WORK[most];
    },
  };
}
