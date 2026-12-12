// What a realtime voice service is, as values: where it is, how Adam proves who it is there, how
// the audio travels, which protocol it speaks and what it can do. One adapter (connection.cjs,
// port-server.cjs) reads these; a service that speaks a protocol already here is a new entry
// and no code.
//
//   protocol    'openai-realtime'  session.update / conversation.item.create / response.* events
//               'codex-v3'         the ChatGPT sign-in call, made by Adam's own module
//   transport   'webrtc'     the page holds the peer connection; Adam exchanges the SDP and the
//                            events travel on the page's data channel
//               'websocket'  Adam holds the socket; audio passes through it as PCM
//               'native'     Adam's own module holds the session; audio is the page's WebRTC
//   endpoint    { url } a fixed address, or { from: 'models', path } on the endpoint of Settings, Accounts
//   target      what is asked for there: { param, setting, fallback } becomes ?param=value
//   auth        { kind: 'apiKey', env?, wallet?: { name, use }, from?: 'models', header?, scheme? }
//               { kind: 'ephemeral', mint: { url, body? }, key: <an apiKey auth>, as: 'subprotocol', prefix }
//               { kind: 'oauth', authorizeUrl, tokenUrl, clientId, scopes?, redirectPort?, wallet }   (auth.cjs)
//               { kind: 'signin' }   the service's own web sign-in, kept by Adam's module (codex-v3)
//   layout      'nested'  the session posted whole with the offer, audio settings under audio.*
//               'flat'    session.update after the service says the session is there
//   note        how something to know and not to say is given: { role, prefix }
//   can         what the service takes; the core never asks for what is not here
const NOTE_PREFIX = 'Note from Adam, the app, not said by the user; do not answer it aloud: '
const PROVIDERS = Object.freeze({
  openai: Object.freeze({
    id: 'openai', name: 'The endpoint', protocol: 'openai-realtime', transport: 'webrtc', layout: 'nested',
    endpoint: { from: 'models', path: '/realtime/calls', hangup: '/realtime/calls/{id}/hangup' },
    target: { param: 'model', setting: 'realtimeModel' },
    auth: { kind: 'apiKey', from: 'models' },
    note: { role: 'system', prefix: '' },
    can: { tools: true, semanticTurns: true, manualTurns: true, sayInstructions: true, userText: true, partials: true, transcriptionModel: true },
    title: '{model}',
    noKey: 'Add the OpenAI-compatible endpoint’s API key under Settings, Wallet to open the call yourself.',
  }),
  xai: Object.freeze({
    id: 'xai', name: 'xAI', protocol: 'openai-realtime', transport: 'websocket', layout: 'flat',
    endpoint: { url: 'wss://api.x.ai/v1/realtime' },
    target: { param: 'agent_id', setting: 'xaiAgentId', fallback: 'agent_jSN36WGqkPQNlhAb', pattern: '^agent_[A-Za-z0-9_-]{4,80}$' },
    auth: { kind: 'apiKey', env: 'XAI_API_KEY', wallet: { name: 'xAI API key', use: 'api:xai' } },
    audio: { type: 'audio/pcm', rate: 24000 },
    note: { role: 'user', prefix: NOTE_PREFIX },
    can: { tools: true, semanticTurns: false, manualTurns: true, sayInstructions: true, userText: true, partials: true, transcriptionModel: false },
    title: 'xAI {agent_id}',
    noKey: 'Set XAI_API_KEY in the environment Adam starts in, or add the key under Settings, Wallet, to open a call on xAI.',
  }),
  codex: Object.freeze({
    id: 'codex', name: 'ChatGPT', protocol: 'codex-v3', transport: 'native', layout: 'opening',
    endpoint: {}, target: { param: 'model', setting: 'model' },
    auth: { kind: 'signin' },
    note: { role: 'developer', prefix: '' },
    // No list of tools is taken, and nothing can be changed after the call opens. Text given as the
    // user's is taken as context: the protocol carries no role for it.
    can: { tools: false, delegation: true, semanticTurns: false, manualTurns: false, sayInstructions: false, userText: false, partials: true, transcriptionModel: false },
    title: 'ChatGPT sign-in',
    noKey: 'Sign in with ChatGPT first.',
  }),
})

const text = (value, max) => typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : ''
const PROTOCOLS = { 'openai-realtime': ['webrtc', 'websocket'], 'codex-v3': ['native'] }
// A description from outside this file (a setting, a test) made safe to use: unknown keys are
// dropped, addresses must be https or wss (or this machine), and what it can do is only what
// its protocol can.
function describe(input) {
  if (!input || typeof input !== 'object') throw new Error('A voice service is described by an object.')
  const id = text(input.id, 40)
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error('A voice service needs an id of lower-case letters, digits and dashes.')
  const protocol = input.protocol ?? 'openai-realtime'
  if (!PROTOCOLS[protocol]) throw new Error('Unknown protocol ' + protocol + '.')
  const transport = input.transport ?? PROTOCOLS[protocol][0]
  if (!PROTOCOLS[protocol].includes(transport)) throw new Error(protocol + ' does not travel over ' + transport + '.')
  const address = (value, schemes) => {
    let url
    try { url = new URL(value) } catch { throw new Error('Not an address: ' + String(value).slice(0, 80)) }
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    if (!(schemes.includes(url.protocol) || local && ['http:', 'ws:'].includes(url.protocol)) || url.username || url.password) throw new Error('The address must be ' + schemes.join(' or ').replaceAll(':', '') + ', without credentials: ' + url.origin)
    return url.href.replace(/\/+$/, '')
  }
  const endpoint = {}
  if (transport !== 'native') {
    if (input.endpoint?.from === 'models') Object.assign(endpoint, { from: 'models', path: text(input.endpoint.path, 200) || '/realtime/calls' })
    else endpoint.url = address(input.endpoint?.url, transport === 'websocket' ? ['wss:'] : ['https:'])
    if (text(input.endpoint?.hangup, 200)) endpoint.hangup = text(input.endpoint.hangup, 200)
  }
  const auth = describeAuth(input.auth, address)
  const target = input.target && text(input.target.param, 40) ? { param: text(input.target.param, 40), setting: text(input.target.setting, 40) || undefined,
    fallback: text(input.target.fallback, 200) || undefined, pattern: text(input.target.pattern, 200) || undefined } : null
  const rate = Number(input.audio?.rate)
  const base = protocol === 'codex-v3' ? PROVIDERS.codex.can : PROVIDERS.openai.can
  const can = Object.fromEntries(Object.entries(base).map(([key, able]) => [key, able && input.can?.[key] !== false]))
  return Object.freeze({
    id, name: text(input.name, 60) || id, protocol, transport,
    layout: transport === 'native' ? 'opening' : ['nested', 'flat'].includes(input.layout) ? input.layout : transport === 'webrtc' ? 'nested' : 'flat',
    endpoint, target, auth,
    audio: { type: 'audio/pcm', rate: [8000, 16000, 24000, 48000].includes(rate) ? rate : 24000 },
    note: { role: ['system', 'user', 'developer'].includes(input.note?.role) ? input.note.role : 'user', prefix: typeof input.note?.prefix === 'string' ? input.note.prefix.slice(0, 300) : NOTE_PREFIX },
    can, title: text(input.title, 80) || (text(input.name, 60) || id) + (target ? ' {' + target.param + '}' : ''),
    noKey: text(input.noKey, 300) || 'Nothing is set to sign in to ' + (text(input.name, 60) || id) + ' with.',
  })
}
function describeAuth(input, address) {
  const kind = input?.kind
  if (kind === 'signin') return { kind }
  if (kind === 'apiKey') {
    const auth = { kind, header: text(input.header, 60) || 'Authorization', scheme: typeof input.scheme === 'string' ? input.scheme.slice(0, 20) : 'Bearer' }
    if (text(input.env, 80)) { if (!/^[A-Z][A-Z0-9_]*$/.test(input.env)) throw new Error('Not the name of an environment variable: ' + input.env); auth.env = input.env }
    if (input.wallet && text(input.wallet.name, 80)) auth.wallet = { name: text(input.wallet.name, 80), use: text(input.wallet.use, 80) || 'api:voice' }
    if (input.from === 'models') auth.from = 'models'
    if (!auth.env && !auth.wallet && !auth.from) throw new Error('An API key needs a place to be read from: env, wallet or the Models endpoint.')
    return auth
  }
  if (kind === 'ephemeral') return { kind, mint: { url: address(input.mint?.url, ['https:']), body: input.mint?.body && typeof input.mint.body === 'object' ? JSON.parse(JSON.stringify(input.mint.body)) : undefined },
    key: describeAuth({ ...input.key, kind: 'apiKey' }, address), as: input.as === 'bearer' ? 'bearer' : 'subprotocol', prefix: typeof input.prefix === 'string' ? input.prefix.slice(0, 60) : '' }
  if (kind === 'oauth') {
    if (!text(input.clientId, 200)) throw new Error('A web sign-in needs the client id the service registered.')
    const port = Number(input.redirectPort)
    return { kind, authorizeUrl: address(input.authorizeUrl, ['https:']), tokenUrl: address(input.tokenUrl, ['https:']), clientId: text(input.clientId, 200),
      scopes: Array.isArray(input.scopes) ? input.scopes.map(scope => text(scope, 100)).filter(Boolean).slice(0, 20) : [],
      redirectPort: Number.isInteger(port) && port > 1023 && port < 65536 ? port : 0, redirectPath: text(input.redirectPath, 80) || '/callback',
      wallet: { name: text(input.wallet?.name, 80) || 'Voice sign-in', use: text(input.wallet?.use, 80) || 'api:voice' } }
  }
  throw new Error('Unknown way to sign in: ' + String(kind) + '.')
}
// The address a call is opened at, with what is asked for there.
function addressOf(provider, { baseUrl, value } = {}) {
  const base = provider.endpoint.url ?? String(baseUrl ?? '').replace(/\/+$/, '') + provider.endpoint.path
  return provider.target && value && provider.endpoint.url ? base + (base.includes('?') ? '&' : '?') + provider.target.param + '=' + encodeURIComponent(value) : base
}
// What is asked for at the service (a model, an agent): the setting, checked, else the fallback.
function targetOf(provider, saved = {}) {
  const target = provider.target
  if (!target) return ''
  const value = target.setting && typeof saved[target.setting] === 'string' ? saved[target.setting].trim() : ''
  return value && (!target.pattern || new RegExp(target.pattern).test(value)) ? value : target.fallback ?? ''
}
module.exports = { PROVIDERS, NOTE_PREFIX, describe, addressOf, targetOf }
