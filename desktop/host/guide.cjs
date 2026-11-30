// The guide: how Adam works and how to do things in it, as Markdown files in desktop/guide/,
// one per topic. Agents and clients read it on request (guide.list, guide.read); nothing of it is
// put in a prompt. A topic is its file's name without ".md"; its first line is "# Title" and the
// line after is a one-sentence summary. index is the list of topics, tutorial a first session.
const fs = require('node:fs');
const path = require('node:path');

const GUIDE = path.join(__dirname, '..', 'guide');
const TOPIC = /^[a-z0-9][a-z0-9-]{0,63}$/;

function createGuide({ dir = GUIDE } = {}) {
  const names = () => { try { return fs.readdirSync(dir).filter((file) => file.endsWith('.md')).map((file) => file.slice(0, -3)).filter((name) => TOPIC.test(name)).sort(); } catch { return []; } };
  const text = (name) => fs.readFileSync(path.join(dir, name + '.md'), 'utf8');
  const head = (body) => {
    const lines = body.split('\n').map((line) => line.trim()).filter(Boolean);
    return { title: (lines[0] ?? '').replace(/^#+\s*/, ''), summary: lines[1] && !lines[1].startsWith('#') ? lines[1] : '' };
  };
  return {
    list: () => names().map((topic) => ({ topic, ...head(text(topic)) })),
    read(topic) {
      if (typeof topic !== 'string' || !TOPIC.test(topic) || !names().includes(topic))
        throw Object.assign(Error('guide.read: there is no topic ' + JSON.stringify(topic) + '. Topics: ' + (names().join(', ') || 'none')), { code: 'UNKNOWN_TOPIC' });
      const body = text(topic);
      return { topic, ...head(body), markdown: body };
    },
  };
}

function registerGuide({ add, guide = createGuide() }) {
  add('guide.list', {}, [], () => ({ topics: guide.list() }),
    'List the topics of Adam\'s guide: how the app works and how to do things in it (books, chapters, pages, widgets and their script API, sources, commands, the wallet, the browser, themes, what only the user can do). Read a topic with guide.read when you are unsure how something works here; "index" lists the topics and "tutorial" walks through a first session.');
  add('guide.read', { topic: { type: 'string', maxLength: 64 } }, ['topic'], ({ topic }) => guide.read(topic),
    'Read one topic of Adam\'s guide as Markdown (guide.list names them).');
}

module.exports = { createGuide, registerGuide, GUIDE };
