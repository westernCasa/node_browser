// Flow map on the phone (B157): the canvas's flow arrows
// (trailModel.flowSegments), and pages becoming cards only when saved from
// or searched from (src/engagement.js), in the flow after their tab card.
// Run: node mobile/test/flow-map.test.js
const assert = require("assert");
const { TrailStore } = require("../../core/trail");
const { memoryStorage } = require("../../core/storage");
const { createEngagement } = require("../src/engagement");
const { createTabCards } = require("../src/tabCards");
const M = require("../src/trailModel");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
};

test("flow arrows: across, down, across into the next card; none when it isn't to the right", () => {
  const a = { x: 0, y: 0, w: 300, h: 290 }, b = { x: 372, y: 400, w: 260, h: 200 };
  const f = M.flowSegments(a, b);
  assert.strictEqual(f.segs.length, 3);
  assert.deepStrictEqual(f.tip, { x: 368, y: 460 });
  assert.strictEqual(f.segs[0].x, 306);
  assert.strictEqual(M.flowSegments(a, { ...b, y: 0, h: 290 }).segs.length, 1, "level: one line");
  assert.strictEqual(M.flowSegments(a, { x: 10, y: 400, w: 100, h: 100 }), null);
});

test("reading and scrolling make no card; a search from the page does, after its tab card", () => {
  let now = 1000;
  const store = new TrailStore(memoryStorage(), { device: "phone", now: () => now });
  const trail = store.create("Reefs").trail.id;
  const tc = createTabCards({ store, now: () => now });
  const eng = createEngagement({ store, trailOf: () => trail, now: () => now });
  const tabCard = tc.page({ id: "1", trail }, "https://abyssalnotes.example/reef", "Reef");
  eng.started("1", "https://abyssalnotes.example/reef", { title: "Reef" });
  for (let i = 0; i < 40; i++) eng.tick(["1"]);
  assert.strictEqual(eng.engage("1", "scroll"), null);
  assert.ok(!store.snapshot(trail).cards.some((c) => c.kind === "page"));
  const page = eng.engage("1", "search");
  const tab = store.card(trail, tabCard);
  assert.deepStrictEqual([page.x, page.y], [tab.x + tab.w + 72, tab.y]);
  const s = store.searchCard(trail, { query: "bleaching", url: "https://search.brave.com/search?q=bleaching", from: page.id });
  assert.deepStrictEqual([s.x, s.y], [page.x + page.w + 72, page.y]);
  assert.strictEqual(store.get(trail).lines.filter((l) => l.flow).length, 2);
});
