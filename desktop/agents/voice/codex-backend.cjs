const { randomUUID } = require('node:crypto')
const { join } = require('node:path')
const { readFileSync, writeFileSync, renameSync } = require('node:fs')
const { DEFAULT_VOICE, REALTIME, PIPELINE, sessionOptions, threadOptions, preferences, withRecentTurns, memoryLimits, MEMORY_LIMITS } = require('./settings.cjs')
const { Codex, loginURL, safeFailure } = require('./codex.cjs')
const { EmbeddedCodex, available: embeddedAvailable } = require('./codex-embedded.cjs')

const { HandoffDesk } = require('./handoff.cjs')

const { dynamicTools } = require('./turn-tools.cjs')
const { helperPrefix, fingerprint, startupNote, resumeNote, helperStart } = require('./startup.cjs')
const { createCallSession } = require('./call-session.cjs')

// Reading tools are not worth remembering; what changed something or was asked for is.
const QUIET_TOOLS = /^(workspace_layout|read_|list_|recall$|my_access$|wallet_names$|browser_(sessions|page|console|network|request)$|workspace_settings$|watched_sources$|handoff_status$|dispatch_status$|search_pages$)/

// How long a call's app-server has to answer the request to stop the voice session before its
// process tree is ended anyway (host/processes.cjs: the call owns that tree).
const NOTHING = 'NOTHING'
// A handoff and the transcript of the same thing said arrive within this of each other.
const SAME_TURN_MS = 5000
const sameWords = (a, b) => { const [x, y] = [a, b].map(text => String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')); return Boolean(x && y) && (x.includes(y) || y.includes(x)) }
// How the voice is given something to know and not to say (kept silent in a real call, and used when asked later).
// The same utterance, as the transcript and the handoff each word it: not one short remark inside a longer one.
const sameTurn = (a, b) => sameWords(a, b) && Math.min(String(a).length, String(b).length) * 2 > Math.max(String(a).length, String(b).length)
const QUIET = 'Context from the helper that shares this call with you, for your knowledge only. Do not say anything now.'
// What the route is told of the call it follows, on its first turn.
const SHARED = ['You are a session of a voice call between the user and a voice model that speaks with them. The voice can only talk: what is done in the workspace is done by the call\'s sessions. They are all of one kind, with the same tools: the workspace\'s, the helper tools to see and read the call\'s sessions, to search what was there before, to start, steer, stop and delete a session and to pass, and call.tell to speak on the call. You were started by something that happened on the call: something the user said, something the voice handed over, or a session ending.',
  'You start from the record of the call, which follows: what was said, handed over and told, each session ending, and what each earlier session like you did (they are called turn-1, turn-2 and so on), in the order it happened. After it you are given what holds now: the sessions at work, what is new for you, and the page in view. Other sessions may be at work at the same moment on what arrived just before; you are told what each was given, and that part is theirs.',
  'What is going on already is what you start from. helper.sessions lists every session of the call by its id, with its state and what it is doing; helper.read gives what one has done so far. Read a session before you answer a question about its work or change it, and not otherwise: each call is seconds the user waits.',
  'Nothing a session did is lost when it ends, and nothing a change took off the page is lost either. helper.history searches by words what sessions of this and earlier calls were given, wrote and did, and what the page said before each change, and gives a change in full as Markdown you can write back. When text is gone, when a rewrite went wrong, or when the user asks what was there before, look there first, and never say that something cannot be recovered before you have.',
  'What is new for you is yours to deal with, in the way that gets it to the user soonest:',
  '- Do it yourself when it is one piece of work: act at once, with the tools for it, without asking or looking up more than the work needs.',
  'What you are given of the page in view is a preview: the start of each block. That is enough to add something new, and not to change what is there. To change text that is on the page (a wording, an idea worked into an essay, a passage reformatted, a paragraph said anew), read the page whole first (page.read) and change the blocks where they stand with canvas.revise. New blocks go in with canvas.write, placed among the text with after and a block id. A request to change, extend or work something into existing text is not met by a new section at the end, and text is not erased in order to write it again.',
  '- Hand a part on with helper.start when it can run beside you: several pieces that do not need each other, or long work you would otherwise make the rest wait for. Write the assignment for a session that has not heard the call: what is wanted and where, in the user\'s terms. Its result is read to the user when it ends; do not wait for it.',
  '- When it changes or adds to what another session is making (a correction, a detail, where to put it), tell that session with helper.steer and its id: it goes on with what it has, knowing the change. Where a session cannot be told while it works, it is stopped and started again knowing the change, and you are given the id it goes on under. Do not do its work again beside it. Stop a session (helper.stop) only when the user took the request back; helper.delete also takes one that is stale or wrong off the call and removes what it kept with its provider. A change to work that has ended you make yourself, or start as its follow-up (helper.start with continues), which names the same task only.',
  '- When it needs what a running session will produce, leave it: a session is started when that one ends, and does it then.',
  '- When nothing in it is for anyone to do or say (small talk, an acknowledgement, a false start, a noise, a session ending with nothing to follow), call helper.pass with a few words on why, and end.',
  'Not everything said was handed over: the voice answers small talk and simple questions itself, and sometimes it answers what it should have handed over. Act on what changes or adds to the work whether or not it was handed over. Do not ask the user to finish or repeat something: the voice talks with them.',
  'Nothing you write is said aloud. To have something said, call call.tell with speak true: the voice says it in its own words, one to three short plain sentences, with no Markdown, lists, ids, code or URLs; what is long goes on the page. When the voice handed something over, the user was told it is being done and waits for an answer aloud: when you did it yourself, tell the result, and where you can run several calls in one step in order, do the work and then tell there. When you handed it on, say nothing: that session\'s result is read to them. Only say something is done when a tool result confirms it. With speak false it is context the voice keeps to itself: use it to tell the voice where work under way stands (what is being done, what is left) when the user asks about it or it has run long, so that the voice says what is so and nothing else.',
  'The user waits in silence while you work, and every step of yours is seconds of that. Take as few as the work needs. Your final message is a record for the call, not spoken: one line.'].join('\n')
// What the voice of a call Adam opens itself on the ChatGPT sign-in is told (the session's
// instructions), unless the user wrote their own. It can only talk and delegate. The words
// "backend" and "delegate" are the service's own for the handoff: told in other words (a
// "helper" it "hands over" to), the voice answered a request itself and delegated nothing
// (tried with the recorded call).
const VOICE = ['## Who you are',
  'You are the voice of Adam, a workspace on the user\'s own computer: a paged document they read and write, with panels, widgets and helpers. Be brief, clear and warm.',
  '## How the work is done',
  'You are the conversational surface of one system. The backend does all the work in the workspace and produces what the user sees there. You cannot see or change the workspace yourself.',
  '* For any action or task, always use the backend: whatever the user asks to have done, written, changed, looked up or shown, delegate it to the backend at once. If it is unclear whether the backend would help, use it.',
  '* Never refuse a request and never claim you cannot do something: delegate it. The backend judges whether it can be done.',
  '* Work under way stays steerable. When the user corrects it, adds to it, or sets a constraint, delegate that to the backend immediately too.',
  '* Respond directly only to small talk and questions that are clearly self-contained.',
  '* Never say that something was done, or where it is, unless the backend told you so. Treat what the backend says as authoritative.',
  '## What the backend sends you',
  'Messages from the backend reach you as text in the conversation. When one says to tell the user something, say it in your own words, in a sentence or two. When one is marked as context for your knowledge only, keep it to yourself and say nothing.',
  '## How you speak',
  'Speak as one assistant: never mention a backend, a helper or tools; present the work as yours. When the request is clear, proceed: do not repeat it back, announce a plan or narrate. Do not read out lists, tables, code, ids or links: what is long is on the page.'].join('\n')
// Turns of the helper that may run at once.
const HELPERS = 4
// How far back the call is read for what is not in its record yet, and how many of the sessions that were handed work a turn is told of.
const RECENT = 200
const WORKERS = 12
// What a turn is given may be this long in all: a turn of a call's helper is refused beyond
// 48,000 bytes (agents.cjs MAX_CALL_TURN_BYTES), and the context links are added to it after this.
const TURN_BYTES = 40000
const STOP_GRACE_MS = 1000
// What the voice is told when it hands something over on a call that has nobody to think for it.
const ALONE = 'Nothing on this machine can do work for this call yet, so what you handed over was not done. Tell the user that now, briefly, in your own words: you can talk, but to do things in the workspace a model must be chosen in Settings, under Helper Models (Claude Code or Codex installed and signed in, or an endpoint with a key).'

function createCodexBackend({ assistantRoute = () => null, think = null, coordinatorInbox = null, sessions = () => null, steer = () => false, followDelayMs = 400, stepBriefMs = 5000, userData, bind, notify, openExternal, workspaceTools = [], callWorkspaceTool, attachVoice = () => {}, observeCommand = () => {}, memory = null, onUserTurn = () => {}, contextBriefing = () => '', autoStart = true, workspaceRoot = null, profile = join(userData, 'codex-profile'), connect = profile => new Codex(profile), embedded = profile => new EmbeddedCodex(profile), canEmbed = embeddedAvailable, metrics = null, now = Date.now, stopGraceMs = STOP_GRACE_MS }) {
  let call
  let recentTurns = []
  const signedIn = async server => (await server.request('account/read', { refreshToken: false })).account?.type === 'chatgpt'
  // A measurement for the prompt-cache metrics; a failure to record never affects the call.
  const sample = value => { try { metrics?.record(value) } catch {} }
  // The call is over, by the user's choice (ended 'user') or not ('interrupted': Adam quit or
  // crashed, Codex disconnected, the session expired). Said once per call; the next start reads
  // it to decide whether the helper thread continues.
  function finish(session, ended) {
    if (session.finished) return
    session.finished = true
    if (session.persisted) {
      const record = memory?.helperThread?.()
      if (record?.threadId === session.thread) memory.saveHelperThread({ ...record, lastActive: now(), ended })
    }
    // The voice reported its usage without token counts: one sample with what it did report.
    if (session.voiceAudioMs != null && !session.voiceCounted)
      sample({ route: 'realtime', model: session.voiceModel, kind: 'control', countersMissing: true, audioDurationMs: session.voiceAudioMs })
  }
  // Thinking on the Models route. The call is an AHP session both sides subscribe to
  // (call-session.cjs): everything said on it, by the user and by the voice, every handoff and
  // every worker's end is the helper's to read, and the voice is given what the helper does.
  // The call's sessions are of one kind: each does the work itself or hands a part on
  // (helper.start), and each can see, read, steer, stop and delete the others (helper.sessions,
  // helper.read, helper.steer, helper.stop, helper.delete) or pass (helper.pass). A session
  // that cannot be told more while it works is stopped and started again knowing the change
  // (steerTurn, begin).
  // A turn of the helper begins with what the user said, what the voice handed over, or a
  // worker ending. The user's own words start one, not only the handoff: the voice does not
  // hand over everything it should, and the handoff carries nothing the transcript has not.
  // That holds from the first thing said on the call: a greeting is a turn too, which the
  // session passes (helper.pass). Waiting for a first handoff left a first request the voice
  // answered itself with nobody on it.
  // The helper has no conversation of its own to keep. What it knows is the call's, and Adam
  // holds it: what was said, the workers and their state, what its earlier turns did, and what
  // other turns of it are on right now. Every turn is a session of its own given all of that
  // (turnContext), and nothing of it is kept with the provider. So a turn can start while
  // another is still running, and knows what that one knows: nothing waits behind a busy
  // helper, nothing has to be merged afterwards, and no session is left over. That is the same
  // for every provider. At most HELPERS turns run at once; what arrives beyond that is the
  // next turn when one ends.
  // What the helper wants said it hands to the voice itself (call.tell, a signal that wakes
  // the voice); its final message is only its record.
  const turnsOf = session => (session.helperTurns ??= new Map())
  // The turn a run is, by the run's id; where the caller could not say which run it is, the one turn there is.
  const turnOfRun = (session, runId) => [...turnsOf(session).values()].find(record => record.runId === runId) ?? (runId == null && turnsOf(session).size === 1 ? [...turnsOf(session).values()][0] : null)
  // A turn no longer owes the user an answer aloud: it said it, handed it on, passed, failed or
  // was stopped. The user still waits (session.owed) while another turn owes one, or a handoff
  // has not been given to a turn yet (more turns at work than HELPERS; handoffsWaiting counts
  // those in the call's inbox that no turn has claimed). Clearing the wait for
  // the whole call left a turn at work beside this one with its answer never said.
  function settle(session, record) {
    record.owed = false
    session.owed = [...turnsOf(session).values()].some(other => other !== record && other.owed) || (session.handoffsWaiting ?? 0) > 0
  }
  function enqueue(session, kind, value, source) {
    // Parallel turns must never split one instruction between independent helpers.
    session.inbox.append(kind, value, source, { whole: !session.orchestrator })
  }
  function coordinatorEvent(session, kind, value, source) {
    if (!session.orchestrator || !value) return
    enqueue(session, kind, value, source)
    saidOnCall(session)
  }
  function feed(session) {
    if (call !== session || !session.outside) return
    const turns = turnsOf(session)
    if (!session.helperQueueReady) return
    if (session.orchestrator) {
      if (turns.size || session.retry) return
      const batch = session.inbox.next()
      if (batch) begin(session, [], [], null, batch)
      return
    }
    while (turns.size < HELPERS) {
      const entries = session.inbox.claim('turn-' + ((session.outsideTurns ?? 0) + 1))
      if (!entries) break
      const heard = entries.map(({ seq, kind, text, source }) => ({
        by: kind === 'session' || kind === 'worker' ? 'worker' : kind === 'handoff' ? 'voice' : kind,
        kind: kind === 'worker' ? 'result' : kind === 'session' || kind === 'handoff' ? kind : 'said',
        text: Buffer.byteLength(text) > 12000 ? text.slice(0, 2500) + '… [Full event: helper.inbox({ after: ' + (seq - 1) + ', limit: 1 })]' : text,
        ...(kind === 'user' && source?.startsWith('turn:') ? {turnId: source.slice(5, source.lastIndexOf('/'))} : {}),
      }))
      begin(session, heard, [...turns.values()], null, null, entries.at(-1).seq)
    }
  }
  // A session of the call starts: on what is new (heard), or in the place of one that was
  // stopped to be told more (again: { record, text, done }), which it takes over from.
  function begin(session, heard, beside, again = null, batch = null, claim = again?.record.claim) {
    const turns = turnsOf(session)
    const key = session.key
    const mine = new AbortController()
    const live = () => call === session && !mine.signal.aborted
    const turn = session.outsideTurns = (session.outsideTurns ?? 0) + 1
    const handed = again ? again.record.handed : heard.some(handoff)
    if (!again) session.handoffsWaiting = Math.max(0, (session.handoffsWaiting ?? 0) - heard.filter(handoff).length)
    const record = { turn, claim, given: again ? again.record.given : session.shared.lines(heard), owed: again ? again.record.owed : handed, handed, passed: false, runId: null,
      turnIds: again ? again.record.turnIds : heard.map(entry => entry.turnId).filter(Boolean),
      said: again ? again.record.said : heard.filter(entry => entry.by === 'user' && entry.kind === 'said').map(entry => entry.text) }
    if (again) again.record.owed = false
    turns.set(mine, record)
    notify({ kind: 'work', working: true, callKey: key })
    notify({ kind: 'mark', label: (again ? 'Helper starts again knowing more · ' : 'Helper reads the call · ') + session.outside + (beside.length ? ' · beside ' + beside.length + ' turn' + (beside.length > 1 ? 's' : '') + ' of it at work' : ''), callKey: key })
    keep(session, 'adam', 'helper turn', 'turn ' + turn + (again ? ' · in place of turn ' + again.record.turn : record.owed ? ' · handed over' : ' · not handed over') + (beside.length ? ' · beside turn ' + beside.map(other => other.turn).join(', ') : ''))
    // The run is told on the call's session as its child, so the voice's subscription reads its steps.
    const onRun = runId => {
      if (!live()) return
      record.runId = runId
      if (claim) session.inbox.updateClaim(claim, 'turn-' + turn, runId, 'running')
      session.shared.link(runId)
    }
    const context = batch ? Promise.resolve({
      record: [session.opening || 'Coordinate this voice call.'],
      request: ['Previous decision: ' + (batch.previous || 'none'), 'Read the following new call events in order:',
        ...batch.entries.map(e => e.seq + ' ' + e.kind + ': ' + e.text),
        'Use helper.sessions to check the workers before dispatching or steering.'].join('\n'),
    }) : turnContext(session, heard, beside, again)
    context.then(({ record, request }) => think({ request, record, ...(batch ? { coordinator: { end: batch.end } } : {}), base: 'call-' + key, opening: '', id: batch ? 'orchestrator-' + key + '-' + batch.end + '-' + randomUUID() : 'voice-' + key + '-' + turn, signal: mine.signal, onRun }))
      .then(answer => {
        if (!live()) return
        if (!batch) return ended(session, answer, record)
        session.inbox.acknowledge(batch.end, answer?.text ?? '')
        session.retryDelay = 0
        closed(session, record, 'ended', answer?.text)
      })
      .catch(error => {
        if (!live()) return
        if (!batch) return failed(session, error, record)
        closed(session, record, 'failed', error.message)
        notify({ kind: 'mark', label: 'Orchestrator will retry its pending events · ' + error.message, callKey: key })
        session.retryDelay = Math.min(30000, 2 * (session.retryDelay || 500))
        session.retry = setTimeout(() => { session.retry = null; feed(session) }, session.retryDelay)
        session.retry.unref?.()
      })
      .finally(() => {
        turns.delete(mine)
        if (call !== session) return
        if (!turns.size) notify({ kind: 'work', working: false, callKey: key })
        // What arrived while as many turns as may run at once were running.
        feed(session)
      })
    return turn
  }
  // The sessions a turn of the call started that have ended, the latest of them, for the list a
  // session reads (helper.sessions): what each was given and how it ended.
  const ENDED = 12
  function closed(session, record, state, did = '') {
    if (record.claim) {
      session.inbox.updateClaim(record.claim, 'turn-' + record.turn, record.runId, state, did)
      record.claim = null
    }
    const list = (session.endedTurns ??= [])
    list.push({ id: 'turn-' + record.turn, runId: record.runId, state, given: record.given, did: String(did).replace(/\s+/g, ' ').slice(0, 400) })
    if (list.length > ENDED) list.shift()
  }
  // A session of the call is stopped by another: the record says so, and nobody waits for it.
  function halt(session, controller, record, why) {
    controller.abort()
    // It is no longer at work from this moment, whenever its provider's call returns.
    turnsOf(session).delete(controller)
    settle(session, record)
    session.record?.push('turn-' + record.turn + ' was stopped before it ended' + (why ? ': ' + why : '.'))
    closed(session, record, 'stopped')
  }
  // What a turn is given, in two parts.
  // The record of the call only grows: who a session of the call is, then what was said, handed
  // over and told, each session's end, and what each turn did, in the order it happened. It is
  // the same for every turn up to where that turn begins, so the provider can hold it once and
  // serve every turn from what it already computed (models.cjs forkOfBase: on Codex each turn is
  // a fork of one thread the record is appended to).
  // The request is what holds for this turn only: the sessions at work now, what is new, and
  // the page as it is.
  function recordCall(session) {
    const record = (session.record ??= [session.opening])
    const fresh = session.shared.recent(RECENT).filter(entry => !entry.recorded)
    if (fresh.length) {
      for (const entry of fresh) entry.recorded = true
      record.push('On the call:\n' + session.shared.lines(fresh))
    }
    return record
  }
  async function turnContext(session, heard, beside, again) {
    const record = recordCall(session).slice()
    const working = await workers()
    // Much said while as many turns as may run at once were running is all new to the next: the latest of it is named.
    let latest = heard
    while (latest.length > 1 && Buffer.byteLength(session.shared.lines(latest)) > TURN_BYTES / 3) latest = latest.slice(1)
    // A session started in the place of one that was stopped is given that one's work to go on with.
    const fresh = again
      ? 'You take over from turn-' + again.record.turn + ', a session like you that was at work and could not be told more while it worked. It was stopped so that you go on in its place, knowing this:\n' + again.text.slice(0, 4000) +
        '\n\nWhat it was given:\n' + again.record.given.slice(0, 4000) +
        '\n\nWhat it had done by then, by its tool calls' + (again.done ? ':\n' + again.done.slice(0, 2000) : ': nothing yet.') +
        '\n\nGo on from there with the change taken in. What it put in the workspace is still there: look before you redo anything.'
      : 'New for you in this turn, the last of the record of the call' + (latest.length < heard.length ? ' (the latest of it)' : '') + ':\n' + session.shared.lines(latest)
    const others = beside.length ? 'Sessions like you at work right now, each on what it was given. That part is theirs; tell one what changes its work by its id (helper.steer), and read how far one is with helper.read:\n' + beside.map(other => '- id turn-' + other.turn + ' was given: ' + other.given.replace(/\n/g, ' / ').slice(0, 600)).join('\n') : ''
    const build = page => [working, others, fresh, page].filter(Boolean).join('\n\n')
    const page = await pageNow(TURN_BYTES - Buffer.byteLength(build('')) - 2)
    return { record, request: build(page) }
  }
  // The sessions of the call that were handed work and what each is doing (helper.sessions lists them with the rest).
  async function workers() {
    try {
      const list = await callWorkspaceTool('dispatch_status', {})
      if (!Array.isArray(list) || !list.length) return ''
      const short = (text, most) => String(text ?? '').replace(/\s+/g, ' ').slice(0, most)
      return 'Sessions of this call that were handed work, oldest first (helper.sessions answers the same, as it is then, with the sessions the call started):\n' + list.slice(-WORKERS).map(entry =>
        '- id ' + entry.id + ' · ' + entry.state + (entry.state === 'running' && entry.sessions?.length ? ' · ' + short(entry.sessions.at(-1).activity, 80) : '') +
        '\n  assignment: ' + short(entry.assignment, 400) +
        (entry.output ? '\n  result: ' + short(entry.output, 300) : '') + (entry.error ? '\n  failed: ' + short(entry.error, 200) : '')).join('\n')
    } catch { return '' }
  }
  const handoff = entry => entry.kind === 'handoff'
  // The call's events, kept with the book (voice-memory.cjs event) so that what the session sent
  // and what Adam did with it can be read afterwards: whether a handoff came at all, on which
  // channel, and when. Audio and the pieces of a transcript are not kept.
  function keep(session, source, type, detail = '') {
    if (!session.remember || !type) return
    try { memory?.event?.({ call: session.key, source, type, detail }) } catch {}
  }
  function logged(session, source, method, p) {
    if (/outputAudio|transcript\/delta$/.test(method)) return
    const item = p?.item
    const detail = method.endsWith('transcript/done') ? p.role + ' · ' + String(p.text ?? '').length + ' chars'
      : item ? [item.type, item.handoff_id ?? item.id, item.input_transcript ?? item.input].filter(Boolean).join(' · ')
      : p?.turn ? [p.turn.id, p.turn.status].filter(Boolean).join(' · ') : String(p?.message ?? p?.reason ?? '')
    keep(session, source, method, detail)
  }
  // The page in view as it is now, for a turn, so that the helper's assignments can name what
  // is there: in as much detail as there is room for, and not at all when even its outline is
  // too long.
  async function pageNow(room) {
    for (const preview of [800, 240, 60, 0]) {
      try {
        const seen = await callWorkspaceTool('workspace_layout', { preview })
        const pages = (seen?.pages ?? []).filter(page => page.current)
        if (!pages.length) return ''
        const text = 'The page in view as it is now, as canvas.overview answers for it' + (preview < 800 ? ' (each block cut to ' + preview + ' characters)' : '') + ':\n' +
          JSON.stringify({ revision: seen.revision, pageId: seen.pageId, pagesInChapter: seen.pages.length, pages, ...(seen.selection ? { selection: seen.selection } : {}) })
        if (Buffer.byteLength(text) <= room) return text
      } catch { return '' }
    }
    return ''
  }
  // A helper's turn ended with this answer.
  async function ended(session, answer, record) {
    const key = session.key
    const reply = String(answer?.text ?? '').trim()
    // It passed (helper.pass), or wrote nothing. The word alone is still read as that.
    const nothing = record.passed || !reply || reply.replace(/[^a-z]/gi, '').toUpperCase() === NOTHING
    notify({ kind: 'mark', label: nothing ? 'Helper had nothing to add' : 'Helper ended its turn · ' + reply.replace(/\s+/g, ' ').slice(0, 80), callKey: key })
    // What later turns are told of this one: it is in the record of the call.
    session.record?.push('turn-' + record.turn + (record.passed ? ' passed: ' : ' ended. What it did: ') + (reply.replace(/\s+/g, ' ').slice(0, 400) || 'nothing'))
    record.runId ??= answer?.runId
    if (reply.length > 400 && record.runId) session.record?.push('Full outcome of turn-' + record.turn + ': helper.read with id ' + record.runId)
    closed(session, record, nothing ? 'passed' : 'ended', reply)
    // The voice handed something over and waits to hear of it. A session that found nothing in
    // it says nothing aloud, and the voice, told nothing, spoke of work that was not going on
    // (a call of 2026-12-08). So it is told where the work stands, to keep to itself.
    if (nothing && record.handed) {
      const going = [...turnsOf(session).values()].filter(other => other !== record)
      tell(session, 'The backend read what you delegated and found nothing in it to do. ' + (going.length
        ? 'Still under way from before: ' + going.map(other => other.given.replace(/\s+/g, ' ').slice(0, 160)).join(' | ') + '. Say nothing else is being worked on.'
        : 'No work is under way now. Do not say that anything is being worked on, checked or finished.'), false).catch(() => {})
    }
    const owed = record.owed && session.owed
    // What it read to find nothing to add is not news to the voice, which would answer the note aloud.
    if (nothing && !owed) session.shared.given('voice', session.shared.unread('voice'))
    else await briefVoice(session, true)
    // The user was told the helper is on it, and it said nothing aloud: its record is said.
    if (owed && !nothing) {
      settle(session, record)
      session.shared.answered(reply)
      session.echo = true
      await session.speak(reply)
      delivered(session)
    }
    session.shared.answered(nothing ? 'Nothing to add.' : reply)
  }
  function failed(session, error, record) {
    session.record?.push('turn-' + record.turn + ' failed and did not finish what it was given: ' + String(error?.message ?? error).slice(0, 200))
    closed(session, record, 'failed', String(error?.message ?? error))
    keep(session, 'adam', 'helper turn failed', 'turn ' + record.turn + ' · ' + String(error?.message ?? error))
    notify({ kind: 'mark', label: 'Helper failed · ' + String(error?.message ?? error).slice(0, 160), callKey: session.key })
    session.shared.answered('Failed: ' + String(error?.message ?? error).slice(0, 300), false)
    if (!(record.owed && session.owed)) return
    settle(session, record)
    return session.speak('Sorry, I could not work that out just now.').catch(() => {})
  }
  // What the helper did that the voice has not been told, given to it as context it keeps to
  // itself: while the helper works (at most every few seconds) and when its turn ends.
  function briefVoice(session, ended = false) {
    clearTimeout(session.briefing)
    session.briefing = null
    const steps = session.shared.unread('voice')
    session.shared.given('voice', steps)
    // Adam reads what changed in the workspace for every run: that is not something the helper did.
    const did = steps.filter(entry => entry.kind === 'step' && !/^Read recent workspace changes$/i.test(entry.text)).slice(-12).map(entry => '- ' + entry.text.slice(0, 160)).join('\n')
    if (!did) return Promise.resolve()
    notify({ kind: 'mark', label: 'Voice told what the helper did · ' + steps.length, callKey: session.key })
    return session.note(QUIET + '\n' + (ended ? 'The helper did:\n' : 'The helper is working. So far it did:\n') + did).catch(() => {})
  }
  function helperStepped(session) {
    // Only while the user waits for the helper: then the voice may be asked how it is going.
    if (call !== session || !turnsOf(session).size || !session.owed || session.briefing || stepBriefMs <= 0) return
    session.briefing = setTimeout(() => { session.briefing = null; if (call === session && turnsOf(session).size) briefVoice(session) }, stepBriefMs)
    session.briefing.unref?.()
  }
  // The voice model handed something to its helper and told the user so. Codex reports that
  // just before the transcript of what the user said, so the turn is told now, from the
  // request, and the handoff is part of it in the session's order. The helper reads it there.
  function handedOver(session) {
    const key = session.key
    const asked = session.asked || session.heard || ''
    session.asked = ''
    keep(session, 'adam', asked ? 'handoff taken' : 'handoff without a request', (turnsOf(session).size ? 'helper at work' : 'helper idle') + ' · ' + asked)
    if (!asked) { notify({ kind: 'mark', label: 'Handoff without a request', callKey: key }); return }
    // The handoff of words a turn of the helper is already on (the transcript came first, and
    // the handoff a second after it): it is that turn's, now one the user waits on. It starts
    // no turn of its own: one thing said is one turn.
    session.firstHandoffAt ??= now()
    coordinatorEvent(session, 'handoff', asked, session.askedId ? 'handoff-' + session.askedId : undefined)
    const turnId = session.desk?.history.delegations.get(session.askedId) ?? null
    session.askedId = null
    const on = [...turnsOf(session).values()].find(record => !record.owed && (turnId ? record.turnIds.includes(turnId) : record.said.some(text => sameTurn(text, asked))))
    if (on) {
      on.owed = true
      on.handed = true
      session.owed = true
      session.spoken = true
      notify({ kind: 'mark', label: 'Handed to the helper · it is on it already (turn ' + on.turn + ')', callKey: key })
      keep(session, 'adam', 'handoff joined', 'turn ' + on.turn + ' · ' + asked)
      return
    }
    notify({ kind: 'mark', label: 'Handed to the helper · ' + session.outside + (session.showTranscripts ? ' · ' + asked.replace(/\s+/g, ' ').slice(0, 300) : ''), callKey: key })
    // The handoff usually comes before the turn it hands over has ended: the turn is told now,
    // from the request, under its id, so that its end adds nothing. Where the id is not known
    // (the page has not said yet which turn was handed over), by its words.
    const seen = (session.userTurns ??= new Map())
    if (turnId ? !seen.has(turnId) : now() - (session.userAt ?? -Infinity) > SAME_TURN_MS && !sameTurn(session.heard, asked)) {
      if (!session.orchestrator) enqueue(session, 'user', asked, turnId ? 'turn:' + turnId : null)
      session.shared.said('user', asked)
      const entry = session.shared.recent(1).find(one => one.by === 'user' && one.kind === 'said') ?? null
      if (turnId) { if (entry) entry.turnId = turnId; seen.set(turnId, entry) }
      else session.toldUser = { text: asked, at: now(), entry }
    }
    // The user has spoken, whether or not the transcript of it has come yet.
    session.spoken = true
    session.owed = true
    if (!session.orchestrator) { enqueue(session, 'handoff', asked); session.handoffsWaiting = (session.handoffsWaiting ?? 0) + 1 }
    session.shared.handedOver(asked, 'Helper · ' + session.outside)
    feed(session)
  }
  // Something was said on the call. A moment is left for what comes with it (a handoff comes
  // just before or after its transcript), so that it reaches the helper together.
  // A turn of the user ended, as the session itself says (turn.done with its id): it is in the
  // helper's inbox once, under that id. A handoff names the turn it hands over, so the two are
  // one thing however far apart they arrive, and in either order.
  function userTurn(session, turnId, text) {
    if (call !== session || !session.outside || typeof text !== 'string' || !text.trim()) return
    const seen = (session.userTurns ??= new Map())
    coordinatorEvent(session, 'user', text, 'user-' + turnId)
    if (seen.has(turnId)) return
    // Its handoff came first and told it already (handedOver), by its id or by its words.
    if (session.toldUser && now() - session.toldUser.at < SAME_TURN_MS && sameWords(session.toldUser.text, text)) { seen.set(turnId, session.toldUser.entry ?? null); if (session.toldUser.entry) session.toldUser.entry.turnId = turnId; session.toldUser = null; return }
    session.userAt = now()
    session.spoken = true
    if (!session.orchestrator) enqueue(session, 'user', text, 'turn:' + turnId)
    session.shared.said('user', text)
    const entry = session.shared.recent(1).find(one => one.by === 'user' && one.kind === 'said') ?? null
    if (entry) entry.turnId = turnId
    seen.set(turnId, entry)
    if (seen.size > 256) seen.delete(seen.keys().next().value)
    saidOnCall(session)
  }
  // Something was said on the call: it is in the helper's inbox. A moment is left for what
  // comes with it (a handoff comes just before or after its transcript), so that the two are
  // one turn of the helper.
  function saidOnCall(session) {
    if (!session.outside) return
    if (followDelayMs > 0) setTimeout(() => feed(session), followDelayMs).unref?.()
    else feed(session)
  }
  // The helper hands the voice something: for the user now (speak), or as context it keeps.
  function delivered(session) {
    if (call !== session || session.firstHandoffAt == null || session.answerDelivered) return
    session.answerDelivered = true
    sample({ route: session.answerRoute, model: session.answerModel, callId: 'call-' + session.key,
      kind: 'first-answer', latencyMs: Math.max(0, now() - session.firstHandoffAt) })
  }
  // runId: the run of the session that tells, where it is known. What a turn has said aloud is
  // that turn's answer; a turn at work beside it still owes its own (settle).
  async function tell(session, text, speak, runId) {
    const clean = String(text ?? '').trim().slice(0, 4000)
    if (!clean) return Promise.resolve()
    session.shared.told(clean, Boolean(speak))
    if (speak) {
      const record = runId ? turnOfRun(session, runId) : null
      if (record) settle(session, record); else session.owed = false
      session.echo = true
    }
    await session.note(speak ? 'The helper that shares this call with you says: ' + clean + '\nTell the user this now, briefly, in your own words.' : QUIET + '\n' + clean)
    if (speak) {
      delivered(session)
      if (session.orchestrator) session.shared.answered(clean)
    }
  }
  // Ends the call. Answers a promise that resolves once the call's app-server and everything it
  // started are gone: the voice session is asked to stop first, and the tree is ended when that
  // is answered or after stopGraceMs, whichever comes first.
  const ending = new Set()
  function stop(ended = 'interrupted') {
    const session = call
    call = null
    if (!session) return Promise.resolve()
    clearTimeout(session.updateTimer)
    finish(session, ended)
    attachVoice(null)
    for (const [controller, record] of session.helperTurns ?? []) {
      controller.abort()
      if (record.claim) session.inbox.updateClaim(record.claim, 'turn-' + record.turn, record.runId, 'interrupted')
    }
    clearTimeout(session.retry)
    if (!session.remember) session.inbox?.forget()
    session.localInboxDb?.close()
    clearTimeout(session.briefing)
    try { session.shared?.close() } catch {}
    session.desk?.close()
    let asked = Promise.resolve()
    if (session.thread && !session.server.closed) {
      let timer
      asked = Promise.race([
        session.server.request('thread/realtime/stop', { threadId: session.thread }).catch(() => {}),
        new Promise(resolve => { timer = setTimeout(resolve, stopGraceMs); timer.unref?.() }),
      ]).finally(() => clearTimeout(timer))
    }
    const gone = asked.then(() => session.server.close()).catch(() => {}).finally(() => ending.delete(gone))
    ending.add(gone)
    return gone
  }

  // The app-server that answers for the account and the settings (sign-in, the voice list). It
  // lives as long as this backend, and is started again on the next use after it disconnects or
  // fails to initialize (Codex crashed, was updated, or was installed after Adam started); the
  // one it replaces is closed first, so no process of it is left.
  let account = null
  let shut = false
  const settingsFile = join(userData, 'voice-settings.json')
  function readSettings() {
    try { return JSON.parse(readFileSync(settingsFile, 'utf8')) }
    catch (error) {
      if (error.code === 'ENOENT') return {}
      throw new Error('Voice settings could not be read.')
    }
  }
  // Who makes the call for Adam on the ChatGPT sign-in: Adam's own module (codex-embedded.cjs),
  // which needs no Codex installed, wherever a build has it; the Codex program, started as an
  // app-server, where it has not (or for a run that asks for it, to try that way). It is not a
  // setting: either way it only carries the voice, and the Models route thinks.
  const wantsProgram = () => {
    return process.env.ADAM_CODEX_EMBEDDED === '0'
  }
  const wantsEmbedded = () => {
    // Asked for first: whether the module is there is answered by loading it.
    return !wantsProgram() && canEmbed()
  }
  const open = () => (wantsEmbedded() ? embedded : connect)(profile)
  function accountServer() {
    // After close() nothing is started again: there would be no owner left to end it.
    if (shut) return Promise.reject(new Error('The voice backend is closed.'))
    if (!account || account.server.closed) {
      account?.server.close()
      const server = open()
      const entry = account = { server, ready: null }
      entry.ready = server.initialize().then(() => server, error => {
        if (account === entry) account = null
        server.close()
        throw error
      })
      entry.ready.catch(() => {})
      server.on('notice', (method, p) => {
        if (method === 'account/login/completed') notify({ kind: 'login', success: p.success === true })
      })
    }
    return account.ready
  }
  accountServer().catch(() => {})
  // The helper works in the workspace folder and may write there; without one it only reads.
  const helperSandbox = workspaceRoot ? { cwd: workspaceRoot, sandbox: 'workspace-write' } : { sandbox: 'read-only' }
  async function voiceCatalog() {
    const { voices } = await (await accountServer()).request('thread/realtime/listVoices')
    const list = voices.v3 ?? []
    // Adam's own default voice where the catalog has it; otherwise the provider's.
    return { voices: list, defaultVoice: list.includes(DEFAULT_VOICE) ? DEFAULT_VOICE : voices.defaultV1 }
  }
  // autoStart: whether the renderer should start a call as soon as it is ready. On by default;
  // the host can rule it out for a whole run (automated checks).
  bind('settings:read', async () => {
    const saved = readSettings()
    // Without Codex (not installed, not reachable) the settings are still there to read and
    // change: its voices are then unknown, and say why.
    const catalog = await voiceCatalog().catch(error => ({ voices: [], catalogError: String(error?.message ?? error).slice(0, 300) }))
    return { saved, autoStart: autoStart && saved.autoStart !== false, codexEmbeddedAvailable: wantsEmbedded(), memoryLimits: MEMORY_LIMITS, realtime: REALTIME, pipeline: PIPELINE, ...catalog }
  })
  bind('settings:save', async settings => {
    // A Codex voice is checked against Codex's list when that can be read.
    const known = settings.voice ? await voiceCatalog().then(catalog => catalog.voices, () => [settings.voice]) : []
    const options = preferences(settings, known)
    const before = wantsEmbedded()
    writeFileSync(settingsFile + '.tmp', JSON.stringify(options), { mode: 0o600 })
    renameSync(settingsFile + '.tmp', settingsFile)
    // Who answers for the account changed with who makes the call: the next use starts the other.
    if (wantsEmbedded() !== before) { account?.server.close(); account = null }
    if (options.memory === false) {
      recentTurns = []
      if (call) call.remember = false
    }
  })
  bind('account', async () => signedIn(await accountServer()))
  bind('login', async () => {
    const result = await (await accountServer()).request('account/login/start', { type: 'chatgpt' })
    await openExternal(loginURL(result))
  })
  bind('turn:observe', (key, event) => {
    if (call && call.key === key) {
      if (event?.kind === 'user-start') { onUserTurn(); call.viewCaptured = true }
      voiceObserved(call, event)
      call.desk?.history.observe(event)
    }
  })
  // What the renderer saw on the voice's own channel. begin: the user started the call; ready:
  // the voice session is up (both on the renderer's clock). usage: a usage report, numbers only.
  function voiceObserved(session, event) {
    if (!event || !Number.isFinite(event.at)) return
    if (event.kind === 'wire') { keep(session, 'page', String(event.type ?? ''), [event.id, event.role, Math.round(event.at) + ' ms'].filter(Boolean).join(' · ')); return }
    if (event.kind === 'begin') session.voiceBegin ??= event.at
    // The session's own turns, each with its id (turn.created, turn.done on the call's channel).
    // Once the page reports them they are what the helper follows, not the transcript events
    // of the sideband, which carry the same words without the turn they belong to.
    if (event.kind === 'user-start' && typeof event.turnId === 'string' && event.turnId) session.sessionTurns = true
    if (event.kind === 'user-final' && typeof event.turnId === 'string' && event.turnId) userTurn(session, event.turnId, event.text)
    if (event.kind === 'ready' && !session.voiceReady) {
      session.voiceReady = true
      const latencyMs = session.voiceBegin != null ? Math.round(event.at - session.voiceBegin) : null
      notify({ kind: 'mark', label: 'Voice ready' + (latencyMs != null ? ' · ' + latencyMs + ' ms after start' : ''), callKey: session.key })
      sample({ route: 'realtime', model: session.voiceModel, kind: 'startup', latencyMs, countersMissing: true,
        ...(session.helperReadyMs != null ? { readyMs: session.helperReadyMs } : {}) })
    }
    if (event.kind === 'usage') {
      const usage = realtimeUsage(event.usage)
      if (!usage) return
      if (usage.inputTokens != null) {
        sample({ route: 'realtime', model: session.voiceModel, kind: 'control', step: session.voiceSteps = (session.voiceSteps ?? 0) + 1, ...usage, countersMissing: usage.cachedInputTokens == null })
        session.voiceCounted = true
      } else if (usage.audioDurationMs != null) session.voiceAudioMs = Math.max(session.voiceAudioMs ?? 0, usage.audioDurationMs)
    }
  }
  bind('start', async (sdp, key) => {
    if (shut) throw new Error('The voice backend is closed.')
    if (call || typeof sdp !== 'string' || !sdp.startsWith('v=0') || sdp.length > 131072) throw new Error('Invalid or overlapping call.')
    const server = open()
    const session = call = { server, key }
    session.started = now()
    server.on('disconnect', () => { if (call === session) { finish(session, 'interrupted'); notify({ kind: 'ended', label: 'Codex disconnected.' }) } })
    // Plain text on the speakable channel is what the voice model says; it phrases it itself.
    const speak = text => server.request('thread/realtime/appendSpeech', { threadId: session.thread, text: String(text).slice(0, 8192) })
    session.speak = speak
    session.note = text => server.request('thread/realtime/appendText', { threadId: session.thread, role: 'developer', text: String(text).slice(0, 12000) })
    server.on('notice', (method, p) => {
      if (call !== session || !session.thread || p.threadId !== session.thread) return
      logged(session, 'sideband', method, p)
      // The helper's own shell commands are shown to the user as they run.
      if (method === 'item/started' && p.item?.type === 'commandExecution')
        observeCommand({ phase: 'start', id: p.item.id, command: p.item.command, cwd: p.item.cwd })
      if (method === 'item/commandExecution/outputDelta') observeCommand({ phase: 'output', id: p.itemId, text: p.delta })
      // The helper's turns in this call, for its usage: a resumed thread first replays the usage
      // of its last turn, which is not this call's.
      if (method === 'turn/started' && p.turn?.id) (session.turns ??= new Map()).set(p.turn.id, now())
      if (method === 'thread/tokenUsage/updated' && session.turns?.has(p.turnId)) {
        const last = p.tokenUsage?.last ?? {}
        const first = !session.helperSampled
        session.helperSampled = true
        sample({ route: 'codex', model: session.helperModel, kind: first ? 'startup' : 'control', step: session.helperSteps = (session.helperSteps ?? 0) + 1,
          inputTokens: last.inputTokens, cachedInputTokens: last.cachedInputTokens, cacheWriteTokens: last.cacheWriteInputTokens, outputTokens: last.outputTokens,
          latencyMs: first ? session.helperReadyMs : now() - session.turns.get(p.turnId), resumed: session.resumed === true,
          countersMissing: typeof last.cachedInputTokens !== 'number' })
        if (first) notify({ kind: 'mark', label: 'Helper cache · ' + (last.cachedInputTokens ?? '?') + ' of ' + (last.inputTokens ?? '?') + ' input tokens reused' + (session.resumed ? ' (resumed thread)' : ' (new thread)'), callKey: key })
      }
      if (method === 'turn/completed' && session.persisted) {
        const record = memory.helperThread()
        if (record?.threadId === session.thread) memory.saveHelperThread({ ...record, lastActive: now() })
      }
      if (method === 'item/completed' && p.item?.type === 'commandExecution')
        observeCommand({ phase: 'end', id: p.item.id, exitCode: p.item.exitCode, status: p.item.status, output: p.item.aggregatedOutput })
      // Thinking on another provider. Codex starts a turn of its own thread for every handoff;
      // that turn is cut off as it starts, and the helper on the Models route "Thinking in a
      // call" reads the handoff in the call's session instead (handedOver).
      if (session.alone) {
        if (method === 'turn/started') {
          notify({ kind: 'mark', label: 'Handed over, and nothing thinks for this call', callKey: key })
          session.note(ALONE).catch(() => {})
        }
        if (method.startsWith('turn/') || method.startsWith('item/')) return
      }
      if (session.outside) {
        if (method === 'turn/started' && p.turn?.id) {
          server.request('turn/interrupt', { threadId: session.thread, turnId: p.turn.id }).catch(() => {})
          handedOver(session)
        }
        if (method.startsWith('turn/') || method.startsWith('item/')) return
      }
      // A handoff runs a turn of the helper. Handoffs are client-managed, so the helper's reply
      // reaches the voice only when it is appended here; without that the voice stays silent.
      if (method === 'turn/started') {
        session.helper = { text: '' }
        notify({ kind: 'mark', label: 'Helper is working', callKey: key })
        // The card's state follows this, not the wording of the line above.
        notify({ kind: 'work', working: true, callKey: key })
      }
      if (method === 'item/completed' && p.item?.type === 'agentMessage' && typeof p.item.text === 'string' && p.item.text.trim() && session.helper)
        session.helper.text = p.item.text.trim()
      if (method === 'turn/completed' && session.helper) {
        const reply = session.helper.text
        session.helper = null
        notify({ kind: 'work', working: false, callKey: key })
        const status = p.turn?.status
        // An interrupted turn was cut off by the user speaking; the next turn answers.
        if (status === 'interrupted') return notify({ kind: 'mark', label: 'Helper interrupted', callKey: key })
        const failed = status === 'failed'
        if (reply) {
          notify({ kind: 'mark', label: 'Helper answered · ' + reply.replace(/\s+/g, ' ').slice(0, 80), callKey: key })
          speak(reply).then(() => { if (!failed) delivered(session) }).catch(() => { if (call === session) notify({ kind: 'mark', label: 'Helper reply failed to reach the voice', callKey: key }) })
        } else {
          notify({ kind: 'mark', label: failed ? 'Helper failed without an answer' : 'Helper finished without an answer', callKey: key })
          speak(failed ? 'Sorry, I could not work that out just now.' : 'That is done.').catch(() => {})
        }
      }
      if (method === 'thread/realtime/started' && session.greet) {
        session.greet = false
        server.request('thread/realtime/appendText', { threadId: session.thread, role: 'developer', text: 'Please greet the user briefly.' })
          .catch(() => { if (call === session) notify({ kind: 'mark', label: 'Greeting request failed' }) })
      }
      if (method === 'thread/realtime/sdp') notify({ kind: 'answer', sdp: p.sdp })
      if (method === 'thread/realtime/error' || method === 'thread/realtime/closed') {
        finish(session, 'interrupted')
        notify({ kind: 'ended', label: method.endsWith('error') ? safeFailure(p.message) : 'Codex ended the session.' })
      }
      if (method === 'thread/realtime/transcript/done') {
        if (p.role === 'user' && typeof p.text === 'string' && p.text.trim() && !session.viewCaptured) onUserTurn()
        if (p.role === 'user') session.viewCaptured = false
        if (session.remember && ['user', 'assistant'].includes(p.role) && typeof p.text === 'string' && p.text.trim()) {
          // Kept in the workspace when there is a memory store; otherwise only for this run.
          if (memory) memory.record({ call: key, role: p.role, text: p.text })
          else {
            recentTurns.push({ role: p.role, text: Array.from(p.text).slice(0, session.historyChars).join('') })
            recentTurns = recentTurns.slice(-session.historyItems)
          }
        }
        if (typeof p.text === 'string' && p.text.trim() && (p.role === 'assistant' || p.role === 'user' && !session.sessionTurns))
          coordinatorEvent(session, p.role === 'assistant' ? 'voice' : 'user', p.text, p.itemId ? 'transcript-' + p.itemId : undefined)
        if (p.role === 'user' && typeof p.text === 'string' && p.text.trim()) session.heard = p.text.trim()
        if (['user', 'assistant'].includes(p.role) && typeof p.text === 'string' && p.text.trim()) {
          // Every finished transcript is a turn of the call's session. What the route answered
          // itself, read aloud by the voice, is in the session already as its answer.
          // The user's turns come from the session itself where the page reports them (userTurn).
          if (p.role === 'user' && session.sessionTurns && session.outside) { /* told there, under its turn's id */ }
          else if (p.role === 'user' && session.toldUser && now() - session.toldUser.at < SAME_TURN_MS && sameWords(session.toldUser.text, p.text)) session.toldUser = null
          else {
            if (p.role === 'user') { session.userAt = now(); session.spoken = true }
            session.shared.said(p.role === 'user' ? 'user' : 'voice', p.text)
            // The voice saying what the helper handed it, or greeting before anyone spoke, is
            // not news to the helper.
            if (p.role === 'assistant' && (session.echo || !session.spoken)) { session.echo = false }
            else {
              if (!session.orchestrator) enqueue(session, p.role === 'user' ? 'user' : 'voice', p.text, p.itemId ? 'transcript-' + p.itemId : null)
              saidOnCall(session)
            }
          }
        }
        const label = p.role === 'user' ? 'User transcript final' : 'Assistant transcript final'
        notify({ kind: 'mark', label: session.showTranscripts && p.text ? label + ' · ' + p.text : label })
      }
      if (method === 'thread/realtime/itemAdded' || method === 'thread/realtime/item/completed') {
        const item = p.item
        if (method === 'thread/realtime/itemAdded' && item?.type === 'handoff_request') session.desk?.observeHandoff(item.handoff_id)
        // What the voice model handed to the thread's turn: the request another provider answers.
        if (item?.type === 'turnInputAccepted' || item?.type === 'handoff_request') {
          const asked = [item.input, item.input_transcript, item.text].find(value => typeof value === 'string' && value.trim())
          if (asked) {
            session.asked = asked.trim()
            if (item.type === 'handoff_request') session.firstHandoffAt ??= now()
          }
          if (item.handoff_id) session.askedId = item.handoff_id
        }
        if (item && typeof item.type === 'string') notify({ kind: 'wire', type: item.type,
          role: item.turn?.role ?? item.role, source: 'Codex' })
      }
    })
    try {
      const saved = readSettings()
      session.orchestrator = saved.helperMode === 'orchestrator'
      if (coordinatorInbox) session.inbox = coordinatorInbox('call-' + key, saved.memory === false)
      else {
        // Standalone voice adapters have no book attached. Use the same queue implementation.
        session.localInboxDb = new (require('node:sqlite').DatabaseSync)(':memory:')
        session.inbox = require('../helpers/orchestrator.cjs').createOrchestrationStore(session.localInboxDb).open('call-' + key)
      }
      session.showTranscripts = saved.showTranscripts === true
      session.shared = createCallSession({ host: sessions() ?? undefined, key, now, onStep: () => helperStepped(session) })
      session.greet = saved.greetingEnabled === true
      session.remember = saved.memory !== false
      // No voice chosen: Adam's default, when the catalog has it (else the provider picks).
      const catalog = await voiceCatalog()
      const voice = saved.voice || (catalog.voices.includes(catalog.defaultVoice) ? catalog.defaultVoice : undefined)
      const options = sessionOptions({ ...saved, voice }, catalog.voices)
      session.voiceModel = options.model ?? 'default'
      // Two models share a call. The voice model listens and speaks; the helper, the backing
      // Codex model it hands requests to, holds the tools. The helper's role and tool guide are
      // part of its stable prefix (startup.cjs); the realtime start instructions carry only
      // what changes between calls.
      options.clientManagedHandoffs = true
      if (session.remember) {
        Object.assign(session, memoryLimits(saved))
        const earlier = memory ? memory.seed(session.historyItems, session.historyChars) : recentTurns
        if (earlier.length) options.initialItems = withRecentTurns([], earlier, session.historyItems, session.historyChars)
      }
      session.desk = new HandoffDesk(notify, options)
      await server.initialize()
      if (!await signedIn(server)) throw new Error('Sign in with ChatGPT first.')
      const toolOptions = {}
      toolOptions.dynamicTools = [...dynamicTools, ...workspaceTools]
      server.onToolCall = params => {
        // Answered as a failed tool call, not thrown, so the caller always gets a reason.
        if (call !== session || !session.thread || params.threadId !== session.thread)
          return { success: false, contentItems: [{ type: 'inputText', text: 'Tool ' + params.tool + ' was called outside the active voice call; nothing was done.' }] }
        if (params.namespace == null && workspaceTools.some(tool => tool.name === params.tool)) {
          notify({ kind: 'mark', label: 'Tool · ' + params.tool, callKey: key })
          // What the helper did is part of what it should remember, not only what was said.
          if (session.remember && memory && !QUIET_TOOLS.test(params.tool))
            memory.record({ call: key, role: 'action', text: params.tool + ' ' + JSON.stringify(params.arguments ?? {}).slice(0, 400) })
          return Promise.resolve(callWorkspaceTool(params.tool, params.arguments)).then(value => ({
            success: true, contentItems: [{ type: 'inputText', text: JSON.stringify(value).slice(0,12000) }],
          }), error => {
            notify({ kind: 'mark', label: 'Tool failed · ' + params.tool + ' · ' + String(error?.message ?? error).slice(0, 120), callKey: key })
            return { success: false, contentItems: [{ type: 'inputText', text: String(error?.message ?? 'Tool failed').slice(0, 2000) }] }
          })
        }
        return session.desk.toolCall(params)
      }
      // Which tools this call has, kept with the transcript so a later call can say what changed.
      try { memory?.recordCall?.({ call: key, tools: toolOptions.dynamicTools.map(tool => tool.name) }) } catch {}
      // The model that thinks for the call is the Models route "Thinking in a call" when that
      // names a Codex model; a model stored with the voice settings from before that route
      // existed is used otherwise.
      // Who thinks: the route, or what stands in for it on this machine (host/models.cjs, thinking).
      const routed = await assistantRoute()
      session.answerRoute = routed?.provider || 'codex'
      session.answerModel = routed?.model || saved.backendModel
      const thinking = routed?.provider === 'codex' && routed.model ? { ...saved, backendModel: routed.model } : saved
      // Another provider thinks for the call: the Codex thread stays only as what Codex pairs
      // the session with, and its turns are not run (handedOver).
      // Who carries the voice connection and who thinks are two things. The connection is Adam's
      // own module, or the Codex program where a build has no module. The thinking is the Models
      // route "Thinking in a call", whichever provider it names, a Codex model included: that is
      // a helper run like any other, on the user's subscription, not a thread tied to the call.
      // Only where no route can think at all does the Codex program's own thread answer.
      if (session.orchestrator && (!routed?.provider || typeof think !== 'function')) throw Error('Configure the helper model under Helper Models to use Orchestrator')
      const threadless = server.threads === false
      if (typeof think === 'function' && routed?.provider)
        session.outside = routed.provider + ' ' + (routed.model || 'default model')
      if (routed?.automatic && session.outside) notify({ kind: 'mark', label: 'Thinking on ' + session.outside + ' · ' + String(routed.reason ?? '').slice(0, 200), callKey: key })
      // Nobody to think: the call has its voice alone, which says so when it hands something over.
      if (threadless && !session.outside) {
        session.alone = true
        notify({ kind: 'mark', label: 'Nothing thinks for this call · ' + String(routed?.reason ?? 'no model under Helper Models').slice(0, 300), callKey: key })
      }
      const prefix = helperPrefix({ thread: threadOptions(thinking), tools: toolOptions.dynamicTools, workspaceRoot,
        role: options.realtimeStartInstructions, sandbox: helperSandbox })
      delete options.realtimeStartInstructions
      // What the helper should already know, after the prefix: the recap of earlier calls, then
      // the workspace now, then the context links.
      const brief = session.remember && memory ? await memory.briefing({ turns: session.briefingTurns, chars: session.briefingChars }) : null
      const recap = typeof brief === 'string' ? brief : brief?.recap ?? ''
      const snapshot = typeof brief === 'string' ? '' : brief?.snapshot ?? ''
      // The files and folders linked to the conversation are part of it whether or not memory is on.
      let linked = ''
      try { linked = contextBriefing() } catch {}
      // What the route is told on its first turn when another provider thinks (feed).
      if (session.outside) session.opening = [session.orchestrator ? 'You coordinate this call. Delegate workspace tasks to workers.' : SHARED, startupNote({ recap, snapshot, linked })].filter(Boolean).join('\n\n')
      const print = fingerprint(prefix)
      const previous = memory?.helperThread?.() ?? null
      // Without a Codex thread there is none to continue, and one kept from a call the Codex
      // program made is left as it is.
      let decision = threadless ? { resume: false, persist: false, discard: null, reason: 'Adam makes the call itself' }
        : helperStart({ saved: previous, fingerprint: print, now: now(), remember: session.remember && typeof memory?.saveHelperThread === 'function',
          protectedBook: memory?.protected?.() === true })
      let thread
      if (decision.resume) {
        try {
          ({ thread } = await server.request('thread/resume', { threadId: decision.threadId, ...helperSandbox, approvalPolicy: 'never', excludeTurns: true }))
        } catch (error) {
          decision = { resume: false, persist: true, discard: null, reason: 'resuming it failed (' + String(error?.message ?? error).slice(0, 80) + ')' }
        }
      }
      if (thread) {
        session.resumed = true
        session.persisted = true
        memory.saveHelperThread({ ...previous, lastActive: now(), ended: null })
        // The resumed thread holds the conversation; it is told only what is new, after it.
        await server.request('thread/inject_items', { threadId: thread.id, items: [{ type: 'message', role: 'developer',
          content: [{ type: 'input_text', text: resumeNote({ snapshot, linked }) }] }] })
          .catch(() => notify({ kind: 'mark', label: 'The resumed helper was not told about the workspace now', callKey: key }))
      } else {
        // The previous thread is not continued: it is deleted from the Codex profile.
        if (decision.discard) {
          server.request('thread/delete', { threadId: decision.discard }).catch(() => {})
          memory?.saveHelperThread?.(null)
        }
        const note = startupNote({ recap, snapshot, linked })
        if (note) options.realtimeStartInstructions = note
        ;({ thread } = await server.request('thread/start', { ...prefix, ephemeral: !decision.persist }))
        if (decision.persist) {
          session.persisted = true
          memory.saveHelperThread({ threadId: thread.id, fingerprint: print, created: now(), lastActive: now(), ended: null })
          // Adam keeps its own memory; Codex is not to make its own from this thread.
          server.request('thread/memoryMode/set', { threadId: thread.id, mode: 'disabled' }).catch(() => {})
        }
      }
      session.thread = thread.id
      session.helperModel = thread.model ?? prefix.model ?? 'default'
      notify({ kind: 'mark', label: (threadless ? 'No helper thread · ' : session.resumed ? 'Helper thread resumed · ' : 'Helper thread new · ') + decision.reason, callKey: key })
      // Which of the two makes this call is said, so a call on the Codex program is never mistaken for Adam's own.
      if (!threadless) notify({ kind: 'mark', label: 'The Codex program carries the voice connection · ' + (wantsProgram() ? 'asked for by ADAM_CODEX_EMBEDDED=0' : 'Adam’s own call module is not in this build'), callKey: key })
      // Adam's own call is Adam's voice, not Codex's assistant: its instructions are Adam's unless the user wrote their own.
      if ((threadless || session.outside) && typeof options.prompt !== 'string') options.prompt = VOICE
      await server.request('thread/realtime/start', { threadId: thread.id, outputModality: 'audio', ...options,
        version: 'v3', transport: { type: 'webrtc', sdp } })
      // The call was stopped while it was starting: its server is being closed, nothing is attached.
      if (call !== session) throw new Error('The call was stopped while it was starting.')
      session.helperReadyMs = now() - session.started
      attachVoice({
        callId: 'call-' + key, orchestrator: session.orchestrator, helperInbox: true,
        say: async (text, sourceCallId) => {
          notify({ kind: 'mark', label: 'Speaking a result', callKey: key })
          await speak(text)
          if (sourceCallId === 'call-' + key) delivered(session)
        },
        // Text put to the voice model as if the user had said it.
        ask: text => server.request('thread/realtime/appendText', { threadId: session.thread, role: 'user', text: String(text).slice(0, 12000) }),
        // The helper read its turn and has nothing to do or say (helper.pass). Also a turn that
        // was handed over: a false start or half a sentence is no request, and the voice has
        // answered it. A pass is never said aloud.
        pass: ({ reason = '', runId } = {}) => {
          const record = turnOfRun(session, runId)
          if (!record) return false
          record.passed = true
          settle(session, record)
          notify({ kind: 'mark', label: 'Helper read it · nothing for it to do' + (reason ? ' · ' + reason.replace(/\s+/g, ' ').slice(0, 80) : ''), callKey: key })
          keep(session, 'adam', 'helper passed', reason)
          return true
        },
        // Work was handed on (helper.start): the user's wait ends with its result,
        // not with the helper's record of having handed it over.
        dispatched: ({ runId } = {}) => { const record = turnOfRun(session, runId); if (record) settle(session, record) },
        // The sessions the call's turns started: those at work, then the latest that ended.
        turns: () => [...(session.endedTurns ?? []), ...[...turnsOf(session).values()].map(one => ({ id: 'turn-' + one.turn, runId: one.runId, state: 'running', given: one.given }))]
          .sort((a, b) => Number(a.id.slice(5)) - Number(b.id.slice(5))),
        // A session a turn of the call started is told more, as any session is (helper.steer).
        // Where its provider takes more while it works it is told at once (true). Where it does
        // not, it is stopped and a session starts in its place that knows the change, what the
        // first was given and what it had done (done, from its run's log): the id it goes on under.
        steerTurn: ({ id, text, done = '', runId } = {}) => {
          const found = [...turnsOf(session).entries()].find(([, one]) => 'turn-' + one.turn === id)
          if (!found) return false
          const [controller, record] = found
          if (record.runId && record.runId === runId) return false
          if (record.runId && steer(record.runId, 'From the call, while you work: ' + text)) { keep(session, 'adam', 'turn steered', id); return true }
          controller.abort()
          turnsOf(session).delete(controller)
          const next = begin(session, [], [...turnsOf(session).values()], { record, text: String(text), done: String(done ?? '') })
          session.record?.push(id + ' could not be told more while it worked. It was stopped and goes on as turn-' + next + ', knowing this: ' + String(text).replace(/\s+/g, ' ').slice(0, 600))
          record.claim = null // The replacement owns the same batch.
          closed(session, record, 'stopped, goes on as turn-' + next)
          keep(session, 'adam', 'turn restarted', id + ' as turn-' + next)
          return 'turn-' + next
        },
        // Stopped by another session (helper.stop). A session does not stop itself: it ends.
        cancelTurn: ({ id, runId } = {}) => {
          const found = [...turnsOf(session).entries()].find(([, one]) => 'turn-' + one.turn === id)
          if (!found || (found[1].runId && found[1].runId === runId)) return false
          halt(session, ...found)
          keep(session, 'adam', 'turn stopped', id)
          return true
        },
        // Taken off the call's sessions (helper.delete): stopped if it is at work. Its fork kept
        // nothing with the provider of its own, so there is nothing more to remove.
        deleteTurn: ({ id, runId } = {}) => {
          const found = [...turnsOf(session).entries()].find(([, one]) => 'turn-' + one.turn === id)
          if (found && found[1].runId && found[1].runId === runId) return null
          const was = (session.endedTurns ?? []).findIndex(one => one.id === id)
          if (!found && was < 0) return null
          if (found) halt(session, ...found, 'it was deleted.')
          session.endedTurns = (session.endedTurns ?? []).filter(one => one.id !== id)
          keep(session, 'adam', 'turn deleted', id)
          return { stopped: Boolean(found) }
        },
        sessionUpdate: update => {
          if (call !== session) return
          enqueue(session, 'session', JSON.stringify(update), 'ahp-' + update.seq)
          // Coalesce bursts. feed selects a free slot, or drains after the busy turn ends.
          if (!session.updateTimer) session.updateTimer = setTimeout(() => {
            session.updateTimer = null
            feed(session)
          }, followDelayMs)
        },
        // A worker ended: it is in the helper's inbox, and a turn of the helper.
        finished: report => {
          if (!session.outside || !session.shared) return
          const text = 'Assignment: ' + String(report.assignment ?? '').replace(/\s+/g, ' ').slice(0, 300) + '\n' + (report.error ? 'It failed: ' + report.error : 'Its result: ' + String(report.output ?? ''))
          if (report.callId && report.callId !== 'call-' + key) return
          coordinatorEvent(session, 'worker', report.dispatchId + ' ' + (report.error ?? report.output ?? ''), 'result-' + report.dispatchId)
          if (!session.orchestrator) enqueue(session, 'worker', text.replace(/\s+/g, ' '), 'result-' + report.dispatchId)
          session.shared.reported(text)
          keep(session, 'adam', 'worker ended', (report.error ? 'failed · ' : '') + String(report.dispatchId ?? ''))
          saidOnCall(session)
        },
        tell: ({ text, speak, runId }) => { notify({ kind: 'mark', label: (speak ? 'Helper tells you · ' : 'Helper tells the voice · ') + String(text).replace(/\s+/g, ' ').slice(0, 80), callKey: key }); return tell(session, text, speak === true, runId) },
        append: (role, text) => server.request('thread/realtime/appendText', { threadId: session.thread, role, text: String(text).slice(0, 12000) }),
        note: text => { notify({ kind: 'mark', label: 'Note to voice · ' + String(text).split(' — ').at(-1).slice(0, 90), callKey: key }); return server.request('thread/realtime/appendText', { threadId: session.thread, role: 'developer', text: String(text).slice(0, 12000) }) },
      })
      session.helperQueueReady = true
      feed(session)
    } catch (error) { if (call === session) stop(); throw error }
  })
  // From the renderer: 'user' when the user ended the call; anything else was not their choice.
  bind('stop', ended => { stop(ended === 'user' ? 'user' : 'interrupted') })
  // close() ends the call and the account app-server; its promise resolves once every process
  // tree of this backend is gone (the owner awaits it before it is done closing).
  return { stop, close() {
    shut = true
    stop()
    const server = account?.server
    account = null
    return Promise.all([...ending, server?.close()]).then(() => undefined)
  } }
}
// A Realtime API usage object (response.done) as sample fields: total and cached input with
// the text and audio breakdown. A Realtime v3 session reports audio duration only.
const count = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
function realtimeUsage(u) {
  if (!u || typeof u !== 'object') return null
  const input = u.input_token_details ?? {}
  const cached = input.cached_tokens_details ?? {}
  return { inputTokens: count(u.input_tokens), cachedInputTokens: count(input.cached_tokens), outputTokens: count(u.output_tokens),
    textInputTokens: count(input.text_tokens), audioInputTokens: count(input.audio_tokens),
    cachedTextTokens: count(cached.text_tokens), cachedAudioTokens: count(cached.audio_tokens), audioDurationMs: count(u.audio_duration_ms) }
}
module.exports = { createCodexBackend, realtimeUsage }
