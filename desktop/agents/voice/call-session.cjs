// A call as an AHP session, and the two that share it. The call's turns are published to the
// AHP host as ordered actions on the call's chat (agents/helpers/agents.cjs, openCall); the voice side and
// the helper side each subscribe to that stream and keep their own place in it, as any other
// AHP client following the session would.
//
//   the helper's subscription  the call's chat: what the user and the voice said, and what the
//                              voice handed over. It is given these as they come.
//   the voice's subscription   the chat of each run that works for the call (told on the call's
//                              session channel as a child): the tools the helper ran and the
//                              status lines it wrote. The voice
//                              is given these as context.
//
// Whose an action is stands in _meta['adam.by'] (user | voice | helper) and what it is in
// _meta['adam.kind'] (said | told | handoff | answer).
//
// host: { open({ id, title }) -> { runId, sessionUri, chatUri }, act(runId, action, { activity }),
//         link(runId, childRunId), close(runId), on(fn) -> off }, fn(envelope) for every action
// of the host. localHost() is one in memory, for a call with no AHP host behind it.
const { randomUUID } = require('node:crypto')

const WORDS = { user: 'User', voice: 'Voice', helper: 'Helper', worker: 'A worker' }
const MOST = 120
const clean = (text, max = 2000) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

function localHost() {
  const listeners = new Set()
  let seq = 0
  const emit = (channel, action) => { const envelope = { serverSeq: ++seq, channel, action }; for (const fn of [...listeners]) fn(envelope); return envelope }
  return {
    open: ({ id }) => ({ runId: 'call-' + id, sessionUri: 'ahp-session:/call-' + id, chatUri: 'ahp-chat:/call-' + id }),
    act: (runId, action) => emit('ahp-chat:/' + runId, action),
    link: (runId, childRunId) => emit('ahp-session:/' + runId, { type: 'session/childAdded', child: { resource: 'ahp-session:/' + childRunId } }),
    close: () => {},
    on: fn => { listeners.add(fn); return () => listeners.delete(fn) },
    emit,
  }
}

function createCallSession({ host = localHost(), key, title = 'Voice call', now = Date.now, onStep = () => {} }) {
  const record = host.open({ id: key, title })
  const entries = []          // what the two subscriptions have read, in the stream's order
  const children = new Set()  // chat channels of the runs working for the call
  const toolNames = new Map()
  let turnId = null
  const read = (seq, by, kind, text, has) => {
    const entry = { seq, by, kind, text: clean(text), voiceHas: has.voice, helperHas: has.helper }
    if (!entry.text) return null
    entries.push(entry)
    if (entries.length > MOST) entries.shift()
    return entry
  }
  const off = host.on(({ serverSeq, channel, action }) => {
    if (channel === record.sessionUri && action.type === 'session/childAdded') {
      const child = String(action.child?.resource ?? action.child ?? '').replace(/^ahp-session:\/*/, '')
      if (child) children.add('ahp-chat:/' + child)
    } else if (channel === record.chatUri) {
      // The helper's subscription: the call's own chat.
      const by = action._meta?.['adam.by']
      const kind = action._meta?.['adam.kind']
      if (kind === 'said' && by === 'user') read(serverSeq, 'user', 'said', action.message?.text, { voice: true, helper: false })
      else if (kind === 'said' && by === 'voice') read(serverSeq, 'voice', 'said', action.part?.content, { voice: true, helper: false })
      else if (kind === 'handoff') read(serverSeq, 'voice', 'handoff', action._meta?.['adam.asked'], { voice: true, helper: false })
      else if (kind === 'result') read(serverSeq, 'worker', 'result', action.part?.content, { voice: true, helper: false })
      else if (kind === 'told') read(serverSeq, 'helper', 'told', action.part?.content ?? action.message?.text, { voice: true, helper: true })
      else if (kind === 'answer') read(serverSeq, 'helper', 'answer', action.result?.pastTenseMessage, { voice: true, helper: true })
    } else if (children.has(channel)) {
      // The voice's subscription: the chat of a run working for the call.
      if (action.type === 'chat/responsePart' && action._meta?.['adam.kind'] === 'status') { if (read(serverSeq, 'helper', 'step', action.part?.content, { voice: false, helper: true })) onStep() }
      else if (action.type === 'chat/toolCallStart') toolNames.set(action.toolCallId, action.displayName || action.toolName)
      else if (action.type === 'chat/toolCallComplete') {
        const tool = toolNames.get(action.toolCallId)
        if (read(serverSeq, 'helper', 'step', action.result?.pastTenseMessage || (tool ? tool + (action.result?.success ? '' : ' failed') : ''), { voice: false, helper: true })) onStep()
      }
    }
  })
  const act = (action, by, kind, activity) => host.act(record.runId, { ...action, _meta: { 'adam.by': by, 'adam.kind': kind, ...action._meta } }, activity ? { activity } : {})
  // A turn is what was said to the voice; what the voice says before anyone spoke opens one too.
  const turn = (text, by, kind, originKind) => {
    turnId = randomUUID()
    act({ type: 'chat/turnStarted', turnId, startedAt: new Date(now()).toISOString(), message: { text: clean(text, 4000), origin: { kind: originKind } } }, by, kind, by === 'user' ? 'answering' : undefined)
  }
  const inTurn = () => { if (!turnId) turn('', 'voice', 'opened', 'system') }
  let handoff = null
  const answered = (text, success = true) => {
    if (!handoff) return
    const { toolCallId, turnId: at } = handoff
    handoff = null
    act({ type: 'chat/toolCallComplete', turnId: at, toolCallId, result: { success, pastTenseMessage: clean(text, 4000) } }, 'helper', success ? 'answer' : 'failed', 'listening')
  }
  return {
    record,
    said(by, text) {
      if (!clean(text)) return
      if (by === 'user') return turn(text, 'user', 'said', 'user')
      inTurn()
      act({ type: 'chat/responsePart', turnId, part: { id: randomUUID(), kind: 'markdown', content: clean(text, 4000) } }, 'voice', 'said', handoff ? undefined : 'listening')
    },
    // A request the voice handed to the helper: a tool call of the turn, completed by answered().
    handedOver(asked, label) {
      answered('Replaced by a newer request.', false)
      inTurn()
      handoff = { toolCallId: randomUUID(), turnId }
      act({ type: 'chat/toolCallStart', turnId, toolCallId: handoff.toolCallId, toolName: 'helper', displayName: label, _meta: { 'adam.asked': clean(asked, 4000) } }, 'voice', 'handoff', 'the helper is working')
    },
    answered,
    // A worker the helper dispatched ended: the helper reads it, the voice was told already.
    reported(text) {
      inTurn()
      act({ type: 'chat/responsePart', turnId, part: { id: randomUUID(), kind: 'markdown', content: clean(text, 4000) } }, 'worker', 'result')
    },
    // What the helper tells the voice itself, to keep or to pass on.
    told(text, speak) {
      inTurn()
      act({ type: 'chat/responsePart', turnId, part: { id: randomUUID(), kind: 'markdown', content: clean(text, 4000) }, _meta: { 'adam.speak': speak } }, 'helper', 'told')
    },
    link: childRunId => host.link(record.runId, childRunId),
    // What one side has not been given yet; given(reader, list) says it now has them.
    unread: reader => entries.filter(entry => !(reader === 'voice' ? entry.voiceHas : entry.helperHas)),
    given: (reader, list) => { for (const entry of list) entry[reader === 'voice' ? 'voiceHas' : 'helperHas'] = true },
    // The latest of what was said, handed over, told and ended on the call, oldest first.
    recent: count => entries.filter(entry => entry.kind !== 'step' && entry.kind !== 'answer').slice(-count),
    lines: list => list.map(entry => entry.kind === 'session' ? 'Subscribed session activity: ' + entry.text : entry.kind === 'note' ? 'Note from Adam: ' + entry.text : WORDS[entry.by] + (entry.kind === 'step' ? ' did: ' : entry.kind === 'handoff' ? ' handed this to you, and told the user you are on it: ' : entry.kind === 'result' ? ' ended. ' : ': ') + entry.text).join('\n'),
    close() { off(); host.close(record.runId) },
  }
}

module.exports = { createCallSession, localHost }
