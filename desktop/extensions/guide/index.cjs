const { createGuide } = require('../../guide/guide.cjs');

function activate(ctx, inputs) {
  const guide = createGuide(inputs);
  ctx.provide('list', {
    kind: 'request',
    type: 'adam.command/v1',
    value: {
      fields: {},
      required: [],
      run: () => ({ topics: guide.list() }),
      description: 'List the topics of Adam\'s guide: how the app works and how to do things in it (books, chapters, pages, widgets and their script API, sources, commands, the wallet, the browser, themes, what only the user can do). Read a topic with guide.read when you are unsure how something works here; "index" lists the topics and "tutorial" walks through a first session.',
    },
  });
  ctx.provide('read', {
    kind: 'request',
    type: 'adam.command/v1',
    value: {
      fields: { topic: { type: 'string', maxLength: 64 } },
      required: ['topic'],
      run: ({ topic }) => guide.read(topic),
      description: 'Read one topic of Adam\'s guide as Markdown (guide.list names them).',
    },
  });
}

const extension = { id: 'guide', activate };
module.exports = { extension };
