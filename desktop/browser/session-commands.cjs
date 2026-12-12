function registerBrowserSessions({ add, browser }) {
  const str = { type: 'string' };
  const int = { type: 'integer' };
  const obj = { type: 'object' };
  const bool = { type: 'boolean' };
  add('browser.open', { url: str, sessionId: str, bounds: obj, panelId: str }, ['url'], (a, p, context) =>
    browser.open(p.id, a, context?.signal),
  );
  add('browser.list', {}, [], (_a, p) => browser.list(p.id));
  add('browser.navigate', { sessionId: str, url: str }, ['sessionId', 'url'], (a, p, context) =>
    browser.navigate(p.id, a, context?.signal),
  );
  add(
    'browser.inspectElement',
    { sessionId: str, selector: str },
    ['sessionId', 'selector'],
    (a, p) => browser.inspectElement(p.id, a),
  );
  add('browser.bounds', { sessionId: str, bounds: obj }, ['sessionId', 'bounds'], (a, p) =>
    browser.bounds(p.id, a),
  );
  add('browser.recordingBounds', { sessionId: str, bounds: obj }, ['sessionId', 'bounds'], a => browser.recordingBounds(a));
  add('browser.recordingNavigate', { sessionId: str, url: str }, ['sessionId', 'url'],
    (a, _p, context) => browser.recordingNavigate(a, context?.signal));
  // The overlay's tabs: each a session of its own, all recorded into the overlay's recording. The user's.
  add('browser.tabOpen', { url: str }, ['url'], (a, _p, context) => browser.openTab(a, context?.signal));
  add('browser.tabShow', { sessionId: str }, ['sessionId'], (a) => browser.showTab(a));
  add('browser.tabClose', { sessionId: str }, ['sessionId'], (a) => browser.closeTab(a));
  // Developer tools of a browser session, open to the workspace's agents; all output is redacted.
  add('browser.sessions', {}, [], () => browser.sessions(),
    'List the open browser sessions with their address and title, whether traffic is being recorded, how many requests and console messages were captured, and where the session\'s HTTP Archive is saved.');
  add('browser.page', { sessionId: str }, ['sessionId'], (a) => browser.page(a.sessionId), 'Read a browser session\'s page: address, title, headings and visible text.');
  add('browser.console', { sessionId: str, after: int, limit: int, level: str }, ['sessionId'], ({ sessionId, ...options }) => browser.console(sessionId, options),
    'Read the console output of a browser session: logs, warnings, errors and uncaught exceptions. after takes the index of the last message you saw.');
  add('browser.network', { sessionId: str, filter: str, type: str, limit: int }, ['sessionId'], ({ sessionId, ...options }) => browser.network(sessionId, options),
    'List the network requests recorded in a browser session (method, address, status, type, size, time). filter matches part of the address; type is a resource type such as Fetch, XHR or Document.');
  add('browser.request', { sessionId: str, requestId: str }, ['sessionId', 'requestId'], (a) => browser.request(a.sessionId, a.requestId),
    'One recorded request in full: headers and JSON or text bodies of request and response. Credentials, cookies and tokens are redacted.');
  add('browser.har', { sessionId: str }, ['sessionId'], (a) => browser.har(a.sessionId),
    'Write the session\'s traffic to its HTTP Archive (.har) now and return the file path. The archive is kept up to date automatically, with credentials and session cookies redacted.');
  add('browser.saveSession', { sessionId: str }, ['sessionId'], (a) => browser.saveSession(a.sessionId),
    'Keep the session cookies of the site open in a browser panel in the Secrets Wallet, so web app interfaces and later panels on that site are signed in. For the user only.');
  add('browser.signIn', { sessionId: str, credential: str, submit: bool }, ['sessionId', 'credential'], (a) => browser.signIn(a.sessionId, a),
    'Sign in on the page a browser session is showing, with a saved login or token from the Secrets Wallet named by credential. Adam fills the form itself; you never see the value. It works only where the user allowed that credential for the page\'s origin. submit true also submits the form. For a sign-in in two steps, call it again on the next page.');
  add('browser.credentials', { sessionId: str }, ['sessionId'], (a) => browser.credentialsFor(a.sessionId), 'The wallet credentials allowed for the page a session is showing. For the user only.');
  for (const name of ['devtools', 'inspect', 'close'])
    add('browser.' + name, { sessionId: str }, ['sessionId'], (a, p) =>
      browser[name](p.id, a.sessionId),
    );
}

module.exports = { registerBrowserSessions };
