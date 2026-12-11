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
// A session on the ChatGPT sign-in (Codex's v3 protocol) is configured once, in the request that
// opens the call: instructions, voice, model, opening items and delegation, and no list of tools
// (codex-api methods_frameless_bidi.rs session_json). After that Codex only appends context
// (session.context.append, delegation.context.append); it sends no session.update on this
// protocol. The voice model's one way to act is the delegation: text to the client
// (delegation.created) answered with text (conversation.handoff.append).
// Tried (test/codex-session-update.cjs): a session.update sent from the page's data channel
// ended the call, also one that only changed the instructions, so that channel takes no
// configuration. Every body tried was in the public Realtime API's wording, and what each was
// answered was not kept. Not tried: a `tools` key in the opening request, and a session.update
// on the sideband. Events arrive on both channels: the page reads them raw (media.mjs), the
// sideband through Codex's parser, which drops the types it does not know.
//
// Adapters: codex (codex-backend.cjs; Codex opens the session on the ChatGPT account, and
// thinking is the Codex thread paired with it or, with another provider on the route, a helper
// there that follows the call; the call is then an AHP session the voice and the helper both
// follow: call-session.cjs), realtime (realtime-backend.cjs; Adam opens it
// with an API key and writes the session itself) and pipeline (pipeline-backend.cjs; no realtime
// session: hearing, thinking and speaking are separate services and the loop is Adam's) and xai
// (xai-backend.cjs; Adam opens a WebSocket on xAI's realtime voice API, and the audio travels
// through the host as PCM instead of over WebRTC).
const SESSIONS = [
  ['codex', 'Your ChatGPT sign-in', 'The voice connection is opened on your ChatGPT sign-in. No key and no charge per use for the call. This is only the voice: the model that does the work is chosen under Helper Models, from any provider.'],
  ['realtime', 'Adam, with an API key', 'Adam opens the call itself against the endpoint of Settings, Models, and writes the session: turn detection, the voice, the tools. Charged per use by the endpoint.'],
  ['pipeline', 'Adam, with separate hearing and speaking', 'No realtime service: what you say while the talk key is held is transcribed, any model thinks, and the answer is read aloud. Each part can be its own service, a local speech server included. Slower to answer than a realtime session.'],
  ['xai', 'Adam, on xAI’s voice API', 'Adam opens the call itself on xAI’s realtime voice API, with the agent named below and an xAI API key, and gives it the workspace’s tools. Charged per use by xAI.'],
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
  // What an adapter adds for Settings to show (settings:extra), beside the stored settings.
  const extras = async () => Object.assign({}, ...await Promise.all(IDS.map(id => Promise.resolve(handlers[id]?.['settings:extra']?.()).catch(() => null))))
  bind('settings:read', async () => ({ ...await handlers[store]['settings:read'](), ...await extras(), session: chosen(),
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

module.exports = { createVoiceBackend }
