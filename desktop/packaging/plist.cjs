// Apple's XML property lists, as far as an app bundle's Info.plist uses them: dict, array, string,
// true, false, integer and real. Read into plain values and written back the way Xcode writes
// them (tabs, keys in the order given), so the build can change Electron's Info.plist without a
// plist tool or a package. A binary plist, or a type not listed, is refused by name.
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text) => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, name) =>
  name[0] === '#' ? String.fromCodePoint(name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : ENTITIES[name] ?? all);
const encode = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function parse(xml) {
  const text = String(xml);
  if (text.startsWith('bplist')) throw Error('plist: binary property lists are not supported');
  const tokens = /<(\/?)([A-Za-z]+)\s*(\/?)>|([^<]+)/g;
  const start = text.indexOf('<plist');
  if (start < 0) throw Error('plist: no <plist> element');
  tokens.lastIndex = text.indexOf('>', start) + 1;
  const next = () => {
    for (let match; (match = tokens.exec(text));) {
      if (match[4] !== undefined) { if (match[4].trim()) throw Error('plist: unexpected text ' + JSON.stringify(match[4].trim())); continue; }
      return { close: match[1] === '/', name: match[2], empty: match[3] === '/' };
    }
    throw Error('plist: unexpected end');
  };
  // The text up to the closing tag of a leaf element.
  const leaf = (name) => {
    const end = text.indexOf('</' + name + '>', tokens.lastIndex);
    if (end < 0) throw Error('plist: <' + name + '> is not closed');
    const value = decode(text.slice(tokens.lastIndex, end));
    tokens.lastIndex = end + name.length + 3;
    return value;
  };
  const value = (token) => {
    if (token.close) throw Error('plist: unexpected </' + token.name + '>');
    switch (token.name) {
      case 'true': return true;
      case 'false': return false;
      case 'string': return token.empty ? '' : leaf('string');
      case 'integer': case 'real': return Number(leaf(token.name));
      case 'array': {
        const out = [];
        if (!token.empty) for (let t = next(); !(t.close && t.name === 'array'); t = next()) out.push(value(t));
        return out;
      }
      case 'dict': {
        const out = {};
        if (!token.empty) for (let t = next(); !(t.close && t.name === 'dict'); t = next()) {
          if (t.close || t.name !== 'key') throw Error('plist: a dict entry must start with <key>');
          out[t.empty ? '' : leaf('key')] = value(next());
        }
        return out;
      }
      default: throw Error('plist: <' + token.name + '> is not supported');
    }
  };
  return value(next());
}

function serialize(root) {
  const lines = [];
  const write = (value, depth) => {
    const tab = '\t'.repeat(depth);
    if (value === true || value === false) lines.push(tab + '<' + value + '/>');
    else if (typeof value === 'string') lines.push(tab + '<string>' + encode(value) + '</string>');
    else if (typeof value === 'number' && Number.isFinite(value)) lines.push(tab + (Number.isInteger(value) ? '<integer>' + value + '</integer>' : '<real>' + value + '</real>'));
    else if (Array.isArray(value)) { lines.push(tab + '<array>'); for (const item of value) write(item, depth + 1); lines.push(tab + '</array>'); }
    else if (value && typeof value === 'object') {
      lines.push(tab + '<dict>');
      for (const [key, item] of Object.entries(value)) { lines.push(tab + '\t<key>' + encode(key) + '</key>'); write(item, depth + 1); }
      lines.push(tab + '</dict>');
    } else throw Error('plist: a value of type ' + typeof value + ' cannot be written');
  };
  write(root, 0);
  return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
    '<plist version="1.0">\n' + lines.join('\n') + '\n</plist>\n';
}

module.exports = { parse, serialize };
