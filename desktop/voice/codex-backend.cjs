const { join } = require('node:path')
const { readFileSync, writeFileSync, renameSync } = require('node:fs')
const { DEFAULT_VOICE, REALTIME, PIPELINE, sessionOptions, threadOptions, preferences, withRecentTurns, memoryLimits, MEMORY_LIMITS } = require('./settings.cjs')
const { Codex, loginURL, safeFailure } = require('./codex.cjs')

const { VoiceRouting } = require('./routing.cjs')
const { HandoffDesk } = require('./handoff.cjs')
const { SPOKEN } = require('./pipeline-backend.cjs')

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
// What the route is told of the session it shares, on its first turn.
const SHARED = 'You share this call with the voice model that speaks to the user. You are given what was said on the call, and the voice is given what you do. While you work you can tell the voice something with the tool call.tell: context it should know (speak false), or something it should say to the user now, such as that this will take a while (speak true). Your final answer is spoken by the voice.'
const STOP_GRACE_MS = 1000

function createCodexBackend({ assistantRoute = () => null, think = null, sessions = () => null, followDelayMs = 400, resumeDelayMs = 1500, userData, bind, notify, openExternal, bridged, manualHandoffs = false, workspaceTools = [], callWorkspaceTool, dispatchVoice, dispatchTool = 'dispatch_work', cancelDispatches = () => 0, attachVoice = () => {}, observeCommand = () => {}, memory = null, contextBriefing = () => '', autoStart = true, workspaceRoot = null, profile = join(userData, 'codex-profile'), connect = profile => new Codex(profile), metrics = null, now = Date.now, stopGraceMs = STOP_GRACE_MS }) {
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
  // Thinking on the Models route, for a call whose thinking is not a Codex model. The route
  // follows the call: it is given what was said on both sides since it last heard of it, so a
  // request arrives with its conversation. Each turn continues the run before it; a newer
  // turn, or the user speaking, cuts it off, and what it was given is then given again.
  // The voice and the route share the call's session, an AHP session each subscribes to
  // (call-session.cjs): the route is given what was said, the voice is given what the route did.
  function routeTurn(session, kind, compose, done, failed) {
    const key = session.key
    session.outsideTurn?.abort()
    const mine = session.outsideTurn = new AbortController()
    session.outsideKind = kind
    const live = () => call === session && !mine.signal.aborted
    const turn = session.outsideTurns = (session.outsideTurns ?? 0) + 1
    const heard = session.shared.unread('helper')
    // The opening is given until a run has finished with it; a run cut off may not have read it.
    const request = [session.briefed ? '' : session.opening, compose(session.shared.lines(heard))].filter(Boolean).join('\n\n')
    notify({ kind: 'work', working: true, callKey: key })
    // The run is told on the call's session as its child, so the voice's subscription reads its steps.
    // The next turn continues this run, finished or cut off, so the route keeps one conversation.
    const continues = session.lastRun
    const onRun = runId => { if (call === session) { session.lastRun = runId; session.shared.link(runId) } }
    Promise.resolve().then(() => think({ request, opening: session.opening, id: 'voice-' + key + '-' + turn, signal: mine.signal, continues, onRun })).then(answer => {
      if (answer?.runId) session.lastRun = answer.runId
      session.briefed = true
      if (!live()) return
      session.shared.given('helper', heard)
      return done(String(answer?.text ?? '').trim())
    }).catch(error => (live() ? failed(error) : undefined))
      .finally(() => { if (session.outsideTurn === mine) session.outsideTurn = null; if (call === session && !session.outsideTurn) notify({ kind: 'work', working: false, callKey: key }) })
  }
  // What the route did that the voice has not been told, given to it as context it keeps to
  // itself: after a request is answered, and when the user speaking cut the route off.
  function briefVoice(session, cut = false) {
    const steps = session.shared.unread('voice')
    session.shared.given('voice', steps)
    const did = steps.filter(entry => entry.kind === 'step').slice(-12).map(entry => '- ' + entry.text.slice(0, 160)).join('\n')
    if (!did && !cut) return Promise.resolve()
    notify({ kind: 'mark', label: 'Voice told what the helper did · ' + steps.length + (cut ? ' · cut off' : ''), callKey: session.key })
    return session.note(QUIET + '\n' + (cut ? 'The helper was cut off when the user spoke, before it finished what was handed to it. ' + (did ? 'Up to then it did:\n' + did : 'It had not done anything yet.') + '\nIt takes the request up again by itself once the user has finished speaking, with what they added; you need not hand it over again. Until it answers, nothing has been checked or done.'
      : 'For what was last handed to it, the helper did:\n' + did)).catch(() => {})
  }
  // One handoff answered on the route. The request is what the voice model handed over, or
  // else what the user was last heard to say.
  function thinkOutside(session, speak) {
    const key = session.key
    const asked = session.asked || session.heard || ''
    session.asked = ''
    const again = session.resuming === true
    session.resuming = false
    session.cut = null
    if (!asked) { notify({ kind: 'mark', label: 'Handoff without a request', callKey: key }); return }
    notify({ kind: 'mark', label: 'Helper is working · ' + session.outside, callKey: key })
    // Codex reports a handoff just before the transcript of what the user said. The turn is
    // told now, from the request, so that the handoff is part of it in the session's order.
    if (now() - (session.userAt ?? -Infinity) > SAME_TURN_MS && !sameTurn(session.heard, asked)) {
      session.handing = true
      try { session.shared.said('user', asked) } finally { session.handing = false }
      session.toldUser = { text: asked, at: now() }
    }
    session.cutAsked = asked
    session.shared.handedOver(asked, 'Helper · ' + session.outside)
    routeTurn(session, 'handoff', heard => [heard ? 'Said on the call since you last heard of it:\n' + heard : '', (again ? 'Handed to you before, and cut off when the user went on speaking; take it up again with what they have said since, or, if they withdrew it, do nothing and say so: ' : 'Handed to you now, to do and answer aloud: ') + asked].filter(Boolean).join('\n\n'), async reply => {
      notify({ kind: 'mark', label: reply ? 'Helper answered · ' + reply.replace(/\s+/g, ' ').slice(0, 80) : 'Helper finished without an answer', callKey: key })
      session.shared.answered(reply || 'That is done.')
      await briefVoice(session)
      session.spoke = true
      return speak(reply || 'That is done.')
    }, error => {
      notify({ kind: 'mark', label: 'Helper failed · ' + String(error?.message ?? error).slice(0, 160), callKey: key })
      session.shared.answered('Failed: ' + String(error?.message ?? error).slice(0, 300), false)
      return speak('Sorry, I could not work that out just now.').catch(() => {})
    })
  }
  // The user spoke while a request was being worked on, which cut the helper off. The voice
  // seldom hands the request over again, so once the user has finished speaking the helper takes
  // it up itself, with what they added; a handoff in the meantime replaces this.
  function resumeCut(session, speak) {
    const cut = session.cut
    const start = () => {
      if (call !== session || session.cut !== cut || session.outsideKind === 'handoff' && session.outsideTurn) return
      notify({ kind: 'mark', label: 'Helper takes the request up again', callKey: session.key })
      session.asked = cut.asked
      session.resuming = true
      thinkOutside(session, speak)
    }
    if (resumeDelayMs > 0) setTimeout(start, resumeDelayMs).unref?.()
    else start()
  }
  // A helper that follows the call (settings.helperFollows) reads each thing the user says that
  // was not handed over, while the voice answers it: it may look things up, changes nothing,
  // and what it has to add goes to the voice, which takes a note in at its next sentence.
  function followOutside(session) {
    const key = session.key
    routeTurn(session, 'follow', heard => 'You are following the call; nothing was handed to you this time, and the voice is answering by itself as you read this. Said since you last heard of it:\n' + heard +
      '\n\nDo not change anything. You may read the workspace to check what was said. If the user got something wrong, or you know something the user would want to hear now that the voice cannot know, answer with it in one or two plain sentences; the voice will be told. Otherwise answer with the single word ' + NOTHING + '.', reply => {
      // What it read to decide is not news to the voice.
      session.shared.given('voice', session.shared.unread('voice'))
      if (!reply || reply.replace(/[^a-z]/gi, '').toUpperCase() === NOTHING) { notify({ kind: 'mark', label: 'Helper followed · nothing to add', callKey: key }); return }
      notify({ kind: 'mark', label: 'Helper adds · ' + reply.replace(/\s+/g, ' ').slice(0, 80), callKey: key })
      return tell(session, reply, 'unless-said')
    }, error => notify({ kind: 'mark', label: 'Helper could not follow · ' + String(error?.message ?? error).slice(0, 160), callKey: key }))
  }
  // The helper's subscription saw the user say something. A handoff, when there is one, comes
  // just before the transcript; a moment is left for one that comes just after.
  function userSaid(session) {
    if (!session.outside || !session.follows || session.handing) return
    const start = () => { if (call === session && !session.outsideTurn && session.shared.unread('helper').some(entry => entry.by === 'user')) followOutside(session) }
    if (followDelayMs > 0) setTimeout(start, followDelayMs).unref?.()
    else start()
  }
  // The helper tells the voice something: for the user now (speak), or as context it keeps.
  function tell(session, text, speak) {
    const clean = String(text ?? '').trim().slice(0, 4000)
    if (!clean) return Promise.resolve()
    session.shared.told(clean, Boolean(speak))
    return session.note(speak === 'unless-said' ? 'The helper that shares this call with you says: ' + clean + '\nIf you have not already told the user this, tell them now, briefly, in your own words. If you have, say nothing.'
      : speak ? 'The helper that shares this call with you says: ' + clean + '\nTell the user this now, briefly, in your own words.' : QUIET + '\n' + clean)
  }
  // Ends the call. Answers a promise that resolves once the call's app-server and everything it
  // started are gone: the voice session is asked to stop first, and the tree is ended when that
  // is answered or after stopGraceMs, whichever comes first.
  const ending = new Set()
  function stop(ended = 'interrupted') {
    const session = call
    call = null
    if (!session) return Promise.resolve()
    finish(session, ended)
    attachVoice(null)
    session.outsideTurn?.abort()
    try { session.shared?.close() } catch {}
    session.routing?.close()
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
  function accountServer() {
    // After close() nothing is started again: there would be no owner left to end it.
    if (shut) return Promise.reject(new Error('The voice backend is closed.'))
    if (!account || account.server.closed) {
      account?.server.close()
      const server = connect(profile)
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
  const settingsFile = join(userData, 'voice-settings.json')
  function readSettings() {
    try { return JSON.parse(readFileSync(settingsFile, 'utf8')) }
    catch (error) {
      if (error.code === 'ENOENT') return {}
      throw new Error('Voice settings could not be read.')
    }
  }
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
    return { saved, autoStart: autoStart && saved.autoStart !== false, memoryLimits: MEMORY_LIMITS, realtime: REALTIME, pipeline: PIPELINE, ...catalog }
  })
  bind('settings:save', async settings => {
    // A Codex voice is checked against Codex's list when that can be read.
    const known = settings.voice ? await voiceCatalog().then(catalog => catalog.voices, () => [settings.voice]) : []
    const options = preferences(settings, known)
    writeFileSync(settingsFile + '.tmp', JSON.stringify(options), { mode: 0o600 })
    renameSync(settingsFile + '.tmp', settingsFile)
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
  if (bridged) bind('turn:observe', (key, event) => {
    if (call && call.key === key) {
      voiceObserved(call, event)
      if (event?.kind === 'user-start' && call.outsideTurn) {
        call.outsideTurn.abort(); call.outsideTurn = null
        notify({ kind: 'mark', label: 'Helper cut off · you spoke', callKey: call.key })
        // The voice had said it was on it: it is told how far the helper got.
        if (call.outsideKind === 'handoff') { call.shared.answered('Cut off when the user spoke.', false); call.cut = { asked: call.cutAsked }; briefVoice(call, true) }
        else call.shared.given('voice', call.shared.unread('voice'))
      }
      call.desk?.history.observe(event)
      call.routing?.observe(event)
    }
  })
  // What the renderer saw on the voice's own channel. begin: the user started the call; ready:
  // the voice session is up (both on the renderer's clock). usage: a usage report, numbers only.
  function voiceObserved(session, event) {
    if (!event || !Number.isFinite(event.at)) return
    if (event.kind === 'begin') session.voiceBegin ??= event.at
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
    const server = connect(profile)
    const session = call = { server, key }
    session.started = now()
    server.on('disconnect', () => { if (call === session) { finish(session, 'interrupted'); session.routing?.close(); notify({ kind: 'ended', label: 'Codex disconnected.' }) } })
    // Plain text on the speakable channel is what the voice model says; it phrases it itself.
    const speak = text => server.request('thread/realtime/appendSpeech', { threadId: session.thread, text: String(text).slice(0, 8192) })
    session.note = text => server.request('thread/realtime/appendText', { threadId: session.thread, role: 'developer', text: String(text).slice(0, 12000) })
    server.on('notice', (method, p) => {
      if (call !== session || !session.thread || p.threadId !== session.thread) return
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
      // that turn is cut off as it starts, and the request is answered on the Models route
      // "Thinking in a call" instead. What the route answers is appended for the voice to say.
      if (session.outside) {
        if (method === 'turn/started' && p.turn?.id) {
          server.request('turn/interrupt', { threadId: session.thread, turnId: p.turn.id }).catch(() => {})
          thinkOutside(session, speak)
        }
        if (method.startsWith('turn/') || method.startsWith('item/')) return
      }
      // A handoff runs a turn of the helper. Handoffs are client-managed, so the helper's reply
      // reaches the voice only when it is appended here; without that the voice stays silent.
      if (bridged && manualHandoffs) {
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
            speak(reply).catch(() => { if (call === session) notify({ kind: 'mark', label: 'Helper reply failed to reach the voice', callKey: key }) })
          } else {
            notify({ kind: 'mark', label: failed ? 'Helper failed without an answer' : 'Helper finished without an answer', callKey: key })
            speak(failed ? 'Sorry, I could not work that out just now.' : 'That is done.').catch(() => {})
          }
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
        session.routing?.close()
        notify({ kind: 'ended', label: method.endsWith('error') ? safeFailure(p.message) : 'Codex ended the session.' })
      }
      if (method === 'thread/realtime/transcript/done') {
        if (session.remember && ['user', 'assistant'].includes(p.role) && typeof p.text === 'string' && p.text.trim()) {
          // Kept in the workspace when there is a memory store; otherwise only for this run.
          if (memory) memory.record({ call: key, role: p.role, text: p.text })
          else {
            recentTurns.push({ role: p.role, text: Array.from(p.text).slice(0, session.historyChars).join('') })
            recentTurns = recentTurns.slice(-session.historyItems)
          }
        }
        if (p.role === 'user' && typeof p.text === 'string' && p.text.trim()) session.heard = p.text.trim()
        if (['user', 'assistant'].includes(p.role) && typeof p.text === 'string' && p.text.trim()) {
          // Every finished transcript is a turn of the call's session. What the route answered
          // itself, read aloud by the voice, is in the session already as its answer.
          const own = p.role === 'assistant' && session.spoke
          if (own) session.spoke = false
          else if (p.role === 'user' && session.toldUser && now() - session.toldUser.at < SAME_TURN_MS && sameWords(session.toldUser.text, p.text)) session.toldUser = null
          else { if (p.role === 'user') session.userAt = now(); session.shared.said(p.role === 'user' ? 'user' : 'voice', p.text) }
        }
        if (p.role === 'user' && session.cut && typeof p.text === 'string' && p.text.trim()) resumeCut(session, speak)
        const label = p.role === 'user' ? 'User transcript final' : 'Assistant transcript final'
        notify({ kind: 'mark', label: session.showTranscripts && p.text ? label + ' · ' + p.text : label })
      }
      if (method === 'thread/realtime/itemAdded' || method === 'thread/realtime/item/completed') {
        const item = p.item
        if (method === 'thread/realtime/itemAdded' && item?.type === 'handoff_request') session.desk?.observeHandoff(item.handoff_id)
        // What the voice model handed to the thread's turn: the request another provider answers.
        if (item?.type === 'turnInputAccepted' || item?.type === 'handoff_request') {
          const asked = [item.input, item.input_transcript, item.text].find(value => typeof value === 'string' && value.trim())
          if (asked) session.asked = asked.trim()
        }
        if (item && typeof item.type === 'string') notify({ kind: 'wire', type: item.type,
          role: item.turn?.role ?? item.role, source: 'Codex' })
      }
    })
    try {
      const saved = readSettings()
      session.showTranscripts = saved.showTranscripts === true
      session.shared = createCallSession({ host: sessions() ?? undefined, key, now, onUser: () => userSaid(session) })
      session.follows = saved.helperFollows === true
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
      const guided = bridged && manualHandoffs
      if (guided) options.clientManagedHandoffs = true
      if (session.remember) {
        Object.assign(session, memoryLimits(saved))
        const earlier = memory ? memory.seed(session.historyItems, session.historyChars) : recentTurns
        if (earlier.length) options.initialItems = withRecentTurns(options.initialItems ?? [], earlier, session.historyItems, session.historyChars)
      }
      if (bridged) {
        session.desk = new HandoffDesk(notify, options)
        // The helper decides what to do with a request. The transcript router only keeps turn
        // order and turns a spoken "never mind" into a cancellation, unless there is no helper
        // dispatch tool, in which case it launches the work itself.
        if (manualHandoffs) session.routing = new VoiceRouting({
          callKey: key, dispatch: dispatchVoice, notify, speak,
          ...(workspaceTools.some(tool => tool.name === dispatchTool) ? { routes: [], onCancel: () => cancelDispatches() } : {}),
        })
      }
      await server.initialize()
      if (!await signedIn(server)) throw new Error('Sign in with ChatGPT first.')
      const toolOptions = {}
      if (bridged) {
        toolOptions.dynamicTools = [...dynamicTools, ...workspaceTools]
        server.onToolCall = params => {
          // Answered as a failed tool call, not thrown, so the caller always gets a reason.
          if (call !== session || !session.thread || params.threadId !== session.thread)
            return { success: false, contentItems: [{ type: 'inputText', text: 'Tool ' + params.tool + ' was called outside the active voice call; nothing was done.' }] }
          if (params.namespace == null && workspaceTools.some(tool => tool.name === params.tool)) {
            // One spoken request, one run: the router may already have dispatched this turn.
            const routed = params.tool === dispatchTool && session.routing?.claimTurn()
            if (routed) {
              notify({ kind: 'mark', label: 'Tool · ' + params.tool + ' · already dispatched', callKey: key })
              return { success: true, contentItems: [{ type: 'inputText', text: JSON.stringify({ dispatchId: routed, state: 'running', duplicate: true,
                note: 'Adam already dispatched this spoken request and will read the result aloud. Do not dispatch it again.' }) }] }
            }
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
      }
      // Which tools this call has, kept with the transcript so a later call can say what changed.
      try { memory?.recordCall?.({ call: key, tools: (toolOptions.dynamicTools ?? []).map(tool => tool.name) }) } catch {}
      // The model that thinks for the call is the Models route "Thinking in a call" when that
      // names a Codex model; a model stored with the voice settings from before that route
      // existed is used otherwise.
      const routed = assistantRoute()
      const thinking = routed?.provider === 'codex' && routed.model ? { ...saved, backendModel: routed.model } : saved
      // Another provider thinks for the call: the Codex thread stays only as what Codex pairs
      // the session with, and its turns are not run (thinkOutside).
      if (guided && typeof think === 'function' && routed?.model && routed.provider && routed.provider !== 'codex')
        session.outside = routed.provider + ' ' + routed.model
      const prefix = helperPrefix({ thread: threadOptions(thinking), tools: toolOptions.dynamicTools ?? [], guided, workspaceRoot,
        role: guided ? options.realtimeStartInstructions : null, sandbox: helperSandbox })
      if (guided) delete options.realtimeStartInstructions
      // What the helper should already know, after the prefix: the recap of earlier calls, then
      // the workspace now, then the context links.
      const brief = session.remember && memory ? await memory.briefing({ turns: session.briefingTurns, chars: session.briefingChars }) : null
      const recap = typeof brief === 'string' ? brief : brief?.recap ?? ''
      const snapshot = typeof brief === 'string' ? '' : brief?.snapshot ?? ''
      // The files and folders linked to the conversation are part of it whether or not memory is on.
      let linked = ''
      try { linked = contextBriefing() } catch {}
      // What the route is told on its first turn when another provider thinks (thinkOutside).
      if (session.outside) session.opening = [SPOKEN, SHARED, startupNote({ recap, snapshot, linked })].filter(Boolean).join('\n\n')
      const print = fingerprint(prefix)
      const previous = memory?.helperThread?.() ?? null
      let decision = helperStart({ saved: previous, fingerprint: print, now: now(), remember: session.remember && typeof memory?.saveHelperThread === 'function',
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
        if (note) options.realtimeStartInstructions = guided ? note : [options.realtimeStartInstructions, note].filter(Boolean).join('\n\n')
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
      notify({ kind: 'mark', label: (session.resumed ? 'Helper thread resumed · ' : 'Helper thread new · ') + decision.reason, callKey: key })
      await server.request('thread/realtime/start', { threadId: thread.id, outputModality: 'audio', ...options,
        version: 'v3', transport: { type: 'webrtc', sdp } })
      // The call was stopped while it was starting: its server is being closed, nothing is attached.
      if (call !== session) throw new Error('The call was stopped while it was starting.')
      session.helperReadyMs = now() - session.started
      attachVoice({
        say: text => { notify({ kind: 'mark', label: 'Speaking a result', callKey: key }); return speak(text) },
        // Text put to the voice model as if the user had said it.
        ask: text => server.request('thread/realtime/appendText', { threadId: session.thread, role: 'user', text: String(text).slice(0, 12000) }),
        tell: ({ text, speak }) => { notify({ kind: 'mark', label: (speak ? 'Helper tells you · ' : 'Helper tells the voice · ') + String(text).replace(/\s+/g, ' ').slice(0, 80), callKey: key }); return tell(session, text, speak === true) },
        append: (role, text) => server.request('thread/realtime/appendText', { threadId: session.thread, role, text: String(text).slice(0, 12000) }),
        note: text => { notify({ kind: 'mark', label: 'Note to voice · ' + String(text).split(' — ').at(-1).slice(0, 90), callKey: key }); return server.request('thread/realtime/appendText', { threadId: session.thread, role: 'developer', text: String(text).slice(0, 12000) }) },
      })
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
