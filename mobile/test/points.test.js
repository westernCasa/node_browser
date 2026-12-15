// Sub-points on a question on the phone (B154): trailEdit.addPoint,
// setPointDone, removePoint, pointToQuestion, each with Undo; and the card
// face's count. Run: node mobile/test/points.test.js
const assert = require("assert");
const core = require("../../core");
const { TrailStore, sessionStorageOver } = require("../../core/trail");
const { createEditor } = require("../src/trailEdit");
const M = require("../src/trailModel");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
};
let clock = Date.UTC(2026, 11, 12, 9, 0);
const store = new TrailStore(core.memoryStorage({}), { device: "phone", now: () => (clock += 1000) });
store.current();
const research = new core.ResearchStore(sessionStorageOver(store));
const ed = createEditor({ store, research, by: () => "Sven" });
const id = () => research.current.id;
const q = ed.question(0, 0, "Why do starters fail?").result;
const card = () => store.card(id(), q.id);

test("add sub-points, tick one; Undo unticks", () => {
  const a = ed.addPoint(q.id, "Temperature").result;
  ed.addPoint(q.id, "Flour type");
  assert.deepStrictEqual(card().points.map((p) => p.text), ["Temperature", "Flour type"]);
  const t = ed.setPointDone(q.id, a.id, true);
  assert.strictEqual(card().points[0].done, true);
  t.undo();
  assert.strictEqual(card().points[0].done, false);
  ed.setPointDone(q.id, a.id, true);
  assert.ok(/1 of 2 sub-points done/.test(M.cardFace(card()).text));
});

test("remove one; Undo puts it back in its place", () => {
  ed.addPoint(q.id, "Feeding");
  const p = card().points[1];
  const r = ed.removePoint(q.id, p.id);
  assert.deepStrictEqual(card().points.map((x) => x.text), ["Temperature", "Feeding"]);
  r.undo();
  assert.deepStrictEqual(card().points.map((x) => x.text), ["Temperature", "Flour type", "Feeding"]);
});

test("a sub-point becomes its own question with a part-of line; Undo takes it away", () => {
  const p = card().points[1];
  const r = ed.pointToQuestion(q.id, p.id);
  const sub = r.result;
  assert.strictEqual(sub.title, "Flour type");
  assert.strictEqual(card().points[1].card, sub.id);
  const snap = store.snapshot(id());
  assert.ok(snap.lines.some((l) => l.from === sub.id && l.to === q.id && l.label === "part of"));
  r.undo();
  assert.ok(!store.snapshot(id()).cards.some((c) => c.id === sub.id && !c.removed));
  assert.strictEqual(card().points[1].card, undefined);
});

test("an empty sub-point is not added", () => {
  assert.strictEqual(ed.addPoint(q.id, "  "), null);
});

console.log(`\n${passed} passed`);
