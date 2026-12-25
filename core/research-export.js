// Trails exported for the tools researchers already use (B148): Obsidian
// and Logseq (a folder of linked notes), Zotero (RIS with notes and files),
// Notion (Markdown and CSV, for "Import → Markdown & CSV") and spreadsheets
// (CSV for Excel, R, NVivo and ATLAS.ti).
//
// exportTrail(snap, format, options) returns the files to put in one .zip:
// text files, and the media files the caller has to add (screenshots,
// images, recordings and page pictures, only when the person ticked them).
// The same rules as the trail file: no removed cards, no sign-in, account or
// payment pages (B66), addresses without private tokens or tracking codes.
// No Electron or DOM imports; the desktop and the phone both use this.

const TF = require("./trail-file");
const Prov = require("./provenance");
const { MARKS } = require("./trail");

const FORMATS = {
  obsidian: { label: "Obsidian or Logseq", help: "A folder of linked notes: one note per card, an index note for the trail, and its files. Unzip it into your vault (for Logseq, into pages/)." },
  zotero: { label: "Zotero", help: "A RIS file with every source, its notes and its files. Unzip it, then in Zotero choose File → Import and pick the .ris file." },
  notion: { label: "Notion", help: "A page for the trail and a database of its cards. In Notion choose Import → Markdown & CSV and pick the .zip." },
  csv: { label: "Spreadsheet (CSV)", help: "Cards, links and the timeline as three CSV files, for Excel, Google Sheets, R, NVivo or ATLAS.ti." },
};
const isFormat = (f) => Object.prototype.hasOwnProperty.call(FORMATS, f);

// ---- Small helpers ----
const oneLine = (t) => String(t ?? "").replace(/\s*\n\s*/g, " ").trim();
const two = (n) => String(n).padStart(2, "0");
// "2026-12-07 14:05" in local time, or "".
function when(ms) {
  if (!ms || !Number.isFinite(new Date(ms).getTime())) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}
const dayOf = (ms) => when(ms).slice(0, 10);
const clock = (s) => `${Math.floor((s || 0) / 60)}:${two(Math.floor((s || 0) % 60))}`;
// A file or note name every system accepts: no / \ : * ? " < > | # ^ [ ],
// no control characters, no leading dot, at most 80 characters.
function fileSafe(name, fallback = "Untitled") {
  const s = oneLine(name).replace(/[\\/:*?"<>|#^[\]\u0000-\u001f\u201c\u201d]+/g, " ").replace(/\s+/g, " ").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 80).trim();
  return s || fallback;
}
// Names made unique: "Note", "Note 2", "Note 3" (ignoring case, as macOS and
// Windows do).
function namer() {
  const used = new Set();
  return (name) => {
    let n = name;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = `${name} ${i}`;
    used.add(n.toLowerCase());
    return n;
  };
}
const extOf = (name) => (String(name || "").match(/\.([a-z0-9]{2,5})$/i) || [])[1]?.toLowerCase() || "";
const MEDIA_EXT = new Set(["jpg", "jpeg", "png", "webp", "gif", "mp4", "m4v", "mov", "webm", "m4a", "mp3", "aac", "ogg", "opus", "wav", "pdf"]);
const IMAGE_EXT = new Set(["jpg", "jpeg", "png", "webp", "gif"]);
const MEDIA_WORD = { image: "Image", screenshot: "Screenshot", video: "Video", audio: "Audio" };
const KIND_WORD = { page: "Page", video: "Video", search: "Search", tab: "Tab", moment: "Moment", capture: "Capture", report: "Report", question: "Question", note: "Note", voice: "Voice note", media: "Media" };
const personText = (a) => (a.literal ? a.literal : [a.given, a.family].filter(Boolean).join(" "));
const authorsText = (cite) => (cite?.authors || []).map(personText).join("; ");

// ---- The trail, as every format reads it ----
// The cards that may leave (as in the trail file), each with its group, its
// links and its files.
function prepare(snap, { media = [] } = {}) {
  const cards = (snap.cards || []).filter(TF.sendable).map(TF.forFile);
  const byId = new Map(cards.map((c) => [c.id, c]));
  const groups = (snap.groups || []).filter((g) => !g.suggested);
  const groupOf = new Map();
  for (const g of groups) for (const c of cards) if (!groupOf.has(c.id) && TF.inGroup(c, g)) groupOf.set(c.id, oneLine(g.label) || "New group");
  const links = (snap.lines || []).filter((l) => l.kind !== "suggested" && byId.has(l.from) && byId.has(l.to)).map((l) => ({ from: l.from, to: l.to, label: TF.linkLabel(l) }));
  // Files: only for cards that go out, and only kinds a reader can open.
  const files = new Map(); // card id → [{ what, path }]
  const want = [];
  for (const m of media) {
    const c = byId.get(m.card);
    const ext = extOf(m.file || (m.ext ? `x.${m.ext}` : ""));
    if (!c || !MEDIA_EXT.has(ext)) continue;
    const path = `media/${fileSafe(`${TF.cardTitle(c)}`, "file").slice(0, 50)}-${String(c.id).replace(/[^A-Za-z0-9-]/g, "").slice(-8)}-${m.what === "picture" ? "picture" : "file"}.${ext}`;
    if (want.some((w) => w.path === path)) continue;
    want.push({ card: c.id, what: m.what === "picture" ? "picture" : "file", path });
    (files.get(c.id) || files.set(c.id, []).get(c.id)).push({ what: m.what === "picture" ? "picture" : "file", path });
  }
  const order = [...cards].sort((a, b) => (groups.findIndex((g) => oneLine(g.label) === groupOf.get(a.id)) + 1 || 1e9) - (groups.findIndex((g) => oneLine(g.label) === groupOf.get(b.id)) + 1 || 1e9) || (a.placedAt || a.at || 0) - (b.placedAt || b.at || 0));
  return { trail: snap.trail || {}, cards: order, byId, groups, groupOf, links, files, want, timeline: snap.timeline || [] };
}

// What a card says, as plain lines for a reader (not the trail file's own
// lines, which NODE reads back).
function describe(c) {
  const out = [];
  const cite = c.cite || null;
  switch (c.kind) {
    case "page":
      if (c.excerpt) out.push(oneLine(c.excerpt));
      break;
    case "video":
      if (c.savedText) out.push(oneLine(c.savedText));
      else if (c.savedAt || c.duration) out.push(`Saved at ${c.savedAt || "0:00"} of ${c.duration || "?"}`);
      break;
    case "moment":
      out.push(`Moment ${clock(c.a)}–${clock(c.b)}`);
      if (c.transcript) out.push(`“${oneLine(c.transcript)}”`);
      break;
    case "search":
      if (c.query) out.push(`Search: ${oneLine(c.query)}`);
      break;
    case "capture":
      if (c.quote) out.push(`“${oneLine(c.quote)}”`);
      else out.push(c.captureKind === "shot" ? "Screenshot" : "Capture");
      if (c.url) out.push(`Captured from ${c.title ? `${oneLine(c.title)} (${c.url})` : c.url}`);
      break;
    case "report":
      if (c.excerpt) out.push(oneLine(c.excerpt));
      out.push(`AI-assisted report · ${(c.sources || []).length} sources`);
      for (const s of c.sources || []) {
        const u = typeof s === "string" ? s : s?.url;
        const clean = u && TF.sendable({ url: u, kind: "page" }) ? TF.cleanUrl(u) : "";
        if (clean) out.push(`- ${typeof s === "object" && s.title ? `${oneLine(s.title)}: ` : ""}${clean}`);
      }
      break;
    case "question": {
      out.push(`Status: ${c.status === "resolved" ? "resolved" : "open"}${c.review === "sourced" || c.review === "verified" ? ` · ${c.review}` : ""}`);
      if (c.status === "resolved" && c.conclusion) out.push(`Conclusion: ${oneLine(c.conclusion)}`);
      const walk = (list, depth) => (list || []).forEach((r) => {
        out.push(`${"  ".repeat(depth)}- ${r.by ? `${oneLine(r.by)}: ` : ""}${oneLine(r.text)}`);
        walk(r.replies, depth + 1);
      });
      walk(c.replies, 0);
      // B154: sub-points as a task list (Obsidian and Notion show checkboxes).
      for (const p of c.points || []) out.push(`- [${p.done ? "x" : " "}] ${oneLine(p.text)}`);
      break;
    }
    case "note":
      if (c.text) out.push(...String(c.text).split(/\n+/).map((l) => l.trim()).filter(Boolean));
      if (c.author || c.at) out.push(`— ${[oneLine(c.author), dayOf(c.at)].filter(Boolean).join(" · ")}`);
      break;
    case "voice":
      out.push(c.text ? oneLine(c.text) : "Voice note (the recording stayed on the sender's device)");
      break;
    case "media":
      if (c.url) out.push(`From ${c.url}`);
      if (TF.archiveLine(c.archive)) out.push(TF.archiveLine(c.archive));
      break;
  }
  if (c.keywords?.length) out.push(`Keywords: ${c.keywords.map(oneLine).join(", ")}`);
  const via = c.kind === "page" ? Prov.viaText(c.via, c.played) : "";
  if (via) out.push(`Reached: ${via}`);
  if (cite) {
    if (authorsText(cite)) out.push(`Authors: ${authorsText(cite)}`);
    if (cite.date) out.push(`Published: ${cite.date}`);
    if (cite.container) out.push(`In: ${oneLine(cite.container)}`);
    if (cite.doi) out.push(`DOI: ${cite.doi}`);
  }
  if (c.mark && MARKS[c.mark]) out.push(`Reason: ${MARKS[c.mark]}`);
  return out;
}

// The columns every table export shares.
function cardRow(p, c) {
  const cite = c.cite || {};
  const media = (p.files.get(c.id) || []).map((f) => f.path).join("; ");
  const text = c.kind === "note" ? oneLine(c.text) : c.kind === "capture" ? oneLine(c.quote) : c.kind === "voice" ? oneLine(c.text) : c.kind === "question" ? oneLine(c.conclusion) : oneLine(c.excerpt || c.savedText || c.transcript);
  return {
    id: c.id,
    title: TF.cardTitle(c),
    kind: c.kind === "media" ? (MEDIA_WORD[c.media] || "Image").toLowerCase() : c.kind,
    group: p.groupOf.get(c.id) || "",
    url: c.url || "",
    text,
    status: c.kind === "question" ? (c.status === "resolved" ? "resolved" : "open") : "",
    review: c.kind === "question" && (c.review === "sourced" || c.review === "verified") ? c.review : "",
    reason: c.mark && MARKS[c.mark] ? MARKS[c.mark] : "",
    keywords: (c.keywords || []).map(oneLine).join("; "),
    authors: authorsText(cite),
    published: cite.date || "",
    container: oneLine(cite.container),
    doi: cite.doi || "",
    archive: TF.archiveLine(c.archive).replace(/^Archive:\s*/, ""),
    added: when(c.placedAt || c.at || c.time),
    links: p.links.filter((l) => l.from === c.id || l.to === c.id).map((l) => (l.from === c.id ? `→ ${TF.cardTitle(p.byId.get(l.to))} (${l.label})` : `← ${TF.cardTitle(p.byId.get(l.from))} (${l.label})`)).join("; "),
    media,
  };
}

// Timeline rows: one per page opened, capture, question, report or note,
// leaving out sign-in and payment pages.
function timelineRows(p) {
  const rows = [];
  for (const s of p.timeline) {
    for (const it of s.items || []) {
      if (it.resume) continue; // B155: the resume note is private
      if (it.url && !TF.sendable({ url: it.url, kind: "page" })) continue;
      const c = it.card && p.byId.get(it.card);
      const title = c ? TF.cardTitle(c) : oneLine(it.title);
      if (!title && !it.url) continue;
      rows.push({
        session: when(s.startAt),
        device: s.device || "desktop",
        at: when(it.at),
        event: it.type || "",
        title,
        url: it.url ? TF.cleanUrl(it.url) || "" : "",
        card: c ? c.id : "",
        timeline_only: c ? "" : "yes",
        reached: Prov.viaText(it.via, it.played) || "",
        seconds_on_page: typeof it.dwell === "number" ? String(Math.round(it.dwell / 1000)) : "",
        reason: it.mark && MARKS[it.mark] ? MARKS[it.mark] : "",
      });
    }
  }
  return rows;
}

// ---- CSV ----
const csvCell = (v) => {
  let s = String(v ?? "");
  // A cell that starts like a formula is read as text (no formula injection).
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
// UTF-8 with a byte-order mark, so Excel reads accents and emoji.
function toCsv(rows, columns) {
  return `﻿${[columns.join(","), ...rows.map((r) => columns.map((k) => csvCell(r[k])).join(","))].join("\r\n")}\r\n`;
}
const CARD_COLUMNS = ["id", "title", "kind", "group", "url", "text", "status", "review", "reason", "keywords", "authors", "published", "container", "doi", "archive", "added", "links", "media"];
const LINK_COLUMNS = ["from_id", "from_title", "to_id", "to_title", "label"];
const TIMELINE_COLUMNS = ["session", "device", "at", "event", "title", "url", "card", "timeline_only", "reached", "seconds_on_page", "reason"];

function csvFiles(p) {
  return [
    { path: "cards.csv", text: toCsv(p.cards.map((c) => cardRow(p, c)), CARD_COLUMNS) },
    { path: "links.csv", text: toCsv(p.links.map((l) => ({ from_id: l.from, from_title: TF.cardTitle(p.byId.get(l.from)), to_id: l.to, to_title: TF.cardTitle(p.byId.get(l.to)), label: l.label })), LINK_COLUMNS) },
    { path: "timeline.csv", text: toCsv(timelineRows(p), TIMELINE_COLUMNS) },
  ];
}

// ---- Obsidian and Logseq ----
// YAML values quoted when needed.
const yaml = (v) => (/^[A-Za-z0-9 _.,/@()-]*$/.test(v) && !/^[\s-]|\s$/.test(v) && v !== "" && !/^(true|false|yes|no|null|~)$/i.test(v) && !/^\d/.test(v) ? v : JSON.stringify(v));
// Text that would turn into a link or a tag in a note, kept as text.
const noteText = (t) => String(t).replace(/\[\[/g, "[ [").replace(/(^|\s)#(?=\w)/g, "$1#​");

function obsidianFiles(p, { by, at, note, startHere, timeline }) {
  const name = namer();
  const trailName = fileSafe(p.trail.name, "Trail");
  const index = name(trailName);
  const noteOf = new Map(p.cards.map((c) => [c.id, name(fileSafe(TF.cardTitle(c), KIND_WORD[c.kind] || "Card"))]));
  const link = (id) => `[[${noteOf.get(id)}]]`;
  const files = [];
  for (const c of p.cards) {
    const fm = ["---", `node-id: ${yaml(c.id)}`, `node-kind: ${yaml(c.kind === "media" ? (MEDIA_WORD[c.media] || "Image").toLowerCase() : c.kind)}`, `trail: ${yaml(`[[${index}]]`)}`];
    if (p.groupOf.get(c.id)) fm.push(`group: ${yaml(p.groupOf.get(c.id))}`);
    if (c.url) fm.push(`url: ${yaml(c.url)}`);
    if (c.cite?.authors?.length) fm.push("authors:", ...c.cite.authors.map((a) => `  - ${yaml(personText(a))}`));
    if (c.cite?.date) fm.push(`published: ${yaml(c.cite.date)}`);
    if (c.cite?.doi) fm.push(`doi: ${yaml(c.cite.doi)}`);
    if (c.kind === "question") fm.push(`status: ${c.status === "resolved" ? "resolved" : "open"}`);
    if (c.mark && MARKS[c.mark]) fm.push(`reason: ${yaml(MARKS[c.mark])}`);
    if (when(c.placedAt || c.at || c.time)) fm.push(`added: ${yaml(when(c.placedAt || c.at || c.time))}`);
    fm.push("tags:", "  - node-trail", "---");
    const body = [`# ${noteText(TF.cardTitle(c))}`, ""];
    if (c.url) body.push(`[Open the page](${c.url})`, "");
    for (const l of describe(c)) body.push(noteText(l));
    for (const f of p.files.get(c.id) || []) body.push("", IMAGE_EXT.has(extOf(f.path)) ? `![[${f.path}]]` : `[[${f.path}]]`);
    const out = p.links.filter((l) => l.from === c.id).map((l) => `- ${l.label} → ${link(l.to)}`);
    const inn = p.links.filter((l) => l.to === c.id).map((l) => `- ${link(l.from)} → ${l.label}`);
    if (out.length || inn.length) body.push("", "## Links", "", ...out, ...inn);
    files.push({ path: `${noteOf.get(c.id)}.md`, text: `${fm.join("\n")}\n${body.join("\n")}\n` });
  }
  const L = ["---", "node-trail: export", `exported-by: ${yaml(oneLine(by) || "Someone")}`, `exported-at: ${yaml(when(at))}`, "tags:", "  - node-trail", "---", `# ${noteText(oneLine(p.trail.name) || "Trail")}`, ""];
  if (oneLine(note)) L.push(noteText(oneLine(note)), "");
  if (startHere && noteOf.has(startHere)) L.push(`**Start here:** ${link(startHere)}`, "");
  for (const g of p.groups) {
    const ids = p.cards.filter((c) => p.groupOf.get(c.id) === (oneLine(g.label) || "New group")).map((c) => c.id);
    if (ids.length) L.push(`## ${noteText(oneLine(g.label) || "New group")}`, "", ...ids.map((id) => `- ${link(id)}`), "");
  }
  const loose = p.cards.filter((c) => !p.groupOf.has(c.id));
  if (loose.length) L.push(p.groups.length ? "## Not in a group" : "## Cards", "", ...loose.map((c) => `- ${link(c.id)}`), "");
  if (p.links.length) L.push("## Links", "", ...p.links.map((l) => `- ${link(l.from)} → ${link(l.to)} · ${l.label}`), "");
  if (timeline) {
    const rows = timelineRows(p);
    if (rows.length) L.push("## Timeline", "", ...rows.map((r) => `- ${r.at} · ${r.device} · ${r.card ? link(r.card) : noteText(r.title)}${r.card ? "" : " (timeline only)"}${r.reason ? ` · ${r.reason}` : ""}`), "");
  }
  files.unshift({ path: `${index}.md`, text: `${L.join("\n")}\n` });
  return files;
}

// ---- Notion ----
// Notion's importer turns the .md into a page and the .csv into a database;
// images the page names by relative path come in with it.
function notionFiles(p, { by, at, note, startHere, timeline }) {
  const trailName = fileSafe(p.trail.name, "Trail");
  const L = [`# ${oneLine(p.trail.name) || "Trail"}`, "", `Exported from NODE by ${oneLine(by) || "Someone"} on ${dayOf(at)}.`, ""];
  if (oneLine(note)) L.push(`> ${oneLine(note)}`, "");
  const start = startHere && p.byId.get(startHere);
  if (start) L.push(`**Start here:** ${TF.cardTitle(start)}`, "");
  L.push(`The database “${trailName} cards” lists every card with its group, link, authors and reason.`, "");
  const section = (title, list) => {
    if (!list.length) return;
    L.push(`## ${title}`, "");
    for (const c of list) {
      L.push(`### ${c.url ? `[${TF.cardTitle(c).replace(/[[\]]/g, "")}](${c.url})` : TF.cardTitle(c)}`, "");
      for (const l of describe(c)) L.push(l.startsWith("- ") || l.startsWith("  - ") ? l : `${l}  `);
      for (const f of p.files.get(c.id) || []) L.push("", IMAGE_EXT.has(extOf(f.path)) ? `![${TF.cardTitle(c).replace(/[[\]]/g, "")}](${encodeURI(f.path)})` : `[${f.what === "picture" ? "Page picture" : "File"}](${encodeURI(f.path)})`);
      L.push("");
    }
  };
  for (const g of p.groups) section(oneLine(g.label) || "New group", p.cards.filter((c) => p.groupOf.get(c.id) === (oneLine(g.label) || "New group")));
  section(p.groups.length ? "Not in a group" : "Cards", p.cards.filter((c) => !p.groupOf.has(c.id)));
  if (p.links.length) L.push("## Links", "", ...p.links.map((l) => `- ${TF.cardTitle(p.byId.get(l.from))} → ${TF.cardTitle(p.byId.get(l.to))} · ${l.label}`), "");
  if (timeline) {
    const rows = timelineRows(p);
    if (rows.length) L.push("## Timeline", "", ...rows.map((r) => `- ${r.at} · ${r.device} · ${r.title}${r.card ? "" : " (timeline only)"}`), "");
  }
  const NOTION_COLUMNS = ["title", "kind", "group", "url", "text", "status", "reason", "authors", "published", "container", "doi", "archive", "keywords", "added", "links"];
  const rows = p.cards.map((c) => cardRow(p, c));
  // Notion uses the first column as each row's name.
  return [
    { path: `${trailName}.md`, text: `${L.join("\n")}\n` },
    { path: `${trailName} cards.csv`, text: toCsv(rows, NOTION_COLUMNS).replace(/^﻿/, "") },
  ];
}

// ---- Zotero (RIS) ----
const RIS_TYPE = { "article-journal": "JOUR", "article-newspaper": "NEWS", "article-magazine": "MGZN", "paper-conference": "CPAPER", "post-weblog": "BLOG", webpage: "ELEC", report: "RPRT", thesis: "THES", book: "BOOK", motion_picture: "VIDEO", song: "SOUND" };
const risVal = (v) => oneLine(v).slice(0, 2000);
const htmlEsc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Zotero reads N1 as a note; a little HTML keeps its lines apart.
const risNote = (title, lines) => `<p><strong>${htmlEsc(title)}</strong></p>${lines.map((l) => `<p>${htmlEsc(l)}</p>`).join("")}`;

function zoteroFiles(p, { by, at, note, timeline }) {
  const trailName = fileSafe(p.trail.name, "Trail");
  // One record per source address: pages, videos, moments and media from a
  // page. Captures, notes, questions and reports linked to a source go into
  // its notes; the rest go into one record for the trail itself.
  const records = new Map(); // url → { card, notes: [], files: [], kw: Set }
  const sourceKinds = new Set(["page", "video", "moment"]);
  for (const c of p.cards) {
    if (!c.url || !(sourceKinds.has(c.kind) || c.kind === "media" || c.kind === "capture")) continue;
    if (!records.has(c.url) && (sourceKinds.has(c.kind) || !p.cards.some((x) => x.url === c.url && sourceKinds.has(x.kind)))) records.set(c.url, { card: c, notes: [], files: [], kw: new Set() });
  }
  const trailRec = { notes: [], files: [] };
  const recOf = (c) => {
    if (c.url && records.has(c.url)) return records.get(c.url);
    // A card linked to a source (a note "on" a page, a capture from it).
    for (const l of p.links) {
      const other = l.from === c.id ? p.byId.get(l.to) : l.to === c.id ? p.byId.get(l.from) : null;
      if (other?.url && records.has(other.url)) return records.get(other.url);
    }
    if (c.kind === "note" && c.page && records.has(c.page)) return records.get(c.page);
    return null;
  };
  for (const c of p.cards) {
    const rec = recOf(c) || trailRec;
    const lines = describe(c);
    if (rec.card === c) {
      if (lines.length) rec.notes.push(risNote(`${KIND_WORD[c.kind] || "Card"} in NODE`, lines));
    } else {
      rec.notes.push(risNote(`${KIND_WORD[c.kind] || "Card"}: ${TF.cardTitle(c)}`, lines));
    }
    for (const f of p.files.get(c.id) || []) rec.files.push(f.path);
    if (rec.kw && p.groupOf.get(c.id)) rec.kw.add(p.groupOf.get(c.id));
    if (rec.kw && c.mark && MARKS[c.mark]) rec.kw.add(MARKS[c.mark]);
  }
  const R = [];
  const field = (tag, v) => {
    const s = risVal(v);
    if (s) R.push(`${tag}  - ${s}`);
  };
  for (const rec of records.values()) {
    const c = rec.card;
    const cite = c.cite || p.cards.find((x) => x.kind === "page" && x.url === c.url)?.cite || {};
    field("TY", RIS_TYPE[cite.type] || (c.kind === "video" || c.kind === "moment" ? "VIDEO" : c.kind === "media" && c.media === "audio" ? "SOUND" : "ELEC"));
    field("TI", cite.title || TF.cardTitle(c));
    for (const a of cite.authors || []) field("AU", a.literal ? a.literal : `${a.family}, ${a.given}`);
    if (cite.date) {
      field("PY", cite.date.slice(0, 4));
      const [y, m, d] = cite.date.split("-");
      field("DA", `${y}/${m || ""}/${d || ""}/`);
    }
    field("T2", cite.container);
    field("PB", cite.publisher);
    field("VL", cite.volume);
    field("IS", cite.issue);
    if (cite.pages) {
      const [sp, ep] = String(cite.pages).split(/[-–]/);
      field("SP", sp);
      field("EP", ep);
    }
    field("DO", cite.doi);
    field("UR", c.url);
    if (c.placedAt || c.at) field("Y2", dayOf(c.placedAt || c.at).replace(/-/g, "/"));
    field("KW", oneLine(p.trail.name) || "NODE trail");
    for (const k of c.keywords || []) field("KW", k);
    for (const k of rec.kw) field("KW", k);
    for (const n of rec.notes) field("N1", n);
    for (const f of rec.files) field("L1", f);
    R.push("ER  - ", "");
  }
  // The trail itself: its note, the cards with no source, the links.
  const head = [`Exported from NODE by ${oneLine(by) || "Someone"} on ${dayOf(at)}.`];
  if (oneLine(note)) head.push(oneLine(note));
  const linkLines = p.links.map((l) => `${TF.cardTitle(p.byId.get(l.from))} → ${TF.cardTitle(p.byId.get(l.to))} · ${l.label}`);
  const tl = timeline ? timelineRows(p).map((r) => `${r.at} · ${r.title}${r.card ? "" : " (timeline only)"}`) : [];
  field("TY", "GEN");
  field("TI", `${oneLine(p.trail.name) || "Trail"} (NODE trail)`);
  field("AU", oneLine(by));
  field("Y2", dayOf(at).replace(/-/g, "/"));
  field("KW", oneLine(p.trail.name) || "NODE trail");
  field("N1", risNote("About this trail", head));
  for (const n of trailRec.notes) field("N1", n);
  if (linkLines.length) field("N1", risNote("Links between cards", linkLines));
  if (tl.length) field("N1", risNote("Timeline", tl));
  for (const f of trailRec.files) field("L1", f);
  R.push("ER  - ", "");
  return [{ path: `${trailName}.ris`, text: R.join("\r\n") }];
}

// ---- One export ----
// format: "obsidian" | "zotero" | "notion" | "csv". options: { by, at (ms),
// note, startHere, timeline (default on), media: [{ card, what: "file" |
// "picture", file (a name with its extension) }] — the files the person
// ticked }. Returns { name: "<Trail> (Obsidian).zip", folder, files: [{ path,
// text }], media: [{ card, what, path }] }; every path is inside folder.
function exportTrail(snap, format, { by = "", at = Date.now(), note, startHere, timeline = true, media = [] } = {}) {
  if (!isFormat(format)) throw new Error(`NODE can't export as ${format}.`);
  const p = prepare(snap, { media });
  const opts = { by: by || p.trail.by || "", at, note: note ?? p.trail.note ?? "", startHere: startHere ?? p.trail.startHere ?? "", timeline };
  const files = format === "obsidian" ? obsidianFiles(p, opts) : format === "zotero" ? zoteroFiles(p, opts) : format === "notion" ? notionFiles(p, opts) : csvFiles(p);
  const folder = `${fileSafe(p.trail.name, "Trail")} (${{ obsidian: "Obsidian", zotero: "Zotero", notion: "Notion", csv: "CSV" }[format]})`;
  return {
    name: `${folder}.zip`,
    folder,
    files: files.map((f) => ({ path: `${folder}/${f.path}`, text: f.text })),
    media: p.want.map((m) => ({ ...m, path: `${folder}/${m.path}` })),
    cards: p.cards.length,
  };
}

module.exports = { FORMATS, isFormat, exportTrail, fileSafe, toCsv, csvCell, describe };
