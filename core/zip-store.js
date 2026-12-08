// A ZIP writer with no compression and no Node imports (B148), so the phone
// app can build an export too. Plain bytes (Uint8Array) only; text is UTF-8.
// core/zip.js uses the same checks and adds compression on the desktop.
// No Electron or DOM imports.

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

// UTF-8 without TextEncoder, so it runs anywhere.
function utf8(s) {
  const str = String(s);
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const d = str.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}
const bytesOf = (data) => (data instanceof Uint8Array ? data : utf8(data ?? ""));

// entries: [{ name, data: Uint8Array | string }] → Uint8Array (stored, not
// compressed).
function storeZip(entries, { at = new Date() } = {}) {
  const parts = [];
  const centrals = [];
  let offset = 0;
  const seen = new Set();
  const t = dosTime(at);
  const d = dosDate(at);
  for (const e of entries) {
    if (!safeName(e.name)) throw new Error(`Bad name in package: ${e.name}`);
    if (seen.has(e.name)) throw new Error(`Twice in package: ${e.name}`);
    seen.add(e.name);
    const data = bytesOf(e.data);
    const name = utf8(e.name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true);
    local.setUint16(10, t, true);
    local.setUint16(12, d, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint16(10, 0, true);
    central.setUint16(12, t, true);
    central.setUint16(14, d, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    centrals.push(new Uint8Array(central.buffer), name);
    offset += 30 + name.length + data.length;
    if (offset > 0xffffffff) throw new Error("The package is too large (over 4 GB).");
  }
  const cdSize = centrals.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, seen.size, true);
  end.setUint16(10, seen.size, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let p = 0;
  for (const a of all) {
    out.set(a, p);
    p += a.length;
  }
  return out;
}

module.exports = { storeZip, crc32, safeName, utf8 };
