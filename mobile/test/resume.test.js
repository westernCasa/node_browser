// Resume note on the phone (B155): trailEdit.resumeNote with Undo, the
// header (resumeOf), source choices, timeline rows and the pick-up list.
// Run: node mobile/test/resume.test.js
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
let clock = Date.UTC(2026, 11, 20, 9, 0);
const store = new TrailStore(core.memoryStorage({}), { device: "phone", now: () => (clock += 1000) });
store.current();
const research = new core.ResearchStore(sessionStorageOver(store));
const ed = createEditor({ store, research, by: () => "Sven" });
const id = () => research.current.id;
const page = ed.place("https://paper.example/rye", { title: "Rye study" }).result;

test("no note: no header, the page is a source", () => {
  assert.strictEqual(M.resumeOf(store.snapshot(id())), null);
  assert.deepStrictEqual(M.resumeSources(store.snapshot(id())).map((s) => s.card), [page.id]);
});

test("save a note with its source; the header shows it", () => {
  const r = ed.resumeNote("Still checking rye.\nNext, check the 1998 study.", page.id);
  assert.ok(/Note saved/.test(r.text));
  const h = M.resumeOf(store.snapshot(id()), clock + 60000);
  assert.strictEqual(h.text, "Still checking rye.\nNext, check the 1998 study.");
  assert.strictEqual(h.url, "https://paper.example/rye");
  assert.strictEqual(h.title, "Rye study");
  assert.strictEqual(h.ago, "1 min ago");
});

test("a second note; Undo puts the first back; the timeline keeps all", () => {
  const r = ed.resumeNote("Rye ruled out.");
  assert.strictEqual(M.resumeOf(store.snapshot(id())).text, "Rye ruled out.");
  r.undo();
  assert.strictEqual(M.resumeOf(store.snapshot(id())).text, "Still checking rye.\nNext, check the 1998 study.");
  assert.strictEqual(M.resumeOf(store.snapshot(id())).url, "https://paper.example/rye", "with its source");
  const rows = M.timelineRows(store.snapshot(id())).flatMap((s) => s.items).filter((i) => i.resume);
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows[2].sub, "Where you left off · paper.example");
});

test("clear; Undo brings it back", () => {
  const r = ed.resumeNote("");
  assert.strictEqual(r.text, "Note cleared.");
  assert.strictEqual(M.resumeOf(store.snapshot(id())), null);
  r.undo();
  assert.ok(M.resumeOf(store.snapshot(id())));
});

test("the pick-up list carries the note, also for a trail with no cards", () => {
  const other = store.create("Empty", { current: false }).trail.id;
  store.resumeNote(other, { text: "Start with the library catalogue." });
  const list = M.pickUpTrails(store);
  assert.ok(list.some((t) => t.id === other && t.resume.text === "Start with the library catalogue."));
  assert.strictEqual(M.ResumeNote.firstLine(list.find((t) => t.id === id()).resume.text), "Still checking rye.");
});

test("opened files are read only", () => {
  store.get(id()).trail.readonly = true;
  assert.strictEqual(ed.resumeNote("x"), null);
  assert.strictEqual(M.resumeOf(store.snapshot(id())), null);
  store.get(id()).trail.readonly = false;
});

console.log(`# ${passed} passed`);
