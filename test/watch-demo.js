// Watch a saved page (B95): core/watch.js and the store's watch fields.
// Run: node test/watch-demo.js
const assert = require("assert");
const W = require("../core/watch");
const { TrailStore } = require("../core/trail");
const { itemsOf } = require("../core/sync");
const { memoryStorage } = require("../core/storage");

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);

{
  assert.deepStrictEqual(W.lines("  a   b \n\n c\r\n"), ["a b", "c"]);
  const d = W.diffLines("Title\nOne\nTwo\nThree", "Title\nOne\nTwo and a half\nThree\nFour");
  assert.deepStrictEqual(d.map((x) => x.op + x.text), ["=Title", "=One", "-Two", "+Two and a half", "=Three", "+Four"]);
  assert.deepStrictEqual(W.summarize(d), { added: 2, removed: 1 });
  assert.deepStrictEqual(W.summarize(W.diffLines("same\ntext", "same \n text")), { added: 0, removed: 0 }, "spacing alone is no change");
  assert.ok(W.sameText("Title\nOne two", "Title One\n two") && !W.sameText("a b", "a c"));
  ok("diffLines finds added and removed lines; spacing alone is no change");
}

{
  const long = Array.from({ length: 40 }, (_, i) => `Line ${i}`).join("\n");
  const changed = long.replace("Line 20", "Line twenty");
  const rows = W.changesOnly(W.diffLines(long, changed), 2);
  assert.ok(rows.some((r) => r.op === "-" && r.text === "Line 20") && rows.some((r) => r.op === "+" && r.text === "Line twenty"));
  assert.ok(rows.filter((r) => r.op === "=").length === 4, JSON.stringify(rows));
  assert.ok(rows.some((r) => r.op === "…"), "gaps are marked");
  const big = Array.from({ length: 2500 }, (_, i) => `Row ${i}`).join("\n");
  assert.deepStrictEqual(W.summarize(W.diffLines(big, big + "\nNew row")), { added: 1, removed: 0 }, "large pages still compare");
  ok("changesOnly keeps two lines around each change and marks the gaps");
}

{
  const day = 24 * 60 * 60 * 1000;
  assert.strictEqual(W.due({ on: true }, 1000), true, "never checked");
  assert.strictEqual(W.due({ on: true, at: 1000 }, 1000 + day - 1), false);
  assert.strictEqual(W.due({ on: true, at: 1000 }, 1000 + day), true);
  assert.strictEqual(W.due({ on: false }, 1e12), false);
  ok("due: once a day, only when on");
}

{
  let clock = Date.parse("2026-12-03T10:00:00Z");
  const store = new TrailStore(memoryStorage(), { now: () => clock });
  const id = store.current().trail.id;
  const url = "https://example.com/policy";
  const c = store.placePage(id, url, { title: "Policy" });
  assert.strictEqual(store.setWatch(id, c.id, true), null, "needs a saved copy");
  store.addCopy(id, url, { sha256: "a".repeat(64), bytes: 10 });
  assert.deepStrictEqual(store.setWatch(id, c.id, true), { on: true });
  clock += 1000;
  const r = store.watchResult(id, c.id, { state: "changed", added: 3, removed: 1, copy: "a".repeat(64) });
  assert.deepStrictEqual(r, { on: true, at: clock, state: "changed", added: 3, removed: 1, copy: "a".repeat(64) });
  assert.strictEqual(store.watchResult(id, c.id, { state: "weird" }), null);
  assert.deepStrictEqual(itemsOf(store.get(id))[`c:${c.id}`].watch.state, "changed", "the result syncs");
  clock += 1000;
  store.addCopy(id, url, { sha256: "b".repeat(64), bytes: 12 });
  assert.strictEqual(store.card(id, c.id).watch.state, "same", "a new copy is the new baseline");
  assert.strictEqual(store.card(id, c.id).watch.copy, "b".repeat(64));
  assert.deepStrictEqual(store.setWatch(id, c.id, false), { on: false });
  assert.strictEqual(store.watchResult(id, c.id, { state: "same" }), null, "no results once off");
  ok("the store keeps watch on page cards with a copy; a new copy resets it");
}

console.log(`\n${n} passed`);
