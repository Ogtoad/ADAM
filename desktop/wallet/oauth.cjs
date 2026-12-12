// OAuth sign-ins kept in the Secrets Wallet (kind oauth): the user signs in once in the browser
// (the authorization code flow with PKCE, the service sending the browser back to a port on this
// machine), and Adam keeps the tokens in the entry and renews them before they run out. The flow
// and the renewal are the voice's own (voice/port/auth.cjs); this gives them a wallet entry.
const { createAuth } = require('../agents/voice/port/auth.cjs');

// wallet: the wallet (wallet.cjs). openExternal(url): opens the service's sign-in page.
function createOAuth({ wallet, fetch: fetchImpl = globalThis.fetch, openExternal = () => {}, now = Date.now } = {}) {
  // The tokens are read and written by the entry's name alone: only this module does, inside the host.
  const tokens = { read: (name) => wallet.tokensOf(name), write: (name, _use, text) => wallet.setTokens(name, text) };
  const auth = createAuth({ tokens, fetch: fetchImpl, openExternal, now });
  const entry = (name) => {
    const item = wallet.list().find((one) => one.name.toLowerCase() === String(name).toLowerCase());
    if (!item || item.kind !== 'oauth') throw Error('No OAuth sign-in named ' + name + ' in the Secrets Wallet');
    return item;
  };
  const provider = (item) => ({ id: 'wallet:' + item.id, name: item.name, noKey: item.name + ' is not signed in: sign in under Settings, Wallet.',
    auth: { kind: 'oauth', ...item.service, redirectPort: item.service.redirectPort ?? 0, redirectPath: '/callback', wallet: { name: item.name, use: 'oauth' } } });
  return {
    // Opens the service's sign-in; done resolves once the tokens are kept.
    signIn: (name) => auth.signIn(provider(entry(name))),
    signOut: (name) => auth.signOut(provider(entry(name))),
    // The access token for a use the entry is allowed for (the wallet checks), renewed when it is
    // about to run out; '' when it is not signed in or cannot be renewed.
    async access(name, use, { origin } = {}) {
      wallet.use(name, use, { origin });
      const answer = await auth.resolve(provider(entry(name)));
      return answer?.headers?.Authorization?.replace(/^Bearer /, '') ?? '';
    },
    signedIn: (name) => auth.source(provider(entry(name))).then((from) => from === 'signin'),
    close: () => auth.close(),
  };
}

module.exports = { createOAuth };
