const id = (value) => typeof value === 'string' && value.length > 0;
const record = (value) => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

const scope = (value) => record(value) && id(value.workspaceId) &&
  Object.entries(value).every(([key, part]) => ['workspaceId', 'projectId', 'taskId'].includes(key) && id(part));
const within = (selector, value) => Object.entries(selector).every(([key, part]) => value?.[key] === part);

function encode(value) {
  return JSON.stringify(value, (_, part) => {
    requireThat(part === null || ['string', 'boolean'].includes(typeof part) ||
      Number.isFinite(part) || Array.isArray(part) || record(part), 'Expected JSON data');
    return part;
  });
}

module.exports = { id, record, requireThat, scope, within, encode };
