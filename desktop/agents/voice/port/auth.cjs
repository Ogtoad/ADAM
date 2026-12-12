// How Adam proves who it is to a voice service, from the service's description (providers.cjs).
// Whatever the kind, the answer is the same: the headers of the opening request, or a
// subprotocol for a socket that takes its token that way. Secrets come from the places the
// description names (the environment, the Secrets Wallet, the Models endpoint) and go nowhere
// but into that answer: never into an event, a mark or an error.
const { createHash, randomBytes } = require('node:crypto')
const http = require('node:http')

const b64url = buffer => Buffer.from(buffer).toString('base64url')

// sources: { env, wallet(name, use) -> secret or '', models() -> { baseUrl, apiKey } | null,
//            tokens: { read(name, use) -> text, write(name, use, text) }, fetch, openExternal, now }
function createAuth(sources = {}) {
  const env = sources.env ?? process.env
  const fetchImpl = sources.fetch ?? globalThis.fetch
  const now = sources.now ?? Date.now
  const pending = new Map()   // provider id -> a sign-in under way

  function apiKey(auth) {
    const fromEnv = auth.env ? String(env[auth.env] ?? '').trim() : ''
    if (fromEnv) return { secret: fromEnv, from: 'environment' }
    let stored = ''
    if (auth.wallet) try { stored = String(sources.wallet?.(auth.wallet.name, auth.wallet.use) ?? '').trim() } catch {}
    if (stored) return { secret: stored, from: 'wallet' }
    if (auth.from === 'models') { const models = sources.models?.() ?? null; if (models?.apiKey) return { secret: models.apiKey, from: 'models', baseUrl: models.baseUrl } }
    return { secret: '', from: null, baseUrl: auth.from === 'models' ? sources.models?.()?.baseUrl : undefined }
  }
  const header = (auth, secret) => ({ [auth.header ?? 'Authorization']: (auth.scheme ?? 'Bearer') ? (auth.scheme ?? 'Bearer') + ' ' + secret : secret })

  // The tokens of a web sign-in, kept as one wallet secret: { access, refresh, expires }.
  const readTokens = auth => { try { return JSON.parse(sources.tokens?.read(auth.wallet.name, auth.wallet.use) || 'null') } catch { return null } }
  const writeTokens = (auth, tokens) => sources.tokens?.write(auth.wallet.name, auth.wallet.use, tokens ? JSON.stringify(tokens) : '')
  async function exchange(auth, params) {
    const response = await fetchImpl(auth.tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ client_id: auth.clientId, ...params }).toString() })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || typeof body.access_token !== 'string') throw new Error('The sign-in was refused (' + response.status + ')' + (typeof body.error === 'string' ? ': ' + body.error.slice(0, 120) : '.'))
    return { access: body.access_token, refresh: typeof body.refresh_token === 'string' ? body.refresh_token : params.refresh_token ?? '',
      expires: Number.isFinite(body.expires_in) ? now() + body.expires_in * 1000 : 0 }
  }
  async function oauthToken(auth) {
    let tokens = readTokens(auth)
    if (!tokens?.access) return ''
    // Renewed a minute before it runs out, when the service gave the means to.
    if (tokens.expires && tokens.expires - now() < 60000) {
      if (!tokens.refresh) return ''
      try { tokens = await exchange(auth, { grant_type: 'refresh_token', refresh_token: tokens.refresh }); writeTokens(auth, tokens) }
      catch { return '' }
    }
    return tokens.access
  }
  // A web sign-in: the authorization code flow with PKCE, the service sending the browser back to
  // a port on this machine. Answers the address to open; done resolves once the tokens are kept.
  async function signIn(provider) {
    const auth = provider.auth
    if (auth.kind !== 'oauth') throw new Error(provider.noKey)
    pending.get(provider.id)?.cancel()
    const verifier = b64url(randomBytes(48)), state = b64url(randomBytes(24))
    const server = http.createServer()
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(auth.redirectPort, '127.0.0.1', resolve) })
    const redirect = 'http://127.0.0.1:' + server.address().port + auth.redirectPath
    const url = new URL(auth.authorizeUrl)
    for (const [key, value] of Object.entries({ response_type: 'code', client_id: auth.clientId, redirect_uri: redirect, state,
      code_challenge: b64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', ...(auth.scopes.length ? { scope: auth.scopes.join(' ') } : {}) }))
      url.searchParams.set(key, value)
    let cancel
    const done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => cancel(new Error('The sign-in was not finished in time.')), sources.signInTimeout ?? 300000)
      timer.unref?.()
      cancel = error => { clearTimeout(timer); server.close(); if (pending.get(provider.id)?.cancel === cancel) pending.delete(provider.id); reject(error ?? new Error('The sign-in was cancelled.')) }
      server.on('request', (request, response) => {
        const asked = new URL(request.url, redirect)
        if (asked.pathname !== auth.redirectPath) { response.statusCode = 404; return response.end() }
        const code = asked.searchParams.get('code')
        const fine = code && asked.searchParams.get('state') === state
        response.setHeader('content-type', 'text/plain; charset=utf-8')
        response.end(fine ? 'Signed in. You can close this page and return to Adam.' : 'The sign-in did not complete.')
        if (!fine) return cancel(new Error('The sign-in did not complete' + (asked.searchParams.get('error') ? ': ' + String(asked.searchParams.get('error')).slice(0, 120) : '.')))
        exchange(auth, { grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier })
          .then(tokens => { writeTokens(auth, tokens); clearTimeout(timer); server.close(); pending.delete(provider.id); resolve(true) }, cancel)
      })
    })
    done.catch(() => {})
    pending.set(provider.id, { cancel })
    try { await sources.openExternal?.(url.href) } catch {}
    return { url: url.href, done, cancel: () => cancel() }
  }

  // What the opening request carries: { headers, protocols?, baseUrl?, from } or null when there is nothing to sign in with.
  async function resolve(provider) {
    const auth = provider.auth
    if (auth.kind === 'signin') return { headers: {}, from: 'signin' }
    if (auth.kind === 'apiKey') {
      const found = apiKey(auth)
      return found.secret ? { headers: header(auth, found.secret), baseUrl: found.baseUrl, from: found.from } : null
    }
    if (auth.kind === 'oauth') {
      const token = await oauthToken(auth)
      return token ? { headers: { Authorization: 'Bearer ' + token }, from: 'signin' } : null
    }
    if (auth.kind === 'ephemeral') {
      const found = apiKey(auth.key)
      if (!found.secret) return null
      const response = await fetchImpl(auth.mint.url, { method: 'POST', headers: { ...header(auth.key, found.secret), 'content-type': 'application/json' }, body: JSON.stringify(auth.mint.body ?? {}) })
      const body = await response.json().catch(() => ({}))
      const token = typeof body.value === 'string' ? body.value : typeof body.client_secret?.value === 'string' ? body.client_secret.value : ''
      if (!response.ok || !token) throw new Error(provider.name + ' gave no short-lived token (' + response.status + ').')
      return auth.as === 'bearer' ? { headers: { Authorization: 'Bearer ' + token }, from: found.from } : { headers: {}, protocols: [auth.prefix + token], from: found.from }
    }
    return null
  }
  // Where the proof would come from, without reading more than whether it is there. For Settings.
  async function source(provider) {
    const auth = provider.auth
    if (auth.kind === 'apiKey') return apiKey(auth).from
    if (auth.kind === 'ephemeral') return apiKey(auth.key).from
    if (auth.kind === 'oauth') return readTokens(auth)?.access ? 'signin' : null
    return null
  }
  const signOut = provider => { if (provider.auth.kind === 'oauth') writeTokens(provider.auth, null) }
  return { resolve, source, signIn, signOut, close: () => { for (const entry of pending.values()) entry.cancel() } }
}

module.exports = { createAuth }
