// Sub-points on a question (B154): TrailStore.addPoint, setPoint,
// removePoint, pointToQuestion; the trail file and the exports.
// Run: node test/question-points-demo.js
const assert = require("assert");
const core = require("../core");
const { TrailStore } = require("../core/trail");
const TF = require("../core/trail-file");
const X = require("../core/research-export");
let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);
let clock = 1e12;
const store = new TrailStore(core.memoryStorage(), { now: () => (clock += 1000) });
const id = store.current().trail.id;
store.rename(id, "Starters");
const q = store.questionCard(id, { id: "t1", title: "Why do starters fail?", status: "open", replies: [] }, { place: { x: 0, y: 0 } });
const h0 = q.h;

const a = store.addPoint(id, "t1", "Temperature", { by: "Sven" });
const b = store.addPoint(id, "t1", "  Flour   type ");
assert.strictEqual(b.text, "Flour type");
assert.strictEqual(store.addPoint(id, "t1", " "), null);
assert.ok(store.card(id, "t1").h > h0, "the card grows");
for (let i = 0; i < 60; i++) store.addPoint(id, "t1", `p${i}`);
assert.strictEqual(store.card(id, "t1").points.length, 50, "50 at most");
assert.strictEqual(store.card(id, "t1").h, 640, "640 tall at most");
store.card(id, "t1").points.splice(2);
ok("sub-points are added, trimmed, 50 at most, and the card grows");

store.setPoint(id, "t1", a.id, { done: true });
assert.strictEqual(store.card(id, "t1").points[0].done, true);
store.setPoint(id, "t1", a.id, { text: "Room temperature" });
assert.strictEqual(store.card(id, "t1").points[0].text, "Room temperature");
const c = store.addPoint(id, "t1", "Gone soon");
store.removePoint(id, "t1", c.id);
assert.strictEqual(store.card(id, "t1").points.length, 2);
ok("a point is ticked, renamed and removed");

const sub = store.pointToQuestion(id, "t1", b.id, { by: "Sven" });
assert.strictEqual(sub.kind, "question");
assert.strictEqual(sub.title, "Flour type");
assert.strictEqual(store.card(id, "t1").points[1].card, sub.id);
const line = store.get(id).lines.find((l) => l.from === sub.id && l.to === "t1");
assert.ok(line && line.kind === "you" && line.label === "part of");
assert.strictEqual(store.pointToQuestion(id, "t1", b.id).id, sub.id, "a second time: the same card");
ok("a point becomes its own question with a drawn part-of line");

const md = TF.toTrailMd(store.snapshot(id), { by: "Sven" });
assert.ok(/^\[x\] Room temperature$/m.test(md) && /^\[ \] Flour type$/m.test(md), md);
const back = TF.parseTrailMd(md);
const bq = back.cards.find((k) => k.id === "t1");
assert.deepStrictEqual(bq.points.map((p) => [p.text, p.done]), [["Room temperature", true], ["Flour type", false]]);
assert.ok(back.lines.some((l) => l.label === "part of"));
ok("the trail file keeps the points and the part-of line");

const ob = X.exportTrail(store.snapshot(id), "obsidian", {});
const text = ob.files.map((f) => f.text).join("\n");
assert.ok(text.includes("- [x] Room temperature") && text.includes("- [ ] Flour type"));
ok("exports list them as tasks");

console.log(`\n${n} passed`);
