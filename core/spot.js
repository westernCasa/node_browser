// Live screenshots (B134, Sven 2026-11-27): a screenshot also records where
// it was taken, its "spot": how far down the page, a quote of the text at the
// top of the screen, the screen's size, and a video's time or loop. The image
// stays on the device that took it; the spot is text, so it goes in trail
// files and sync. Another device draws the screenshot again from the live page
// at that spot, and opening the card goes back there.
// No Electron or DOM imports: the page script below runs inside the page.

const { isSensitiveUrl } = require("./urls");

const QUOTE_MAX = 160;

// A spot as stored: only known fields, numbers in range.
function cleanSpot(s) {
  if (!s || typeof s !== "object") return null;
  const num = (v, lo, hi) => (typeof v === "number" && isFinite(v) && v >= lo && v <= hi ? Math.round(v * 100) / 100 : undefined);
  const out = {
    y: num(s.y, 0, 1e7),
    pct: num(s.pct, 0, 100),
    vw: num(s.vw, 200, 10000),
    vh: num(s.vh, 200, 10000),
    t: num(s.t, 0, 1e6),
    a: num(s.a, 0, 1e6),
    b: num(s.b, 0, 1e6),
    quote: typeof s.quote === "string" ? s.quote.replace(/\s+/g, " ").trim().slice(0, QUOTE_MAX) : undefined,
  };
  if (!(out.a < out.b)) delete out.a, delete out.b;
  for (const k of Object.keys(out)) if (out[k] === undefined || out[k] === "") delete out[k];
  return Object.keys(out).length ? out : null;
}

// Run in the page: where the reader is now. Returns a spot (plain object).
function spotScript() {
  return `(() => {
    const vw = innerWidth, vh = innerHeight;
    const y = scrollY;
    const full = Math.max(document.documentElement.scrollHeight - vh, 1);
    const pct = Math.round(Math.min(100, (y / full) * 100) * 100) / 100;
    // The first block of text whose top is on screen: the quote that finds
    // this place again when the layout differs.
    let quote = "";
    const blocks = document.querySelectorAll("p, li, h1, h2, h3, h4, blockquote, td, figcaption, pre");
    for (const el of blocks) {
      const r = el.getBoundingClientRect();
      if (r.bottom < 8 || r.top > vh * 0.6 || r.height === 0) continue;
      const t = (el.innerText || "").replace(/\\s+/g, " ").trim();
      if (t.length >= 20) { quote = t.slice(0, ${QUOTE_MAX}); break; }
    }
    const out = { y, pct, vw, vh, quote };
    // The main video or audio: its time, and a loop if NODE set one (B70).
    const media = [...document.querySelectorAll("video, audio")].filter((m) => m.readyState > 0);
    const area = (v) => { const r = v.getBoundingClientRect(); return r.width * r.height; };
    const m = media.find((x) => !x.paused) || media.sort((p, q) => area(q) - area(p))[0];
    if (m && isFinite(m.currentTime)) {
      out.t = Math.round(m.currentTime * 10) / 10;
      const L = m.__nodeLoop;
      if (L && L.b > L.a) { out.a = L.a; out.b = L.b; }
    }
    return out;
  })()`;
}

// Run in the page to go back to a spot: the quote if it is there, else the
// same share of the page; then the video's time or loop. Returns "found",
// "moved" (no quote on the page: the page changed) or "none".
function goToSpotScript(spot) {
  const s = cleanSpot(spot) || {};
  return `(() => {
    const s = ${JSON.stringify(s)};
    let state = "none";
    if (s.quote) {
      const want = s.quote.slice(0, 60).toLowerCase();
      const blocks = document.querySelectorAll("p, li, h1, h2, h3, h4, blockquote, td, figcaption, pre");
      for (const el of blocks) {
        const t = (el.innerText || "").replace(/\\s+/g, " ").trim().toLowerCase();
        if (t.includes(want)) { scrollTo(0, el.getBoundingClientRect().top + scrollY - 8); state = "found"; break; }
      }
      if (state !== "found") state = "moved";
    }
    if (state !== "found") {
      if (typeof s.pct === "number") scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * s.pct / 100);
      else if (typeof s.y === "number") scrollTo(0, s.y);
    }
    const media = [...document.querySelectorAll("video, audio")];
    const m = media.sort((p, q) => q.getBoundingClientRect().width - p.getBoundingClientRect().width)[0];
    if (m && (typeof s.t === "number" || typeof s.a === "number")) {
      try { m.currentTime = typeof s.a === "number" ? s.a : s.t; } catch (e) {}
    }
    return state;
  })()`;
}

// The address to open for a spot: a YouTube or Vimeo time in the address
// itself (players read it), otherwise the page's own address.
function spotUrl(url, spot) {
  const s = cleanSpot(spot);
  const t = s && (typeof s.a === "number" ? s.a : s.t);
  if (!url || typeof t !== "number") return url || "";
  try {
    const u = new URL(url);
    const secs = Math.floor(t);
    if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) {
      u.searchParams.set("t", `${secs}s`);
      return u.toString();
    }
    if (/(^|\.)vimeo\.com$/.test(u.hostname)) {
      u.hash = `t=${secs}s`;
      return u.toString();
    }
  } catch (_) {}
  return url;
}

// Sites whose pages change all the time (maps, feeds, search results): their
// screenshots are not drawn again live; the card keeps the picture it has, or
// its text, with Open page (Sven, 2026-11-27).
const CHANGING = /(^|\.)(google\.[a-z.]+\/maps|maps\.google\.|maps\.apple\.com|bing\.com\/maps|openstreetmap\.org|waze\.com|x\.com|twitter\.com|facebook\.com|instagram\.com|tiktok\.com|threads\.net|bsky\.app|linkedin\.com\/feed|news\.google\.|reddit\.com\/?$|reddit\.com\/r\/[^/]+\/?$)|google\.[a-z.]+\/(search|maps)|bing\.com\/search|duckduckgo\.com\/(\?|html)|search\.brave\.com\/search|search\.yahoo\.com/i;
function drawLive(url) {
  if (!/^https?:/i.test(url || "") || isSensitiveUrl(url)) return false;
  let rest = url;
  try {
    const u = new URL(url);
    rest = u.hostname + u.pathname;
  } catch (_) {}
  return !CHANGING.test(rest) && !CHANGING.test(url);
}

// m:ss or h:mm:ss
function clockOf(t) {
  t = Math.max(0, Math.round(t));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
const secsOf = (txt) => String(txt).split(":").reduce((n, p) => n * 60 + Number(p), 0);

// The trail file line (doc 26): `Spot: 38% · 390×844 · 41:12 · “quote”`, or
// with a loop `40:42–41:12`.
function spotLine(spot) {
  const s = cleanSpot(spot);
  if (!s) return "";
  const parts = [];
  if (typeof s.pct === "number") parts.push(`${s.pct}%`);
  if (s.vw && s.vh) parts.push(`${s.vw}×${s.vh}`);
  if (typeof s.a === "number") parts.push(`${clockOf(s.a)}–${clockOf(s.b)}`);
  else if (typeof s.t === "number") parts.push(clockOf(s.t));
  if (s.quote) parts.push(`“${s.quote.replace(/[“”]/g, '"')}”`);
  return parts.length ? `Spot: ${parts.join(" · ")}` : "";
}
function parseSpotLine(line) {
  const m = /^Spot:\s*(.+)$/.exec(String(line || "").trim());
  if (!m) return null;
  const out = {};
  const q = /“([^”]*)”\s*$/.exec(m[1]);
  if (q) out.quote = q[1];
  const rest = q ? m[1].slice(0, q.index) : m[1];
  for (const part of rest.split("·").map((p) => p.trim()).filter(Boolean)) {
    let r;
    if ((r = /^(\d+(?:\.\d+)?)%$/.exec(part))) out.pct = Number(r[1]);
    else if ((r = /^(\d+)×(\d+)$/.exec(part))) (out.vw = Number(r[1])), (out.vh = Number(r[2]));
    else if ((r = /^([\d:]+)[–-]([\d:]+)$/.exec(part))) (out.a = secsOf(r[1])), (out.b = secsOf(r[2]));
    else if (/^\d+(:\d+)+$/.test(part)) out.t = secsOf(part);
  }
  return cleanSpot(out);
}

module.exports = { cleanSpot, spotScript, goToSpotScript, spotUrl, drawLive, spotLine, parseSpotLine };
