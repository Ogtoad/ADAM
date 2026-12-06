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
const SHARED = ['You follow a voice call between the user and a voice model that speaks with them. You are given everything said on the call as it is said, also while you are working: take it into account from then on.',
  'The voice answers small talk and simple questions by itself. You do what needs the workspace, and you watch for what the voice gets wrong or cannot know.',
  'Nothing you write is said aloud. To have something said, call the tool call.tell with speak true: the voice is woken with it and says it in its own words. Keep it to one to three short plain sentences, with no Markdown, lists, ids, code or URLs; anything longer, or anything the user asked to see, goes on the page, and you tell in a sentence what you put there. With speak false it is context the voice keeps to itself.',
  'When the voice handed something to you, the user was told you are on it and waits for an answer aloud: do it, and tell the result with call.tell. Only say something is done when a tool result confirms it.',
  'When nothing needs doing or saying, do nothing and end with the single word ' + NOTHING + '. Do not repeat what the voice already said correctly.',
  'Before a step that takes a while, write one short line saying what you are doing; the voice is shown it. Your final message is a record for the session, not spoken.'].join('\n')
const STOP_GRACE_MS = 1000
// What the voice is told when it hands something over on a call that has nobody to think for it.
const ALONE = 'Nothing on this machine can do work for this call yet, so what you handed over was not done. Tell the user that now, briefly, in your own words: you can talk, but to do things in the workspace a model must be chosen in Settings, under Models, Thinking in a call (Claude Code or Codex installed and signed in, or an endpoint with a key).'

function createCodexBackend({ assistantRoute = () => null, think = null, sessions = () => null, steer = () => false, followDelayMs = 400, stepBriefMs = 5000, userData, bind, notify, openExternal, workspaceTools = [], callWorkspaceTool, attachVoice = () => {}, observeCommand = () => {}, memory = null, contextBriefing = () => '', autoStart = true, workspaceRoot = null, profile = join(userData, 'codex-profile'), connect = profile => new Codex(profile), embedded = profile => new EmbeddedCodex(profile), canEmbed = embeddedAvailable, metrics = null, now = Date.now, stopGraceMs = STOP_GRACE_MS }) {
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
  // Thinking on the Models route, for a call whose thinking is not a Codex model. The helper
  // there is one conversation that follows the call. The call is an AHP session both sides
  // subscribe to (call-session.cjs): the helper is given everything said on it, by the user and
  // by the voice, and the voice is given what the helper does. Nothing starts the helper but
  // what it is given: idle, that begins a turn of it (a run continuing the one before); working,
  // it is handed to the run, which takes it in at its next step (steer) and goes on, so the
  // user speaking does not cut it off. Where the route cannot be told more while it works, it
  // is given the rest when the run ends. What the helper wants said it hands to the voice
  // itself (call.tell, a signal that wakes the voice); its final message is only its record.
  function feed(session, wake = true) {
    if (call !== session || !session.outside) return
    const heard = session.shared.unread('helper')
    if (!heard.length) return
    const key = session.key
    if (session.outsideTurn) {
      if (session.runId && steer(session.runId, 'Said on the call while you work:\n' + session.shared.lines(heard))) {
        session.shared.given('helper', heard)
        notify({ kind: 'mark', label: 'Helper told while it works · ' + heard.length, callKey: key })
      }
      return
    }
    if (!wake) return
    session.shared.given('helper', heard)
    const mine = session.outsideTurn = new AbortController()
    const live = () => call === session && !mine.signal.aborted
    const turn = session.outsideTurns = (session.outsideTurns ?? 0) + 1
    // The opening is given until a run has finished with it.
    const request = [session.briefed ? '' : session.opening, 'Said on the call since you last heard of it:\n' + session.shared.lines(heard)].filter(Boolean).join('\n\n')
    notify({ kind: 'work', working: true, callKey: key })
    notify({ kind: 'mark', label: 'Helper reads the call · ' + session.outside, callKey: key })
    const continues = session.lastRun
    // The run is told on the call's session as its child, so the voice's subscription reads its steps.
    const onRun = runId => { if (call === session) { session.lastRun = session.runId = runId; session.shared.link(runId); feed(session, false) } }
    Promise.resolve().then(() => think({ request, opening: session.opening, id: 'voice-' + key + '-' + turn, signal: mine.signal, continues, onRun })).then(async answer => {
      if (answer?.runId) session.lastRun = answer.runId
      session.briefed = true
      if (!live()) return
      const reply = String(answer?.text ?? '').trim()
      const nothing = !reply || reply.replace(/[^a-z]/gi, '').toUpperCase() === NOTHING
      notify({ kind: 'mark', label: nothing ? 'Helper had nothing to add' : 'Helper ended its turn · ' + reply.replace(/\s+/g, ' ').slice(0, 80), callKey: key })
      // What it read to find nothing to add is not news to the voice, which would answer the note aloud.
      if (nothing && !session.owed) session.shared.given('voice', session.shared.unread('voice'))
      else await briefVoice(session, true)
      // The user was told the helper is on it, and it said nothing aloud: its record is said.
      if (session.owed && !nothing) {
        session.owed = false
        session.shared.answered(reply)
        session.echo = true
        return session.speak(reply)
      }
      session.shared.answered(nothing ? 'Nothing to add.' : reply)
    }).catch(error => {
      if (!live()) return
      notify({ kind: 'mark', label: 'Helper failed · ' + String(error?.message ?? error).slice(0, 160), callKey: key })
      session.shared.answered('Failed: ' + String(error?.message ?? error).slice(0, 300), false)
      if (!session.owed) return
      session.owed = false
      return session.speak('Sorry, I could not work that out just now.').catch(() => {})
    }).finally(() => {
      if (session.outsideTurn !== mine) return
      session.outsideTurn = null
      session.runId = null
      if (call !== session) return
      notify({ kind: 'work', working: false, callKey: key })
      // What was said while it worked and it could not be told.
      feed(session)
    })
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
    if (call !== session || !session.outsideTurn || !session.owed || session.briefing || stepBriefMs <= 0) return
    session.briefing = setTimeout(() => { session.briefing = null; if (call === session && session.outsideTurn) briefVoice(session) }, stepBriefMs)
    session.briefing.unref?.()
  }
  // The voice model handed something to its helper and told the user so. Codex reports that
  // just before the transcript of what the user said, so the turn is told now, from the
  // request, and the handoff is part of it in the session's order. The helper reads it there.
  function handedOver(session) {
    const key = session.key
    const asked = session.asked || session.heard || ''
    session.asked = ''
    if (!asked) { notify({ kind: 'mark', label: 'Handoff without a request', callKey: key }); return }
    notify({ kind: 'mark', label: 'Handed to the helper · ' + session.outside + (session.showTranscripts ? ' · ' + asked.replace(/\s+/g, ' ').slice(0, 300) : ''), callKey: key })
    if (now() - (session.userAt ?? -Infinity) > SAME_TURN_MS && !sameTurn(session.heard, asked)) {
      session.shared.said('user', asked)
      session.toldUser = { text: asked, at: now() }
    }
    // The user has spoken, whether or not the transcript of it has come yet.
    session.spoken = true
    session.voiceWakes = 1
    session.owed = true
    session.shared.handedOver(asked, 'Helper · ' + session.outside)
    feed(session)
  }
  // Something was said on the call. A moment is left for what comes with it (a handoff comes
  // just before or after its transcript), so that it reaches the helper together.
  // What the user says always wakes an idle helper. What the voice says wakes it once for each
  // thing the user said (its answer, for the helper to check); more than that waits for the next
  // thing said, so the voice and the helper do not set each other off.
  function saidOnCall(session, by) {
    if (!session.outside) return
    if (by === 'user') session.voiceWakes = 1
    else if (!session.outsideTurn) { if (!session.voiceWakes) return; session.voiceWakes = 0 }
    if (followDelayMs > 0) setTimeout(() => feed(session), followDelayMs).unref?.()
    else feed(session)
  }
  // The helper hands the voice something: for the user now (speak), or as context it keeps.
  function tell(session, text, speak) {
    const clean = String(text ?? '').trim().slice(0, 4000)
    if (!clean) return Promise.resolve()
    session.shared.told(clean, Boolean(speak))
    if (speak) { session.owed = false; session.echo = true }
    return session.note(speak ? 'The helper that shares this call with you says: ' + clean + '\nTell the user this now, briefly, in your own words.' : QUIET + '\n' + clean)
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
  // Who makes the call for Adam: the Codex program, started as an app-server (the default), or
  // Adam's own module with the same sign-in and no Codex installed (codex-embedded.cjs), when
  // the user chose that and the module is there.
  const wantsEmbedded = () => {
    // Asked for first: whether the module is there is answered by loading it.
    let asked = false
    if (process.env.ADAM_CODEX_EMBEDDED) asked = process.env.ADAM_CODEX_EMBEDDED !== '0'
    else try { asked = readSettings().codexEmbedded === true } catch {}
    return asked && canEmbed()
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
    return { saved, autoStart: autoStart && saved.autoStart !== false, codexEmbeddedAvailable: canEmbed(), memoryLimits: MEMORY_LIMITS, realtime: REALTIME, pipeline: PIPELINE, ...catalog }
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
      voiceObserved(call, event)
      call.desk?.history.observe(event)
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
          speak(reply).catch(() => { if (call === session) notify({ kind: 'mark', label: 'Helper reply failed to reach the voice', callKey: key }) })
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
          if (p.role === 'user' && session.toldUser && now() - session.toldUser.at < SAME_TURN_MS && sameWords(session.toldUser.text, p.text)) session.toldUser = null
          else {
            if (p.role === 'user') { session.userAt = now(); session.spoken = true }
            session.shared.said(p.role === 'user' ? 'user' : 'voice', p.text)
            // The voice saying what the helper handed it, or greeting before anyone spoke, is
            // not news to the helper.
            if (p.role === 'assistant' && (session.echo || !session.spoken)) { session.echo = false; session.shared.given('helper', session.shared.unread('helper').filter(entry => entry.by === 'voice')) }
            else saidOnCall(session, p.role === 'user' ? 'user' : 'voice')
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
          if (asked) session.asked = asked.trim()
        }
        if (item && typeof item.type === 'string') notify({ kind: 'wire', type: item.type,
          role: item.turn?.role ?? item.role, source: 'Codex' })
      }
    })
    try {
      const saved = readSettings()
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
      const thinking = routed?.provider === 'codex' && routed.model ? { ...saved, backendModel: routed.model } : saved
      // Another provider thinks for the call: the Codex thread stays only as what Codex pairs
      // the session with, and its turns are not run (handedOver).
      // Adam's own module has no Codex thread: whatever the route names thinks there.
      const threadless = server.threads === false
      // There a provider's default model will do; beside a Codex thread only a named model of another provider replaces it.
      if (typeof think === 'function' && routed?.provider && (threadless ? true : routed.model && routed.provider !== 'codex'))
        session.outside = routed.provider + ' ' + (routed.model || 'default model')
      if (routed?.automatic && session.outside) notify({ kind: 'mark', label: 'Thinking on ' + session.outside + ' · ' + String(routed.reason ?? '').slice(0, 200), callKey: key })
      // Nobody to think: the call has its voice alone, which says so when it hands something over.
      if (threadless && !session.outside) {
        session.alone = true
        notify({ kind: 'mark', label: 'Nothing thinks for this call · ' + String(routed?.reason ?? 'no model under Models, Thinking in a call').slice(0, 300), callKey: key })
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
      if (session.outside) session.opening = [SHARED, startupNote({ recap, snapshot, linked })].filter(Boolean).join('\n\n')
      const print = fingerprint(prefix)
      const previous = memory?.helperThread?.() ?? null
      // Without a Codex thread there is none to continue, and one kept from a call the Codex
      // program made is left as it is.
      let decision = threadless ? { resume: false, persist: false, discard: null, reason: 'the call is made without the Codex program' }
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
