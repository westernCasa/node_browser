// B129: the Tabs ladder, trail-owned tabs and the pinch-out gesture.
const assert = require("assert");
const { LADDER, DOUBLE_MS, nextLevel, tabsOfTrail, tabAfterSwitch, tabCounts } = require("../src/tabsLadder");
const { pinchOut, OUT } = require("../src/pinch");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
};

test("one tap at a time: page → Mosaic → Gallery → canvas → page", () => {
  const seen = [];
  let at = "page";
  for (let i = 0; i < 4; i++) seen.push((at = nextLevel(at, 3)));
  assert.deepStrictEqual(seen, ["mosaic", "gallery", "canvas", "page"]);
  assert.deepStrictEqual(Object.values(LADDER).map((l) => l.step), [0, 1, 2, 3]);
});

test("with one tab, Mosaic is skipped", () => {
  assert.strictEqual(nextLevel("page", 1), "gallery");
  assert.strictEqual(nextLevel("gallery", 1), "canvas");
});

test("a double tap waits 0.3 s", () => assert.strictEqual(DOUBLE_MS, 300));

const tabs = [
  { id: "a", trail: "t1" },
  { id: "b", trail: "t2" },
  { id: "c", trail: "t1" },
  { id: "d", trail: "t2" },
];

test("each trail keeps its own tabs", () => {
  assert.deepStrictEqual(tabsOfTrail(tabs, "t1").map((t) => t.id), ["a", "c"]);
  assert.deepStrictEqual(tabsOfTrail(tabs, "t3"), []);
  assert.deepStrictEqual(tabCounts(tabs), { t1: 2, t2: 2 });
});

test("switching trail goes back to that trail's last active tab", () => {
  assert.strictEqual(tabAfterSwitch(tabs, "t2", "a", "b"), "b");
  assert.strictEqual(tabAfterSwitch(tabs, "t2", "a", undefined), "d", "newest when none was active");
  assert.strictEqual(tabAfterSwitch(tabs, "t1", "c", "a"), "c", "keeps the active tab if it is the trail's");
  assert.strictEqual(tabAfterSwitch(tabs, "t3", "a", undefined), null, "a trail with no tabs gets a new one");
});

const touch = (dx) => ({ nativeEvent: { touches: [{ pageX: 100 - dx, pageY: 100 }, { pageX: 100 + dx, pageY: 100 }] } });
const one = { nativeEvent: { touches: [{ pageX: 0, pageY: 0 }] } };

test("pinch out with two fingers focuses the tab once", () => {
  let n = 0;
  const p = pinchOut(() => n++);
  assert.strictEqual(p.onStartShouldSetResponderCapture(one), false, "one finger is left alone");
  assert.strictEqual(p.onStartShouldSetResponderCapture(touch(20)), true);
  p.onResponderGrant(touch(20));
  p.onResponderMove(touch(20 * OUT - 1));
  assert.strictEqual(n, 0, "not far enough yet");
  p.onResponderMove(touch(20 * OUT + 2));
  p.onResponderMove(touch(60));
  assert.strictEqual(n, 1);
});

test("pinching in does nothing", () => {
  let n = 0;
  const p = pinchOut(() => n++);
  p.onResponderGrant(touch(40));
  p.onResponderMove(touch(20));
  assert.strictEqual(n, 0);
});

console.log(`\n${passed} passed`);
