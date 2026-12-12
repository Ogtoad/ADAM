// The guide: how Adam works and how to do things in it, as Markdown files in desktop/guide/,
// one per topic. Agents and clients read it on request (guide.list, guide.read); nothing of it is
// put in a prompt. A topic is its file's name without ".md"; its first line is "# Title" and the
// line after is a one-sentence summary. index is the list of topics, tutorial a first session.
const fs = require('node:fs');
const path = require('node:path');

const GUIDE = __dirname;
const TOPIC = /^[a-z0-9][a-z0-9-]{0,63}$/;

// extra(): topics kept elsewhere, [{ topic, file }]: those that mounts bring (extensions/guide/
// topics.cjs). A topic of the guide's own folder comes before one of the same name.
function createGuide({ dir = GUIDE, extra = () => [] } = {}) {
  const own = () => { try { return fs.readdirSync(dir).filter((file) => file.endsWith('.md')).map((file) => file.slice(0, -3)).filter((name) => TOPIC.test(name)); } catch { return []; } };
  const more = () => { try { return extra().filter((item) => TOPIC.test(item?.topic ?? '') && !own().includes(item.topic)); } catch { return []; } };
  const names = () => [...own(), ...more().map((item) => item.topic)].sort();
  const text = (name) => fs.readFileSync(own().includes(name) ? path.join(dir, name + '.md') : more().find((item) => item.topic === name).file, 'utf8');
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

module.exports = { createGuide, GUIDE };
