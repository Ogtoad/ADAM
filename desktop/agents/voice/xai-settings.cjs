// What a call on xAI's realtime voice API can be given (port/providers.cjs, 'xai'), and how its settings
// are checked before they are stored. The key is not a setting: it is read from XAI_API_KEY or
// from the Secrets Wallet, and never stored with these.
const XAI = Object.freeze({
  url: 'wss://api.x.ai/v1/realtime',
  // The agent of the trial; another is typed under Settings, Voice.
  defaultAgent: 'agent_jSN36WGqkPQNlhAb',
  agentId: /^agent_[A-Za-z0-9_-]{4,80}$/,
  // The documented voices; none chosen leaves the agent's own.
  voices: ['ara', 'eve', 'leo', 'rex', 'sal', 'carina', 'zagan', 'helix', 'orion', 'luna', 'iris', 'altair', 'zenith', 'perseus', 'helios', 'lux', 'kepler', 'rigel', 'cosmo', 'celeste', 'ursa', 'sirius', 'lumen', 'castor', 'naksh', 'atlas'],
  rate: 24000,
  // The key's name in the Secrets Wallet, and the use it is allowed for there.
  keyName: 'xAI API key',
  keyUse: 'api:xai',
})

// The xAI part of the voice preferences: stored only where it differs from the default.
function xaiPreferences(input, result = {}) {
  if (input.session === 'xai') result.session = 'xai'
  const agent = typeof input.xaiAgentId === 'string' ? input.xaiAgentId.trim() : ''
  if (agent && !XAI.agentId.test(agent)) throw new Error('An xAI agent id looks like agent_ followed by letters and digits.')
  if (agent && agent !== XAI.defaultAgent) result.xaiAgentId = agent
  if (input.xaiVoice) {
    if (!XAI.voices.includes(input.xaiVoice)) throw new Error('Select an xAI voice from the list.')
    result.xaiVoice = input.xaiVoice
  }
  return result
}

module.exports = { XAI, xaiPreferences }
