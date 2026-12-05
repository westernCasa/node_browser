// Trail store (B100): core/trail.js. Run: npm run test:trail
const assert = require("assert");
const { TrailStore, migrateSessions, sessionStorageOver, ENGAGED_MS } = require("../core/trail");
const { ResearchStore } = require("../core/research");
const { memoryStorage } = require("../core/storage");

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);
let clock = Date.parse("2026-11-05T14:00:00Z");
const now = () => clock;
const tick = (ms) => (clock += ms);

// ---- event log, cards, timeline ----
{
  const files = memoryStorage();
  const store = new TrailStore(files, { now });
  const t = store.current();
  assert.ok(t.trail.id && store.ids().length === 1, "a first launch gets a new trail");
  const id = t.trail.id;
  store.visit(id, "https://example.com/a", { title: "A", keywords: ["alpha"] });
  tick(10_000);
  store.visit(id, "https://example.com/b", { title: "B", dwell: 6000 });
  tick(5_000);
  store.visit(id, "https://accounts.google.com/signin", { title: "Sign in" });
  store.visit(id, "https://search.brave.com/search?q=x", { title: "Search" });
  const lines = files.read(`${id}/events.jsonl`).trim().split("\n");
  assert.strictEqual(lines.length, 2, "sign-in pages and search results are not recorded");
  ok("visits are opened events in events.jsonl; sign-in and search pages are left out");

  const a = store.addCard(id, { kind: "page", url: "https://example.com/a", title: "A", x: 0, y: 0 });
  assert.ok(a && store.snapshot(id).cards.length === 1);
  assert.strictEqual(store.addCard(id, { kind: "page", url: "https://example.com/login/password", title: "x", x: 0, y: 0 }), null, "sign-in pages never become cards");
  const tl = store.timeline(id);
  assert.strictEqual(tl.length, 1);
  const items = tl[0].items;
  assert.deepStrictEqual(items.map((i) => i.title), ["B", "A"], "newest first");
  assert.strictEqual(items.find((i) => i.title === "B").timelineOnly, true);
  assert.strictEqual(items.find((i) => i.title === "B").dwell, 6000);
  assert.strictEqual(items.find((i) => i.title === "A").timelineOnly, false);
  ok("a page with a card is on the canvas; a page without one is timeline-only, with its time on page");

  tick(31 * 60_000);
  store.visit(id, "https://example.com/c", { title: "C" });
  store.event(id, { type: "opened", device: "phone", data: { url: "https://example.com/p", title: "From phone" } });
  const tl2 = store.timeline(id);
  assert.strictEqual(tl2.length, 3, "a gap over 30 minutes and another device start new sessions");
  assert.deepStrictEqual(tl2.map((s) => s.device).sort(), ["desktop", "desktop", "phone"]);
  ok("sessions: grouped by device, split at gaps over 30 minutes");

  // Lines survive removing a card and come back when it is put back.
  const b = store.addCard(id, { kind: "page", url: "https://example.com/b", title: "B", x: 400, y: 0 });
  const line = store.link(id, a.id, b.id, { kind: "you", label: "supports" });
  store.removeCard(id, b.id);
  assert.ok(!store.snapshot(id).cards.some((c) => c.id === b.id), "removed card is off the canvas");
  assert.ok(store.get(id).lines.some((l) => l.id === line.id), "its line is kept");
  assert.ok(store.timeline(id).some((s) => s.items.some((i) => i.title === "B" && i.removedFromCanvas)));
  store.restoreCard(id, b.id);
  assert.ok(store.snapshot(id).cards.some((c) => c.id === b.id) && store.snapshot(id).lines.some((l) => l.id === line.id));
  ok("removing a card keeps its events and lines; putting it back restores them");

  store.moveCard(id, a.id, 120, 80);
  assert.strictEqual(store.card(id, a.id).pinned, true, "a moved card is pinned");
  ok("a card the person moved is pinned");

  // Link, group, rename and resolve are events with their own times.
  const before = store.events(id).length;
  tick(1000);
  const tLink = clock;
  store.link(id, b.id, a.id, { kind: "you" });
  tick(1000);
  const g = store.group(id, { x: -20, y: -50, w: 900, h: 400, label: "Temperature" });
  tick(1000);
  store.renameGroup(id, g.id, "Warmth");
  tick(1000);
  store.resolveGroup(id, g.id, true);
  const ev = store.events(id).slice(before);
  assert.deepStrictEqual(ev.map((e) => e.type), ["linked", "grouped", "renamed", "resolved"]);
  assert.strictEqual(ev[0].at, tLink);
  assert.ok(ev[1].at > ev[0].at && ev[2].at > ev[1].at && ev[3].at > ev[2].at, "each has its own time");
  assert.deepStrictEqual(ev[1].data.cards.sort(), [a.id, b.id].sort(), "the group event names the cards inside it");
  ok("link, group, rename and resolve are recorded as events with their own times");

  // Everything reloads from disk.
  const again = new TrailStore(files, { now });
  assert.strictEqual(again.current().trail.id, id);
  assert.strictEqual(again.events(id).length, store.events(id).length);
  assert.strictEqual(again.snapshot(id).cards.length, store.snapshot(id).cards.length);
  again.setView(id, { x: -300, y: 40, z: 0.6, selected: a.id, openTabs: ["https://example.com/a", "file:///x"] });
  const third = new TrailStore(files, { now });
  assert.deepStrictEqual(third.view(id), { x: -300, y: 40, z: 0.6, openTabs: ["https://example.com/a"], mosaic: [], selected: a.id });
  third.setView(id, { z: 9 });
  assert.strictEqual(third.view(id).z, 2.5, "zoom is kept between 20% and 250%");
  ok("trail, events and view reload from storage; view keeps position, zoom, selection and open tabs");

  // A half-written last line (a crash) does not lose the rest.
  files.write(`${id}/events.jsonl`, files.read(`${id}/events.jsonl`) + '{"id":"broken","at":');
  assert.strictEqual(new TrailStore(files, { now }).events(id).length, store.events(id).length);
  ok("a broken last line in events.jsonl is skipped");
}

// ---- migration from sessions/ ----
const session = (id, extra) => ({
  id,
  name: "Sourdough starters",
  started: Date.parse("2026-10-27T14:00:00Z"),
  updated: Date.parse("2026-10-28T09:41:00Z"),
  pins: ["hydration"],
  trail: [
    { url: "https://kingarthurbaking.com/cold-kitchen", title: "Keeping a starter in a cold kitchen", firstAt: Date.parse("2026-10-27T14:10:00Z"), lastAt: Date.parse("2026-10-27T14:12:00Z"), visits: 1, keywords: ["temperature"] },
    { url: "https://en.wikipedia.org/wiki/Sourdough", title: "Sourdough", firstAt: Date.parse("2026-10-27T14:05:00Z"), lastAt: Date.parse("2026-10-27T14:05:00Z"), visits: 1, keywords: [] },
    { url: "https://reddit.com/r/Sourdough/rye", title: "Rye vs wheat", firstAt: Date.parse("2026-10-27T14:40:00Z"), lastAt: Date.parse("2026-10-27T14:40:05Z"), visits: 3, keywords: ["rye"] },
    { url: "https://theperfectloaf.com/levain", title: "Levain basics", firstAt: Date.parse("2026-10-27T14:20:00Z"), lastAt: Date.parse("2026-10-27T14:20:00Z"), visits: 1, keywords: [], notes: [{ id: "n1", by: "Sven", at: Date.parse("2026-10-27T14:21:00Z"), text: "Read later" }] },
    { url: "https://ncbi.nlm.nih.gov/ecology", title: "Microbial ecology", firstAt: Date.parse("2026-10-28T09:30:00Z"), lastAt: Date.parse("2026-10-28T09:30:00Z"), visits: 1, keywords: [] },
    { url: "https://youtube.com/watch?v=hydr", title: "Hydration explained", firstAt: Date.parse("2026-10-28T09:15:00Z"), lastAt: Date.parse("2026-10-28T09:15:00Z"), visits: 1, keywords: [] },
    { url: "https://accounts.google.com/signin", title: "Sign in", firstAt: 1, lastAt: 1, visits: 1, keywords: [] },
  ],
  opened: [{ url: "https://example.org/x", title: "X", query: "q", at: 5 }],
  dismissed: ["https://example.org/y"],
  threadList: [{ id: "q1", title: "Does 100% hydration matter?", status: "open", conclusion: "", tags: ["hydration"], pages: ["https://ncbi.nlm.nih.gov/ecology"], by: "Sven", at: Date.parse("2026-10-28T09:31:00Z"), replies: [{ id: "r1", by: "Sven", at: Date.parse("2026-10-28T09:32:00Z"), text: "Not sure yet", replies: [] }] }],
  reports: [{ at: Date.parse("2026-10-27T14:18:00Z"), question: "What temperature range do starters need?", file: "report-1.md", sources: ["https://a.example"] }],
  captures: [{ at: Date.parse("2026-10-27T14:11:00Z"), libraryId: "L1", kind: "shot", name: "shot-1.png", url: "https://kingarthurbaking.com/cold-kitchen", title: "Cold kitchen" }],
  ...extra,
});
{
  const old = memoryStorage({ "s1.json": JSON.stringify(session("s1")), "s2.json": JSON.stringify({ ...session("s2"), name: "Other", updated: 5, threadList: [], reports: [], captures: [] }), "current.txt": "s1", "broken.json": "{" });
  const files = memoryStorage();
  const store = new TrailStore(files, { now });
  const res = migrateSessions(old, store, { openTabsByTrail: { s1: ["https://youtube.com/watch?v=hydr"] }, now: now() });
  assert.strictEqual(res.trails, 2);
  assert.deepStrictEqual(res.skipped, ["broken.json"]);
  assert.strictEqual(store.current().trail.id, "s1", "NODE opens on the session that was current");
  const snap = store.snapshot("s1");
  const urls = snap.cards.filter((c) => c.kind === "page").map((c) => c.url).sort();
  assert.deepStrictEqual(urls, ["https://kingarthurbaking.com/cold-kitchen", "https://ncbi.nlm.nih.gov/ecology", "https://reddit.com/r/Sourdough/rye", "https://theperfectloaf.com/levain", "https://youtube.com/watch?v=hydr"]);
  ok("migration: pages with 20 s or more, two reads, a note, a thread link or an open tab become cards");
  const only = store.timeline("s1").flatMap((s) => s.items).filter((i) => i.timelineOnly);
  assert.deepStrictEqual(only.map((i) => i.title), ["Sourdough"]);
  assert.strictEqual(only[0].dwellUnknown, true, "marked as having no recorded time on page");
  assert.ok(!JSON.stringify(store.get("s1")).includes("accounts.google.com") && !files.read("s1/events.jsonl").includes("accounts.google.com"), "sign-in pages are dropped");
  ok("migration: other pages stay timeline-only with no recorded time; sign-in pages are dropped");
  const kinds = snap.cards.map((c) => c.kind).sort();
  assert.deepStrictEqual(kinds, ["media", "note", "page", "page", "page", "page", "page", "question", "report"], "a screenshot becomes a media card (B114)");
  const q = snap.cards.find((c) => c.kind === "question");
  assert.strictEqual(q.replies[0].text, "Not sure yet");
  const eco = snap.cards.find((c) => c.url === "https://ncbi.nlm.nih.gov/ecology");
  assert.ok(snap.lines.some((l) => l.from === eco.id && l.to === q.id && l.kind === "you"), "thread page link becomes a drawn line");
  const note = snap.cards.find((c) => c.kind === "note");
  assert.ok(snap.lines.some((l) => l.from === note.id && l.kind === "auto"), "note is linked to its page");
  ok("migration: threads, notes, reports and captures become cards, with their lines");
  const overlaps = snap.cards.some((a, i) => snap.cards.some((b, j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
  assert.ok(!overlaps, "no cards overlap");
  assert.deepStrictEqual(store.get("s1").research.pins, ["hydration"]);
  assert.strictEqual(store.pageRows("s1").find((r) => r.url.includes("rye")).visits, 3);
  ok("migration: no overlaps; pins, visit counts and results kept");
  // Running it again changes nothing; the old files are still there.
  const before = files.read("s1/events.jsonl");
  migrateSessions(old, store, { now: now() });
  assert.strictEqual(files.read("s1/events.jsonl"), before);
  assert.ok(old.read("s1.json"), "sessions/ is left in place");
  ok("migration runs once and leaves sessions/ untouched");

  // ---- research:* over the trail store ----
  const research = new ResearchStore(sessionStorageOver(store));
  assert.strictEqual(research.current.id, "s1");
  assert.strictEqual(research.current.threadList[0].id, "q1");
  assert.deepStrictEqual(research.current.trail.find((r) => r.url.includes("levain")).notes.map((x) => x.text), ["Read later"]);
  research.visit("https://example.com/new", "New page", ["new"]);
  research.addThread({ title: "New question", by: "Sven" });
  research.addNote("https://example.com/new", { by: "Sven", text: "A note" });
  research.saveNow();
  const t2 = new TrailStore(files, { now });
  assert.ok(t2.pageRows("s1").some((r) => r.url === "https://example.com/new" && r.title === "New page"));
  assert.ok(t2.snapshot("s1").cards.some((c) => c.kind === "question" && c.title === "New question"));
  assert.ok(t2.snapshot("s1").cards.some((c) => c.kind === "note" && c.text === "A note"));
  ok("research:* writes land in the trail store: visits, threads, notes");
  const removedThread = research.current.threadList.find((x) => x.title === "New question").id;
  research.removeThread(removedThread);
  research.saveNow();
  assert.ok(!new TrailStore(files, { now }).card("s1", removedThread));
  research.create("Second trail");
  assert.strictEqual(new TrailStore(files, { now }).index.current, research.current.id);
  research.switchTo("s1");
  assert.strictEqual(new TrailStore(files, { now }).index.current, "s1");
  assert.ok(research.list().length === 3 && research.list().some((x) => x.name === "Second trail"));
  ok("research:* new, switch, list and delete go through the trail store");
  const evBefore = store.events("s1").length;
  research.saveNow();
  research.saveNow();
  assert.strictEqual(store.events("s1").length, evBefore, "saving without changes adds no events");
  ok("saving the same session twice adds no events");
}

// ---- Opened trail files (B109): read only, Save as new trail ----
{
  const fs = require("fs"), path = require("path");
  const TF = require("../core/trail-file");
  const text = fs.readFileSync(path.join(__dirname, "..", "docs", "sourdough-starters.trail.md"), "utf8").replace(/\r\n/g, "\n"); // Windows checks it out with CRLF
  const parsed = TF.parseTrailMd(text);
  const store = new TrailStore(memoryStorage(), { now });
  const mine = store.current().trail.id;
  const d = store.importFile(parsed, { file: "/x/Sourdough starters.trail.md" });
  const id = d.trail.id;
  assert.ok(d.trail.readonly && d.trail.from === "Sven" && d.trail.startHere === "q2" && /Winter is solved/.test(d.trail.note));
  assert.strictEqual(store.index.current, id, "the opened file becomes the current trail");
  assert.deepStrictEqual([d.cards.length, d.groups.length, d.lines.length], [parsed.cards.length, parsed.groups.length, parsed.lines.length]);
  ok("a v2 file comes in read only with its cards, groups, links, note and Start here");
  const evs = store.events(id);
  assert.ok(evs.length > 0 && evs.every((e, i) => i === 0 || evs[i - 1].at <= e.at), "events are in time order");
  assert.ok(evs.every((e) => e.actor === "Sven"), "events are the sender's");
  assert.ok(evs.some((e) => e.type === "linked") && evs.some((e) => e.type === "grouped"));
  const tl = store.timeline(id);
  assert.deepStrictEqual(tl.map((x) => x.device), ["desktop", "phone", "desktop", "desktop"], "today, today on the phone, oct 28, oct 27");
  assert.deepStrictEqual(tl[0].items.filter((i) => i.timelineOnly).map((i) => i.title), ["Starter smells like nail polish", "Sourdough"], "timeline-only items without an address are kept apart");
  assert.strictEqual(new Date(tl[0].startAt).getDate(), new Date(parsed.trail.at).getDate(), "\"today\" is the day the file was sent");
  ok("the sender's timeline comes in as events, in order, marked as theirs (today and yesterday read from the day it was sent)");
  assert.strictEqual(store.importFile(parsed).trail.id, id);
  assert.strictEqual(store.ids().length, 2);
  ok("opening the same file again goes back to the same trail");
  const c = d.cards.find((k) => k.kind === "page");
  const before = JSON.stringify(store.get(id).cards);
  const nEv = store.events(id).length;
  assert.strictEqual(store.moveCard(id, c.id, 1, 1), null);
  assert.strictEqual(store.removeCard(id, c.id), null);
  assert.strictEqual(store.placePage(id, "https://example.com/new", { title: "New" }), null);
  assert.strictEqual(store.searchCard(id, { query: "rye", url: "https://duckduckgo.com/?q=rye" }), null);
  assert.strictEqual(store.bounce(id, "https://example.com/quick", 3000), null);
  const research = new ResearchStore(sessionStorageOver(store));
  research.switchTo(id);
  research.visit("https://example.com/later", "Later", []);
  research.rename("Mine now");
  research.saveNow();
  assert.strictEqual(JSON.stringify(store.get(id).cards), before);
  assert.strictEqual(store.events(id).length, nEv);
  assert.strictEqual(store.get(id).trail.name, "Sourdough starters");
  ok("moving, removing, placing, search cards, bounces, visits and renames leave it unchanged");
  const copy = store.saveAsNew(id);
  assert.ok(copy && !copy.trail.readonly && copy.trail.name === "Sourdough starters · Sven" && copy.trail.id !== id);
  assert.strictEqual(copy.cards.length, d.cards.length);
  assert.strictEqual(store.events(copy.trail.id).length, nEv);
  assert.ok(store.moveCard(copy.trail.id, c.id, 5, 5));
  assert.strictEqual(store.get(id).cards.find((k) => k.id === c.id).x, c.x, "the opened file does not move");
  assert.ok(store.has(mine));
  ok("Save as new trail makes an editable copy with the same cards and history");
  const out = TF.toTrailMd(store.snapshot(id), { by: parsed.trail.by, at: parsed.trail.at, note: d.trail.note, startHere: d.trail.startHere });
  const body = (t) => t.split("\n## Timeline")[0].replace(/^id: .*$/m, "");
  assert.strictEqual(body(out), body(text));
  ok("an opened file writes back out with the same cards, groups and links");
}

// ---- Media cards (B114) ----
{
  const TF = require("../core/trail-file");
  const store = new TrailStore(memoryStorage(), { now });
  const id = store.current().trail.id;
  store.visit(id, "https://example.com/bread", { title: "Bread" });
  const page = store.placePage(id, "https://example.com/bread", { title: "Bread" });
  const img = store.mediaCard(id, { lib: "L1", media: "image", title: "Crumb", src: "https://img.example.com/crumb.jpg?utm_source=x", url: "https://example.com/bread" });
  assert.ok(img && img.kind === "media" && img.media === "image" && img.lib === "L1" && img.w === 300);
  assert.ok(store.snapshot(id).lines.some((l) => l.from === page.id && l.to === img.id && l.kind === "auto" && l.label === "captured from"));
  assert.strictEqual(store.mediaCard(id, { lib: "L1", media: "image" }).id, img.id, "the same Library item is one card");
  assert.strictEqual(store.mediaCard(id, { lib: "L9", media: "pdf" }), null);
  assert.strictEqual(store.mediaCard(id, { media: "image" }), null, "needs a Library item or an address");
  assert.ok(store.events(id).some((e) => e.type === "captured" && e.card === img.id));
  ok("a Library image becomes a media card next to its page, with a captured-from line");
  store.removeCard(id, img.id);
  assert.ok(store.mediaCard(id, { lib: "L1", media: "image" }) && !store.card(id, img.id).removed, "putting it on again brings it back");
  // Screenshots and media saved to the Library come in as media cards.
  const shot = store.captureCard(id, { libraryId: "L2", kind: "shot", name: "shot-1.png", url: "https://example.com/bread", title: "Bread", at: now() });
  const clip = store.captureCard(id, { libraryId: "L3", kind: "media", name: "media-1.webm", url: "https://example.com/bread", src: "https://cdn.example.com/clip.webm", at: now() });
  assert.ok(shot.kind === "media" && shot.media === "screenshot" && clip.media === "video" && clip.src === "https://cdn.example.com/clip.webm" && clip.title === "Video from example.com");
  store.removeCard(id, shot.id);
  store.captureCard(id, { libraryId: "L2", kind: "shot", name: "shot-1.png", url: "https://example.com/bread", title: "Bread", at: now() });
  assert.ok(store.card(id, shot.id).removed, "a removed screenshot stays removed when the session is saved again");
  ok("screenshots and saved media come in as media cards; a removed one stays removed");
  store.mediaCard(id, { lib: "L2", media: "screenshot" }); // Put on canvas again
  store.mediaCard(id, { lib: "L4", media: "audio", title: "Mic test" });
  const md = TF.toTrailMd(store.snapshot(id), { by: "Sven" });
  assert.ok(/^### !\[Crumb\]\(https:\/\/img\.example\.com\/crumb\.jpg\)$/m.test(md), "an image links to where it came from, without tracking codes");
  assert.ok(/^### Screenshot: Bread$/m.test(md) && /^### \[Video from example\.com\]\(https:\/\/cdn\.example\.com\/clip\.webm\) · video clip$/m.test(md) && /^### Audio: Mic test$/m.test(md));
  assert.ok(!/L1|L2|L3|L4|shot-1\.png|scoutlib/.test(md), "Library ids and files never go in");
  assert.strictEqual((md.match(/^The file stayed on the sender's computer\.$/gm) || []).length, 2, "screenshot and recording say so");
  const back = TF.parseTrailMd(md);
  const m = back.cards.filter((c) => c.kind === "media").map((c) => [c.media, c.src || "", c.url || ""].join(" "));
  assert.deepStrictEqual(m.sort(), ["audio  ", "image https://img.example.com/crumb.jpg https://example.com/bread", "screenshot  https://example.com/bread", "video https://cdn.example.com/clip.webm https://example.com/bread"].sort());
  assert.strictEqual(TF.toTrailMd(back, { by: "Sven", at: back.trail.at }), md);
  ok("in a trail file, media cards link to where they came from; nothing from the computer goes in; the file reads back the same");
}

// ---- Rename and delete trails from the switcher (B115) ----
{
  const files = memoryStorage();
  const store = new TrailStore(files, { now });
  const a = store.current().trail.id;
  tick(1000);
  const b = store.create("Rye breads").trail.id;
  tick(1000);
  const c = store.create("Starters").trail.id;
  store.visit(c, "https://example.com/levain", { title: "Levain" });
  store.rename(b, "Rye and spelt");
  assert.strictEqual(new TrailStore(files, { now }).get(b).trail.name, "Rye and spelt");
  assert.ok(store.events(b).some((e) => e.type === "renamed"), "a rename is an event");
  ok("renaming a trail that isn't current saves it and records a renamed event");

  // Deleting the current trail makes the most recently used other one current.
  const r = store.remove(c, { at: now() });
  assert.deepStrictEqual(r, { deleted: c, current: b });
  assert.ok(!store.list().some((t) => t.id === c) && store.list().length === 2);
  assert.ok(files.read(`${c}/trail.json`), "files stay until purge, for Undo");
  assert.deepStrictEqual(new TrailStore(files, { now }).deletedIds(), [c]);
  ok("delete takes the trail out of the list and keeps its files; the next trail becomes current");

  // Undo brings it back, current and first, with its pages.
  assert.ok(store.restore(c));
  assert.strictEqual(store.index.current, c);
  assert.strictEqual(store.list()[0].id, c);
  assert.ok(store.pageRows(c).some((x) => x.url === "https://example.com/levain"));
  assert.deepStrictEqual(store.deletedIds(), []);
  assert.strictEqual(store.restore(c), null, "a trail that isn't deleted can't be restored");
  ok("Undo puts the trail back as it was and makes it current");

  // Purge deletes the files of deleted trails only.
  store.remove(b, { at: now() });
  const fresh = new TrailStore(files, { now });
  assert.deepStrictEqual(fresh.purge(), [b]);
  assert.ok(!files.list().some((k) => k.startsWith(`${b}/`)), "every file of the trail is gone");
  assert.ok(files.read(`${a}/trail.json`) && files.read(`${c}/trail.json`), "other trails are untouched");
  assert.deepStrictEqual(fresh.deletedIds(), []);
  assert.deepStrictEqual(fresh.purge(), []);
  ok("purge at start-up deletes only the deleted trails' files");

  // Deleting the last trail starts a new, empty one.
  fresh.remove(a);
  const last = fresh.remove(c);
  assert.ok(last.current && last.current !== a && last.current !== c);
  assert.strictEqual(fresh.list().length, 1);
  assert.strictEqual(fresh.current().trail.id, last.current);
  ok("deleting the only trail starts a new one");

  // An opened file deleted and opened again is kept by purge.
  const TF = require("../core/trail-file");
  const text = require("fs").readFileSync(require("path").join(__dirname, "..", "docs", "sourdough-starters.trail.md"), "utf8").replace(/\r\n/g, "\n");
  const f = fresh.importFile(TF.parseTrailMd(text)).trail.id;
  fresh.remove(f);
  fresh.importFile(TF.parseTrailMd(text));
  assert.deepStrictEqual(fresh.deletedIds().includes(f), false);
  fresh.purge();
  assert.ok(fresh.list().some((t) => t.id === f) && files.read(`${f}/trail.json`));
  ok("a trail file opened again after its trail was deleted survives purge");
}

// ---- 200 cards stay fast ----
{
  const store = new TrailStore(memoryStorage(), { now });
  const id = store.current().trail.id;
  const t0 = Date.now();
  for (let i = 0; i < 200; i++) {
    store.visit(id, `https://example.com/p${i}`, { title: `Page ${i}` });
    store.addCard(id, { kind: "page", url: `https://example.com/p${i}`, title: `Page ${i}`, x: (i % 20) * 300, y: Math.floor(i / 20) * 260 });
  }
  const t1 = Date.now();
  for (let i = 0; i < 20; i++) store.snapshot(id);
  const per = (Date.now() - t1) / 20;
  assert.ok(per < 50, `snapshot of 200 cards took ${per} ms`);
  ok(`200 cards: built in ${t1 - t0} ms; snapshot ${per.toFixed(1)} ms`);
}
// B128: a new trail takes its name from its first search or first page.
{
  const { trailNameFrom } = require("../core/trail");
  assert.strictEqual(trailNameFrom("How to build a levain | King Arthur Baking", { title: true }), "How to build a levain");
  assert.strictEqual(trailNameFrom("Lactic acid bacteria in rye sourdough – Journal of Cereal Science", { title: true }), "Lactic acid bacteria in rye sourdough");
  assert.ok(trailNameFrom("A very long page title about the hydration of sourdough starters in winter", { title: true }).length <= 41);
  assert.strictEqual(trailNameFrom("https://example.com/page"), "");
  const store = new TrailStore(memoryStorage(), { now });
  const a = store.create().trail.id;
  assert.ok(store.get(a).trail.autoName);
  store.nameFromPage(a, "https://accounts.example.com/login", "Sign in | Example");
  assert.ok(/^Research /.test(store.get(a).trail.name), "sign-in pages never name a trail");
  store.nameFromPage(a, "https://www.google.com/search?q=rye+malt", "");
  assert.strictEqual(store.get(a).trail.name, "rye malt");
  store.nameFromPage(a, "https://example.com/x", "Something else");
  assert.strictEqual(store.get(a).trail.name, "rye malt", "once only");
  assert.ok(store.events(a).some((e) => e.type === "renamed" && e.data.auto));
  store.applySession({ ...store.sessionView?.(a), id: a, name: store.get(a).trail.autoFrom });
  assert.strictEqual(store.get(a).trail.name, "rye malt", "a stale session view doesn't undo it");
  const b = store.create("Named").trail.id;
  store.nameFromPage(b, "https://example.com/x", "Page title");
  assert.strictEqual(store.get(b).trail.name, "Named");
  const c = store.create().trail.id;
  store.rename(c, "Mine");
  store.nameFromPage(c, "https://example.com/x", "Page title");
  assert.strictEqual(store.get(c).trail.name, "Mine");
  ok("B128: a new trail is named by its first search or page, once; typed names stay");
}
// B123: several cards moved together.
{
  const store = new TrailStore(memoryStorage(), { now });
  const t = store.create("Moves").trail.id;
  const a = store.freeNote(t, { x: 0, y: 0, text: "a" }), b = store.freeNote(t, { x: 300, y: 0, text: "b" });
  const out = store.moveCards(t, [{ card: a.id, x: 40, y: 60 }, { card: b.id, x: 340, y: 60 }, { card: "nope", x: 1, y: 1 }]);
  assert.strictEqual(out.length, 2);
  assert.deepStrictEqual([store.card(t, a.id).x, store.card(t, a.id).y, store.card(t, b.id).x, store.card(t, a.id).pinned], [40, 60, 340, true]);
  assert.strictEqual(store.events(t).filter((e) => e.type === "moved").length, 2);
  assert.strictEqual(store.moveCards(t, [{ card: a.id, x: NaN, y: 0 }]), null);
  ok("B123: several cards move together, each with its own moved event");
}
// B124: a card resized from its corner, within limits.
{
  const store = new TrailStore(memoryStorage(), { now });
  const t = store.create("Sizes").trail.id;
  const a = store.freeNote(t, { x: 10, y: 20, text: "a" });
  store.resizeCard(t, a.id, 520, 410);
  assert.deepStrictEqual([store.card(t, a.id).w, store.card(t, a.id).h, store.card(t, a.id).x], [520, 410, 10]);
  store.resizeCard(t, a.id, 20, 5000);
  assert.deepStrictEqual([store.card(t, a.id).w, store.card(t, a.id).h], [180, 1200]);
  const ev = store.events(t).filter((e) => e.type === "moved");
  assert.ok(ev.length === 2 && ev[0].data.w === 520 && ev[0].data.h === 410);
  ok("B124: cards resize within 180–1200 × 110–1200, recorded as moved events with the size");
}
// B125: a page card's picture (file name only; the file stays on this computer).
{
  const store = new TrailStore(memoryStorage(), { now });
  const t = store.create("Shots").trail.id;
  store.placePage(t, "https://example.com/a", { title: "A" });
  assert.ok(store.setShot(t, "https://example.com/a", { file: "shot-abc123.jpg", w: 640, h: 400 }));
  assert.strictEqual(store.pageCard(t, "https://example.com/a").shot.file, "shot-abc123.jpg");
  assert.strictEqual(store.setShot(t, "https://example.com/a", { file: "../settings.json" }), null, "only shot-<id>.jpg names");
  assert.strictEqual(store.setShot(t, "https://example.com/none", { file: "shot-x.jpg" }), null);
  assert.ok(!store.events(t).some((e) => e.type === "shot"), "not an event");
  ok("B125: a page card keeps the name of its picture");
}
// A rename sticks: an older view of the session (read before an automatic
// name, a switcher rename or a synced rename) can't put an old name back.
{
  const store = new TrailStore(memoryStorage());
  store.current();
  const research = new ResearchStore(sessionStorageOver(store));
  const id = research.current.id;
  store.autoName(id, "slot machine emulator");
  research.reload();
  const before = store.sessionView(id); // e.g. another screen's copy
  research.rename("Mahimining research");
  research.saveNow();
  assert.strictEqual(store.get(id).trail.name, "Mahimining research", "a rename through the session applies");
  research.visit("https://example.com/a", "A", []);
  research.saveNow();
  store.applySession(before);
  assert.strictEqual(store.get(id).trail.name, "Mahimining research", "an older view keeps the new name");
  store.rename(id, "Slot UI");
  const view = store.sessionView(id);
  research.reload();
  store.applySession({ ...view, name: "Mahimining research" });
  assert.strictEqual(store.get(id).trail.name, "Slot UI", "a rename in the switcher isn't undone by the session");
  research.rename("Slot game UI");
  research.saveNow();
  assert.strictEqual(store.get(id).trail.name, "Slot game UI", "a later rename through the session still applies");
  assert.strictEqual(store.events(id).filter((e) => e.type === "renamed").length, 4, "one renamed event per real rename");
  ok("a rename sticks; an older session view can't put an old name back");
}
{
  // B94: two more link labels, through the trail file and back.
  const TF = require("../core/trail-file");
  const store = new TrailStore(memoryStorage(), { now: () => Date.parse("2026-12-03T10:00:00Z") });
  const id = store.current().trail.id;
  const a = store.placePage(id, "https://example.com/a", { title: "A" });
  const b = store.placePage(id, "https://example.com/b", { title: "B" });
  const c = store.placePage(id, "https://example.com/c", { title: "C" });
  const l1 = store.link(id, a.id, b.id, { kind: "you", label: "samples" });
  const l2 = store.link(id, a.id, c.id, { kind: "you", label: "same source as" });
  assert.ok(l1.label === "samples" && l2.label === "same source as");
  const back = TF.parseTrailMd(TF.toTrailMd(store.get(id), { by: "Ada" }));
  assert.deepStrictEqual(back.lines.filter((l) => l.kind === "you").map((l) => l.label).sort(), ["same source as", "samples"]);
  ok("links can be labelled samples and same source as, and keep it in trail files");
}
console.log(`\n${n} checks passed (ENGAGED_MS ${ENGAGED_MS})`);
