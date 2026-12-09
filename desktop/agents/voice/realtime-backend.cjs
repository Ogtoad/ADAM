// The call's session opened by Adam itself, against an OpenAI Realtime endpoint with the API key
// of Settings, Models (the session contract is in session.cjs). Adam writes the session: the
// speaking model's instructions, its voice, how a turn is detected, and its tools, which are the
// workspace's own. Nothing sits between the speaking model and those tools.
//
// The browser's SDP offer is exchanged here, so the key never reaches the page. After that the
// session's events travel on the page's data channel: the page reports what it sees there
// (turn:observe: what was said, a function call, usage) and sends what this file asks it to
// (notify { kind: 'send', events }).
//
// Who thinks is the user's choice (settings.thinking): the speaking model itself, with every
// workspace tool, or the Models route "Thinking in a call", which the speaking model then asks
// through one tool and whose answer it speaks.
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { TOOL_GUIDE, startupNote } = require('./startup.cjs')
const { memoryLimits, REALTIME } = require('./settings.cjs')

const QUIET_TOOLS = /^(workspace_layout|read_|list_|recall$|my_access$|wallet_names$|browser_(sessions|page|console|network|request)$|workspace_settings$|watched_sources$|handoff_status$|dispatch_status$|explain_run$|operation_status$|guide_topics$|read_guide$)/
const ASK = 'ask_assistant'

// What the speaking model is told about itself. A saved voice prompt replaces the first part.
function instructions({ prompt, thinking, note }) {
  const role = typeof prompt === 'string' && prompt.trim() ? prompt.trim() : [
    'You are the voice of a local Adam workspace: a paged document the user reads and writes, with panels, widgets and helpers. You talk with the user and act in the workspace with your tools.',
    'Speak briefly and plainly: one to three short sentences, no lists, ids, code or URLs aloud. Anything longer, or anything the user asked to see, goes on the page; then say in a sentence what you put there.',
    'Only say something is done when a tool result confirms it. If a tool fails, say so plainly.',
  ].join(' ')
  const how = thinking === 'route'
    ? 'You do not act in the workspace yourself. For anything that needs knowledge of the workspace, an action there, or careful thought, call ' + ASK + ' with the request in full, in the user’s own terms and with what was said before that it needs; say you are on it while it works, and speak its answer when it returns. Answer small talk and simple follow-ups yourself.'
    : 'Use dispatch_work only for long or multi-step work such as research, drafting a document or code changes: it returns at once and its result is given to you later to speak, so say the work has started and do not invent its result. When the user takes back or changes a request whose work is still running, call cancel_dispatch with its dispatchId, then dispatch the changed request if there is one. ' + TOOL_GUIDE
  return [role, how, note].filter(Boolean).join('\n\n').slice(0, 60000)
}

// The workspace's tools as the Realtime session takes them.
const functionTool = tool => ({ type: 'function', name: tool.name, description: String(tool.description ?? '').slice(0, 4000),
  parameters: tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object', properties: {} } })
const askTool = { type: 'function', name: ASK, description: 'Hand a request to the assistant that thinks and acts for this call. It has the workspace tools. Returns what to tell the user.',
  parameters: { type: 'object', properties: { request: { type: 'string', description: 'The request in full, with the context it needs.' } }, required: ['request'] } }

const turnDetection = mode => mode === 'none' ? null
  : mode === 'semantic' ? { type: 'semantic_vad', create_response: true, interrupt_response: true }
  : { type: 'server_vad', create_response: true, interrupt_response: true }

function createRealtimeBackend({ userData, bind, notify, access, fetch: fetchImpl = globalThis.fetch, workspaceTools = [], callWorkspaceTool,
  think = null, memory = null, metrics = null, onUserTurn = () => {}, contextBriefing = () => '', attachVoice = () => {}, usageOf = () => null, now = Date.now }) {
  let call = null
  const settingsFile = join(userData, 'voice-settings.json')
  const readSettings = () => { try { return JSON.parse(readFileSync(settingsFile, 'utf8')) } catch { return {} } }
  const sample = value => { try { metrics?.record(value) } catch {} }
  const send = (session, ...events) => { if (call === session) notify({ kind: 'send', events, callKey: session.key }) }
  // The endpoint and key of Settings, Models; a reason when there is none.
  function reach() {
    const found = access?.() ?? null
    if (!found?.apiKey) throw new Error('Set an API key under Settings, Models (OpenAI-compatible endpoint) to open the call yourself.')
    return found
  }

  function stop() {
    const session = call
    call = null
    if (!session) return Promise.resolve()
    attachVoice(null)
    session.aborter.abort()
    // Asked to hang up; the page closing its connection ends the call all the same.
    if (session.callId) {
      const { baseUrl, apiKey } = session.reach
      Promise.resolve(fetchImpl(baseUrl + '/realtime/calls/' + encodeURIComponent(session.callId) + '/hangup', { method: 'POST', headers: { authorization: 'Bearer ' + apiKey } })).catch(() => {})
    }
    return Promise.resolve()
  }

  // The speaking model says what Adam gives it: a result that landed, in its own voice.
  const speak = (session, text) => send(session, { type: 'response.create', response: {
    instructions: 'Tell the user this now, briefly and in your own words, adding nothing that is not in it: ' + String(text).slice(0, 8192) } })
  // Something the model should know without speaking of it by itself.
  const note = (session, text) => send(session, { type: 'conversation.item.create', item: { type: 'message', role: 'system',
    content: [{ type: 'input_text', text: String(text).slice(0, 12000) }] } })

  async function toolCall(session, { callId, name, arguments: raw }) {
    const key = session.key
    const answer = (output) => send(session,
      { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: String(output).slice(0, 12000) } },
      { type: 'response.create' })
    let args
    try { args = raw ? JSON.parse(raw) : {} } catch { return answer('The arguments were not valid JSON; nothing was done.') }
    if (name === ASK && session.thinking === 'route') {
      notify({ kind: 'mark', label: 'Assistant is working', callKey: key })
      notify({ kind: 'work', working: true, callKey: key })
      try {
        const thought = await think({ base: 'call-' + key, record: session.record.slice(), request: String(args.request ?? '').slice(0, 8000), id: 'voice-' + key + '-' + callId, signal: session.aborter.signal, continues: session.lastRun })
        if (thought?.runId) session.lastRun = thought.runId
        const text = typeof thought === 'string' ? thought : thought?.text
        notify({ kind: 'mark', label: 'Assistant answered · ' + String(text ?? '').replace(/\s+/g, ' ').slice(0, 80), callKey: key })
        return answer(String(text ?? '').trim() || 'It finished without an answer.')
      } catch (error) {
        notify({ kind: 'mark', label: 'Assistant failed · ' + String(error?.message ?? error).slice(0, 120), callKey: key })
        return answer('It failed: ' + String(error?.message ?? error).slice(0, 2000))
      } finally { notify({ kind: 'work', working: false, callKey: key }) }
    }
    if (!session.tools.has(name)) return answer('Unknown tool ' + name + '; nothing was done.')
    notify({ kind: 'mark', label: 'Tool · ' + name, callKey: key })
    if (session.remember && memory && !QUIET_TOOLS.test(name))
      try { memory.record({ call: key, role: 'action', text: name + ' ' + JSON.stringify(args).slice(0, 400) }) } catch {}
    try { return answer(JSON.stringify(await callWorkspaceTool(name, args))) }
    catch (error) {
      notify({ kind: 'mark', label: 'Tool failed · ' + name + ' · ' + String(error?.message ?? error).slice(0, 120), callKey: key })
      return answer('Failed: ' + String(error?.message ?? 'Tool failed').slice(0, 2000))
    }
  }

  bind('turn:observe', (key, event) => {
    const session = call
    if (!session || session.key !== key || !event) return
    if (event.kind === 'begin' && Number.isFinite(event.at)) session.begin ??= event.at
    if (event.kind === 'ready' && !session.ready) {
      session.ready = true
      const latencyMs = session.begin != null && Number.isFinite(event.at) ? Math.round(event.at - session.begin) : null
      notify({ kind: 'mark', label: 'Voice ready' + (latencyMs != null ? ' · ' + latencyMs + ' ms after start' : ''), callKey: key })
      sample({ route: 'realtime', model: session.model, kind: 'startup', latencyMs, countersMissing: true })
      if (session.greet) send(session, { type: 'response.create', response: { instructions: 'Greet the user briefly.' } })
    }
    if (event.kind === 'speech-started') { onUserTurn(); session.viewCaptured = true }
    if (event.kind === 'usage') {
      const usage = usageOf(event.usage)
      if (usage?.inputTokens != null) sample({ route: 'realtime', model: session.model, kind: 'control', step: session.steps = (session.steps ?? 0) + 1, ...usage, countersMissing: usage.cachedInputTokens == null })
    }
    if (event.kind === 'said' && ['user', 'assistant'].includes(event.role) && typeof event.text === 'string' && event.text.trim()) {
      if (event.role === 'user') {
        if (!session.viewCaptured) onUserTurn()
        session.viewCaptured = false
      }
      session.record.push((event.role === 'user' ? 'User: ' : 'Assistant: ') + event.text)
      if (session.remember && memory) try { memory.record({ call: key, role: event.role, text: event.text }) } catch {}
      notify({ kind: 'mark', label: (event.role === 'user' ? 'User transcript final' : 'Assistant transcript final') + (session.showTranscripts ? ' · ' + event.text : '') })
      // A spoken "never mind" is the speaking model's to act on: it has the cancel tool.
    }
    if (event.kind === 'tool-call' && typeof event.callId === 'string' && typeof event.name === 'string' && !session.answered.has(event.callId)) {
      session.answered.add(event.callId)
      toolCall(session, event).catch(() => {})
    }
    // Cancelling when nothing is being said, or handing over a turn in which nothing was, is not an error to show.
    if (event.kind === 'wire-error' && /no active response|buffer (is )?(too small|empty)|cancellation failed/i.test(String(event.message ?? ''))) return
    if (event.kind === 'wire-error') notify({ kind: 'mark', label: 'Session error · ' + String(event.message ?? '').slice(0, 160), callKey: key })
  })

  bind('start', async (sdp, key) => {
    if (call || typeof sdp !== 'string' || !sdp.startsWith('v=0') || sdp.length > 131072) throw new Error('Invalid or overlapping call.')
    const saved = readSettings()
    const session = call = { key, aborter: new AbortController(), answered: new Set(), started: now() }
    try {
      session.reach = reach()
      session.showTranscripts = saved.showTranscripts === true
      session.greet = saved.greetingEnabled === true
      session.remember = saved.memory !== false
      session.thinking = saved.thinking === 'route' && typeof think === 'function' ? 'route' : 'speaker'
      session.model = saved.realtimeModel || REALTIME.defaultModel
      session.manualTurns = saved.turnDetection === 'none'
      const offered = session.thinking === 'route' ? [askTool] : workspaceTools.map(functionTool)
      session.tools = new Set(offered.map(tool => tool.name))
      // What the model should already know: earlier calls, the workspace now, the context links.
      let brief = null
      if (session.remember && memory) { const limits = memoryLimits(saved); brief = await memory.briefing({ turns: limits.briefingTurns, chars: limits.briefingChars }) }
      let linked = ''
      try { linked = contextBriefing() } catch {}
      const recap = typeof brief === 'string' ? brief : brief?.recap ?? ''
      const snapshot = typeof brief === 'string' ? '' : brief?.snapshot ?? ''
      const opening = startupNote({ recap, snapshot, linked })
      session.record = [saved.prompt, opening].filter(Boolean)
      const config = {
        type: 'realtime', model: session.model,
        instructions: instructions({ prompt: saved.prompt, thinking: session.thinking, note: opening }),
        audio: {
          input: { transcription: { model: saved.transcriptionModel || REALTIME.defaultTranscription }, turn_detection: turnDetection(saved.turnDetection) },
          output: { voice: REALTIME.voices.includes(saved.realtimeVoice) ? saved.realtimeVoice : REALTIME.defaultVoice },
        },
        tools: offered, tool_choice: 'auto',
      }
      try { memory?.recordCall?.({ call: key, tools: offered.map(tool => tool.name) }) } catch {}
      const body = new FormData()
      body.set('sdp', sdp)
      body.set('session', JSON.stringify(config))
      const { baseUrl, apiKey } = session.reach
      const response = await fetchImpl(baseUrl + '/realtime/calls', { method: 'POST', headers: { authorization: 'Bearer ' + apiKey, accept: 'application/sdp' }, body, signal: session.aborter.signal })
      const text = await response.text()
      if (!response.ok) {
        let reason = text.slice(0, 300)
        try { reason = JSON.parse(text).error?.message ?? reason } catch {}
        throw new Error('The endpoint refused the call (' + response.status + '): ' + reason)
      }
      if (call !== session) throw new Error('The call was stopped while it was starting.')
      session.callId = (response.headers?.get?.('location') ?? '').split('/').filter(Boolean).pop() ?? null
      notify({ kind: 'mark', label: 'Session opened by Adam · ' + session.model + (session.thinking === 'route' ? ' · thinking on the Models route' : ' · with ' + offered.length + ' tools'), callKey: key })
      // The page learns how turns end here (the talk key ends them when detection is off), then the answer.
      notify({ kind: 'session', adapter: 'realtime', manualTurns: session.manualTurns, callKey: key })
      notify({ kind: 'answer', sdp: text })
      attachVoice({
        callId: 'call-' + key,
        say: value => { notify({ kind: 'mark', label: 'Speaking a result', callKey: key }); speak(session, value); return Promise.resolve() },
        note: value => { session.record.push('Note from Adam: ' + value); notify({ kind: 'mark', label: 'Note to voice · ' + String(value).split(' — ').at(-1).slice(0, 90), callKey: key }); note(session, value); return Promise.resolve() },
      })
    } catch (error) { if (call === session) stop(); throw error }
  })
  bind('stop', () => stop())
  // "Signed in" for this adapter is having a key.
  bind('account', async () => Boolean(access?.()?.apiKey))
  bind('login', async () => { throw new Error('This session uses an API key: set it under Settings, Models (OpenAI-compatible endpoint).') })
  return { stop, close: () => stop().then(() => undefined) }
}

module.exports = { createRealtimeBackend, instructions, turnDetection, ASK }
