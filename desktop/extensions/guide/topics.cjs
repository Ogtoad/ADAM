// Guide topics that mounts bring: a mount provides a state port of this type whose value is
// { topic, file } (a Markdown file: "# Title", then a one-sentence summary), and the guide lists
// and reads it while that mount is there (guide.cjs createGuide, extra).
const topicPort = Object.freeze({ kind: 'state', type: 'adam.guide-topic/v1' });
const TOPIC = /^[a-z0-9][a-z0-9-]{0,63}$/;

// The topics of what is mounted, now and as mounts come and go: () => [{ topic, file, mountId }].
function watchTopics(registry) {
  const topics = new Map();
  registry.watch(topicPort, {
    add(ref, value) {
      if (!value || !TOPIC.test(value.topic ?? '') || typeof value.file !== 'string') throw Error('Invalid guide topic from ' + ref.mountId + '/' + ref.name);
      topics.set(ref, { topic: value.topic, file: value.file, mountId: ref.mountId });
      return () => { topics.delete(ref); };
    },
  });
  return () => [...topics.values()];
}

module.exports = { topicPort, watchTopics };
