const channels = ['analysis', 'commentary', 'final']
const roles = ['user', 'assistant', 'developer']

function initialItems(items) {
  if (!Array.isArray(items) || items.length > 128) throw new Error('Initial history must be an array of at most 128 messages.')
  return items.map(item => {
    if (!roles.includes(item?.role) || typeof item.text !== 'string')
      throw new Error('Each initial message needs a user, assistant or developer role and a text string.')
    return { role: item.role, text: item.text }
  })
}

function channelPrefixes(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Channel prefixes must be a JSON object.')
  for (const [key, prefixes] of Object.entries(value)) {
    if (!channels.includes(key) || !Array.isArray(prefixes) || !prefixes.every(s => typeof s === 'string' && s.length))
      throw new Error('Use analysis, commentary or final keys with arrays of nonempty prefixes.')
  }
  return value
}

// The voice a call uses when the user has chosen none in Settings, Voice.
const DEFAULT_VOICE = 'arbor'

// Construct separate allowlisted payloads for realtime startup and backing thread startup.
function sessionOptions(input, voices) {
  const result = { includeStartupContext: input.includeStartupContext === true }
  for (const key of ['model', 'prompt', 'realtimeStartInstructions', 'realtimeEndInstructions']) {
    const value = input[key]?.trim()
    if (value) result[key] = value
  }
  if (input.prompt === '') result.prompt = ''
  if (input.voice) {
    if (!voices.includes(input.voice)) throw new Error('Select a voice from the current v3 catalog.')
    result.voice = input.voice
  }
  if (input.codexResponseHandoffMode) {
    if (!['thinking', 'commentary', 'bemTags'].includes(input.codexResponseHandoffMode))
      throw new Error('Unknown handoff mode.')
    result.codexResponseHandoffMode = input.codexResponseHandoffMode
  }
  if (typeof input.delegationAckFiller === 'boolean') result.delegationAckFiller = input.delegationAckFiller
  for (const key of ['backendReasoningStatus', 'codexResponsesAsItems', 'flushTranscriptTailOnSessionEnd']) {
    if (input[key] === true) result[key] = true
  }
  if (result.codexResponsesAsItems && input.codexResponseItemPrefix) result.codexResponseItemPrefix = input.codexResponseItemPrefix
  if (result.codexResponseHandoffMode === 'bemTags' && input.codexResponseHandoffChannelPrefixes != null)
    result.codexResponseHandoffChannelPrefixes = channelPrefixes(input.codexResponseHandoffChannelPrefixes)
  if (input.initialItems != null) result.initialItems = initialItems(input.initialItems)
  return result
}

// Keep the newest complete transcript parts that fit alongside explicit history.
// UTF-8 byte estimates avoid treating multibyte speech as single-byte ASCII.
function withRecentTurns(seed, recent, maxItems, maxChars) {
  const cost = text => Math.ceil(Buffer.byteLength(text, 'utf8') / 4)
  let remaining = 8192 - seed.reduce((sum, item) => sum + cost(item.text), 0)
  const tail = []
  for (let i = recent.length - 1; i >= 0 && tail.length < maxItems && seed.length + tail.length < 128; i--) {
    const text = Array.from(recent[i].text).slice(0, maxChars).join('')
    remaining -= cost(text)
    if (remaining < 0) break
    tail.push({ role: recent[i].role, text })
  }
  return seed.concat(tail.reverse())
}

function threadOptions(saved) {
  const thread = {}
  if (saved.backendModel?.trim()) thread.model = saved.backendModel.trim()
  if (saved.backendEffort?.trim()) thread.config = { model_reasoning_effort: saved.backendEffort.trim() }
  for (const key of ['baseInstructions', 'developerInstructions']) {
    if (saved[key]?.trim()) thread[key] = saved[key].trim()
  }
  return thread
}
// How much of the workspace memory a call starts with: [setting, default, least, most].
// historyItems and historyChars are the spoken turns replayed to the voice model; briefingTurns
// and briefingChars are what the helper is told (recent things said or done, and the size of
// the whole briefing with notes and workspace snapshot).
const MEMORY_LIMITS = [['historyItems', 12, 1, 40], ['historyChars', 1200, 100, 4000], ['briefingTurns', 30, 0, 200], ['briefingChars', 6000, 1000, 24000]]
const memoryLimits = saved => Object.fromEntries(MEMORY_LIMITS.map(([key, fallback, min, max]) => {
  const value = Number(saved?.[key])
  return [key, Number.isInteger(value) && value >= min && value <= max ? value : fallback]
}))
function preferences(input, voices) {
  const result = sessionOptions(input, voices)
  const thread = threadOptions(input)
  if (thread.model) result.backendModel = thread.model
  if (thread.config) result.backendEffort = thread.config.model_reasoning_effort
  for (const key of ['baseInstructions', 'developerInstructions']) {
    if (thread[key]) result[key] = thread[key]
  }
  // Starting the voice when the app opens is on unless it was switched off, so off is stored.
  if (input.autoStart === false) result.autoStart = false
  // Memory across calls is on unless switched off.
  if (input.memory === false) result.memory = false
  for (const key of ['showTranscripts', 'greetingEnabled', 'continuityEnabled']) {
    if (input[key] === true) result[key] = true
  }
  if (result.memory !== false) {
    for (const [key, fallback, min, max] of MEMORY_LIMITS) {
      if (input[key] === undefined || input[key] === '') continue
      const value = Number(input[key] || fallback)
      if (!Number.isInteger(value) || value < min || value > max) throw new Error(key + ' must be between ' + min + ' and ' + max + '.')
      result[key] = value
    }
  }
  return result
}
module.exports = { DEFAULT_VOICE, sessionOptions, threadOptions, preferences, withRecentTurns, memoryLimits, MEMORY_LIMITS }
