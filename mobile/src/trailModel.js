// Phone trail screens (CM1-CM5): the logic, with no React Native imports so it
// runs in Node tests (mobile/test/trail-flow.test.js). Built on the shared
// core/ trail modules; core/ itself is not changed.
const TrailFile = require("../../core/trail-file");
const ResearchExport = require("../../core/research-export");
const Replay = require("../../core/replay");
const { isSensitiveUrl } = require("../../core/urls");
const ResumeNote = require("../../core/resume-note");
const TabCard = require("../../core/tab-card");

const FILE_MAX = 5 * 1024 * 1024; // same limit as desktop
const NOTE_MAX = 300;

// "2 min ago", "3 h ago", "yesterday", "Oct 27".
function ago(at, now = Date.now()) {
  if (!at) return "";
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 2 * 86400) return "yesterday";
  return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function hhmm(at) {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function dayLabel(at, now = Date.now()) {
  const d = new Date(at);
  const n = new Date(now);
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(d, n)) return "Today";
  const y = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
  if (same(d, y)) return "Yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const DEVICE = { phone: "Phone", desktop: "Desktop", tablet: "Tablet" };

// Sessions for the timeline list (CM1): newest first, each item with the
// card it points at (for the preview) and a short line under the title.
function timelineRows(snap, now = Date.now()) {
  if (!snap) return [];
  const byId = new Map(snap.cards.map((c) => [c.id, c]));
  return (snap.timeline || []).map((s) => ({
    id: s.id,
    label: `${dayLabel(s.startAt, now)} · ${DEVICE[s.device] || s.device} · ${hhmm(s.startAt)}–${hhmm(s.endAt)}`,
    items: s.items.map((it) => {
      // B155: a resume note: "Left off", with its source's site.
      if (it.resume) return { key: it.event || `${s.id}:${it.at}:r`, at: it.at, time: hhmm(it.at), title: it.title, url: it.url || "", card: null, resume: true, source: it.source || null, sub: ["Where you left off", it.url ? hostOf(it.url) : ""].filter(Boolean).join(" · "), timelineOnly: false };
      const card = it.card ? byId.get(it.card) || null : null;
      const bits = [];
      if (it.url) bits.push(hostOf(it.url));
      if (it.type === "opened" && typeof it.dwell === "number") bits.push(Replay.dwellText(it.dwell));
      if (it.timelineOnly) bits.push("timeline only");
      else if (card) bits.push(KIND_LABEL[card.kind] || "card");
      return { key: it.event || `${s.id}:${it.at}:${it.title}`, at: it.at, time: hhmm(it.at), title: it.title, url: it.url || card?.url || "", card, sub: bits.filter(Boolean).join(" · "), timelineOnly: Boolean(it.timelineOnly) };
    }),
  }));
}

function hostOf(url) {
  const m = /^[a-z]+:\/\/([^/?#:]+)/i.exec(String(url || ""));
  return m ? m[1].replace(/^www\./, "") : "";
}

const KIND_LABEL = { page: "page", video: "video", capture: "capture", report: "report", question: "question", note: "note", voice: "voice note", search: "search", media: "media", tab: "tab" };

// What a card shows: a kicker, a title and up to a few lines of text.
function cardFace(c) {
  // B156: a tab card: its page now, Open or Closed, and the pages before it.
  if (c.kind === "tab") {
    const tf = TabCard.face(c, c.history);
    const before = tf.pages.slice(1).map((p) => p.title);
    // Closed first, so a narrow card still shows it; the site last.
    return { kicker: [c.closed ? "closed tab" : "tab", tf.count, tf.host].filter(Boolean).join(" · "), title: tf.title, text: before.length ? `Before: ${before.join(" · ")}` : "", tab: tf };
  }
  const title = TrailFile.cardTitle(c);
  let text = "";
  if (c.kind === "capture") text = c.quote ? `“${c.quote}”` : "";
  else if (c.kind === "question") {
    text = c.status === "resolved" ? `Resolved${c.conclusion ? `: ${c.conclusion}` : ""}` : lastReplyText(c.replies) || "Open question";
    // B154: how many sub-points are done.
    if (c.points?.length) text = `${c.points.filter((p) => p.done).length} of ${c.points.length} sub-points done · ${text}`;
  }
  else if (c.kind === "report") text = c.text || c.excerpt || "";
  else if (c.kind === "note") text = c.title ? c.text || "" : "";
  else text = c.excerpt || c.text || (c.keywords || []).join(", ");
  const kicker = [KIND_LABEL[c.kind === "media" ? "media" : c.kind] || "card", hostOf(c.url)].filter(Boolean).join(" · ");
  return { kicker, title, text: String(text || "").replace(/\s+/g, " ").trim() };
}

// B157: a flow arrow from card a to card b (b to the right of a), as
// boxes the canvas draws: out of a's right side, across, down or up, into
// b's left side. { segs: [{ x, y, w, h }], tip: { x, y }, mid: { x, y } }, or
// null when b isn't to the right (a straight line is drawn then). t: the
// line's thickness.
function flowSegments(a, b, t = 3) {
  if (!a || !b) return null;
  const sx = a.x + a.w + 6, ex = b.x - 4;
  if (ex - sx < 24) return null;
  const sy = a.y + Math.min(a.h / 2, 60), ey = b.y + Math.min(b.h / 2, 60);
  const mx = Math.round((sx + ex) / 2);
  const h2 = t / 2;
  const segs = Math.abs(ey - sy) < 1
    ? [{ x: sx, y: sy - h2, w: ex - 10 - sx, h: t }]
    : [
        { x: sx, y: sy - h2, w: mx - sx + h2, h: t },
        { x: mx - h2, y: Math.min(sy, ey) - h2, w: t, h: Math.abs(ey - sy) + t },
        { x: mx - h2, y: ey - h2, w: ex - 10 - mx + h2, h: t },
      ];
  return { segs, tip: { x: ex, y: ey }, mid: { x: mx, y: Math.round((sy + ey) / 2) } };
}

// B126: the picture a capture took on this phone (a file address), if any.
// B134: a screenshot with a spot whose image isn't on this phone and that
// hasn't been drawn here (liveHere: its drawing is on this phone).
const needsLive = (c, liveHere = false) =>
  Boolean(((c?.kind === "media" && c.media === "screenshot") || c?.kind === "capture") && !c.removed && c.spot && /^https?:/i.test(c.url || "") && !(typeof c.shot === "string" && /^file:/.test(c.shot)) && !liveHere && c.live?.state !== "skipped");
const cardShot = (c) => (c?.kind === "capture" && typeof c.shot === "string" && /^file:/.test(c.shot) ? c.shot : "");

function lastReplyText(list) {
  let last = null;
  const walk = (l) => (l || []).forEach((r) => ((last = r), walk(r.replies)));
  walk(list);
  return last?.text || "";
}

// The area every card and group covers, in world units.
function worldBounds(snap) {
  const boxes = [...(snap?.cards || []), ...(snap?.groups || []).filter((g) => !g.suggested)].filter((b) => [b.x, b.y, b.w, b.h].every(Number.isFinite));
  if (!boxes.length) return { x: 0, y: 0, w: 600, h: 400 };
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

const Z_MIN = 0.1;
const Z_MAX = 2.5;
const clampZ = (z) => Math.min(Z_MAX, Math.max(Z_MIN, z));

// A view {x, y, z} (screen = world * z + offset) that shows the whole box.
function fitView(box, width, height, pad = 24) {
  const z = clampZ(Math.min((width - pad * 2) / Math.max(1, box.w), (height - pad * 2) / Math.max(1, box.h), 1));
  return { z, x: (width - box.w * z) / 2 - box.x * z, y: (height - box.h * z) / 2 - box.y * z };
}

// Zoom by `factor` keeping the screen point (fx, fy) still.
function zoomAt(view, factor, fx, fy) {
  const z = clampZ(view.z * factor);
  const k = z / view.z;
  return { z, x: fx - (fx - view.x) * k, y: fy - (fy - view.y) * k };
}

// Centre the screen on a world point.
function centreOn(view, wx, wy, width, height) {
  return { z: view.z, x: width / 2 - wx * view.z, y: height / 2 - wy * view.z };
}

// ---- opened files (CM3) ----

// Reads a picked file's text and opens it as a read-only trail. Returns
// { id } or { error } with a message that can be shown as is.
function openTrailText(store, text, { file = "", size } = {}) {
  if (size > FILE_MAX || String(text || "").length > FILE_MAX) return { error: "The file is too large for a trail (over 5 MB)." };
  let parsed;
  try {
    parsed = TrailFile.parseTrailMd(text);
  } catch (err) {
    return { error: err.message };
  }
  const data = store.importFile(parsed, { file, current: false });
  return { id: data.trail.id };
}

// Replay for a trail: the steps with captions, and what is on the canvas at
// step i.
function replayFor(store, id) {
  const snap = store.snapshot(id);
  if (!snap) return { steps: [], shownAt: () => null };
  const steps = Replay.replaySteps(snap, store.events(id));
  return { steps, shownAt: (i) => (steps.length ? Replay.shownAt(steps, Math.max(0, Math.min(i, steps.length - 1))) : null) };
}

// Save as new trail: an editable copy named "<name> · <sender>".
function saveAsNew(store, id) {
  const d = store.get(id);
  if (!d?.trail.readonly) return null;
  return store.saveAsNew(id).trail.id;
}

// ---- sharing (CM4, CM5) ----

function safeFileName(name) {
  return `${String(name || "Trail").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Trail"}.trail.md`;
}

// What goes in the file, for the share sheet's summary.
function shareSummary(snap) {
  const cards = (snap?.cards || []).filter((c) => !(c.url && isSensitiveUrl(c.url)));
  const items = (snap?.timeline || []).flatMap((s) => s.items).filter((i) => i.type === "opened" && !(i.url && isSensitiveUrl(i.url)));
  return {
    cards: cards.length,
    groups: (snap?.groups || []).filter((g) => !g.suggested).length,
    links: (snap?.lines || []).filter((l) => l.kind !== "suggested").length,
    timeline: items.length,
    timelineOnly: items.filter((i) => i.timelineOnly).length,
    startChoices: cards.map((c) => ({ id: c.id, title: TrailFile.cardTitle(c) })),
  };
}

// The file text. opts: { by, note, startHere, timeline (true) }.
function shareText(store, id, { by = "", note = "", startHere = "", timeline = true, at } = {}) {
  const snap = store.snapshot(id);
  if (!snap) return null;
  const d = snap.trail;
  return TrailFile.toTrailMd(snap, {
    by: by || (d.readonly ? d.from : ""),
    at: at ?? Date.now(),
    note: String(note || "").slice(0, NOTE_MAX),
    startHere: startHere || "",
    timeline: timeline !== false,
  });
}

// ---- the media library on the phone (B151) ----
// Pictures, videos and recordings kept on this phone, from every trail,
// newest first: a capture's picture and an offline item's file.
function allMedia(store) {
  const out = [];
  for (const t of store.list()) {
    const snap = store.snapshot(t.id);
    for (const c of snap?.cards || []) {
      if (c.removed || (c.url && isSensitiveUrl(c.url))) continue;
      const uri = cardShot(c) || (c.kind === "media" && /^file:/.test(c.localFile || "") ? c.localFile : "");
      if (!uri) continue;
      out.push({ trail: t.id, trailName: t.name || "Trail", card: c.id, title: c.title || (c.kind === "capture" ? "Screenshot" : "Item"), uri, kind: c.kind === "media" ? c.media || "image" : "image", at: c.placedAt || c.at || 0 });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}
// Trails to pick up on the entry screen: those with cards, newest first.
function pickUpTrails(store) {
  return store
    .list()
    .filter((t) => t.cards > 0 || t.resume?.text) // B155: or a resume note
    .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
}

// B155: the trail's resume note for the header, or null: { text, ago, url,
// title }. Read-only (opened) trails have none.
function resumeOf(snap, now = Date.now()) {
  const r = snap?.trail?.resume;
  if (!r?.text || snap.trail.readonly) return null;
  return { text: r.text, at: r.at, ago: ago(r.at, now), url: r.url || "", title: r.title || "", card: r.card || "" };
}
// The cards a note can point back to, newest first.
function resumeSources(snap) {
  return ResumeNote.sources(snap?.cards || [], { isSensitive: isSensitiveUrl });
}

// ---- exports for other tools (B148) ----
// The files on this phone a trail's cards can carry: a capture's picture and
// an offline item's photo or scan (file addresses only).
function exportMedia(snap) {
  const out = [];
  for (const c of snap?.cards || []) {
    if (c.removed || (c.url && isSensitiveUrl(c.url))) continue;
    const file = cardShot(c) || (c.kind === "media" && /^file:/.test(c.localFile || "") ? c.localFile : "");
    if (file) out.push({ card: c.id, what: "file", file });
  }
  return out;
}
// The export (core/research-export.js), with the same choices as the trail
// file. media: true adds this phone's files (only when ticked).
function exportFiles(store, id, format, { by = "", note = "", startHere = "", timeline = true, media = false, at } = {}) {
  const snap = store.snapshot(id);
  if (!snap) return null;
  const d = snap.trail;
  return ResearchExport.exportTrail(snap, format, {
    by: by || (d.readonly ? d.from : ""),
    at: at ?? Date.now(),
    note: String(note || "").slice(0, NOTE_MAX),
    startHere: startHere || "",
    timeline: timeline !== false,
    media: media ? exportMedia(snap) : [],
  });
}
const EXPORT_FORMATS = Object.entries(ResearchExport.FORMATS).map(([id, f]) => ({ id, label: f.label, help: f.help }));

function sizeText(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const byteLength = (text) => {
  let n = 0;
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
};

module.exports = { flowSegments, needsLive, cardShot,
  allMedia,
  pickUpTrails,
  resumeOf,
  resumeSources,
  ResumeNote,
  exportMedia,
  exportFiles,
  EXPORT_FORMATS,
  FILE_MAX,
  NOTE_MAX,
  ago,
  hhmm,
  dayLabel,
  hostOf,
  timelineRows,
  cardFace,
  worldBounds,
  fitView,
  zoomAt,
  centreOn,
  clampZ,
  openTrailText,
  replayFor,
  saveAsNew,
  safeFileName,
  shareSummary,
  shareText,
  sizeText,
  byteLength,
};
