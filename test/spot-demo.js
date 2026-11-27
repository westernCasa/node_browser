// Live screenshots (B134): core/spot.js, the spot on screenshot cards, the
// trail file's Spot line, and the device-only drawing. Run: node test/spot-demo.js
const assert = require("assert");
const vm = require("vm");
const S = require("../core/spot");
const T = require("../core/trail-file");
const { TrailStore } = require("../core/trail");
const { itemsOf } = require("../core/sync");
const { memoryStorage } = require("../core/storage");

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);
let clock = Date.parse("2026-11-27T14:00:00Z");
const now = () => clock;

// cleanSpot keeps known fields in range.
{
  assert.strictEqual(S.cleanSpot(null), null);
  assert.strictEqual(S.cleanSpot({ evil: 1 }), null);
  const s = S.cleanSpot({ y: 1200.456, pct: 140, vw: 390, vh: 844, quote: "  a   b  ".repeat(100), t: 61.25, a: 9, b: 3, extra: "x" });
  assert.strictEqual(s.y, 1200.46);
  assert.strictEqual(s.pct, undefined, "a share over 100 is dropped");
  assert.strictEqual(s.vw, 390);
  assert.ok(s.quote.length <= 160 && !/\s\s/.test(s.quote));
  assert.ok(!("a" in s) && !("b" in s), "a loop that ends before it starts is dropped");
  assert.ok(!("extra" in s));
  ok("cleanSpot keeps only known fields, in range");
}

// The Spot line goes there and back.
{
  const spot = { pct: 38, vw: 390, vh: 844, t: 2472, quote: "The starter doubles in 6 to 8 hours" };
  const line = S.spotLine(spot);
  assert.strictEqual(line, "Spot: 38% · 390×844 · 41:12 · “The starter doubles in 6 to 8 hours”");
  assert.deepStrictEqual(S.parseSpotLine(line), S.cleanSpot(spot));
  const loop = S.spotLine({ pct: 5, a: 2442, b: 2472 });
  assert.strictEqual(loop, "Spot: 5% · 40:42–41:12");
  assert.deepStrictEqual(S.parseSpotLine(loop), { pct: 5, a: 2442, b: 2472 });
  assert.strictEqual(S.spotLine({ t: 3725 }), "Spot: 1:02:05");
  assert.strictEqual(S.parseSpotLine("Not a spot"), null);
  ok("spotLine and parseSpotLine round trip (time, loop, quote)");
}

// spotUrl puts a video's time in YouTube and Vimeo addresses only.
{
  assert.strictEqual(S.spotUrl("https://www.youtube.com/watch?v=abc", { t: 61.8 }), "https://www.youtube.com/watch?v=abc&t=61s");
  assert.strictEqual(S.spotUrl("https://vimeo.com/123", { a: 30, b: 40 }), "https://vimeo.com/123#t=30s");
  assert.strictEqual(S.spotUrl("https://example.com/a", { t: 10 }), "https://example.com/a");
  assert.strictEqual(S.spotUrl("https://example.com/a", null), "https://example.com/a");
  ok("spotUrl adds a time for YouTube and Vimeo only");
}

// drawLive: changing sites and sign-in pages are not drawn again.
{
  assert.ok(S.drawLive("https://en.wikipedia.org/wiki/Sourdough"));
  assert.ok(S.drawLive("http://127.0.0.1:8765/article.html"));
  for (const u of ["https://www.google.com/maps/place/x", "https://www.google.ca/search?q=x", "https://x.com/someone", "https://www.reddit.com/r/Sourdough/", "https://duckduckgo.com/?q=x", "https://accounts.google.com/signin", "file:///etc/passwd", ""]) {
    assert.ok(!S.drawLive(u), `${u} should not be drawn live`);
  }
  assert.ok(S.drawLive("https://www.reddit.com/r/Sourdough/comments/abc/my_starter/"), "a single post is drawn");
  ok("drawLive skips maps, feeds, search and sign-in pages");
}

// The page scripts, on a stand-in page.
{
  const block = (text, top, height = 40) => ({ innerText: text, getBoundingClientRect: () => ({ top: top - page.scrollY, bottom: top - page.scrollY + height, height, width: 600 }) });
  const page = { innerWidth: 1280, innerHeight: 800, scrollY: 1000, scrolled: null };
  const blocks = [block("Short", 900), block("This paragraph sits above the screen and is skipped.", 500), block("The first paragraph on screen, long enough to quote.", 1100), block("Another one further down the page.", 1500)];
  const video = { readyState: 4, paused: false, currentTime: 41.26, __nodeLoop: { a: 40, b: 45 }, getBoundingClientRect: () => ({ width: 640, height: 360 }) };
  const ctx = {
    get innerWidth() { return page.innerWidth; },
    get innerHeight() { return page.innerHeight; },
    get scrollY() { return page.scrollY; },
    scrollTo: (_x, y) => (page.scrolled = y),
    document: { documentElement: { scrollHeight: 3000 }, querySelectorAll: (q) => (/video/.test(q) ? [video] : blocks) },
  };
  vm.createContext(ctx);
  const spot = vm.runInContext(S.spotScript(), ctx);
  assert.strictEqual(spot.quote, "The first paragraph on screen, long enough to quote.");
  assert.strictEqual(spot.pct, 45.45);
  assert.deepStrictEqual([spot.vw, spot.vh, spot.y, spot.t, spot.a, spot.b], [1280, 800, 1000, 41.3, 40, 45]);

  page.scrollY = 0;
  assert.strictEqual(vm.runInContext(S.goToSpotScript(spot), ctx), "found");
  assert.strictEqual(page.scrolled, 1100 - 8);
  assert.strictEqual(video.currentTime, 40, "the loop's start");
  assert.strictEqual(vm.runInContext(S.goToSpotScript({ pct: 50, quote: "Text that is not on this page any more" }), ctx), "moved");
  assert.strictEqual(page.scrolled, (3000 - 800) / 2, "falls back to the share of the page");
  assert.strictEqual(vm.runInContext(S.goToSpotScript({ y: 10 }), ctx), "none");
  ok("spotScript reads the spot; goToSpotScript finds the quote, or the share when the page changed");
}

// The store keeps the spot on screenshots; setLive keeps the drawing.
{
  const store = new TrailStore(memoryStorage(), { now });
  const id = store.current().trail.id;
  const url = "https://example.com/article";
  store.visit(id, url, { title: "Article" });
  const shot = store.mediaCard(id, { lib: "lib-1", media: "screenshot", url, spot: { pct: 20, vw: 1280, vh: 800, quote: "A quote from the page" } });
  assert.deepStrictEqual(shot.spot, { pct: 20, vw: 1280, vh: 800, quote: "A quote from the page" });
  const img = store.mediaCard(id, { lib: "lib-2", media: "image", url, spot: { pct: 20 } });
  assert.ok(!img.spot, "only screenshots get a spot");
  assert.strictEqual(store.setLive(id, img.id, { state: "live" }), null);
  assert.strictEqual(store.setLive(id, shot.id, { file: "../../etc/passwd", state: "live" }), null, "file names are checked");
  const c = store.setLive(id, shot.id, { file: "shot-live-abc123.jpg", state: "nonsense", w: 640, h: 400 });
  assert.strictEqual(c.live.state, "live");
  assert.strictEqual(c.live.file, "shot-live-abc123.jpg");

  // Sync carries the spot but not the drawing.
  const items = itemsOf(store.get(id));
  const sent = items[`c:${shot.id}`];
  assert.ok(sent.spot && !("live" in sent), "the drawing stays on this device");

  // The trail file carries the spot as a Spot line, and not the drawing.
  const text = T.toTrailMd(store.get(id), { by: "Ada", at: "2026-11-27T14:00:00Z" });
  assert.ok(text.includes("Spot: 20% · 1280×800 · “A quote from the page”"), text);
  assert.ok(text.includes("NODE draws it again from the page"));
  assert.ok(!text.includes("shot-live-"));
  const back = T.parseTrailMd(text);
  const got = back.cards.find((x) => x.kind === "media" && x.media === "screenshot");
  assert.deepStrictEqual(got.spot, shot.spot);
  assert.ok(!got.live);
  ok("screenshots keep their spot; sync and trail files carry it, never the drawing");
}

console.log(`\n${n} passed`);
