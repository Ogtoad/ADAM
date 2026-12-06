// The call, and who opens its session.
//
// A voice call is made of functions Adam names: the session (who opens the audio connection and
// writes its configuration), hearing (when a turn ends, what was said), thinking (which model
// decides and acts), speaking (the voice) and memory. A session adapter fills them with one
// provider's means. The page, the settings and everything in the host talk to this file; which
// adapter answers is the user's choice (settings.session).
//
// The session contract. An adapter is made with a `bind(name, fn)` of its own and answers:
//   start(sdp, key)        open the session for the page's WebRTC offer; the SDP answer is
//                          notified as { kind: 'answer', sdp }. Throws with a reason to show.
//   stop(ended)            end the call ('user' when the user ended it).
//   turn:observe(key, e)   what the page saw on the call's data channel: begin, ready, usage,
//                          user-start / user-final (a turn), said (a finished transcript),
//                          tool-call (a function call the session's model made).
//   account()              whether the adapter can open a call now (signed in, or a key set).
//   login()                start what makes account() true, or throw saying where to do it.
// and it reports with notify(event): mark (a line for the log), work (the assistant is working),
// answer, ended, session ({ adapter, manualTurns }: how the page should end a turn), send
// ({ events }: session events for the page to send on the data channel).
// Given to it: the workspace's tools and how to call them, memory, the context links, and
// attachVoice({ say, note }) by which the rest of Adam speaks a result or tells the call
// something.
//
// A session Codex opens cannot be configured from the page's side of its channel: a
// session.update of any shape ends the call (tried, test/codex-session-update.cjs). What Codex
// lets through is what codex-backend.cjs passes when it starts the session.
//
// Adapters: codex (codex-backend.cjs; Codex opens the session on the ChatGPT account, and
// thinking is the Codex thread paired with it or, with another provider on the route, a helper
// there that follows the call; the call is then an AHP session the voice and the helper both
// follow: call-session.cjs), realtime (realtime-backend.cjs; Adam opens it
// with an API key and writes the session itself) and pipeline (pipeline-backend.cjs; no realtime
// session: hearing, thinking and speaking are separate services and the loop is Adam's).
const SESSIONS = [
  ['codex', 'Codex (your ChatGPT account)', 'Codex opens the call on your ChatGPT sign-in. No key and no charge per use for the call; Codex writes the session, and any model can think for it.'],
  ['realtime', 'Adam, with an API key', 'Adam opens the call itself against the endpoint of Settings, Models, and writes the session: turn detection, the voice, the tools. Charged per use by the endpoint.'],
  ['pipeline', 'Adam, with separate hearing and speaking', 'No realtime service: what you say while the talk key is held is transcribed, any model thinks, and the answer is read aloud. Each part can be its own service, a local speech server included. Slower to answer than a realtime session.'],
]
const IDS = SESSIONS.map(([id]) => id)

// adapters: { id: (bind) => backend }. readSession(): the adapter the settings name.
// The settings themselves (one file for every adapter) are kept by the adapter named `store`.
function createVoiceBackend({ bind, adapters, readSession, store = 'codex' }) {
  const handlers = {}
  const backends = {}
  for (const id of IDS) {
    if (!adapters[id]) continue
    handlers[id] = {}
    backends[id] = adapters[id]((name, fn) => { handlers[id][name] = fn })
  }
  const chosen = () => { const id = readSession(); return handlers[id] ? id : store }
  let active = null   // the adapter of the call in progress
  bind('settings:read', async () => ({ ...await handlers[store]['settings:read'](), session: chosen(),
    sessions: SESSIONS.filter(([id]) => handlers[id]).map(([id, label, hint]) => ({ id, label, hint })) }))
  bind('settings:save', settings => handlers[store]['settings:save'](settings))
  bind('account', () => handlers[chosen()].account())
  bind('login', () => handlers[chosen()].login())
  bind('start', async (sdp, key) => {
    if (active) await Promise.resolve(backends[active].stop()).catch(() => {})
    const id = active = chosen()
    try { return await handlers[id].start(sdp, key) }
    catch (error) { if (active === id) active = null; throw error }
  })
  bind('stop', (ended) => { const id = active; active = null; return id ? handlers[id].stop(ended) : undefined })
  bind('turn:observe', (key, event) => (active ? handlers[active]['turn:observe']?.(key, event) : undefined))
  return {
    stop: (...args) => { const id = active; active = null; return id ? backends[id].stop(...args) : Promise.resolve() },
    close: () => Promise.all(Object.values(backends).map(backend => backend.close())).then(() => undefined),
  }
}

module.exports = { createVoiceBackend, SESSIONS, IDS }
