// B130: Loop on the phone: the Capture slot, the loop request scripts run on a
// stand-in video, and the page's answer checked as an untrusted message.
const assert = require("assert");
const Loop = require("../src/loop");
const { checkMessage } = require("../src/pageMessages");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
};

test("Capture becomes Loop while a video plays, and Looping while it loops", () => {
  assert.strictEqual(Loop.captureMode({ playing: false, looping: false }), "capture");
  assert.strictEqual(Loop.captureMode({ playing: true, looping: false }), "loop");
  assert.strictEqual(Loop.captureMode({ playing: false, looping: true }), "looping", "a paused loop still shows Looping, so it can be stopped");
  assert.strictEqual(Loop.TAP_SECS, 30);
  assert.deepStrictEqual(Loop.LENGTHS.map((l) => l.secs), [30, 60, 300]);
});

test("times read as on the canvas", () => {
  assert.strictEqual(Loop.clock(2472), "41:12");
  assert.strictEqual(Loop.clock(3725), "1:02:05");
  assert.strictEqual(Loop.loopText({ a: 2442, b: 2472 }), "Looping 40:42–41:12");
});

// A stand-in page with one playing video.
function page(currentTime) {
  const posted = [];
  const v = { readyState: 4, paused: false, ended: false, currentTime, duration: 6480, textTracks: [], tagName: "VIDEO",
    getBoundingClientRect: () => ({ width: 390, height: 220 }), addEventListener() {}, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } };
  const env = {
    document: { querySelectorAll: () => [v] },
    location: { href: "https://m.youtube.com/watch?v=levain" },
    window: { ReactNativeWebView: { postMessage: (s) => posted.push(s) } },
  };
  const run = (code) => new Function("document", "location", "window", "setInterval", "clearInterval", code)(env.document, env.location, env.window, () => 0, () => {});
  return { v, posted, run };
}

test("a tap loops the last 30 s; the answer is a checked message", () => {
  const p = page(2472);
  p.run(Loop.loopCall("loop1", "last", 30));
  assert.strictEqual(p.v.currentTime, 2442);
  const msg = checkMessage(p.posted[0], { tabId: "t1", pendingFor: (id) => (id === "loop1" ? "t1" : null) });
  assert.deepStrictEqual(Loop.loopFrom(msg), { a: 2442, b: 2472 });
  assert.strictEqual(checkMessage(p.posted[0], { tabId: "t2", pendingFor: () => "t1" }), null, "only from the tab it was sent to");
  assert.strictEqual(checkMessage(JSON.stringify({ type: "loop", id: "x", a: 1, b: 2 }), { tabId: "t1", pendingFor: () => null }), null, "a page can't send one unasked");
});

test("the drawer: the next 5 min, now, save while playing, stop", () => {
  const p = page(100);
  const ask = (op, secs) => {
    p.posted.length = 0;
    p.run(Loop.loopCall("r", op, secs));
    return checkMessage(p.posted[0], { tabId: "t", pendingFor: () => "t" });
  };
  assert.deepStrictEqual(Loop.loopFrom(ask("next", 300)), { a: 100, b: 400 });
  const now = ask("now");
  assert.strictEqual(now.t, 100);
  assert.strictEqual(now.a, 100);
  const saved = ask("save");
  assert.deepStrictEqual(Loop.loopFrom(saved), { a: 100, b: 400 });
  assert.strictEqual(p.v.paused, false, "saving a moment leaves the loop playing");
  assert.strictEqual(Loop.loopFrom(ask("stop")), null);
  assert.strictEqual(ask("now").a, null, "stopped");
});

test("a page with no video answers none", () => {
  const posted = [];
  new Function("document", "location", "window", Loop.loopCall("n", "last", 30))({ querySelectorAll: () => [] }, { href: "https://example.com/" }, { ReactNativeWebView: { postMessage: (s) => posted.push(s) } });
  const msg = checkMessage(posted[0], { tabId: "t", pendingFor: () => "t" });
  assert.strictEqual(msg.none, true);
  assert.strictEqual(Loop.loopFrom(msg), null);
});

console.log(`\n${passed} passed`);
