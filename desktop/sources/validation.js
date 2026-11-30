const id = (value) => typeof value === 'string' && value.length > 0;
const record = (value) => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

module.exports = { id, record, requireThat };
