const { id, record } = require('./validation.js');

const oneOf = (...values) => (value) => values.includes(value);
const string = (value) => typeof value === 'string';
const bool = (value) => typeof value === 'boolean';
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const utc = (value) => string(value) && value.endsWith('Z') && Number.isFinite(Date.parse(value));
const ref = (value) => record(value) && id(value.kind) && id(value.id) &&
  (!Object.hasOwn(value, 'revision') || id(value.revision)) &&
  Object.keys(value).every((key) => ['kind', 'id', 'revision'].includes(key));

function schema(variants) {
  return {
    fields: Object.fromEntries(Object.entries(variants).map(([kind, [required, optional = {}]]) =>
      [kind, { required: Object.keys(required), optional: Object.keys(optional) }])),
    validateEntry(entry) {
      if (!record(entry) || !id(entry.id) || !Object.hasOwn(variants, entry.kind)) return false;
      const [required, optional = {}] = variants[entry.kind];
      return Object.entries(required).every(([key, check]) => Object.hasOwn(entry, key) && check(entry[key])) &&
        Object.keys(entry).every((key) => ['id', 'kind'].includes(key) ||
          Object.hasOwn(required, key) || (Object.hasOwn(optional, key) && optional[key](entry[key])));
    },
  };
}

module.exports = { schema, oneOf, string, bool, count, utc, ref };
