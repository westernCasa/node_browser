// Tab cards (B156): core/tab-card.js and TrailStore.tabCard / tabVisit /
// tabTitle / tabClosed / tabHistory; navigated events in the timeline;
// trail files, exports and sync carry tab cards.
// Run: node test/tab-card-demo.js
const assert = require("assert");
const { TrailStore } = require("../core/trail");
const { memoryStorage } = require("../core/storage");
const T = require("../core/tab-card");
const TF = require("../core/trail-file");
const X = require("../core/research-export");
let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);

// ---- the helpers ----
assert.ok(T.recordable("https://abyssalnotes.example/reef"));
assert.ok(!T.recordable("https://accounts.google.com/signin"));
assert.ok(!T.recordable("file:///x"));
assert.ok(!T.recordable(""));
const evs = [
  { type: "navigated", card: "t1", at: 1, data: { url: "https://a.example/1", title: "One" } },
  { type: "opened", card: "t1", at: 2, data: { url: "https://a.example/x" } },
  { type: "navigated", card: "t1", at: 3, data: { url: "https://a.example/2" } },
  { type: "navigated", card: "t1", at: 4, data: { url: "https://a.example/2", title: "Two" } },
  { type: "navigated", card: "t2", at: 5, data: { url: "https://b.example/" } },
];
const h = T.history(evs, { id: "t1" }, (u) => (u.endsWith("/1") ? "One (loaded)" : ""));
assert.deepStrictEqual(h.map((x) => [x.url, x.title, x.at]), [["https://a.example/2", "Two", 4], ["https://a.example/1", "One (loaded)", 1]]);
assert.deepStrictEqual(T.history([], { id: "f", history: [{ url: "https://c.example/", title: "C" }, { url: "javascript:x" }] }).map((x) => x.url), ["https://c.example/"]);
const f = T.face({ id: "t1", url: "https://www.a.example/2", title: "", closed: true }, [...h, ...h, ...h]);
assert.deepStrictEqual([f.title, f.host, f.state, f.count, f.pages.length, f.more], ["Two", "a.example", "Closed", "6 pages", 4, 2]);
assert.strictEqual(T.face({ id: "x" }, []).title, "New tab");
ok("helpers: recordable, history (newest first, reloads once), face");

// ---- the store ----
let now = 1000;
const store = new TrailStore(memoryStorage(), { device: "desktop", now: () => now });
const id = store.create("Reefs").trail.id;
const a = store.tabCard(id, { url: "https://abyssalnotes.example/reef", title: "Reef notes", x: 400, y: 300 });
assert.strictEqual(a.kind, "tab");
assert.deepStrictEqual([a.x, a.y, a.w, a.h, a.closed], [400, 300, 300, 290, false]);
assert.strictEqual(store.events(id).filter((e) => e.type === "navigated" && e.card === a.id).length, 1);
now += 1000;
store.tabVisit(id, a.id, "https://abyssalnotes.example/vents", { title: "" });
store.tabTitle(id, a.id, "https://abyssalnotes.example/vents", "Hydrothermal vents");
store.tabVisit(id, a.id, "https://abyssalnotes.example/vents"); // a reload: no new event
assert.strictEqual(store.tabVisit(id, a.id, "https://bank.example/login"), null); // B66
assert.strictEqual(store.card(id, a.id).url, "https://abyssalnotes.example/vents");
assert.deepStrictEqual(store.tabHistory(id, a.id).map((x) => x.title), ["Hydrothermal vents", "Reef notes"]);
assert.strictEqual(store.events(id).filter((e) => e.type === "navigated").length, 2);
ok("a tab card records each page it shows as a navigated event; sign-in pages are left out");

// A tab opened from another tab: near it, with an arrow.
const b = store.tabCard(id, { url: "https://abyssalnotes.example/squid", source: a.id });
assert.ok(store.get(id).lines.some((l) => l.from === a.id && l.to === b.id && l.kind === "nav"));
assert.ok(!(b.x < a.x + a.w && a.x < b.x + b.w && b.y < a.y + a.h && a.y < b.y + b.h), "no overlap");
// A first page that is a sign-in page: the card starts as "New tab".
const c = store.tabCard(id, { url: "https://accounts.example/login" });
assert.deepStrictEqual([c.url, c.title], ["", ""]);
assert.strictEqual(store.events(id).filter((e) => e.card === c.id && e.type === "navigated").length, 0);
ok("tabs opened from a tab go near it with an arrow; a sign-in first page is left off");

// Closing keeps the card and its history; opening again is an event too.
now += 1000;
assert.ok(store.tabClosed(id, a.id, true));
assert.strictEqual(store.tabClosed(id, a.id, true), null);
assert.strictEqual(store.card(id, a.id).closed, true);
assert.ok(store.tabClosed(id, a.id, false));
const edits = store.events(id).filter((e) => e.type === "edited" && e.card === a.id).map((e) => e.data.tab);
assert.deepStrictEqual(edits, ["closed", "open"]);
ok("closing and reopening: the card stays, each is an edited event");

// The snapshot carries each tab card's history; the timeline tags pages with their tab.
store.visit(id, "https://abyssalnotes.example/vents", { title: "Hydrothermal vents" });
const snap = store.snapshot(id);
assert.strictEqual(snap.cards.find((k) => k.id === a.id).history.length, 2);
const item = snap.timeline.flatMap((s) => s.items).find((i) => i.url === "https://abyssalnotes.example/vents");
assert.strictEqual(item.tab, a.id);
ok("snapshot: history on tab cards; timeline pages carry their tab card");

// ---- trail files ----
const md = TF.toTrailMd({ ...snap, cards: snap.cards.map((k) => (k.id === a.id ? { ...k, closed: true } : k)) }, { by: "Sven", timeline: false });
assert.ok(md.includes("### [Hydrothermal vents](https://abyssalnotes.example/vents) · tab"), md);
assert.ok(md.includes("- [Reef notes](https://abyssalnotes.example/reef)"));
assert.ok(md.includes("### Tab: New tab"));
assert.ok(!md.includes("bank.example") && !md.includes("accounts.example"));
const parsed = TF.parseTrailMd(md);
const back = parsed.cards.find((k) => k.id === a.id);
assert.deepStrictEqual([back.kind, back.closed, back.history.map((x) => x.title)], ["tab", true, ["Hydrothermal vents", "Reef notes"]]);
const opened = store.importFile(parsed, { current: false });
const oid = opened.trail.id;
assert.strictEqual(store.snapshot(oid).cards.find((k) => k.id === a.id).history.length, 2);
ok("trail files keep tab cards with their pages and closed state");

// ---- exports ----
const out = X.exportTrail(snap, "obsidian", { by: "Sven" });
assert.ok(out.files.some((f) => /node-kind: tab/.test(f.text)));
ok("exports name tab cards");

// ---- another device accepts navigated events (sync, B50) ----
const phone = new TrailStore(memoryStorage(), { device: "phone", now: () => now });
const pid = phone.create("Reefs", { id }).trail.id;
for (const e of store.events(id)) phone.addEvent(pid, e);
assert.ok(phone.events(pid).some((e) => e.type === "navigated" && e.card === a.id));
ok("navigated events are accepted from another device");
