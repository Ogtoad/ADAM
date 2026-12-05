// The session a call's voice and its helper share: one ordered record of what was said on the
// call, what the helper did for it, and what the helper told the voice. Each side is given what
// the other added since it was last given anything, so the helper works with the conversation
// and the voice knows what was done. The helper's steps are its run's own AHP actions
// (sources/session-events.js), told here as they happen.
//
//   by    user | voice | helper
//   kind  said (a finished transcript), step (a tool the helper ran), told (what the helper
//         told the voice itself), answer (what it answered to be spoken)
const WORDS = { user: 'User', voice: 'Voice', helper: 'Helper' }
const MOST = 80

function createSharedSession({ now = Date.now } = {}) {
  const entries = []
  let seq = 0
  const add = (by, kind, text, { voiceHas = by !== 'helper', helperHas = by === 'helper' } = {}) => {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000)
    if (!clean) return null
    const entry = { seq: ++seq, at: now(), by, kind, text: clean, voiceHas, helperHas }
    entries.push(entry)
    if (entries.length > MOST) entries.shift()
    return entry
  }
  // What one side has not been given yet. given(list) says it now has them.
  const unread = reader => entries.filter(entry => !(reader === 'voice' ? entry.voiceHas : entry.helperHas))
  const given = (reader, list) => { for (const entry of list) entry[reader === 'voice' ? 'voiceHas' : 'helperHas'] = true }
  const lines = list => list.map(entry => WORDS[entry.by] + (entry.kind === 'step' ? ' did: ' : ': ') + entry.text).join('\n')
  return { add, unread, given, lines, all: () => entries.slice() }
}

module.exports = { createSharedSession }
