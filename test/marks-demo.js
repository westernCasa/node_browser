// Reasons on pages (B90): TrailStore.setMark, marks, and how the timeline,
// the canvas snapshot and sync carry them. Run: node test/marks-demo.js
const assert = require("assert");
const { TrailStore, MARKS } = require("../core/trail");
const { itemsOf } = require("../core/sync");
const { memoryStorage } = require("../core/storage");

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);
let clock = Date.parse("2026-12-03T10:00:00Z");
const files = memoryStorage();
const store = new TrailStore(files, { now: () => (clock += 1000) });
const id = store.current().trail.id;
const a = "https://example.com/a", b = "https://example.com/b";
store.visit(id, a, { title: "A" });
store.visit(id, b, { title: "B" });
store.placePage(id, b, { title: "B" });

assert.deepStrictEqual(Object.keys(MARKS), ["read", "reference", "reminder"]);
assert.strictEqual(store.setMark(id, a, "read").mark, "read");
assert.strictEqual(store.setMark(id, b, "reference").mark, "reference");
assert.strictEqual(store.setMark(id, a, "nonsense"), null);
assert.strictEqual(store.setMark(id, "https://accounts.google.com/signin", "read"), null, "never sign-in pages");
assert.strictEqual(store.setMark(id, "file:///etc/hosts", "read"), null);
ok("setMark takes the three reasons, on pages only");

const items = store.timeline(id).flatMap((s) => s.items);
assert.strictEqual(items.find((i) => i.url === a).mark, "read");
assert.strictEqual(items.find((i) => i.url === b).mark, "reference");
const snap = store.snapshot(id);
assert.strictEqual(snap.cards.find((c) => c.url === b).mark, "reference", "the card shows it");
assert.ok(!store.get(id).cards.find((c) => c.url === b).mark, "the stored card is unchanged");
ok("the timeline and the canvas snapshot carry each page's reason");

assert.deepStrictEqual(itemsOf(store.get(id))["r:marks"][a].mark, "read");
assert.strictEqual(new TrailStore(files).marks(id)[b].mark, "reference");
store.setMark(id, a, null);
assert.ok(!store.marks(id)[a]);
assert.ok(!store.timeline(id).flatMap((s) => s.items).find((i) => i.url === a).mark);
ok("reasons sync with the trail, are kept, and come off");

const ro = store.importFile({ trail: { id: "x", name: "Sent", by: "Ada", at: "2026-12-01T00:00:00Z" }, cards: [], groups: [], lines: [], timeline: [] }, { current: false });
assert.strictEqual(store.setMark(ro.trail.id, a, "read"), null, "read-only trails take none");
ok("read-only trails take no reasons");

console.log(`\n${n} passed`);
