// A key for "the same page" in address suggestions, so one page visited many
// times shows once (Sven, 2026-12-20: Google Maps and Brave pages repeated,
// since each visit's address differs a little, e.g. "+" or "%20", or extra
// map parameters). Same site and same title: the same page. Without a title:
// the address with its query decoded and spaces written one way.
function visitKey(url, title = "") {
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch (_) {}
  const t = String(title || "").trim().toLowerCase();
  if (host && t && t !== String(url).toLowerCase()) return `${host}|${t}`;
  let u = String(url || "");
  try {
    u = decodeURIComponent(u.replace(/\+/g, " "));
  } catch (_) {}
  return u.replace(/\s+/g, " ").replace(/\/$/, "").toLowerCase();
}

// Keeps the first row for each page, up to max rows.
function uniqueVisits(rows, max = Infinity) {
  const seen = new Set();
  const out = [];
  for (const r of rows || []) {
    const k = visitKey(r.url, r.title);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
    if (out.length >= max) break;
  }
  return out;
}

module.exports = { visitKey, uniqueVisits };
