// Continue from phone (B111): TrailStore.phoneNews, phoneNewsAll, markPhone.
// Run: node test/phone-continue-demo.js
const assert = require("assert");
const { TrailStore } = require("../core/trail");
const { memoryStorage } = require("../core/storage");

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);
let clock = Date.parse("2026-12-02T14:00:00Z");
const now = () => clock;
const files = memoryStorage();
const store = new TrailStore(files, { now });
const a = store.current().trail.id;
store.rename(a, "Levain");
const b = store.create("Ovens", { current: false }).trail.id;
let k = 0;
const phone = (id, type, data, extra = {}) => store.addEvent(id, { id: `p${++k}`, at: (clock += 60000), device: "phone", type, data, ...extra });

{
  assert.strictEqual(store.phoneNews(a), null);
  assert.deepStrictEqual(store.phoneNewsAll(), []);
  store.placePage(a, "https://example.com/start", { title: "Start" }); // a desktop card
  assert.strictEqual(store.phoneNews(a), null, "desktop events don't count");
  ok("nothing new until the phone does something");
}

{
  phone(a, "opened", { url: "https://example.com/one", title: "One" });
  phone(a, "opened", { url: "https://example.com/two", title: "Two" });
  phone(a, "opened", { url: "https://example.com/one", title: "One" }); // read again
  phone(a, "opened", { url: "https://bank.example.com/login", title: "Bank" }); // sign-in: never
  const start = store.pageCard(a, "https://example.com/start");
  phone(a, "captured", { url: "https://example.com/start" }, { card: start.id });
  const nw = store.phoneNews(a);
  assert.strictEqual(nw.count, 3, "two pages (one read twice) and a capture; no sign-in page");
  assert.strictEqual(nw.name, "Levain");
  assert.strictEqual(nw.card, start.id, "the card the phone was last on");
  assert.strictEqual(nw.hidden, false);
  ok("phoneNews counts new pages and captures from the phone, and names the last card");
}

{
  clock += 60000;
  phone(b, "opened", { url: "https://example.com/oven", title: "Oven" });
  const all = store.phoneNewsAll();
  assert.deepStrictEqual(all.map((x) => x.trail), [b, a], "newest first");
  ok("phoneNewsAll lists every trail with news, newest first");
}

{
  store.markPhone(b, "hidden");
  assert.strictEqual(store.phoneNews(b).hidden, true, "Not now hides the card");
  clock += 60000;
  phone(b, "opened", { url: "https://example.com/oven2", title: "Oven 2" });
  assert.strictEqual(store.phoneNews(b).hidden, false, "until the phone does more");
  assert.strictEqual(store.phoneNews(b).count, 2);
  store.markPhone(a, "seen");
  assert.strictEqual(store.phoneNews(a), null, "Continue here marks it seen");
  assert.strictEqual(new TrailStore(files, { now }).phoneNews(a), null, "kept in view.json across starts");
  ok("Not now hides until the phone does more; Continue here marks the trail seen");
}

{
  clock += 3 * 24 * 60 * 60 * 1000;
  const fresh = new TrailStore(memoryStorage(), { now });
  const t = fresh.current().trail.id;
  fresh.addEvent(t, { id: "old", at: clock - 2 * 24 * 60 * 60 * 1000, device: "phone", type: "opened", data: { url: "https://example.com/old" } });
  assert.strictEqual(fresh.phoneNews(t), null, "before the first look, only the last day counts");
  fresh.addEvent(t, { id: "new", at: clock - 60000, device: "phone", type: "opened", data: { url: "https://example.com/new" } });
  assert.strictEqual(fresh.phoneNews(t).count, 1);
  ok("before the first look, only the last day counts");
}

console.log(`\n${n} passed`);
