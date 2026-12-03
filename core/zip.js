// A small ZIP writer and reader (B135), for trail packages. Deflate through
// Node's zlib; files that are already compressed (JPEG, PNG, video, audio)
// are stored as they are. Reading checks every name and size first, so a
// package can't write outside its folder or unpack to something huge.
// No Electron or DOM imports.

const zlib = require("zlib");

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const STORED_EXT = /\.(jpe?g|png|gif|webp|mp4|m4v|mov|webm|m4a|mp3|aac|ogg|opus|zip)$/i;

// A safe entry name: relative, forward slashes, no "..", no drive letters,
// printable, at most 255 characters.
function safeName(name) {
  const n = String(name || "");
  if (!n || n.length > 255 || /[\\\u0000-\u001f:]/.test(n) || n.startsWith("/")) return false;
  return n.split("/").every((p) => p && p !== "." && p !== "..");
}

// Dates in the ZIP's own format (local time, 2-second steps).
function dosTime(d) {
  return ((d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)) & 0xffff;
}
function dosDate(d) {
  return (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
}

// entries: [{ name, data: Buffer|string }] → Buffer
function writeZip(entries, { at = new Date() } = {}) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const seen = new Set();
  for (const e of entries) {
    if (!safeName(e.name)) throw new Error(`Bad name in package: ${e.name}`);
    if (seen.has(e.name)) throw new Error(`Twice in package: ${e.name}`);
    seen.add(e.name);
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data), "utf8");
    const store = STORED_EXT.test(e.name) || data.length < 64;
    const body = store ? data : zlib.deflateRawSync(data, { level: 9 });
    const method = store || body.length >= data.length ? 0 : 8;
    const out = method === 0 ? data : body;
    const name = Buffer.from(e.name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime(at), 10);
    local.writeUInt16LE(dosDate(at), 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(out.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, out);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime(at), 12);
    central.writeUInt16LE(dosDate(at), 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(out.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + out.length;
    if (offset > 0xffffffff) throw new Error("The package is too large (over 4 GB).");
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(seen.size, 8);
  end.writeUInt16LE(seen.size, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// buf → [{ name, data }]. Limits: maxEntries, maxEntry (bytes, unpacked),
// maxTotal (bytes, unpacked). Folders are skipped. Throws on anything odd.
function readZip(buf, { maxEntries = 5000, maxEntry = 200 * 1024 * 1024, maxTotal = 1024 * 1024 * 1024 } = {}) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error("This is not a ZIP file.");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("This is not a ZIP file.");
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdAt = buf.readUInt32LE(eocd + 16);
  if (count > maxEntries) throw new Error("The package has too many files.");
  if (cdAt + cdSize > eocd) throw new Error("The package is damaged.");
  const out = [];
  let p = cdAt;
  let total = 0;
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error("The package is damaged.");
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const at = buf.readUInt32LE(p + 42);
    const name = buf.toString(flags & 0x0800 ? "utf8" : "latin1", p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    if (name.endsWith("/")) continue;
    if (!safeName(name)) throw new Error(`The package has a file it may not: ${name}`);
    if (seen.has(name)) throw new Error(`The package has ${name} twice.`);
    seen.add(name);
    if (flags & 1) throw new Error("The package is encrypted.");
    if (method !== 0 && method !== 8) throw new Error("The package uses a kind of compression NODE doesn't read.");
    if (size > maxEntry) throw new Error(`${name} is too large.`);
    total += size;
    if (total > maxTotal) throw new Error("The package unpacks to too much.");
    if (at + 30 > buf.length || buf.readUInt32LE(at) !== 0x04034b50) throw new Error("The package is damaged.");
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    if (start + csize > buf.length) throw new Error("The package is damaged.");
    const raw = buf.subarray(start, start + csize);
    const data = method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw, { maxOutputLength: Math.max(size, 1) });
    if (data.length !== size || crc32(data) !== crc) throw new Error(`${name} is damaged.`);
    out.push({ name, data });
  }
  return out;
}

module.exports = { writeZip, readZip, crc32, safeName };
