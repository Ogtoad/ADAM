// Zip and tar.gz with Node's own zlib, so the build needs no archiver package or system zip tool.
// Archives are deterministic: entries sorted by path, one fixed timestamp, fixed owners, no extra
// fields. The same input and the same Node build give the same bytes (deflate output can differ
// between zlib builds, which is why the build also writes a manifest of the files' own hashes).
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// One entry: { name: 'a/b', mode: 0o755, data: Buffer } for a file, { name, mode, link } for a
// symbolic link, { name, mode, directory: true } for a directory.
// Where a link points, as the archive writes it: with forward slashes (Windows reads a link back
// with its own).
const linkTarget = (file) => { const target = fs.readlinkSync(file); return path.sep === '\\' ? target.split('\\').join('/') : target; };

function readTree(root, prefix = '') {
  const out = [];
  const walk = (dir, rel) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const entry = (rel ? rel + '/' : '') + name;
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) out.push({ name: prefix + entry, mode: 0o777, link: linkTarget(full) });
      else if (stat.isDirectory()) { out.push({ name: prefix + entry, mode: 0o755, directory: true }); walk(full, entry); }
      else out.push({ name: prefix + entry, mode: stat.mode & 0o111 ? 0o755 : 0o644, file: full, size: stat.size });
    }
  };
  walk(root, '');
  return out;
}
const contents = (entry) => entry.data ?? fs.readFileSync(entry.file);
const sorted = (entries) => [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

// ---- zip -------------------------------------------------------------------------------------
function dosTime(epoch) {
  const d = new Date(Math.max(epoch, 315532800) * 1000); // zip times start in 1980
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1),
    date: ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}
// unix: store Unix modes (made-by 3) so a Linux or macOS unzip keeps executables executable. A
// symbolic link needs them: it is an entry whose mode says link and whose data is the target.
// Directories are then entries too, so an empty one is kept (a macOS bundle's .lproj folders).
function writeZip(file, entries, { epoch, unix = false } = {}) {
  const { time, date } = dosTime(epoch);
  const fd = fs.openSync(file, 'w');
  const central = [];
  let offset = 0;
  const write = (buf) => { fs.writeSync(fd, buf); offset += buf.length; };
  try {
    for (const entry of sorted(entries)) {
      if (entry.directory && !unix) continue; // implied by the files' paths
      if (entry.link && !unix) throw Error('zip: a symbolic link needs Unix modes (' + entry.name + ')');
      const data = entry.directory ? Buffer.alloc(0) : entry.link ? Buffer.from(entry.link, 'utf8') : contents(entry);
      const method = entry.directory ? 0 : 8;
      const packed = method ? zlib.deflateRawSync(data, { level: 9 }) : data;
      const crc = zlib.crc32(data);
      const name = Buffer.from(entry.name + (entry.directory ? '/' : ''), 'utf8');
      if (data.length >= 0xffffffff || offset >= 0xffffffff) throw Error('zip: entry too large for a zip without ZIP64: ' + entry.name);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0x0800, 6); // names are UTF-8
      local.writeUInt16LE(method, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(packed.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(name.length, 26);
      central.push({ name, crc, packed: packed.length, size: data.length, offset, method,
        mode: entry.directory ? 0o040755 : entry.link ? 0o120777 : 0o100000 | entry.mode });
      write(local); write(name); write(packed);
    }
    const start = offset;
    for (const c of central) {
      const header = Buffer.alloc(46);
      header.writeUInt32LE(0x02014b50, 0);
      header.writeUInt16LE(unix ? (3 << 8) | 20 : 20, 4);
      header.writeUInt16LE(20, 6);
      header.writeUInt16LE(0x0800, 8);
      header.writeUInt16LE(c.method, 10);
      header.writeUInt16LE(time, 12);
      header.writeUInt16LE(date, 14);
      header.writeUInt32LE(c.crc, 16);
      header.writeUInt32LE(c.packed, 20);
      header.writeUInt32LE(c.size, 24);
      header.writeUInt16LE(c.name.length, 28);
      header.writeUInt32LE(unix ? (c.mode << 16) >>> 0 : 0, 38);
      header.writeUInt32LE(c.offset, 42);
      write(header); write(c.name);
    }
    if (central.length > 0xffff) throw Error('zip: too many entries for a zip without ZIP64');
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(offset - start, 12);
    end.writeUInt32LE(start, 16);
    write(end);
  } finally {
    fs.closeSync(fd);
  }
}
// Reads a whole zip (no ZIP64, no encryption): entries with their data, Unix mode when recorded.
function readZip(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--)
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw Error('zip: no end of central directory');
  const count = buffer.readUInt16LE(eocd + 10);
  let at = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || at === 0xffffffff) throw Error('zip: ZIP64 archives are not supported');
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw Error('zip: bad central directory');
    const madeBy = buffer.readUInt16LE(at + 4) >> 8;
    const flags = buffer.readUInt16LE(at + 8);
    const method = buffer.readUInt16LE(at + 10);
    const crc = buffer.readUInt32LE(at + 16);
    const packed = buffer.readUInt32LE(at + 20);
    const size = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extra = buffer.readUInt16LE(at + 30);
    const comment = buffer.readUInt16LE(at + 32);
    const external = buffer.readUInt32LE(at + 38);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extra + comment;
    if (flags & 1) throw Error('zip: encrypted entry ' + name);
    if (name.split('/').some((part) => part === '..') || path.isAbsolute(name)) throw Error('zip: unsafe path ' + name);
    const mode = madeBy === 3 ? external >>> 16 : 0;
    if (name.endsWith('/')) { entries.push({ name: name.slice(0, -1), directory: true, mode: 0o755 }); continue; }
    const dataAt = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const raw = buffer.subarray(dataAt, dataAt + packed);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!data) throw Error('zip: unsupported method ' + method + ' for ' + name);
    if (data.length !== size || zlib.crc32(data) !== crc) throw Error('zip: corrupt entry ' + name);
    if ((mode & 0o170000) === 0o120000) entries.push({ name, link: data.toString('utf8'), mode: 0o777 });
    else entries.push({ name, data, mode: mode & 0o111 ? 0o755 : 0o644 });
  }
  return entries;
}
function extractZip(file, dest) {
  for (const entry of readZip(fs.readFileSync(file))) {
    const target = path.join(dest, entry.name);
    if (entry.directory) { fs.mkdirSync(target, { recursive: true }); continue; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (entry.link) fs.symlinkSync(entry.link, target);
    else fs.writeFileSync(target, entry.data, { mode: entry.mode });
  }
}

// ---- tar.gz ----------------------------------------------------------------------------------
function tarHeader({ name, mode, size = 0, type = '0', link = '', epoch }) {
  const h = Buffer.alloc(512);
  const put = (text, at, length) => h.write(text, at, length, 'utf8');
  const octal = (value, at, length) => put(value.toString(8).padStart(length - 1, '0') + '\0', at, length);
  // ustar: a path over 100 bytes is split at a slash into prefix (155 bytes at most) and name (100
  // at most); the slash itself is stored in neither. The last slash that fits is taken. A
  // directory's own trailing slash is part of its name, never the place to split.
  let prefix = '';
  if (Buffer.byteLength(name) > 100) {
    const full = name;
    let cut = full.length - 1;
    do cut = full.lastIndexOf('/', cut - 1);
    while (cut > 0 && (Buffer.byteLength(full.slice(cut + 1)) > 100 || Buffer.byteLength(full.slice(0, cut)) > 155));
    if (cut <= 0) throw Error('tar: path too long for ustar (no slash leaves a prefix of 155 bytes and a name of 100): ' + full);
    prefix = full.slice(0, cut); name = full.slice(cut + 1);
  }
  if (Buffer.byteLength(link) > 100) throw Error('tar: link target too long for ustar: ' + link);
  put(name, 0, 100); octal(mode, 100, 8); octal(0, 108, 8); octal(0, 116, 8);
  octal(size, 124, 12); octal(epoch, 136, 12); h.fill(' ', 148, 156);
  put(type, 156, 1); put(link, 157, 100); put('ustar\0' + '00', 257, 8);
  put('root', 265, 32); put('root', 297, 32); put(prefix, 345, 155);
  let sum = 0;
  for (const byte of h) sum += byte;
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return h;
}
// gzip with a fixed header (no time, no name, Unix as the OS byte) around one deflate stream.
function writeTarGz(file, entries, { epoch }) {
  const parts = [];
  for (const entry of sorted(entries)) {
    if (entry.directory) parts.push(tarHeader({ name: entry.name + '/', mode: entry.mode, type: '5', epoch }));
    else if (entry.link) parts.push(tarHeader({ name: entry.name, mode: 0o777, type: '2', link: entry.link, epoch }));
    else {
      const data = contents(entry);
      parts.push(tarHeader({ name: entry.name, mode: entry.mode, size: data.length, epoch }), data);
      if (data.length % 512) parts.push(Buffer.alloc(512 - (data.length % 512)));
    }
  }
  parts.push(Buffer.alloc(1024));
  const tar = Buffer.concat(parts);
  const trailer = Buffer.alloc(8);
  trailer.writeUInt32LE(zlib.crc32(tar), 0);
  trailer.writeUInt32LE(tar.length % 2 ** 32, 4);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 2, 3]), zlib.deflateRawSync(tar, { level: 9 }), trailer]));
}
// Reads a tar.gz written above (ustar, no PAX): for tests and for inspecting a package.
function readTarGz(buffer) {
  const tar = zlib.gunzipSync(buffer);
  const entries = [];
  const text = (at, length) => tar.toString('utf8', at, at + length).replace(/\0.*$/s, '');
  // The archive ends at a block of zeros (a header always has its checksum and magic set).
  const empty = (at) => tar.subarray(at, at + 512).every((byte) => byte === 0);
  for (let at = 0; at + 512 <= tar.length && !empty(at);) {
    const prefix = text(at + 345, 155);
    const name = (prefix ? prefix + '/' : '') + text(at, 100);
    const size = parseInt(text(at + 124, 12), 8);
    const type = text(at + 156, 1);
    const mode = parseInt(text(at + 100, 8), 8);
    at += 512;
    if (type === '5') entries.push({ name: name.replace(/\/$/, ''), directory: true, mode });
    else if (type === '2') entries.push({ name, link: text(at - 512 + 157, 100), mode });
    else entries.push({ name, mode, data: tar.subarray(at, at + size) });
    at += Math.ceil(size / 512) * 512;
  }
  return entries;
}

module.exports = { readTree, writeZip, readZip, extractZip, writeTarGz, readTarGz };
