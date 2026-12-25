// Flow map (B157): core/flow.js placeInFlow, and the store putting new cards
// in a left-to-right flow: a page after its tab card, what was saved,
// searched or written from a page after the page, branches stacked
// downward, flow lines marked. Pages become cards only when saved from,
// searched from, written about or asked about.
// Run: node test/flow-map-demo.js
const assert = require("assert");
const { placeInFlow, childrenOf, GAP_X, GAP_Y } = require("../core/flow");
const { TrailStore } = require("../core/trail");
const { memoryStorage } = require("../core/storage");
let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// ---- placeInFlow ----
const P = { id: "p", x: 0, y: 0, w: 300, h: 290 };
let view = { cards: [P], groups: [], lines: [] };
assert.deepStrictEqual(placeInFlow(view, P, 260, 200), { x: 300 + GAP_X, y: 0 });
const c1 = { id: "c1", x: 300 + GAP_X, y: 0, w: 260, h: 200 };
view = { cards: [P, c1], groups: [], lines: [{ from: "p", to: "c1", flow: true }] };
assert.deepStrictEqual(placeInFlow(view, P, 260, 200), { x: 300 + GAP_X, y: 200 + GAP_Y }, "the next child goes below the first");
assert.deepStrictEqual(childrenOf(view, P).map((c) => c.id), ["c1"]);
// A card in the way: the new one goes below it.
const other = { id: "o", x: 300 + GAP_X + 40, y: 230, w: 260, h: 300 };
view.cards.push(other);
const s2 = placeInFlow(view, P, 260, 200);
assert.ok(!view.cards.some((c) => overlap({ ...s2, w: 260, h: 200 }, c)), "no overlap");
assert.ok(s2.y >= other.y + other.h, JSON.stringify(s2));
// A group the parent isn't in is kept clear.
const g = { id: "g", x: 300 + GAP_X - 10, y: 600, w: 600, h: 400 };
const s3 = placeInFlow({ cards: [P], groups: [g], lines: [{ from: "p", to: "x", flow: true }] }, { ...P, y: 640 }, 260, 200);
assert.ok(s3.y >= g.y + g.h, "below the other group");
// Roots: the left edge, under everything; an empty trail: near.
assert.deepStrictEqual(placeInFlow({ cards: [], groups: [] }, null, 300, 290, { near: { x: 50, y: 60 } }), { x: 50, y: 60 });
const r = placeInFlow({ cards: [P, { id: "z", x: -100, y: 500, w: 100, h: 100 }], groups: [] }, null, 300, 290);
assert.deepStrictEqual(r, { x: -100, y: 664 });
// A moved parent: its children flow from where it is now.
assert.deepStrictEqual(placeInFlow({ cards: [{ ...P, x: 1000, y: 2000 }], groups: [], lines: [] }, { ...P, x: 1000, y: 2000 }, 260, 200), { x: 1000 + 300 + GAP_X, y: 2000 });
ok("placeInFlow: right of the parent, children stacked down, no overlaps, roots at the left");

// ---- the store ----
let now = 1000;
const store = new TrailStore(memoryStorage(), { device: "desktop", now: () => now });
const id = store.create("Reefs").trail.id;
const tab = store.tabCard(id, { url: "https://abyssalnotes.example/reef", title: "Reef", x: 0, y: 0 });
store.visit(id, "https://abyssalnotes.example/reef", { title: "Reef notes" });
now += 30000;
// Reading alone makes no page card.
assert.strictEqual(store.snapshot(id).cards.filter((c) => c.kind === "page").length, 0);
// Saving from it: a capture. The page becomes a card after its tab card, the capture after the page.
const cap = store.captureCard(id, { url: "https://abyssalnotes.example/reef", name: "q.txt", title: "A quote", kind: "quote", at: now });
const page = store.pageCard(id, "https://abyssalnotes.example/reef");
assert.ok(page && cap);
assert.deepStrictEqual([page.x, page.y], [tab.x + tab.w + GAP_X, tab.y], "page right of its tab card");
assert.deepStrictEqual([cap.x, cap.y], [page.x + page.w + GAP_X, page.y], "capture right of its page");
const lines = store.get(id).lines;
assert.ok(lines.some((l) => l.from === tab.id && l.to === page.id && l.flow && l.kind === "nav"));
assert.ok(lines.some((l) => l.from === page.id && l.to === cap.id && l.flow && l.kind === "auto"));
ok("a capture makes the page a card after its tab card, and the capture flows from the page");

// A search from the page: under the capture, in the same column.
const s = store.searchCard(id, { query: "reef bleaching", url: "https://search.brave.com/search?q=reef+bleaching", from: page.id });
assert.deepStrictEqual([s.x, s.y], [cap.x, cap.y + cap.h + GAP_Y], "branches stack downward");
assert.ok(store.get(id).lines.some((l) => l.from === page.id && l.to === s.id && l.flow));
ok("a search from a page flows from it, below the page's other cards");

// A note on another page read in the tab: that page becomes a card too.
now += 1000;
store.tabVisit(id, tab.id, "https://abyssalnotes.example/vents", { title: "Vents" });
store.visit(id, "https://abyssalnotes.example/vents", { title: "Vents" });
const note = store.noteCard(id, "https://abyssalnotes.example/vents", { text: "Check the 2019 survey", by: "Sven" });
const vents = store.pageCard(id, "https://abyssalnotes.example/vents");
assert.ok(vents);
assert.deepStrictEqual([vents.x, vents.y], [page.x, page.y + page.h + GAP_Y], "the second page goes under the first, after the tab");
assert.strictEqual(note.x, vents.x + vents.w + GAP_X, "right of its page");
assert.ok(note.y >= vents.y && !store.snapshot(id).cards.some((c) => c.id !== note.id && overlap(c, note)), "at its page's level or below, clear of the cards in that column");
assert.ok(store.get(id).lines.some((l) => l.from === vents.id && l.to === note.id && l.flow), "the note's line runs from the page");
ok("a note on a page makes the page a card; the note flows from it");

// A question linking a page that isn't a card yet.
now += 1000;
store.visit(id, "https://abyssalnotes.example/squid", { title: "Squid" });
const q = store.questionCard(id, { id: "th1", title: "Do squid glow at depth?", pages: ["https://abyssalnotes.example/squid"], at: now, replies: [] });
const squid = store.pageCard(id, "https://abyssalnotes.example/squid");
assert.ok(squid && q.x === squid.x + squid.w + GAP_X && q.y === squid.y);
assert.ok(store.get(id).lines.some((l) => l.from === squid.id && l.to === q.id && l.flow && l.kind === "you"));
ok("a question about a page makes it a card; the question flows from it");

// Saving media from a page; a removed page stays removed.
store.removeCard(id, squid.id);
const media = store.mediaCard(id, { lib: "L1", media: "image", url: "https://abyssalnotes.example/squid", title: "Squid photo" });
assert.ok(media && store.card(id, squid.id).removed, "the removed page isn't brought back");
assert.ok(!store.snapshot(id).cards.some((c) => c.id !== media.id && overlap(c, media)));
ok("media saved from a removed page: the page stays off the canvas, no overlaps");

// Moving a card: new cards keep flowing from where it is now.
store.moveCard(id, page.id, 2000, 3000);
const cap2 = store.captureCard(id, { url: "https://abyssalnotes.example/reef", name: "q2.txt", title: "Another", kind: "quote", at: now + 5 });
assert.strictEqual(cap2.x, 2000 + page.w + GAP_X);
ok("a moved card's new cards flow from where it is now");

// Adding a card moves no other card (old cards stay where they are).
const where = () => new Map(store.snapshot(id).cards.map((c) => [c.id, `${c.x},${c.y}`]));
const was = where();
const cap3 = store.captureCard(id, { url: "https://abyssalnotes.example/reef", name: "q3.txt", title: "Third", kind: "quote", at: now + 9 });
const is = where();
assert.ok(cap3 && [...was].every(([k, v]) => is.get(k) === v));
ok("adding a card moves no other card");
