// Tab cards on the phone (B156): src/tabCards.js makes a card for each tab,
// records its pages, closes it with the tab and reopens it; the canvas and
// the card sheet show its pages (trailModel.cardFace).
// Run: node mobile/test/tab-cards.test.js
const assert = require("assert");
const { TrailStore } = require("../../core/trail");
const { memoryStorage } = require("../../core/storage");
const { createTabCards } = require("../src/tabCards");
const M = require("../src/trailModel");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
};
let now = 5000;
const store = new TrailStore(memoryStorage(), { device: "phone", now: () => now });
const trail = store.create("Deep sea").trail.id;
let changes = 0;
const tc = createTabCards({ store, onChange: () => changes++, now: () => now });

let a, b;
test("a tab's first page makes its card; later pages go on the same card", () => {
  a = tc.page({ id: "1", trail }, "https://abyssalnotes.example/reef", "Reef");
  assert.ok(a);
  now += 1000;
  assert.strictEqual(tc.page({ id: "1", trail, card: a }, "https://abyssalnotes.example/vents", ""), a);
  tc.title("1", "https://abyssalnotes.example/vents", "Vents");
  const snap = store.snapshot(trail);
  const card = snap.cards.find((c) => c.id === a);
  assert.strictEqual(card.device, "phone");
  assert.deepStrictEqual(card.history.map((h) => h.title), ["Vents", "Reef"]);
  assert.ok(changes >= 2);
});

test("a tab opened from another gets its own card, with an arrow from the first", () => {
  b = tc.page({ id: "2", trail, openedFromTab: "1" }, "https://abyssalnotes.example/squid", "Squid");
  assert.ok(b && b !== a);
  assert.ok(store.get(trail).lines.some((l) => l.from === a && l.to === b && l.kind === "nav"));
});

test("sign-in pages and private tabs make no card", () => {
  assert.strictEqual(tc.page({ id: "3", trail }, "https://accounts.example/login", ""), "");
  assert.strictEqual(tc.page({ id: "4", trail, private: true }, "https://abyssalnotes.example/x", ""), "");
  assert.strictEqual(store.snapshot(trail).cards.filter((c) => c.kind === "tab").length, 2);
});

test("closing the tab keeps the card, Closed; its next page reopens it", () => {
  tc.closed("2");
  assert.strictEqual(store.card(trail, b).closed, true);
  assert.strictEqual(tc.tabFor(trail, b), "");
  assert.ok(tc.canReopen(trail, b));
  assert.strictEqual(tc.page({ id: "9", trail, card: b }, "https://abyssalnotes.example/squid", ""), b);
  assert.strictEqual(store.card(trail, b).closed, false);
  assert.strictEqual(tc.tabFor(trail, b), "9");
});

test("at start, phone tab cards still marked open are closed; desktop ones are left", () => {
  const d = store.tabCard(trail, { url: "https://abyssalnotes.example/desk" });
  store.updateCard(trail, d.id, { device: "desktop" });
  const fresh = createTabCards({ store, now: () => now });
  assert.strictEqual(fresh.start(), 2);
  assert.strictEqual(store.card(trail, a).closed, true);
  assert.strictEqual(store.card(trail, d.id).closed, false);
  assert.strictEqual(fresh.canReopen(trail, d.id), false, "still open on the desktop");
});

test("the card's face and sheet text", () => {
  const card = store.snapshot(trail).cards.find((c) => c.id === a);
  const f = M.cardFace(card);
  assert.strictEqual(f.kicker, "tab · abyssalnotes.example · closed · 2 pages");
  assert.strictEqual(f.title, "Vents");
  assert.strictEqual(f.text, "Before: Reef");
});
