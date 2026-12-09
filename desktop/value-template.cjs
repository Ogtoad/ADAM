const lookup = (scope, pathText) => String(pathText).split('.').reduce((at, key) => (at == null ? undefined : at[key]), scope);
function fill(value, scope, depth = 0) {
  if (typeof value === 'string') {
    const whole = /^\$([A-Za-z][\w.]*)$/.exec(value);
    if (whole) return lookup(scope, whole[1]);
    return value.replace(/\{\{\s*([A-Za-z][\w.]*)\s*\}\}/g, (_match, pathText) => { const found = lookup(scope, pathText); return found == null ? '' : String(found); });
  }
  if (depth >= 4) return value;
  if (Array.isArray(value)) return value.map((item) => fill(item, scope, depth + 1));
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item, scope, depth + 1)]));
  return value;
}

module.exports = { fill };
