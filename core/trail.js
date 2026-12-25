// Trail store (B100): the data behind the trail canvas.
//
// One trail is one line of research and one tab group. It holds:
//   - trail.json: the trail's own fields, its cards, groups and lines, and the
//     data the suggestions sidebar keeps (pins, opened and hidden results,
//     reports, captures, share history). See "research" below.
//   - events.jsonl: an append-only log of what happened, one JSON object per
//     line. Cards, the timeline and Replay are built from it.
//   - view.json: where the person left the canvas (x, y, zoom, selection) and
//     the trail's open tabs. Never shared.
//   - files/: screenshots and audio. These never leave the computer.
//
// No platform imports: the storage object is passed in, as for research.js.
// Storage interface: read(name) -> string|null, write(name, text),
// list() -> names, and optionally append(name, text) and remove(name).
// Names may contain "/" (for example "t1/trail.json").

const { isSensitiveUrl, hostOf } = require("./urls");
const { cleanSpot } = require("./spot");
const Prov = require("./provenance");
const { placeInFlow } = require("./flow"); // B157: new cards go in a flow map
const Cite = require("./citations");
const NoteText = require("./note-text");
const Resume = require("./resume-note");
const TabCard = require("./tab-card");

const FORMAT = 1;
const GROUP_SIDE = 24; // group padding around its cards: sides and bottom
const GROUP_TOP = 48; // and top, where the name sits
const SESSION_GAP_MS = 30 * 60 * 1000; // a gap of more than 30 minutes starts a new session
const ENGAGED_MS = 20 * 1000; // the 20-second rule (doc 23); a starting guess
const EVENT_TYPES = new Set(["opened", "bounced", "captured", "asked", "reported", "noted", "placed", "removed", "linked", "unlinked", "grouped", "renamed", "resolved", "moved", "edited", "copied", "navigated"]); // B156: navigated, a page shown in a tab card
const CARD_KINDS = new Set(["page", "video", "capture", "report", "question", "note", "voice", "search", "media", "moment", "tab"]); // B156: tab
const LINE_KINDS = new Set(["nav", "auto", "you", "suggested"]);
// B94: "samples" (one page is a sample or example of the other) and
// "same source as" (both come from the same source).
const LINE_LABELS = new Set(["", "supports", "contradicts", "answers", "raises", "samples", "same source as", "part of"]); // B154: "part of" (a sub-question)
// Card sizes at 100% zoom, by kind (handoff: cards 240-260 px wide).
const SIZE = {
  page: [260, 200],
  video: [260, 220],
  capture: [260, 210],
  report: [260, 240],
  question: [260, 170],
  note: [260, 150],
  voice: [260, 170],
  search: [260, 140],
  media: [300, 240],
  moment: [280, 190],
  tab: TabCard.SIZE, // B156
};
// Media cards (B114): image, screenshot, video and audio from the Library.
const MEDIA_KINDS = new Set(["image", "screenshot", "video", "audio"]);
const MEDIA_SIZE = { image: [300, 240], screenshot: [300, 220], video: [320, 240], audio: [280, 130] };
// Pages that are not research reading (start pages, search results).
const NOT_READING = /wikipedia\.org\/wiki\/(Main_Page|Special:)|duckduckgo\.com\/(\?|html)|google\.[a-z.]+\/search|bing\.com\/search|search\.brave\.com\/search/i;

// The kind of media a Library file is, from its name (and "shot" for
// screenshots), or null for other files.
function mediaKindOf(name, kind = "") {
  if (kind === "shot") return "screenshot";
  const n = String(name || "");
  if (/\.(png|jpe?g|gif|webp|avif|svg|heic)$/i.test(n)) return "image";
  if (/\.(mp4|webm|ogv|mov|m4v)$/i.test(n)) return "video";
  if (/\.(mp3|m4a|wav|ogg|oga|aac|flac|opus)$/i.test(n)) return "audio";
  return null;
}

function newId() {
  return new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14) + "-" + Math.random().toString(36).slice(2, 6);
}
function shortId(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
// A stable id from text (FNV-1a), so the same old item always gets the same card id.
function hashId(prefix, ...parts) {
  let h = 0x811c9dc5;
  for (const ch of parts.join("\u0001")) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return prefix + h.toString(36);
}
// Two letters for the switcher: "Sourdough starters" -> "SS".
function monogram(name) {
  const words = String(name || "").replace(/[^\p{L}\p{N} ]+/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "+";
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase();
}
const isReading = (url) => /^https?:/i.test(url || "") && !NOT_READING.test(url) && !isSensitiveUrl(url);

// B128: a name for a new trail from its first search or first page. A search
// keeps its words; a page title loses its site name ("How to build a levain
// | King Arthur" → "How to build a levain"). At most 40 characters, cut at a
// word. "" when there is nothing worth naming it.
const NAME_MAX = 40;
const DEFAULT_NAME = /^Research \d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4}\.?$/;
function trailNameFrom(text, { title = false } = {}) {
  let t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t || /^(https?:|www\.)/i.test(t) || /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(t)) return "";
  if (title) {
    const parts = t.split(/\s+[|·•—–-]\s+/);
    if (parts.length > 1 && parts[parts.length - 1].length <= 30) parts.pop();
    t = parts.join(" - ").trim();
  }
  if (t.length > NAME_MAX) {
    const cut = t.slice(0, NAME_MAX + 1);
    const sp = cut.lastIndexOf(" ");
    t = (sp > 20 ? cut.slice(0, sp) : t.slice(0, NAME_MAX - 1)).replace(/[\s,;:.\-–—|]+$/, "") + "…";
  }
  return t.length >= 2 ? t : "";
}

function blankTrail(name, at = Date.now()) {
  const id = newId();
  const nm = String(name || "").trim().slice(0, 120) || `Research ${new Date(at).toLocaleDateString()}`;
  return {
    v: FORMAT,
    // autoName: still on its default name, so its first search or page names
    // it (B128). Trails made before B128 don't have it, and keep their names.
    trail: { id, name: nm, mono: monogram(nm), createdAt: at, lastAt: at, readonly: false, from: "", file: "", note: "", startHere: "", ...(String(name || "").trim() ? {} : { autoName: true }) },
    cards: [],
    groups: [],
    lines: [],
    // What the suggestions sidebar keeps per trail. The research:* channels
    // read and write these through the session view below.
    research: { pins: [], opened: [], dismissed: [], reports: [], captures: [], shareLog: [], agent: [], sharedId: "", extra: [], tags: [] },
  };
}
// B96: where an offline item (a photo, scan or recording of a document) is
// kept: the archive or library, box, folder and page. Short strings; empty
// ones are left out. null when nothing is given.
const ARCHIVE_FIELDS = ["archive", "box", "folder", "page"];
function cleanArchive(a) {
  if (!a || typeof a !== "object") return null;
  const out = {};
  for (const k of ARCHIVE_FIELDS) {
    const v = typeof a[k] === "string" || typeof a[k] === "number" ? String(a[k]).replace(/\s+/g, " ").trim().slice(0, 160) : "";
    if (v) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}
// B93: a thread's review state, worked out from its pages: draft (no page
// linked), sourced (a linked page), verified (a linked page has a saved copy,
// B87, on any device).
const REVIEW = { draft: "Draft", sourced: "Sourced", verified: "Verified" };
function reviewOf(pages, cards) {
  const urls = (pages || []).filter((u) => /^https?:/i.test(u || ""));
  if (!urls.length) return "draft";
  const copied = new Set((cards || []).filter((c) => c.url && c.copies?.length).map((c) => c.url));
  return urls.some((u) => copied.has(u)) ? "verified" : "sourced";
}
// B90: why a page is kept, set from the timeline or when closing its tab.
const MARKS = { read: "To read", reference: "Reference", reminder: "Reminder" };
const blankView = () => ({ x: 0, y: 0, z: 1, openTabs: [], mosaic: [], selected: null });

class TrailStore {
  /**
   * @param storage storage object rooted at the trails folder
   * @param options { device: "desktop" | "phone", now: () => ms }
   */
  constructor(storage, { device = "desktop", now = () => Date.now() } = {}) {
    this.storage = storage;
    this.device = device;
    this.now = now;
    this.cache = new Map(); // id -> { data, events, view }
    this.index = this.readJson("index.json") || { v: FORMAT, current: "", order: [] };
    // Called after a trail's data or events change (not its view), so sync
    // (B50) can send changes soon. Set by the app.
    this.onChange = null;
  }

  // ---- storage helpers ----
  readJson(name) {
    try {
      const t = this.storage.read(name);
      return t ? JSON.parse(t) : null;
    } catch {
      return null;
    }
  }
  writeJson(name, value) {
    this.storage.write(name, JSON.stringify(value, null, 2));
  }
  saveIndex() {
    this.writeJson("index.json", this.index);
  }
  appendLine(name, line) {
    if (typeof this.storage.append === "function") this.storage.append(name, line + "\n");
    else this.storage.write(name, (this.storage.read(name) || "") + line + "\n");
  }

  // ---- trails ----
  has(id) {
    return this.index.order.includes(id);
  }
  ids() {
    return this.index.order.slice();
  }
  load(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    const data = this.readJson(`${id}/trail.json`);
    if (!data) return null;
    const events = [];
    for (const line of (this.storage.read(`${id}/events.jsonl`) || "").split("\n")) {
      if (!line.trim()) continue;
      try {
        events.push(JSON.parse(line));
      } catch (_) {} // a half-written last line after a crash is skipped
    }
    events.sort((a, b) => a.at - b.at);
    const view = { ...blankView(), ...(this.readJson(`${id}/view.json`) || {}) };
    const t = { data, events, view };
    this.cache.set(id, t);
    return t;
  }
  get(id = this.index.current) {
    const t = id && this.load(id);
    return t ? t.data : null;
  }
  save(id) {
    const t = this.load(id);
    if (!t) return;
    this.writeJson(`${id}/trail.json`, t.data);
    this.onChange?.(id);
  }
  saveView(id) {
    const t = this.load(id);
    if (t) this.writeJson(`${id}/view.json`, t.view);
  }

  create(name, { at = this.now(), id, current = true } = {}) {
    const data = blankTrail(name, at);
    if (id) data.trail.id = id;
    const tid = data.trail.id;
    this.cache.set(tid, { data, events: [], view: blankView() });
    this.writeJson(`${tid}/trail.json`, data);
    this.storage.write(`${tid}/events.jsonl`, "");
    this.writeJson(`${tid}/view.json`, blankView());
    if (!this.index.order.includes(tid)) this.index.order.unshift(tid);
    // A file opened again after its trail was deleted is a new trail: purge
    // must not take it.
    if (this.index.deleted) this.index.deleted = this.index.deleted.filter((d) => d.id !== tid);
    if (current) this.index.current = tid;
    this.saveIndex();
    return data;
  }

  // ---- trail files (B109, node-trail v2) ----
  // An opened file becomes its own read-only trail: its cards, groups and
  // lines as sent, and an event log rebuilt from the file's timeline so the
  // trail can be replayed (B110). The same file opened again opens the same
  // trail. parsed: core/trail-file.js parseTrailMd(). Returns the trail data.
  importFile(parsed, { file = "", at = this.now(), current = true } = {}) {
    const p = parsed;
    const id = hashId("f", p.trail.id || p.trail.name, p.trail.by || "", p.trail.at || "");
    if (this.has(id)) {
      if (current) this.switchTo(id);
      return this.get(id);
    }
    const data = this.create(p.trail.name, { at, id, current });
    Object.assign(data.trail, { readonly: true, from: p.trail.by || "", file, note: p.trail.note || "", startHere: p.trail.startHere || "" });
    data.cards = p.cards.map((c) => ({ ...c }));
    data.groups = p.groups.map((g) => ({ ...g }));
    data.lines = p.lines.map((l) => ({ ...l }));
    // Events, oldest first: the timeline's items at their times (on the day
    // and year the file was exported in), then the links and groups once
    // their cards are there. Cards the timeline does not mention come first.
    const sent = Date.parse(p.trail.at) || at;
    const year = new Date(sent).getFullYear();
    const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    // Day labels: "today" and "yesterday" (from the day the file was
    // exported) or "oct 27".
    const when = (label, hm) => {
      const [h, min] = String(hm).split(":").map(Number);
      if (!(h >= 0) || !(min >= 0)) return null;
      const rel = { today: 0, yesterday: 1 }[String(label).trim().toLowerCase()];
      if (rel !== undefined) {
        const day = new Date(sent);
        return new Date(day.getFullYear(), day.getMonth(), day.getDate() - rel, h, min).getTime();
      }
      const m = String(label).match(/^([a-z]{3})\s+(\d{1,2})$/i);
      if (!m || MONTHS.indexOf(m[1].toLowerCase()) < 0) return null;
      let d = new Date(year, MONTHS.indexOf(m[1].toLowerCase()), Number(m[2]), h, min);
      if (d.getTime() > sent + 86400000) d = new Date(year - 1, d.getMonth(), d.getDate(), h, min);
      return d.getTime();
    };
    const actor = p.trail.by || "sender";
    const steps = [];
    for (const sess of p.timeline || []) {
      for (const it of sess.items || []) {
        const t = when(sess.label, it.time);
        if (t === null) continue;
        steps.push({ at: t, card: it.card || null, title: it.title, device: sess.device || "desktop", via: it.via, played: it.played });
      }
    }
    steps.sort((a, b) => a.at - b.at);
    const first = steps.length ? steps[0].at : sent;
    const seen = new Map();
    const cardEvent = { page: "opened", video: "opened", search: "placed", capture: "captured", report: "reported", question: "asked", note: "noted", voice: "noted" };
    const known = new Set(steps.map((s) => s.card).filter(Boolean));
    let k = 0;
    for (const c of data.cards.filter((c) => !known.has(c.id))) {
      const t = first - 60000 + k++;
      seen.set(c.id, t);
      this.event(id, { type: "placed", card: c.id, at: t, actor, data: { url: c.url, title: c.title } });
    }
    for (const st of steps) {
      const c = st.card && data.cards.find((x) => x.id === st.card);
      if (c && !seen.has(c.id)) {
        seen.set(c.id, st.at);
        this.event(id, { type: cardEvent[c.kind] || "placed", card: c.id, at: st.at, device: st.device, actor, data: { url: c.url, title: c.title } });
      } else if (!c) {
        const data = { title: st.title, fromFile: true };
        if (st.via) data.via = st.via;
        if (st.played) data.played = true;
        this.event(id, { type: "opened", at: st.at, device: st.device, actor, data });
      }
    }
    for (const l of data.lines) this.event(id, { type: "linked", line: l.id, actor, at: Math.max(seen.get(l.from) ?? first, seen.get(l.to) ?? first) + 1, data: { from: l.from, to: l.to, kind: l.kind, label: l.label } });
    for (const g of data.groups) {
      const inside = this.cardsIn(id, g).map((c) => seen.get(c.id) ?? first);
      this.event(id, { type: "grouped", group: g.id, actor, at: (inside.length ? Math.max(...inside) : first) + 2, data: { label: g.label } });
    }
    const t = this.load(id);
    t.events.sort((a, b) => a.at - b.at);
    this.storage.write(`${id}/events.jsonl`, t.events.map((e) => JSON.stringify(e)).join("\n") + (t.events.length ? "\n" : ""));
    data.trail.lastAt = sent;
    this.save(id);
    return data;
  }
  // Save as new trail: an editable copy, "<name> · <sender>". The opened
  // file's trail stays as it was.
  saveAsNew(id, { at = this.now() } = {}) {
    const t = this.load(id);
    if (!t) return null;
    const name = t.data.trail.from ? `${t.data.trail.name} · ${t.data.trail.from}` : t.data.trail.name;
    const copy = this.create(name, { at });
    const cid = copy.trail.id;
    Object.assign(copy.trail, { from: t.data.trail.from || "", note: t.data.trail.note || "", startHere: t.data.trail.startHere || "" });
    copy.cards = JSON.parse(JSON.stringify(t.data.cards));
    copy.groups = JSON.parse(JSON.stringify(t.data.groups));
    copy.lines = JSON.parse(JSON.stringify(t.data.lines));
    for (const e of t.events) this.event(cid, { ...e, id: undefined });
    this.setView(cid, t.view);
    this.save(cid);
    return copy;
  }

  // The trail NODE opens on: the last one used. A first launch gets a new one.
  current() {
    if (this.index.current && this.has(this.index.current) && this.get(this.index.current)) return this.get(this.index.current);
    const first = this.index.order.find((id) => this.get(id));
    if (first) {
      this.index.current = first;
      this.saveIndex();
      return this.get(first);
    }
    return this.create();
  }
  switchTo(id) {
    if (!this.get(id)) return null;
    this.index.current = id;
    this.index.order = [id, ...this.index.order.filter((x) => x !== id)];
    this.saveIndex();
    return this.get(id);
  }
  // ---- deleting trails (B115) ----
  // Delete takes a trail out of the list at once and keeps its files until
  // purge() (NODE purges at its next start), so Undo can bring it back. If it
  // was the current trail, the most recently used other trail becomes
  // current; deleting the only trail starts a new one.
  remove(id, { at = this.now() } = {}) {
    if (!this.has(id)) return null;
    this.index.order = this.index.order.filter((x) => x !== id);
    this.index.deleted = [...(this.index.deleted || []).filter((d) => d.id !== id), { id, at }];
    if (this.index.current === id) {
      const next = this.index.order.find((x) => this.get(x));
      if (next) this.index.current = next;
      else {
        this.index.current = "";
        this.create();
      }
    }
    this.saveIndex();
    return { deleted: id, current: this.index.current };
  }
  // Undo: back in the list, and current again (current: false when another
  // device undid it, B50).
  restore(id, { current = true } = {}) {
    if (!(this.index.deleted || []).some((d) => d.id === id) || !this.get(id)) return null;
    this.index.deleted = this.index.deleted.filter((d) => d.id !== id);
    this.index.order = [id, ...this.index.order.filter((x) => x !== id)];
    if (current) this.index.current = id;
    this.saveIndex();
    return this.get(id);
  }
  deletedIds() {
    return (this.index.deleted || []).map((d) => d.id);
  }
  // Deletes the files of trails deleted before now (all of them by default).
  purge({ before = Infinity } = {}) {
    const gone = (this.index.deleted || []).filter((d) => d.at < before);
    if (!gone.length) return [];
    for (const d of gone) {
      this.cache.delete(d.id);
      if (typeof this.storage.remove === "function") this.storage.remove(d.id);
    }
    this.index.deleted = this.index.deleted.filter((d) => !gone.includes(d));
    this.saveIndex();
    return gone.map((d) => d.id);
  }
  rename(id, name) {
    const d = this.get(id);
    const nm = String(name || "").trim().slice(0, 120);
    if (!d || !nm || nm === d.trail.name) return d;
    delete d.trail.autoName; // a name the person chose is never replaced (B128)
    d.trail.name = nm;
    d.trail.mono = monogram(nm);
    d.trail.nameAt = this.now();
    this.event(id, { type: "renamed", data: { trail: nm } });
    this.save(id);
    return d;
  }
  // B128: names a trail still on its default name from its first search or
  // page, once. Returns the trail, or null when nothing changed.
  autoName(id, text, { title = false, at = this.now() } = {}) {
    const d = this.get(id);
    if (!d || d.trail.readonly || !d.trail.autoName) return null;
    const nm = trailNameFrom(text, { title });
    if (!nm) return null;
    d.trail.autoFrom = d.trail.name; // the default name, so a stale session view can't put it back
    d.trail.nameAt = at;
    delete d.trail.autoName;
    d.trail.name = nm;
    d.trail.mono = monogram(nm);
    this.event(id, { type: "renamed", at, data: { trail: nm, auto: true } });
    this.save(id);
    return d;
  }
  // A page started (url) or got its title: the trail's first search names it,
  // or else its first page's title. Sign-in pages and start pages never do.
  nameFromPage(id, url, title = "") {
    if (!this.get(id)?.trail.autoName) return null;
    const q = Prov.searchQuery(url || "");
    if (q) return this.autoName(id, q);
    if (!isReading(url) || !title) return null;
    return this.autoName(id, title, { title: true });
  }
  // The switcher's list, most recently used first.
  list() {
    return this.index.order
      .map((id) => {
        const t = this.load(id);
        if (!t) return null;
        const { trail } = t.data;
        return {
          id,
          name: trail.name,
          mono: trail.mono,
          createdAt: trail.createdAt,
          lastAt: trail.lastAt,
          readonly: trail.readonly,
          keepCopies: Boolean(trail.keepCopies),
          from: trail.from || "",
          note: trail.note || "",
          startHere: trail.startHere || "",
          resume: trail.resume ? { ...trail.resume } : null, // B155
          startTitle: (trail.startHere && t.data.cards.find((c) => c.id === trail.startHere && !c.removed)?.title) || "",
          cards: t.data.cards.filter((c) => !c.removed).length,
          pages: this.pageRows(id).length,
          current: id === this.index.current,
        };
      })
      .filter(Boolean);
  }

  // ---- events ----
  // Every change is recorded with its own time: Replay depends on it.
  event(id, ev) {
    const t = this.load(id);
    if (!t) return null;
    if (!EVENT_TYPES.has(ev.type)) throw new Error(`Unknown event type: ${ev.type}`);
    const e = { id: shortId("e"), at: ev.at || this.now(), device: ev.device || this.device, actor: ev.actor || "me", type: ev.type };
    for (const k of ["card", "line", "group"]) if (ev[k]) e[k] = ev[k];
    if (ev.data && Object.keys(ev.data).length) e.data = ev.data;
    t.events.push(e);
    t.eventIds?.add(e.id);
    if (t.events.length > 1 && t.events.at(-2).at > e.at) t.events.sort((a, b) => a.at - b.at);
    this.appendLine(`${id}/events.jsonl`, JSON.stringify(e));
    if (e.at > t.data.trail.lastAt) t.data.trail.lastAt = e.at;
    this.onChange?.(id);
    return e;
  }
  events(id = this.index.current) {
    return this.load(id)?.events.slice() || [];
  }
  // An event recorded on another device (B50), kept with its own id, time and
  // device. Returns false if this trail already has it.
  addEvent(id, e) {
    const t = this.load(id);
    if (!t || !e?.id || !EVENT_TYPES.has(e.type)) return false;
    if (!t.eventIds) t.eventIds = new Set(t.events.map((x) => x.id));
    if (t.eventIds.has(e.id)) return false;
    const ev = { id: e.id, at: Number(e.at), device: String(e.device || "desktop"), actor: String(e.actor || "me"), type: e.type };
    for (const k of ["card", "line", "group"]) if (typeof e[k] === "string") ev[k] = e[k];
    if (e.data && typeof e.data === "object") ev.data = e.data;
    t.events.push(ev);
    t.eventIds.add(ev.id);
    t.events.sort((a, b) => a.at - b.at);
    this.appendLine(`${id}/events.jsonl`, JSON.stringify(ev));
    return true;
  }

  // ---- cards, groups, lines ----
  card(id, cardId) {
    return this.get(id)?.cards.find((c) => c.id === cardId) || null;
  }
  pageCard(id, url) {
    return this.get(id)?.cards.find((c) => (c.kind === "page" || c.kind === "video") && c.url === url) || null;
  }
  // Adds a card at a position. Position comes from the caller (placement is
  // B104's core/placement.js); without one it goes below everything.
  addCard(id, card, { at = this.now(), event = "placed", data } = {}) {
    const d = this.get(id);
    if (!d) return null;
    if (!CARD_KINDS.has(card.kind)) throw new Error(`Unknown card kind: ${card.kind}`);
    if (card.url && isSensitiveUrl(card.url)) return null; // B66: never a card
    const [w, h] = SIZE[card.kind];
    const c = { id: card.id || shortId(card.kind[0]), w, h, pinned: false, ...card };
    if (typeof c.x !== "number" || typeof c.y !== "number") Object.assign(c, this.below(id, c.w));
    d.cards.push(c);
    if (event) this.event(id, { type: event, card: c.id, at, data });
    this.save(id);
    return c;
  }
  // B126: a free spot for a w × h card next to another card (as B104 places
  // pages): { x, y }.
  // B157: in the flow map, to the right of source (core/flow.js).
  spotNear(id, source, w, h) {
    return this.flowSpot(id, source, w, h);
  }
  // B157: where a new w × h card goes in the flow: right of parent (the card
  // it came from), below parent's other cards; with no parent, at the left
  // edge under everything. { x, y }.
  flowSpot(id, parent, w, h, { near } = {}) {
    const d = this.get(id);
    if (!d) return {};
    return placeInFlow({ cards: d.cards.filter((c) => !c.removed), groups: d.groups, lines: d.lines }, parent && !parent.removed ? parent : null, w, h, { near });
  }
  // B157: the tab card that last showed a page (core/tab-card.js), or null.
  tabCardFor(id, url) {
    const t = this.load(id);
    if (!t || !url) return null;
    const e = t.events.findLast((x) => x.type === "navigated" && x.data?.url === url && this.card(id, x.card)?.kind === "tab");
    const c = e && this.card(id, e.card);
    return c && !c.removed ? c : null;
  }
  // B157: a page the person saved from, searched from, wrote about or asked
  // about becomes a card (if it isn't one), in the flow after its tab card.
  // Returns its card (a removed one stays removed), or null.
  ensurePage(id, url, reason = "") {
    if (!url || !isReading(url)) return null;
    const have = this.pageCard(id, url);
    if (have) return have.removed ? null : have;
    const row = this.pageRows(id).find((r) => r.url === url);
    return this.placePage(id, url, { title: row?.title || "", reason });
  }
  // A free spot under all cards, left-aligned. Used until B104 places cards.
  below(id, w = 260) {
    const cards = (this.get(id)?.cards || []).filter((c) => !c.removed);
    const groups = this.get(id)?.groups || [];
    const bottom = Math.max(0, ...cards.map((c) => c.y + c.h), ...groups.map((g) => g.y + g.h));
    return { x: 0, y: cards.length || groups.length ? bottom + 60 : 0, w };
  }
  updateCard(id, cardId, patch) {
    const c = this.card(id, cardId);
    if (!c) return null;
    Object.assign(c, patch);
    this.save(id);
    return c;
  }
  // The person moved a card: it is pinned and auto-layout never moves it again.
  moveCard(id, cardId, x, y, { at = this.now() } = {}) {
    const c = this.card(id, cardId);
    if (!c || this.get(id).trail.readonly) return null;
    c.x = Math.round(x);
    c.y = Math.round(y);
    c.pinned = true;
    this.event(id, { type: "moved", card: cardId, at, data: { x: c.x, y: c.y } });
    this.save(id);
    return c;
  }
  // B124: a card resized from its corner. Recorded as a moved event with its
  // size (no new event type, so older copies of NODE still sync it).
  resizeCard(id, cardId, w, h, { at = this.now() } = {}) {
    const c = this.card(id, cardId);
    if (!c || c.removed || this.get(id).trail.readonly || !Number.isFinite(w) || !Number.isFinite(h)) return null;
    c.w = Math.round(Math.min(1200, Math.max(180, w)));
    c.h = Math.round(Math.min(1200, Math.max(110, h)));
    c.pinned = true;
    this.event(id, { type: "moved", card: cardId, at, data: { x: c.x, y: c.y, w: c.w, h: c.h } });
    this.save(id);
    return c;
  }
  // B123: several cards moved together (a selection dragged); each gets its
  // own moved event, and the trail is saved once.
  moveCards(id, moves, { at = this.now() } = {}) {
    const d = this.get(id);
    if (!d || d.trail.readonly) return null;
    const out = [];
    for (const m of moves || []) {
      const c = this.card(id, m.card);
      if (!c || c.removed || !Number.isFinite(m.x) || !Number.isFinite(m.y)) continue;
      c.x = Math.round(m.x);
      c.y = Math.round(m.y);
      c.pinned = true;
      this.event(id, { type: "moved", card: c.id, at, data: { x: c.x, y: c.y } });
      out.push(c);
    }
    if (!out.length) return null;
    this.save(id);
    return out;
  }
  // Removing keeps the card's events and lines; putting it back restores them.
  removeCard(id, cardId, { at = this.now() } = {}) {
    const c = this.card(id, cardId);
    if (!c || c.removed || this.get(id).trail.readonly) return null;
    c.removed = true;
    this.event(id, { type: "removed", card: cardId, at });
    this.save(id);
    return c;
  }
  restoreCard(id, cardId, { at = this.now(), x, y } = {}) {
    const c = this.card(id, cardId);
    if (!c || !c.removed || this.get(id).trail.readonly) return null;
    delete c.removed;
    if (typeof x === "number") c.x = x;
    if (typeof y === "number") c.y = y;
    this.event(id, { type: "placed", card: cardId, at });
    this.save(id);
    return c;
  }
  // ---- pages becoming cards (B104, core/placement.js) ----
  // A page the person engaged with becomes a card near the page it was opened
  // from (from: that page's address), with an "opened from" line. A page that
  // already has a card is left alone; a removed one comes back where it was,
  // with its lines. near: the middle of the screen, in world units, used when
  // there is no source card. reason: what made it a card (dwell, scroll,
  // capture, link, ask, tab-open, put). Returns the card, or null.
  placePage(id, url, { title = "", keywords = [], from = "", via = null, played = false, near, reason = "", at = this.now(), x, y, tab = "" } = {}) {
    const d = this.get(id);
    if (!d || d.trail.readonly || !url || isSensitiveUrl(url) || !isReading(url)) return null;
    const have = this.pageCard(id, url);
    if (have && !have.removed) return have;
    if (have) return this.restoreCard(id, have.id, { at, x, y });
    const [w, h] = SIZE.page;
    // The source: the page (or search, B106) it was opened from, else
    // (B157) the tab card it was read in.
    let source = from && from !== url ? this.pageCard(id, from) || this.searchCardFor(id, from) : null;
    if (!source || source.removed) source = (tab && this.card(id, tab)) || this.tabCardFor(id, url);
    const pos = typeof x === "number" && typeof y === "number" ? { x, y } : this.flowSpot(id, source, w, h, { near });
    const rows = this.pageRows(id);
    const row = rows.find((r) => r.url === url);
    // How the page was reached (B83).
    const v = Prov.clean(via);
    const fields = { kind: "page", url, title: String(title || row?.title || url).slice(0, 300), keywords: (keywords.length ? keywords : row?.keywords || []).slice(0, 6), placedAt: at, x: pos.x, y: pos.y };
    if (v) fields.via = v;
    if (played) fields.played = true;
    const data = { url, reason };
    if (v) data.via = v;
    if (played) data.played = true;
    const card = this.addCard(id, fields, { at, data });
    if (card && source && !source.removed) this.link(id, source.id, card.id, { kind: "nav", at, flow: true });
    return card;
  }
  // ---- media cards (B114) ----
  // An image, screenshot, video or audio file from the Library on the canvas.
  // lib: the Library item's id (the file stays in the Library, on this
  // computer). src: where the media came from on the web, if anywhere (a
  // shared file links to it). url: the page it was saved from: the card goes
  // next to that page's card, with a "captured from" line. The same Library
  // item is one card; putting it on again brings it back.
  // localFile (B96): a file in the phone app's own folder (file://…), for
  // photos, scans and recordings added on the phone. archive: cleanArchive.
  mediaCard(id, { lib = "", media, title = "", src = "", url = "", spot, near, x, y, at = this.now(), localFile = "", archive } = {}) {
    const d = this.get(id);
    if (!d || d.trail.readonly || !MEDIA_KINDS.has(media)) return null;
    if (url && isSensitiveUrl(url)) url = "";
    if (src && (isSensitiveUrl(src) || !/^https?:/i.test(src))) src = "";
    if (localFile && !/^file:\/\/\S+$/.test(localFile)) localFile = "";
    if (!lib && !src && !localFile) return null;
    const have = d.cards.find((c) => c.kind === "media" && ((lib && c.lib === lib) || (!lib && src && c.src === src) || (!lib && !src && localFile && c.localFile === localFile)));
    if (have && !have.removed) return have;
    if (have) return this.restoreCard(id, have.id, { at, x, y });
    const [w, h] = MEDIA_SIZE[media];
    // B157: saving from a page makes the page a card; the media flows from it.
    const source = url ? this.ensurePage(id, url, "capture") : null;
    const pos = typeof x === "number" && typeof y === "number" ? { x: Math.round(x), y: Math.round(y) } : this.flowSpot(id, source, w, h, { near });
    const name = String(title || "").trim().slice(0, 300) || { image: "Image", screenshot: "Screenshot", video: "Video", audio: "Audio" }[media];
    // B134: a screenshot's spot (where on the page it was taken) travels with
    // the card, so another device can draw it again from the page.
    const where = media === "screenshot" && url ? cleanSpot(spot) : null;
    const place = cleanArchive(archive);
    const card = this.addCard(id, { kind: "media", media, title: name, lib: lib || undefined, src: src || undefined, url: url || undefined, localFile: localFile || undefined, ...(where ? { spot: where } : {}), ...(place ? { archive: place } : {}), placedAt: at, w, h, x: pos.x, y: pos.y }, { at, event: "captured", data: { media, url, src } });
    if (card && source && !source.removed) this.link(id, source.id, card.id, { kind: "auto", label: "captured from", at, flow: true });
    return card;
  }
  // B96: an offline item's archive, box, folder and page, on a media card.
  // Not an event (like a title edit). Returns the card's archive (null when
  // cleared), or undefined when it can't be set.
  setArchive(id, cardId, fields) {
    const d = this.get(id);
    const c = d?.cards.find((x) => x.id === cardId);
    if (!c || d.trail.readonly || c.kind !== "media") return undefined;
    const a = cleanArchive(fields);
    if (a) c.archive = a;
    else delete c.archive;
    this.save(id);
    return a;
  }
  // ---- saved copies (B87) ----
  // A copy of a page card's page, saved on this computer (main.js keeps the
  // file, named by its SHA-256). The card lists its copies, newest last.
  addCopy(id, url, { sha256, bytes = 0, at = this.now() } = {}) {
    const d = this.get(id);
    const c = url && this.pageCard(id, url);
    if (!d || d.trail.readonly || !c || c.removed || isSensitiveUrl(url) || !/^[0-9a-f]{64}$/.test(String(sha256))) return null;
    c.copies = c.copies || [];
    const have = c.copies.find((x) => x.sha256 === sha256);
    if (have) return have; // the page has not changed since that copy
    const copy = { at, sha256, bytes: Math.max(0, Math.round(Number(bytes) || 0)) };
    c.copies.push(copy);
    // B95: a watched page compares with its newest copy from now on.
    if (c.watch?.on) c.watch = { on: true, at, state: "same", added: 0, removed: 0, copy: sha256 };
    this.event(id, { type: "copied", card: c.id, at, data: { url, sha256 } });
    this.save(id);
    return copy;
  }
  // Every copy any trail names (for cleaning up files no trail needs).
  copyHashes() {
    const out = new Set();
    for (const t of [...this.index.order, ...this.deletedIds()]) for (const c of this.load(t)?.data.cards || []) for (const x of c.copies || []) out.add(x.sha256);
    return out;
  }
  // The trail setting: keep a copy of each page that becomes a card.
  setKeepCopies(id, on) {
    const d = this.get(id);
    if (!d || d.trail.readonly) return null;
    d.trail.keepCopies = Boolean(on);
    this.save(id);
    return d.trail.keepCopies;
  }
  // ---- watching a saved page (B95) ----
  // card.watch: { on, at (last check), state: "same" | "changed" | "gone",
  // added, removed, copy (the SHA-256 it was compared with) }. On page cards
  // with a saved copy. Synced (B50); the page's text from the check stays on
  // the computer that checked. Not events: NODE did the checking.
  setWatch(id, cardId, on) {
    const d = this.get(id);
    const c = d?.cards.find((x) => x.id === cardId);
    if (!c || d.trail.readonly || c.kind !== "page" || !c.copies?.length) return null;
    c.watch = on ? { ...(c.watch || {}), on: true } : { on: false };
    this.save(id);
    return c.watch;
  }
  watchResult(id, cardId, result = {}) {
    const d = this.get(id);
    const c = d?.cards.find((x) => x.id === cardId);
    if (!c?.watch?.on || !["same", "changed", "gone"].includes(result.state)) return null;
    c.watch = { on: true, at: Number(result.at) || this.now(), state: result.state, added: result.added | 0, removed: result.removed | 0, copy: String(result.copy || "") };
    this.save(id);
    return c.watch;
  }
  // ---- citation details (B91) ----
  // What a page card's page says about itself (core/citations.js fromMeta):
  // authors, date, DOI, journal or site. Read once, when the page becomes a
  // card; kept on the card and in the trail file. Not an event: the person
  // did nothing.
  setCite(id, url, cite) {
    const d = this.get(id);
    const c = url && this.pageCard(id, url);
    const clean = Cite.clean(cite);
    if (!d || d.trail.readonly || !c || isSensitiveUrl(url) || !clean) return null;
    c.cite = clean;
    this.save(id);
    return clean;
  }
  // B125: the picture taken of a page when it became a card, kept in the
  // trail's files/ folder on this computer. Not an event; files never leave
  // the computer (they don't go in trail files, and other devices show none).
  setShot(id, url, shot) {
    const d = this.get(id);
    const c = url && this.pageCard(id, url);
    if (!d || d.trail.readonly || !c || isSensitiveUrl(url) || !/^shot-[a-z0-9-]+\.jpg$/.test(shot?.file || "")) return null;
    c.shot = { file: shot.file, at: Number(shot.at) || this.now(), w: Number(shot.w) || 0, h: Number(shot.h) || 0 };
    this.save(id);
    return c;
  }
  // B134: a screenshot drawn again on this device from its page (it was
  // taken on another one). live: { file, at, state, w, h }. A cache on this
  // device: it does not travel (core/sync.js, core/trail-file.js), and an
  // opened (read-only) trail gets one too.
  setLive(id, cardId, live) {
    const d = this.get(id);
    const c = d?.cards.find((x) => x.id === cardId);
    if (!c || !c.spot || !c.url || isSensitiveUrl(c.url)) return null;
    if (live.file && !/^shot-live-[a-z0-9-]+\.jpg$/.test(live.file)) return null;
    const state = ["live", "changed", "gone", "signin", "skipped"].includes(live.state) ? live.state : "live";
    c.live = { file: live.file || "", at: Number(live.at) || this.now(), state, w: Number(live.w) || 0, h: Number(live.h) || 0 };
    this.save(id);
    return c;
  }
  // ---- media moments (B88) ----
  // A section of a video or audio page, a to b in seconds, with the caption
  // text shown during it when the site had captions. It goes next to its
  // page's card, with a grey line from the page.
  momentCard(id, { url, title = "", a, b, transcript = "", near, at = this.now() } = {}) {
    const d = this.get(id);
    a = Math.max(0, Math.round(Number(a) * 10) / 10);
    b = Math.round(Number(b) * 10) / 10;
    if (!d || d.trail.readonly || !url || isSensitiveUrl(url) || !(b > a)) return null;
    const have = d.cards.find((c) => c.kind === "moment" && !c.removed && c.url === url && Math.abs(c.a - a) < 1 && Math.abs(c.b - b) < 1);
    if (have) return have;
    const [w, h] = SIZE.moment;
    const source = this.ensurePage(id, url, "moment"); // B157: saving a moment makes its page a card
    const pos = this.flowSpot(id, source, w, h, { near });
    const fields = { kind: "moment", url, title: String(title || source?.title || url).slice(0, 300), a, b, placedAt: at, w, h, x: pos.x, y: pos.y };
    const text = String(transcript || "").replace(/\s+/g, " ").trim().slice(0, 1200);
    if (text) fields.transcript = text;
    const card = this.addCard(id, fields, { at, event: "captured", data: { url, a, b, moment: true } });
    if (card && source && !source.removed) this.link(id, source.id, card.id, { kind: "auto", label: "moment from", at, flow: true });
    return card;
  }
  // New start and end for a moment, typed on its card.
  momentTimes(id, cardId, a, b, { at = this.now() } = {}) {
    const d = this.get(id);
    const c = this.card(id, cardId);
    a = Math.max(0, Math.round(Number(a) * 10) / 10);
    b = Math.round(Number(b) * 10) / 10;
    if (!d || d.trail.readonly || c?.kind !== "moment" || !(b > a)) return null;
    c.a = a;
    c.b = b;
    this.event(id, { type: "edited", card: c.id, at, data: { a, b } });
    this.save(id);
    return c;
  }
  // ---- search cards (B106) ----
  // A web search made from the canvas or the address bar: a card titled
  // "Search: <query>" that opens the results. Pages opened from the results go
  // next to it, with "opened from" lines.
  // from (B157): the card it was searched from (a page or tab card): the
  // search flows from it.
  searchCard(id, { query, url, near, from = "", at = this.now() } = {}) {
    const d = this.get(id);
    const q = String(query || "").trim().slice(0, 200);
    if (!d || d.trail.readonly || !q || !url) return null;
    const have = d.cards.find((c) => c.kind === "search" && c.url === url && !c.removed);
    if (have) return have;
    const [w, h] = SIZE.search;
    const source = from ? this.card(id, from) : null;
    const pos = this.flowSpot(id, source, w, h, { near });
    this.autoName(id, q, { at }); // B128: the first search names a new trail
    const card = this.addCard(id, { kind: "search", query: q, title: `Search: ${q}`, url, x: pos.x, y: pos.y, placedAt: at }, { at, data: { query: q } });
    if (card && source && !source.removed) this.link(id, source.id, card.id, { kind: "nav", label: "", at, flow: true });
    return card;
  }
  // The search card for a results page: same address, or same query (the
  // results page may add parameters).
  searchCardFor(id, url) {
    const cards = (this.get(id)?.cards || []).filter((c) => c.kind === "search");
    let q = "";
    try {
      q = new URL(url).searchParams.get("q") || "";
    } catch (_) {}
    return cards.find((c) => c.url === url) || (q && cards.find((c) => c.query === q)) || null;
  }

  // ---- tab cards (B156, core/tab-card.js) ----
  // A card for a tab: { kind: "tab", url, title, closed }. x, y: where the
  // person opened it (double-click on the canvas); else it goes near source
  // (the tab card of the tab that opened it), or below everything. A first
  // page that is a sign-in or payment page is left off (the card starts as
  // "New tab"). Returns the card, or null.
  tabCard(id, { url = "", title = "", x, y, source = "", at = this.now() } = {}) {
    const d = this.get(id);
    if (!d || d.trail.readonly) return null;
    const ok = TabCard.recordable(url);
    const [w, h] = TabCard.SIZE;
    let pos = typeof x === "number" && typeof y === "number" ? { x: Math.round(x), y: Math.round(y) } : null;
    const from = source ? this.card(id, source) : null;
    if (!pos) pos = this.flowSpot(id, from && !from.removed ? from : null, w, h);
    const card = this.addCard(id, { kind: "tab", url: ok ? url : "", title: ok ? TabCard.cleanTitle(title) : "", closed: false, device: this.device, placedAt: at, w, h, x: pos.x, y: pos.y }, { at, data: { tab: true } });
    if (card && ok) this.tabVisit(id, card.id, url, { title, at });
    if (card && from && !from.removed) this.link(id, from.id, card.id, { kind: "nav", at, flow: true });
    return card;
  }
  // A page the tab showed: a "navigated" event tied to its card, and the
  // card shows it. The same page again (a reload) is not a new event.
  // Sign-in and payment pages are left out. Returns the event, or null.
  tabVisit(id, cardId, url, { title = "", at = this.now() } = {}) {
    const d = this.get(id);
    const c = this.card(id, cardId);
    if (!d || d.trail.readonly || !c || c.kind !== "tab" || !TabCard.recordable(url)) return null;
    const t = TabCard.cleanTitle(title);
    const was = c.url;
    if (t || was !== url) c.title = t; // a reload keeps the loaded title
    c.url = url;
    if (c.closed) c.closed = false;
    if (was === url && this.load(id).events.findLast((e) => e.type === "navigated" && e.card === cardId)?.data?.url === url) {
      this.save(id);
      return null;
    }
    const e = this.event(id, { type: "navigated", card: cardId, at, data: t ? { url, title: t } : { url } });
    this.save(id);
    return e;
  }
  // The page's title once it loaded: on the card, not a new event.
  tabTitle(id, cardId, url, title) {
    const c = this.card(id, cardId);
    const t = TabCard.cleanTitle(title);
    if (!c || c.kind !== "tab" || c.url !== url || !t || c.title === t) return null;
    c.title = t;
    this.save(id);
    return c;
  }
  // The tab was closed (closed true) or opened again (false): an "edited"
  // event. The card and its history stay.
  tabClosed(id, cardId, closed = true, { at = this.now() } = {}) {
    const d = this.get(id);
    const c = this.card(id, cardId);
    if (!d || d.trail.readonly || !c || c.kind !== "tab" || Boolean(c.closed) === Boolean(closed)) return null;
    c.closed = Boolean(closed);
    this.event(id, { type: "edited", card: cardId, at, data: { tab: closed ? "closed" : "open" } });
    this.save(id);
    return c;
  }
  // Tab cards of this device still marked open whose tab is gone (NODE quit,
  // or the tab list was not restored): marked Closed. live: the card ids of
  // tabs open now. Cards of other devices are left alone. Returns how many.
  closeStrayTabs(live = new Set(), { at = this.now() } = {}) {
    let n = 0;
    for (const id of this.ids()) {
      const d = this.get(id);
      if (!d || d.trail.readonly) continue;
      for (const c of d.cards) if (c.kind === "tab" && !c.closed && (c.device || "desktop") === this.device && !live.has(c.id) && this.tabClosed(id, c.id, true, { at })) n++;
    }
    return n;
  }
  // Opening a tab card on this device: it becomes this device's tab (a card
  // from another device that is still open there is left alone, and a new
  // tab card is made instead, by the caller). Returns true when it can be
  // reopened here.
  takeTab(id, cardId) {
    const c = this.card(id, cardId);
    if (!c || c.kind !== "tab") return false;
    if ((c.device || "desktop") === this.device) return true;
    if (!c.closed) return false;
    c.device = this.device;
    this.save(id);
    return true;
  }
  // The tab's pages, newest first: [{ url, title, at }] (core/tab-card.js).
  tabHistory(id, cardId) {
    const t = this.load(id);
    const c = this.card(id, cardId);
    if (!t || !c || c.kind !== "tab") return [];
    const titles = new Map(this.pageRows(id).map((r) => [r.url, r.title !== r.url ? r.title : ""]));
    return TabCard.history(t.events, c, (u) => titles.get(u) || "");
  }

  // A visit that ended without the page becoming a card: kept in the timeline
  // as "timeline only" with its time on page (ms).
  bounce(id, url, dwell, { at = this.now(), via = null, played = false } = {}) {
    if (!url || !isReading(url) || !this.get(id) || this.get(id).trail.readonly || this.pageCard(id, url)) return null;
    const data = { url, dwell: Math.round(dwell) };
    const v = Prov.clean(via);
    if (v) data.via = v;
    if (played) data.played = true;
    return this.event(id, { type: "bounced", at, data });
  }
  // NODE's autoplay started the page after its card was made (B83).
  markPlayed(id, url) {
    const c = this.pageCard(id, url);
    if (!c || c.played || this.get(id)?.trail.readonly) return null;
    c.played = true;
    this.save(id);
    return c;
  }

  deleteCard(id, cardId, { at = this.now() } = {}) {
    const d = this.get(id);
    const i = d?.cards.findIndex((c) => c.id === cardId) ?? -1;
    if (i < 0) return false;
    d.cards.splice(i, 1);
    d.lines = d.lines.filter((l) => l.from !== cardId && l.to !== cardId);
    this.event(id, { type: "removed", card: cardId, at, data: { deleted: true } });
    this.save(id);
    return true;
  }
  // Lines are kept when a card is removed; the canvas hides lines whose ends
  // are not both placed.
  // flow (B157): the line is part of the flow map (drawn as an arrow from
  // the card a card came from).
  link(id, from, to, { kind = "you", label = "", at = this.now(), flow = false } = {}) {
    const d = this.get(id);
    if (!d || !LINE_KINDS.has(kind) || from === to) return null;
    if (!this.card(id, from) || !this.card(id, to)) return null;
    const lab = LINE_LABELS.has(label) ? label : String(label || "").slice(0, 40);
    // One line per pair and kind; drawing over a grey line keeps the grey one.
    let line = d.lines.find((l) => l.from === from && l.to === to && l.kind === kind);
    if (line && flow && !line.flow) {
      line.flow = true;
      this.save(id);
    }
    if (line && line.label === lab) return line;
    if (line) {
      line.label = lab;
      this.event(id, { type: "linked", line: line.id, at, data: { label: lab } });
    } else {
      line = { id: shortId("l"), from, to, kind, label: lab, ...(flow ? { flow: true } : {}) };
      d.lines.push(line);
      this.event(id, { type: "linked", line: line.id, at, data: { from, to, kind, label: lab } });
    }
    this.save(id);
    return line;
  }
  unlink(id, lineId, { at = this.now() } = {}) {
    const d = this.get(id);
    const i = d?.lines.findIndex((l) => l.id === lineId) ?? -1;
    if (i < 0) return false;
    const [l] = d.lines.splice(i, 1);
    this.event(id, { type: "unlinked", line: lineId, at, data: { from: l.from, to: l.to } });
    this.save(id);
    return true;
  }
  // A card belongs to the group its centre sits in; membership is not stored.
  group(id, { x, y, w, h, label = "New group", at = this.now() } = {}) {
    const d = this.get(id);
    if (!d) return null;
    const g = { id: shortId("g"), x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), label: String(label).slice(0, 80), resolved: false, suggested: false };
    d.groups.push(g);
    this.event(id, { type: "grouped", group: g.id, at, data: { label: g.label, cards: this.cardsIn(id, g).map((c) => c.id) } });
    this.save(id);
    return g;
  }
  // The Group tool (B105): a group around the cards whose centre is in the
  // box drawn (24 px sides and bottom, 48 px top for the name); with no cards
  // in it, the box as drawn.
  groupAround(id, rect = {}, { label = "New group", at = this.now() } = {}) {
    const box = { x: Number(rect.x), y: Number(rect.y), w: Math.abs(Number(rect.w)), h: Math.abs(Number(rect.h)) };
    if (![box.x, box.y, box.w, box.h].every(Number.isFinite)) return null;
    const inside = this.cardsIn(id, box);
    let fit = box;
    if (inside.length) {
      const x1 = Math.min(...inside.map((c) => c.x)) - GROUP_SIDE, y1 = Math.min(...inside.map((c) => c.y)) - GROUP_TOP;
      const x2 = Math.max(...inside.map((c) => c.x + c.w)) + GROUP_SIDE, y2 = Math.max(...inside.map((c) => c.y + c.h)) + GROUP_SIDE;
      fit = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    }
    return this.group(id, { ...fit, label, at });
  }
  renameGroup(id, groupId, label, { at = this.now() } = {}) {
    const g = this.get(id)?.groups.find((x) => x.id === groupId);
    if (!g) return null;
    g.label = String(label || "").slice(0, 80) || g.label;
    this.event(id, { type: "renamed", group: groupId, at, data: { label: g.label } });
    this.save(id);
    return g;
  }
  resolveGroup(id, groupId, resolved = true, { at = this.now() } = {}) {
    const g = this.get(id)?.groups.find((x) => x.id === groupId);
    if (!g) return null;
    g.resolved = Boolean(resolved);
    this.event(id, { type: "resolved", group: groupId, at, data: { resolved: g.resolved } });
    this.save(id);
    return g;
  }
  // The person moved a group by its name: the group and its cards move
  // together, and those cards are pinned.
  moveGroup(id, groupId, x, y, { at = this.now() } = {}) {
    const d = this.get(id);
    const g = d?.groups.find((k) => k.id === groupId);
    if (!g || d.trail.readonly) return null;
    const dx = Math.round(x) - g.x, dy = Math.round(y) - g.y;
    const inside = this.cardsIn(id, g);
    g.x += dx;
    g.y += dy;
    for (const c of inside) {
      c.x += dx;
      c.y += dy;
      c.pinned = true;
    }
    this.event(id, { type: "moved", group: groupId, at, data: { x: g.x, y: g.y, cards: inside.map((c) => c.id) } });
    this.save(id);
    return g;
  }
  // A new label on a line ("" for none). Recorded as a linked event.
  labelLine(id, lineId, label, { at = this.now() } = {}) {
    const l = this.get(id)?.lines.find((k) => k.id === lineId);
    if (!l) return null;
    const lab = LINE_LABELS.has(label) ? label : String(label || "").slice(0, 40);
    if (l.label === lab) return l;
    l.label = lab;
    this.event(id, { type: "linked", line: lineId, at, data: { label: lab } });
    this.save(id);
    return l;
  }
  // A note made on the canvas, not tied to a page.
  // B153: notes up to 20,000 characters of simple Markdown, with a font
  // (sans, serif, mono); the card is sized to the text.
  freeNote(id, { x, y, text, font, by = "", at = this.now() } = {}) {
    const t = String(text || "").replace(/\r\n?/g, "\n").trim().slice(0, NoteText.MAX);
    if (!t) return null;
    const f = NoteText.isFont(font) && font !== "sans" ? font : undefined;
    const { w, h } = NoteText.size(t, f);
    return this.addCard(id, { kind: "note", text: t, ...(f ? { font: f } : {}), author: by, at, x: Math.round(x), y: Math.round(y), w, h }, { at, event: "noted" });
  }
  // B153: a note edited after it was added (its text or font), recorded as an
  // "edited" event with its own time. The card grows or shrinks to the text,
  // but stays as wide as the person made it.
  editNote(id, cardId, { text, font, at = this.now() } = {}) {
    const c = this.card(id, cardId);
    if (!c || c.kind !== "note" || c.removed || this.get(id).trail.readonly) return null;
    const t = text === undefined ? c.text : String(text || "").replace(/\r\n?/g, "\n").trim().slice(0, NoteText.MAX);
    if (!t) return null;
    const f = font === undefined ? c.font : NoteText.isFont(font) && font !== "sans" ? font : undefined;
    if (t === c.text && (f || "") === (c.font || "")) return c;
    c.text = t;
    if (f) c.font = f;
    else delete c.font;
    const fit = NoteText.size(t, f);
    c.w = Math.max(c.w || 0, fit.w);
    c.h = fit.h;
    c.editedAt = at;
    this.event(id, { type: "edited", card: cardId, at, data: { text: t, font: f || "sans" } });
    this.save(id);
    return c;
  }

  // B155: the resume note, where the person left off. text "" clears it.
  // source: a card id (a page or other card with a web address) to point
  // back to, or "". Each saved note is a "noted" event with its own time (the
  // timeline keeps it); clearing is an "edited" event. Returns the trail's
  // note, or null when nothing changed or the trail is read only.
  resumeNote(id, { text, source = "", at = this.now() } = {}) {
    const d = this.get(id);
    if (!d || d.trail.readonly) return null;
    const t = Resume.clean(text);
    const prev = d.trail.resume || null;
    if (!t) {
      if (!prev) return null;
      delete d.trail.resume;
      this.event(id, { type: "edited", at, data: { resume: "" } });
      this.save(id);
      return { text: "", at };
    }
    const c = source ? d.cards.find((k) => k.id === source && !k.removed) : null;
    const src = c && Resume.sources([c], { isSensitive: isSensitiveUrl })[0];
    const note = { text: t, at, ...(src ? { card: src.card, url: src.url, title: src.title } : {}) };
    if (prev && prev.text === note.text && (prev.card || "") === (note.card || "")) return prev;
    d.trail.resume = note;
    this.event(id, { type: "noted", at, data: { resume: t, ...(src ? { url: src.url, title: src.title, source: src.card } : {}) } });
    this.save(id);
    return note;
  }

  cardsIn(id, g) {
    return (this.get(id)?.cards || []).filter((c) => !c.removed && c.x + c.w / 2 >= g.x && c.x + c.w / 2 <= g.x + g.w && c.y + c.h / 2 >= g.y && c.y + c.h / 2 <= g.y + g.h);
  }

  // ---- visits ----
  // A page was opened (or read again). Records an "opened" event; a page that
  // already has a card gets its title and keywords updated. Whether a page
  // becomes a card is decided by B104; until then visits are timeline items.
  visit(id, url, { title = "", keywords = [], at = this.now(), dwell, from, count = 1 } = {}) {
    if (!isReading(url) || !this.get(id)) return null;
    const data = { url, title: String(title || url).slice(0, 300) };
    if (keywords.length) data.keywords = keywords.slice(0, 6);
    if (typeof dwell === "number") data.dwell = Math.round(dwell);
    if (from) data.from = from;
    if (count !== 1) data.count = count;
    const card = this.pageCard(id, url);
    if (card) {
      if (title) card.title = data.title;
      if (keywords.length) card.keywords = data.keywords;
      this.save(id);
    }
    return this.event(id, { type: "opened", card: card?.id, at, data });
  }

  // One row per page read in the trail, oldest first: the "trail" list the
  // old sidebar shows. Built from opened events and page cards.
  pageRows(id = this.index.current) {
    const t = this.load(id);
    if (!t) return [];
    const rows = new Map();
    for (const e of t.events) {
      if (e.type !== "opened" || !e.data?.url) continue;
      let r = rows.get(e.data.url);
      if (!r) rows.set(e.data.url, (r = { url: e.data.url, title: e.data.title || e.data.url, firstAt: e.at, lastAt: e.at, visits: 0, keywords: [], dwell: null }));
      r.visits += e.data.count || 1;
      r.firstAt = Math.min(r.firstAt, e.at);
      r.lastAt = Math.max(r.lastAt, e.data.lastAt || e.at);
      if (e.data.title) r.title = e.data.title;
      if (e.data.keywords?.length) r.keywords = e.data.keywords;
      if (typeof e.data.dwell === "number") r.dwell = (r.dwell || 0) + e.data.dwell;
    }
    for (const c of t.data.cards) {
      if ((c.kind !== "page" && c.kind !== "video") || !c.url) continue;
      const r = rows.get(c.url);
      if (r) {
        r.card = c.id;
        if (c.tags?.length) r.tags = c.tags.slice();
        if (c.removed) r.removed = true;
      }
    }
    return [...rows.values()].sort((a, b) => a.firstAt - b.firstAt);
  }

  // ---- timeline ----
  // Sessions: events grouped by device, a gap of over 30 minutes starts a new
  // one. Newest session first; items newest first. Timeline-only pages are
  // opened events whose page has no card on the canvas.
  timeline(id = this.index.current) {
    const t = this.load(id);
    if (!t) return [];
    const cardsById = new Map(t.data.cards.map((c) => [c.id, c]));
    const pageCard = new Map(t.data.cards.filter((c) => c.url).map((c) => [c.url, c]));
    const shown = t.events.filter((e) => ["opened", "bounced", "captured", "asked", "reported", "noted"].includes(e.type));
    const marks = t.data.research?.marks || {};
    // B156: the tab card each page was shown in (its latest tab).
    const tabOf = new Map();
    for (const e of t.events) if (e.type === "navigated" && e.data?.url && cardsById.get(e.card)?.kind === "tab" && !cardsById.get(e.card).removed) tabOf.set(e.data.url, e.card);
    const sessions = [];
    const open = new Map(); // device -> its latest session
    for (const e of shown) {
      const device = e.device || "desktop";
      let s = open.get(device);
      if (!s || e.at - s.endAt > SESSION_GAP_MS) {
        s = { device, startAt: e.at, endAt: e.at, items: [] };
        sessions.push(s);
        open.set(device, s);
      }
      // A visit that ended without the page becoming a card: its time on page.
      if (e.type === "bounced") {
        const it = s.items.findLast((i) => i.type === "opened" && i.url === e.data?.url);
        if (it && typeof e.data?.dwell === "number") it.dwell = e.data.dwell;
        if (it && e.data?.via) it.via = e.data.via;
        if (it && e.data?.played) it.played = true;
        continue;
      }
      s.endAt = Math.max(s.endAt, e.at);
      // B155: a resume note (where the person left off), with its source.
      if (e.type === "noted" && typeof e.data?.resume === "string") {
        const src = e.data.source && cardsById.get(e.data.source);
        const it = { event: e.id, type: "resume", resume: true, at: e.at, card: null, title: e.data.resume };
        if (e.data.url) Object.assign(it, { url: e.data.url, source: { card: src && !src.removed ? src.id : null, title: e.data.title || e.data.url } });
        s.items.push(it);
        continue;
      }
      const url = e.data?.url;
      const card = (e.card && cardsById.get(e.card)) || (url && pageCard.get(url)) || null;
      const item = { event: e.id, type: e.type, at: e.at, card: card && !card.removed ? card.id : null };
      if (url) item.url = url;
      if (url && marks[url]) item.mark = marks[url].mark; // B90
      item.title = (card && (card.title || (card.kind === "note" ? NoteText.plain(card.text).slice(0, 200) : card.text) || card.quote)) || e.data?.title || url || e.type; // B153: notes without their Markdown marks
      if (card?.kind === "moment") item.moment = { a: card.a, b: card.b }; // B88: shown as "Moment 41:12–42:30"
      if (e.type === "opened") {
        // An opened page shows once per session, at its latest time.
        // Items from an opened file have a title and no address.
        const prev = s.items.find((i) => i.type === "opened" && (url ? i.url === url : !i.url && i.title === (e.data?.title || "")));
        if (prev) s.items.splice(s.items.indexOf(prev), 1);
        item.timelineOnly = !card || Boolean(card.removed);
        if (card?.removed) item.removedFromCanvas = true;
        item.dwell = typeof e.data?.dwell === "number" ? e.data.dwell : prev?.dwell ?? null;
        if (e.data?.migrated) item.dwellUnknown = item.dwell === null;
        if (e.data?.via) item.via = e.data.via;
        if (e.data?.played) item.played = true;
        if (url && tabOf.has(url)) item.tab = tabOf.get(url); // B156
      }
      s.items.push(item);
    }
    for (const s of sessions) {
      s.id = hashId("s", s.device, s.startAt);
      s.items.reverse();
    }
    return sessions.reverse();
  }

  // ---- Reasons (B90) ----
  // A page's reason (To read, Reference, Reminder), by address, in the
  // trail's research data (data.research.marks), so it syncs (B50). Pages
  // only; never sign-in pages. mark null takes it off.
  setMark(id, url, mark, { at = this.now() } = {}) {
    const t = this.load(id);
    if (!t || t.data.trail.readonly || !isReading(url) || (mark && !MARKS[mark])) return null;
    const r = (t.data.research = t.data.research || {});
    const marks = (r.marks = { ...(r.marks || {}) });
    if (mark) marks[url] = { mark, at };
    else delete marks[url];
    this.save(id);
    return mark ? marks[url] : { mark: null };
  }
  marks(id = this.index.current) {
    return { ...(this.load(id)?.data.research?.marks || {}) };
  }

  // ---- Continue from phone (B111) ----
  // What the phone did in a trail since this computer last continued it: new
  // pages read, captures, notes and questions from phone events (synced,
  // B50). "Seen" and "hidden" are kept in view.json, so each computer has its
  // own. Before the first look, only the last day counts. Returns null when
  // there is nothing new.
  phoneNews(id, { now = this.now() } = {}) {
    const t = this.load(id);
    if (!t || t.data.trail.readonly) return null;
    const seen = typeof t.view.phoneSeen === "number" ? t.view.phoneSeen : now - 24 * 60 * 60 * 1000;
    const hidden = typeof t.view.phoneHidden === "number" ? t.view.phoneHidden : 0;
    const evs = t.events.filter((e) => e.device === "phone" && e.at > seen && ["opened", "captured", "asked", "noted", "reported"].includes(e.type) && !(e.data?.url && isSensitiveUrl(e.data.url)));
    if (!evs.length) return null;
    const keys = new Set(evs.map((e) => (e.type === "opened" && e.data?.url ? `u:${e.data.url}` : `e:${e.id}`)));
    const cards = new Map(t.data.cards.filter((c) => !c.removed).map((c) => [c.id, c]));
    const byUrl = new Map(t.data.cards.filter((c) => c.url && !c.removed).map((c) => [c.url, c]));
    const cardOf = (e) => (e.card && cards.get(e.card)) || (e.data?.url && byUrl.get(e.data.url)) || null;
    const last = evs.at(-1);
    const withCard = [...evs].reverse().find((e) => cardOf(e));
    return {
      trail: id,
      name: t.data.trail.name,
      count: keys.size,
      at: last.at,
      since: evs[0].at,
      hidden: last.at <= hidden,
      card: withCard ? cardOf(withCard).id : null,
      url: last.data?.url || "",
    };
  }
  // Every trail with something new from the phone, newest first.
  phoneNewsAll(opts) {
    return this.ids().map((id) => this.phoneNews(id, opts)).filter(Boolean).sort((a, b) => b.at - a.at);
  }
  // Continue here (seen) or Not now (hidden until the phone does more).
  markPhone(id, how = "seen", at = this.now()) {
    const t = this.load(id);
    if (!t) return false;
    if (how === "hidden") t.view.phoneHidden = at;
    else t.view.phoneSeen = at;
    this.saveView(id);
    return true;
  }

  // ---- view state ----
  view(id = this.index.current) {
    return this.load(id)?.view || blankView();
  }
  setView(id, patch) {
    const t = this.load(id);
    if (!t) return null;
    for (const k of ["x", "y", "z"]) if (typeof patch[k] === "number" && Number.isFinite(patch[k])) t.view[k] = k === "z" ? Math.min(2.5, Math.max(0.2, patch[k])) : patch[k];
    if ("selected" in patch) t.view.selected = patch.selected || null;
    if (Array.isArray(patch.openTabs)) t.view.openTabs = patch.openTabs.filter((u) => /^https?:/i.test(u)).slice(0, 200);
    if (Array.isArray(patch.mosaic)) t.view.mosaic = patch.mosaic.slice(0, 12);
    this.saveView(id);
    return t.view;
  }

  // Everything the canvas needs for one trail.
  snapshot(id = this.index.current) {
    const t = this.load(id);
    if (!t) return null;
    const { trail, cards, groups, lines } = t.data;
    // B90: a page card shows its reason; B93: questions carry their review
    // state (an opened file's as sent).
    const marks = t.data.research?.marks || {};
    const shown = cards
      .filter((c) => !c.removed)
      .map((c) => (c.url && marks[c.url] && ["page", "video"].includes(c.kind) ? { ...c, mark: marks[c.url].mark } : c))
      .map((c) => (c.kind === "question" && !c.search ? { ...c, review: c.statusText ? c.review || null : reviewOf(c.pages, cards) } : c))
      .map((c) => (c.kind === "tab" ? { ...c, history: this.tabHistory(id, c.id) } : c)); // B156
    return { trail, cards: shown, groups, lines, timeline: this.timeline(id), view: t.view, removed: cards.filter((c) => c.removed).map((c) => c.id), marks };
  }

  // ---- the session view (for the research:* channels) ----
  // The old sidebar, suggestions, threads, share files and the MCP server all
  // read a "session" object (core/research.js). sessionView builds one from a
  // trail; applySession writes changes made to it back into the trail as
  // events and cards. So research:* keeps working on top of the trail store.
  sessionView(id = this.index.current) {
    const t = this.load(id);
    if (!t) return null;
    const { trail, cards, research } = t.data;
    const notesByUrl = new Map();
    // Removed cards are still part of the trail (only off the canvas), so
    // their notes and threads stay in the session view.
    for (const c of cards) if (c.kind === "note" && c.page) (notesByUrl.get(c.page) || notesByUrl.set(c.page, []).get(c.page)).push({ id: c.id, by: c.author || "", at: c.at || 0, text: c.text || "" });
    const rows = this.pageRows(id).map((r) => {
      const row = { url: r.url, title: r.title, firstAt: r.firstAt, lastAt: r.lastAt, visits: r.visits, keywords: r.keywords.slice() };
      if (r.tags?.length) row.tags = r.tags;
      const notes = notesByUrl.get(r.url);
      if (notes?.length) row.notes = notes;
      return row;
    });
    const threadList = cards
      .filter((c) => c.kind === "question" && !c.search)
      .map((c) => ({ id: c.id, title: c.title, status: c.status === "resolved" ? "resolved" : "open", conclusion: c.conclusion || "", tags: (c.tags || []).slice(), pages: (c.pages || []).slice(), by: c.by || "", at: c.at || 0, replies: JSON.parse(JSON.stringify(c.replies || [])) }));
    const s = {
      id: trail.id,
      name: trail.name,
      nameAt: trail.nameAt || 0,
      started: trail.createdAt,
      updated: trail.lastAt,
      pins: research.pins.slice(),
      trail: rows,
      opened: research.opened.slice(),
      dismissed: research.dismissed.slice(),
      threadList,
    };
    for (const k of ["reports", "captures", "shareLog", "agent", "extra", "tags"]) if (research[k]?.length) s[k] = JSON.parse(JSON.stringify(research[k]));
    if (research.sharedId) s.sharedId = research.sharedId;
    // B86: an opened trail file came from someone else; agents treat it as data.
    if (trail.readonly) s.fromFile = { by: trail.from || "" };
    return s;
  }

  applySession(session) {
    if (!session?.id) return null;
    let id = session.id;
    if (!this.get(id)) {
      const made = this.create(session.name, { at: session.started || this.now(), id, current: false });
      // A new session on its default name ("Research 18/11/2026", core/research.js)
      // is named by its first search or page (B128).
      if (DEFAULT_NAME.test(made.trail.name)) made.trail.autoName = true;
    }
    const d = this.get(id);
    // An opened file (B109) is read only: pages read and renames made while
    // it is shown are not written into it.
    if (d.trail.readonly) return d;
    const now = this.now();
    // A rename made through research:* is an event too, like rename().
    const nm = session.name ? String(session.name).trim().slice(0, 120) : "";
    // A session's name is a rename only when the person renamed it through
    // the session (ResearchStore.rename stamps nameAt) after the trail's name
    // last changed. A session view read earlier (before an automatic name, a
    // rename in the switcher, or a rename synced from another device) still
    // carries the old name, and must not put it back.
    const renamedAt = Number(session.nameAt) || 0;
    if (nm && nm !== d.trail.name && renamedAt > (d.trail.nameAt || 0) && !(d.trail.autoFrom && nm === d.trail.autoFrom)) {
      delete d.trail.autoName;
      d.trail.name = nm;
      d.trail.mono = monogram(nm);
      d.trail.nameAt = renamedAt;
      this.event(id, { type: "renamed", data: { trail: nm } });
    }
    if (session.started && session.started < d.trail.createdAt) d.trail.createdAt = session.started;
    const r = d.research;
    r.pins = (session.pins || []).map(String).slice(0, 12);
    r.opened = (session.opened || []).filter((o) => !isSensitiveUrl(o.url)).slice(-500);
    r.dismissed = (session.dismissed || []).slice(-1000);
    r.shareLog = session.shareLog || [];
    r.agent = session.agent || [];
    r.extra = session.extra || [];
    r.tags = session.tags || [];
    r.sharedId = session.sharedId || "";

    // Pages: new visits become opened events; titles, keywords and tags go on
    // the page's card when it has one.
    const rows = new Map(this.pageRows(id).map((x) => [x.url, x]));
    for (const row of session.trail || []) {
      if (!isReading(row.url)) continue;
      const known = rows.get(row.url);
      const have = known?.visits || 0;
      if ((row.visits || 1) > have) this.visit(id, row.url, { title: row.title, keywords: row.keywords || [], at: Math.max(row.lastAt || now, known?.lastAt || 0), count: (row.visits || 1) - have });
      const card = this.pageCard(id, row.url);
      if (card) {
        if (row.title) card.title = row.title;
        if (row.keywords?.length) card.keywords = row.keywords.slice(0, 6);
        card.tags = (row.tags || []).slice();
      }
      // Page notes are note cards linked to their page (decided 2026-11-05).
      const noteIds = new Set((row.notes || []).map((n) => n.id));
      for (const n of row.notes || []) if (!this.card(id, n.id)) this.noteCard(id, row.url, n);
      for (const c of d.cards.filter((c) => c.kind === "note" && c.page === row.url && !noteIds.has(c.id))) this.deleteCard(id, c.id, { at: now });
    }

    // Threads are question cards; the card id is the thread id.
    const threadIds = new Set();
    for (const th of session.threadList || []) {
      threadIds.add(th.id);
      this.questionCard(id, th, { at: now });
    }
    for (const c of d.cards.filter((c) => c.kind === "question" && !c.search && !threadIds.has(c.id))) this.deleteCard(id, c.id, { at: now });

    // Reports and captures: kept as the sidebar has them, and as cards.
    r.reports = (session.reports || []).slice();
    for (const rep of r.reports) this.reportCard(id, rep);
    r.captures = (session.captures || []).filter((c) => !isSensitiveUrl(c.url)).slice(-500);
    for (const cap of r.captures) this.captureCard(id, cap);
    if (session.updated && session.updated > d.trail.lastAt) d.trail.lastAt = session.updated;
    this.save(id);
    return d;
  }

  // B157: a note on a page makes the page a card (place given: an old
  // session being moved, left as it was); the note flows from the page.
  noteCard(id, url, n, { place } = {}) {
    const page = place ? this.pageCard(id, url) : this.ensurePage(id, url, "note");
    const [w, h] = SIZE.note;
    const pos = place || this.flowSpot(id, page, w, h);
    const c = this.addCard(id, { id: n.id || shortId("n"), kind: "note", text: String(n.text || "").slice(0, 2000), author: n.by || "", at: n.at || this.now(), page: url, ...pos }, { at: n.at || this.now(), event: "noted", data: { url } });
    if (c && page && place) this.link(id, c.id, page.id, { kind: "auto", label: "", at: n.at || this.now() });
    else if (c && page && !page.removed) this.link(id, page.id, c.id, { kind: "auto", label: "", at: n.at || this.now(), flow: true });
    return c;
  }
  questionCard(id, th, { at = this.now(), place } = {}) {
    let c = this.card(id, th.id);
    const fields = { title: String(th.title || "Question").slice(0, 200), status: th.status === "resolved" ? "resolved" : "open", conclusion: th.conclusion || "", tags: (th.tags || []).slice(), pages: (th.pages || []).slice(), by: th.by || "", at: th.at || at, replies: JSON.parse(JSON.stringify(th.replies || [])) };
    let first = null;
    if (!c) {
      // B157: a question about a page makes the page a card, and the
      // question flows from it (place given: where the person put it).
      first = place ? null : fields.pages.map((u) => this.ensurePage(id, u, "question")).find(Boolean) || null;
      const [w, h] = SIZE.question;
      c = this.addCard(id, { id: th.id, kind: "question", ...fields, ...(place || this.flowSpot(id, first, w, h)) }, { at: th.at || at, event: "asked", data: { title: fields.title } });
    } else {
      const was = c.status;
      Object.assign(c, fields);
      if (was !== c.status) this.event(id, { type: "resolved", card: c.id, at, data: { status: c.status, conclusion: c.conclusion } });
    }
    // Pages linked to the thread: drawn lines from the page to the question.
    for (const url of fields.pages) {
      const p = this.pageCard(id, url);
      if (p && c) this.link(id, p.id, c.id, { kind: "you", at: th.at || at, flow: p === first });
    }
    return c;
  }
  // ---- sub-points on a question (B154) ----
  // A checklist inside a question card: [{ id, text, done, by, at, card }].
  // card: the question card the point became. Each change is an "edited"
  // event with its own time; the card grows with its points.
  questionFit(c) {
    const [, h] = SIZE.question;
    c.h = Math.min(640, Math.max(c.h || h, h + 26 * (c.points || []).length + (c.points?.length ? 12 : 0)));
  }
  addPoint(id, cardId, text, { by = "", at = this.now() } = {}) {
    const c = this.card(id, cardId);
    const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!c || c.kind !== "question" || c.removed || this.get(id).trail.readonly || !t) return null;
    c.points = c.points || [];
    if (c.points.length >= 50) return null;
    const pt = { id: shortId("p"), text: t, done: false, by, at };
    c.points.push(pt);
    this.questionFit(c);
    this.event(id, { type: "edited", card: cardId, at, data: { point: { op: "add", id: pt.id, text: t } } });
    this.save(id);
    return pt;
  }
  // patch: { text, done }.
  setPoint(id, cardId, pointId, patch = {}, { at = this.now() } = {}) {
    const c = this.card(id, cardId);
    const pt = c?.points?.find((p) => p.id === pointId);
    if (!pt || this.get(id).trail.readonly) return null;
    const data = { op: "change", id: pointId };
    if ("done" in patch && Boolean(patch.done) !== pt.done) data.done = pt.done = Boolean(patch.done);
    if (patch.text !== undefined) {
      const t = String(patch.text || "").replace(/\s+/g, " ").trim().slice(0, 300);
      if (t && t !== pt.text) data.text = pt.text = t;
    }
    if (Object.keys(data).length === 2) return pt;
    this.event(id, { type: "edited", card: cardId, at, data: { point: data } });
    this.save(id);
    return pt;
  }
  removePoint(id, cardId, pointId, { at = this.now() } = {}) {
    const c = this.card(id, cardId);
    const i = c?.points?.findIndex((p) => p.id === pointId) ?? -1;
    if (i < 0 || this.get(id).trail.readonly) return null;
    const [pt] = c.points.splice(i, 1);
    this.event(id, { type: "edited", card: cardId, at, data: { point: { op: "remove", id: pointId } } });
    this.save(id);
    return pt;
  }
  // A sub-point becomes its own question card, next to the question, with a
  // drawn "part of" line to it. The point stays, marked with the new card.
  pointToQuestion(id, cardId, pointId, { by = "", at = this.now() } = {}) {
    const c = this.card(id, cardId);
    const pt = c?.points?.find((p) => p.id === pointId);
    if (!pt || this.get(id).trail.readonly) return null;
    if (pt.card && this.card(id, pt.card) && !this.card(id, pt.card).removed) return this.card(id, pt.card);
    const [w, h] = SIZE.question;
    const spot = this.spotNear(id, c, w, h);
    const q = this.questionCard(id, { id: `t${at.toString(36)}${pointId.slice(-3)}`, title: pt.text, status: pt.done ? "resolved" : "open", by, at, replies: [] }, { at, place: spot });
    if (!q) return null;
    pt.card = q.id;
    this.link(id, q.id, c.id, { kind: "you", label: "part of", at });
    this.event(id, { type: "edited", card: cardId, at, data: { point: { op: "question", id: pointId, card: q.id } } });
    this.save(id);
    return q;
  }
  reportCard(id, rep, { place } = {}) {
    const cid = hashId("r", rep.file || "", String(rep.at || ""));
    if (this.card(id, cid)) return this.card(id, cid);
    const [w, h] = SIZE.report;
    return this.addCard(id, { id: cid, kind: "report", title: String(rep.question || "Report").slice(0, 300), excerpt: "", sources: (rep.sources || []).slice(0, 12), file: rep.file || "", at: rep.at || this.now(), ...(place || this.flowSpot(id, null, w, h)) }, { at: rep.at || this.now(), event: "reported" });
  }
  captureCard(id, cap, { place } = {}) {
    if (isSensitiveUrl(cap.url)) return null;
    // B114: a screenshot or media file saved to the Library is a media card,
    // shown on the canvas. Made once; a removed one stays removed.
    const media = cap.libraryId ? mediaKindOf(cap.name, cap.kind) : null;
    if (media) {
      const have = (this.get(id)?.cards || []).find((c) => c.kind === "media" && c.lib === cap.libraryId);
      if (have) return have;
      const host = cap.url ? hostOf(cap.url) : "";
      const word = { image: "Image", screenshot: "Screenshot", video: "Video", audio: "Audio" }[media];
      return this.mediaCard(id, { lib: cap.libraryId, media, title: cap.title || (host ? `${word} from ${host}` : word), src: cap.src || "", url: cap.url || "", spot: cap.spot, at: cap.at || this.now(), ...(place || {}) });
    }
    const cid = hashId("c", cap.libraryId || "", String(cap.at || ""), cap.name || "");
    if (this.card(id, cid)) return this.card(id, cid);
    // B157: saving from a page makes the page a card; the capture flows from it.
    const from = !place && cap.url ? this.ensurePage(id, cap.url, "capture") : null;
    if (!place) place = this.flowSpot(id, from, ...SIZE.capture);
    const c = this.addCard(id, { id: cid, kind: "capture", quote: "", source: cap.url ? hostOf(cap.url) : "", url: cap.url || "", title: cap.title || cap.name || "", time: cap.at || this.now(), device: this.device, shot: cap.kind === "shot" ? cap.name : "", libraryId: cap.libraryId || "", captureKind: cap.kind || "shot", ...(place || {}) }, { at: cap.at || this.now(), event: "captured", data: { url: cap.url || "" } });
    const page = cap.url && this.pageCard(id, cap.url);
    if (c && page) this.link(id, page.id, c.id, { kind: "auto", label: "captured from", at: cap.at || this.now(), flow: page === from });
    return c;
  }
}

// ---- migration from research sessions (sessions/*.json) ----
// Each page visited becomes an opened event. Sessions never recorded time on
// page, so a page becomes a card when the recorded signals show engagement:
//   - 20 s or more between the first and last time NODE read the page
//     (NODE reads a page again only after scrolling, selecting or coming back)
//   - read twice or more
//   - it has a note, or a thread links it
//   - its tab is still open in that trail
// Other pages stay timeline-only, marked as having no recorded time on page.
// Threads become question cards, reports report cards, notes note cards,
// captures capture cards. The session files are left in place.
function engaged(row, { linked, openUrls }) {
  return (row.lastAt || 0) - (row.firstAt || 0) >= ENGAGED_MS || (row.visits || 0) >= 2 || Boolean(row.notes?.length) || linked.has(row.url) || openUrls.has(row.url);
}

// Lays migrated cards out in rows of four, oldest first, questions first.
function gridSpot(n, w, h, top) {
  const COLS = 4, GAP_X = 40, GAP_Y = 40, CELL_W = 260;
  return { x: (n % COLS) * (CELL_W + GAP_X), y: top, w, h };
}

function migrateSessions(sessionStorage, store, { openTabsByTrail = {}, now = Date.now() } = {}) {
  const names = sessionStorage.list().filter((n) => n.endsWith(".json"));
  const result = { trails: 0, cards: 0, timelineOnly: 0, skipped: [] };
  const sessions = [];
  for (const name of names) {
    try {
      const s = JSON.parse(sessionStorage.read(name));
      if (s && s.id && Array.isArray(s.trail)) sessions.push(s);
    } catch (_) {
      result.skipped.push(name);
    }
  }
  sessions.sort((a, b) => (a.updated || 0) - (b.updated || 0));
  const currentId = (sessionStorage.read("current.txt") || "").trim();
  for (const s of sessions) {
    if (store.has(s.id)) continue; // already migrated
    store.create(s.name, { at: s.started || now, id: s.id, current: false });
    const id = s.id;
    const d = store.get(id);
    const r = d.research;
    r.pins = (s.pins || []).slice(0, 12);
    r.opened = (s.opened || []).filter((o) => !isSensitiveUrl(o.url));
    r.dismissed = (s.dismissed || []).slice();
    r.shareLog = s.shareLog || [];
    r.agent = s.agent || [];
    r.extra = s.extra || [];
    r.tags = s.tags || [];
    r.sharedId = s.sharedId || "";
    const linked = new Set((s.threadList || []).flatMap((t) => t.pages || []));
    const openUrls = new Set(openTabsByTrail[id] || []);

    // Layout, top to bottom: questions, then pages (with their notes beside
    // them), then reports and captures. Rows of four, 40 px apart.
    let y = 0;
    let rowH = 0;
    let col = 0;
    const next = (w, h) => {
      if (col === 4) {
        y += rowH + 40;
        rowH = 0;
        col = 0;
      }
      const spot = gridSpot(col, w, h, y);
      col += 1;
      rowH = Math.max(rowH, h);
      return spot;
    };
    const newRow = () => {
      if (col) {
        y += rowH + 80;
        rowH = 0;
        col = 0;
      }
    };
    for (const th of (s.threadList || []).slice().sort((a, b) => (a.at || 0) - (b.at || 0))) {
      const [w, h] = SIZE.question;
      store.questionCard(id, { ...th, pages: [] }, { at: th.at || s.started || now, place: next(w, h) });
      result.cards += 1;
    }
    newRow();
    for (const row of (s.trail || []).slice().sort((a, b) => (a.firstAt || 0) - (b.firstAt || 0))) {
      if (!isReading(row.url)) continue;
      const first = row.firstAt || s.started || now;
      // One opened event per page, with the visit count and the last read time.
      const data = { url: row.url, title: row.title || row.url, migrated: true };
      if (row.keywords?.length) data.keywords = row.keywords.slice(0, 6);
      if ((row.visits || 1) !== 1) data.count = row.visits;
      if (row.lastAt && row.lastAt !== first) data.lastAt = row.lastAt;
      if (engaged(row, { linked, openUrls })) {
        const [w, h] = SIZE.page;
        const card = store.addCard(id, { kind: "page", url: row.url, site: hostOf(row.url), title: row.title || row.url, excerpt: "", keywords: (row.keywords || []).slice(0, 6), tags: (row.tags || []).slice(), ...next(w, h) }, { at: first, event: null });
        store.event(id, { type: "opened", card: card.id, at: first, data });
        store.event(id, { type: "placed", card: card.id, at: first, data: { migrated: true } });
        result.cards += 1;
        for (const n of row.notes || []) {
          const [nw, nh] = SIZE.note;
          store.noteCard(id, row.url, n, { place: next(nw, nh) });
          result.cards += 1;
        }
      } else {
        store.event(id, { type: "opened", at: first, data });
        result.timelineOnly += 1;
      }
    }
    newRow();
    // Thread page links now that the page cards exist.
    for (const th of s.threadList || []) store.questionCard(id, th, { at: th.at || now });
    for (const rep of s.reports || []) {
      const [w, h] = SIZE.report;
      store.reportCard(id, rep, { place: next(w, h) });
      result.cards += 1;
    }
    r.reports = (s.reports || []).slice();
    const caps = (s.captures || []).filter((c) => !isSensitiveUrl(c.url));
    for (const cap of caps) {
      const [w, h] = SIZE.capture;
      if (store.captureCard(id, cap, { place: next(w, h) })) result.cards += 1;
    }
    r.captures = caps;
    d.trail.lastAt = Math.max(d.trail.lastAt, s.updated || 0);
    store.save(id);
    result.trails += 1;
  }
  // Most recently used first; NODE opens on the session that was current.
  const byUse = store.ids().sort((a, b) => (store.get(b)?.trail.lastAt || 0) - (store.get(a)?.trail.lastAt || 0));
  store.index.order = byUse;
  if (currentId && store.has(currentId)) store.index.current = currentId;
  else if (!store.index.current && byUse.length) store.index.current = byUse[0];
  store.index.migratedAt = now;
  store.saveIndex();
  return result;
}

// A storage object for ResearchStore (core/research.js) that reads and writes
// sessions through the trail store: "<id>.json" is a trail's session view,
// "current.txt" is the trail NODE is on. This keeps every research:* channel
// working on the new storage.
function sessionStorageOver(store) {
  return {
    read(name) {
      if (name === "current.txt") return store.index.current || null;
      const m = /^(.+)\.json$/.exec(name);
      const s = m && store.sessionView(m[1]);
      return s ? JSON.stringify(s) : null;
    },
    write(name, text) {
      if (name === "current.txt") {
        const id = String(text || "").trim();
        if (id && store.has(id) && store.index.current !== id) store.switchTo(id);
        return;
      }
      const m = /^(.+)\.json$/.exec(name);
      if (!m) return;
      try {
        store.applySession(JSON.parse(text));
      } catch (_) {}
    },
    list() {
      return store.ids().map((id) => `${id}.json`).concat(store.index.current ? ["current.txt"] : []);
    },
  };
}

module.exports = { cleanArchive, ARCHIVE_FIELDS, REVIEW, reviewOf, MARKS, trailNameFrom, TrailStore, migrateSessions, sessionStorageOver, monogram, hashId, mediaKindOf, SIZE, MEDIA_KINDS, MEDIA_SIZE, ENGAGED_MS, SESSION_GAP_MS, EVENT_TYPES, CARD_KINDS, LINE_KINDS };
