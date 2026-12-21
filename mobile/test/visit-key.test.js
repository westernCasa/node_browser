// One row per page in address suggestions (2026-12-20).
// Run: node mobile/test/visit-key.test.js
const assert = require("assert");
const { visitKey, uniqueVisits } = require("../src/visitKey");
let n = 0;
const ok = (m) => console.log(`ok ${++n} - ${m}`);

const maps = [
  { url: "https://www.google.com/maps/place/3161+Taft+St,+Hollywood,+FL/@26.0,-80.1,17z", title: "3161 Taft St, Park East - Explore in Google Maps" },
  { url: "https://www.google.com/maps/place/3161+Taft+St,+Hollywood,+FL/@26.0,-80.1,18z/data=!3m1", title: "3161 Taft St, Park East - Explore in Google Maps" },
  { url: "https://google.com/maps/place/3161+Taft+St,+Hollywood,+FL/", title: "3161 Taft St, Park East - Explore in Google Maps" },
];
assert.strictEqual(uniqueVisits(maps).length, 1);
ok("the same map place visited three times is one row");

const brave = [
  { url: "https://search.brave.com/search?q=apple+pencil+pro+reviews&source=web", title: "apple pencil pro reviews - Brave Search" },
  { url: "https://search.brave.com/search?q=apple%20pencil%20pro%20reviews", title: "apple pencil pro reviews - Brave Search" },
];
assert.strictEqual(uniqueVisits(brave).length, 1);
ok("the same search with + and %20 is one row");

assert.strictEqual(visitKey("https://a.example/x?q=a+b"), visitKey("https://a.example/x?q=a%20b"));
assert.notStrictEqual(visitKey("https://a.example/one", "One"), visitKey("https://a.example/two", "Two"));
assert.notStrictEqual(visitKey("https://a.example/", "Home"), visitKey("https://b.example/", "Home"));
ok("no title: the decoded address; different pages and sites stay apart");

const mixed = [...maps, ...brave, { url: "https://en.wikipedia.org/wiki/Main_Page", title: "" }];
assert.deepStrictEqual(uniqueVisits(mixed, 2).map((r) => r.title), [maps[0].title, brave[0].title]);
ok("keeps the first of each, up to the limit");
console.log(`# ${n} passed`);
