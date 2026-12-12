// The parts of the real-app check that a whole run takes, in order. Each runs in an app of its
// own, with a book, state and profile of its own (dev/check.cjs from a checkout,
// packaging/self-check.cjs for a packaged app). The names are those of test/electron-check.cjs.
module.exports = [
  'basics', 'voice-log', 'voice-widget', 'context-copy', 'text-colour', 'undo', 'editing', 'themes',
  'layout', 'canvas-layout', 'placements', 'blocks', 'keys', 'moves', 'canvas-features',
  'command-status', 'search-bar', 'scripted-widget', 'context-links', 'libraries',
  'effect-and-terminal', 'terminal', 'browser', 'mcp-stdio', 'mcp', 'book-delete', 'books',
  'settings-review', 'action-routing', 'migrated-book', 'structure-migration', 'panel-search',
  'page-reference', 'widget-placements', 'selection-export', 'book-followups',
  'voice-session', 'xai-voice', 'codex-embedded', 'sessions', 'second-repository',
];
