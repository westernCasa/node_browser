// The phone's entry screen and media library (B151): trailModel.pickUpTrails
// and allMedia. Run: node mobile/test/entry.test.js
const assert = require("assert");
const core = require("../../core");
const { TrailStore } = require("../../core/trail");
const M = require("../src/trailModel");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
};
let clock = Date.UTC(2026, 11, 12, 9, 0);
const store = new TrailStore(core.memoryStorage(), { device: "phone", now: () => (clock += 60000) });
const a = store.current().trail.id;
store.rename(a, "Archive trip");
const scan = store.mediaCard(a, { media: "image", localFile: "file:///docs/offline/o1.jpg", title: "Box 3 scan" });
store.mediaCard(a, { media: "image", localFile: "", title: "Not on this phone" });
const b = store.create("Levain").trail.id;
store.placePage(b, "https://example.org/levain", { title: "Levain" });
const shot = store.addCard(b, { kind: "capture", captureKind: "shot", shot: "file:///docs/shots/s1.png", title: "Figure 2", url: "https://example.org/levain", x: 0, y: 0, w: 200, h: 120, placedAt: Date.UTC(2026, 11, 13) });
const empty = store.create("Empty").trail.id;

test("trails to pick up: only those with cards, newest first", () => {
  const list = M.pickUpTrails(store).map((t) => t.id);
  assert.deepStrictEqual(list, [b, a]);
  assert.ok(!list.includes(empty));
});

test("the media library: this phone's files from every trail, newest first", () => {
  const media = M.allMedia(store);
  assert.deepStrictEqual(media.map((m) => m.uri), ["file:///docs/shots/s1.png", "file:///docs/offline/o1.jpg"]);
  assert.strictEqual(media[0].trailName, "Levain");
  assert.strictEqual(media[1].card, scan.id);
  assert.ok(shot);
});

test("removed cards leave the library", () => {
  store.removeCard ? store.removeCard(a, scan.id) : store.remove(a, scan.id);
  assert.deepStrictEqual(M.allMedia(store).map((m) => m.uri), ["file:///docs/shots/s1.png"]);
});

console.log(`\n${passed} passed`);
