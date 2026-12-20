// Resume note (B155): core/resume-note.js and TrailStore.resumeNote; the
// timeline keeps each note; sync carries it; exports and trail files leave it out.
// Run: node test/resume-note-demo.js
const assert = require("assert");
const { TrailStore } = require("../core/trail");
const { memoryStorage } = require("../core/storage");
const { SyncEngine } = require("../core/sync");
const R = require("../core/resume-note");
const TF = require("../core/trail-file");
const X = require("../core/research-export");
let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);

// ---- the helpers ----
assert.strictEqual(R.clean("  a  \r\n\r\n\r\n\r\nb "), "a\n\nb");
assert.strictEqual(R.clean("x".repeat(2000)).length, R.MAX);
assert.deepStrictEqual(R.addPrompt("", "open"), { text: "Still checking ", caret: 15 });
assert.strictEqual(R.addPrompt("Still checking pH.  ", "next").text, "Still checking pH.\nNext, check ");
assert.strictEqual(R.addPrompt("a", "nope").text, "a");
assert.strictEqual(R.firstLine("\n  First line \nsecond"), "First line");
assert.ok(R.firstLine("y".repeat(300)).endsWith("…"));
const srcs = R.sources(
  [
    { id: "a", kind: "page", url: "https://a.example/" , title: "A" },
    { id: "b", kind: "note", text: "no address" },
    { id: "c", kind: "page", url: "https://bank.example/login", title: "Sign in" },
    { id: "d", kind: "video", url: "https://v.example/", title: "D", removed: true },
    { id: "e", kind: "video", url: "https://v.example/2", title: "E" },
  ],
  { isSensitive: (u) => /login/.test(u) },
);
assert.deepStrictEqual(srcs.map((s) => s.card), ["e", "a"], "newest first; no notes, sign-in pages or removed cards");
ok("clean, prompts, first line and source choices");

// ---- the store ----
let clock = 1e12;
const store = new TrailStore(memoryStorage(), { now: () => (clock += 1000) });
const id = store.current().trail.id;
const page = store.placePage(id, "https://paper.example/one", { title: "Paper one" });
const login = store.placePage(id, "https://bank.example/login", { title: "Sign in" });
assert.strictEqual(login, null, "sign-in pages are never cards");

assert.strictEqual(store.resumeNote(id, { text: "   " }), null, "nothing to clear");
const n1 = store.resumeNote(id, { text: "Still checking whether rye helps.", source: page.id });
assert.strictEqual(n1.text, "Still checking whether rye helps.");
assert.strictEqual(n1.url, "https://paper.example/one");
assert.strictEqual(n1.title, "Paper one");
assert.deepStrictEqual(store.get(id).trail.resume, n1);
const e1 = store.events(id).at(-1);
assert.strictEqual(e1.type, "noted");
assert.strictEqual(e1.data.resume, n1.text);
assert.strictEqual(e1.data.source, page.id);
assert.strictEqual(e1.card, undefined, "not a card event");
assert.strictEqual(store.resumeNote(id, { text: n1.text, source: page.id }), store.get(id).trail.resume, "the same note again: no new event");
assert.strictEqual(store.events(id).filter((e) => e.data?.resume !== undefined).length, 1);
ok("a note is saved with its source, as a noted event with its own time");

const n2 = store.resumeNote(id, { text: "Next, check the 1998 study.", source: "missing" });
assert.strictEqual(n2.url, undefined, "an unknown source is left out");
assert.strictEqual(store.list().find((t) => t.id === id).resume.text, n2.text, "the list carries the latest note");
const items = store.timeline(id).flatMap((s) => s.items).filter((i) => i.resume);
assert.deepStrictEqual(items.map((i) => i.title), [n2.text, n1.text], "the timeline keeps both, newest first");
assert.strictEqual(items[1].url, "https://paper.example/one");
assert.strictEqual(items[1].source.card, page.id);
assert.strictEqual(items[1].type, "resume");
ok("each note is a timeline entry; the trail keeps the latest");

const cleared = store.resumeNote(id, { text: "" });
assert.strictEqual(cleared.text, "");
assert.strictEqual(store.get(id).trail.resume, undefined);
assert.strictEqual(store.events(id).at(-1).type, "edited");
assert.strictEqual(store.timeline(id).flatMap((s) => s.items).filter((i) => i.resume).length, 2, "older notes stay in the timeline");
ok("clearing takes the note off the trail as an edited event");

// ---- private: not in exports or trail files ----
store.resumeNote(id, { text: "Private thought about rye", source: page.id });
const snap = store.snapshot(id);
for (const f of Object.keys(X.FORMATS)) {
  const out = X.exportTrail(snap, f, { timeline: true });
  const text = JSON.stringify(out);
  assert.ok(!text.includes("Private thought"), `${f} export leaves the note out`);
}
assert.ok(!TF.toTrailMd(snap, { by: "Sven" }).includes("Private thought"), "the trail file leaves it out");
ok("exports and the trail file leave the note out");

// ---- read only ----
const ro = store.create("Opened");
store.get(ro.trail.id).trail.readonly = true;
assert.strictEqual(store.resumeNote(ro.trail.id, { text: "x" }), null, "an opened file is read only");
ok("read-only trails refuse a note");

// ---- sync ----
const mk = (dev) => {
  let t = 2e12;
  const now = () => (t += 1000);
  const s = new TrailStore(memoryStorage(), { device: dev === "aaaa" ? "desktop" : "phone", now });
  return { store: s, engine: new SyncEngine(s, memoryStorage(), { device: dev, now }) };
};
const mac = mk("aaaa");
const phone = mk("bbbb");
const tid = mac.store.current().trail.id;
const p2 = mac.store.placePage(tid, "https://paper.example/two", { title: "Paper two" });
mac.store.resumeNote(tid, { text: "Next, check paper two.", source: p2.id });
phone.engine.apply(mac.engine.collect());
assert.strictEqual(phone.store.get(tid).trail.resume.text, "Next, check paper two.");
assert.strictEqual(phone.store.get(tid).trail.resume.url, "https://paper.example/two");
assert.ok(phone.store.timeline(tid).flatMap((s) => s.items).some((i) => i.resume), "the event syncs too");
phone.store.resumeNote(tid, { text: "Changed on the phone." });
mac.engine.apply(phone.engine.collect());
assert.strictEqual(mac.store.get(tid).trail.resume.text, "Changed on the phone.");
phone.store.resumeNote(tid, { text: "" });
mac.engine.apply(phone.engine.collect());
assert.strictEqual(mac.store.get(tid).trail.resume, undefined, "clearing syncs");
ok("the note and its events sync between devices");

console.log(`# ${n} passed`);
