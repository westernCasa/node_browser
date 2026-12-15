// Longer notes (B153): core/note-text.js, TrailStore.freeNote / editNote,
// and notes in the trail file. Run: node test/note-text-demo.js
const assert = require("assert");
const NT = require("../core/note-text");
const core = require("../core");
const { TrailStore } = require("../core/trail");
const TF = require("../core/trail-file");
let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);

// Inline marks.
assert.deepStrictEqual(NT.inline("a **b** *c* _d_"), [{ text: "a " }, { text: "b", bold: true }, { text: " " }, { text: "c", italic: true }, { text: " " }, { text: "d", italic: true }]);
assert.deepStrictEqual(NT.inline("**a _b_ c**").map((p) => [p.text, Boolean(p.bold), Boolean(p.italic)]), [["a ", true, false], ["b", true, true], [" c", true, false]]);
assert.deepStrictEqual(NT.inline("a ** b"), [{ text: "a ** b" }], "a lone marker stays text");
assert.ok(NT.inline("snake_case_name").every((p) => !p.italic), "_ inside a word is text");
ok("bold and italic, italic inside bold, and markers without a partner");

// Blocks.
const b = NT.blocks("# Plan\n\n## Steps\n- mix\n* rest\n1. feed\n2) bake\n\nDone.\n\n\n");
assert.deepStrictEqual(b.map((x) => x.type), ["h1", "gap", "h2", "ul", "ol", "gap", "p"]);
assert.strictEqual(b[3].items.length, 2);
assert.deepStrictEqual(b[4].items.map((i) => i.n), [1, 2]);
assert.strictEqual(NT.plain("# Plan\n- **mix** flour\n\n1. *feed*"), "Plan mix flour feed");
ok("headings, lists, gaps and plain text");

// Size.
const short = NT.size("Hi");
const long = NT.size("x".repeat(5000));
assert.deepStrictEqual(short, { w: 260, h: 110 });
assert.strictEqual(long.w, 340);
assert.strictEqual(long.h, 640);
assert.ok(NT.size("# A\n\n- b\n- c\n- d\n- e\n- f").h > 110);
ok("cards sized to the text, 640 at most");

// Toolbar helpers.
assert.deepStrictEqual(NT.wrap("make this bold", 10, 14, "**"), { text: "make this **bold**", start: 12, end: 16 });
assert.deepStrictEqual(NT.wrap("make this **bold**", 12, 16, "**"), { text: "make this bold", start: 10, end: 14 }, "again takes it off");
assert.deepStrictEqual(NT.wrap("", 0, 0, "*"), { text: "*italic*", start: 1, end: 7 });
assert.strictEqual(NT.prefix("a\nb\nc", 2, 5, "ul").text, "a\n- b\n- c");
assert.strictEqual(NT.prefix("a\n- b\n- c", 2, 9, "ul").text, "a\nb\nc");
assert.strictEqual(NT.prefix("a\nb", 0, 3, "ol").text, "1. a\n2. b");
assert.strictEqual(NT.prefix("# a", 0, 0, "h2").text, "## a");
assert.deepStrictEqual(NT.prefix("", 0, 0, "h1"), { text: "# ", start: 2, end: 2 }, "the caret goes after the mark");
assert.deepStrictEqual(NT.enter("- one", 5), { text: "- one\n- ", caret: 8 });
assert.deepStrictEqual(NT.enter("3. three", 8), { text: "3. three\n4. ", caret: 12 });
assert.deepStrictEqual(NT.enter("- one\n- ", 8), { text: "- one\n", caret: 6 }, "Enter on an empty item ends the list");
assert.strictEqual(NT.enter("plain", 5), null);
ok("Bold, Italic, headings, lists and Enter in a list");

// Store: fonts, longer text, edits as events.
let clock = 1000;
const store = new TrailStore(core.memoryStorage(), { now: () => (clock += 1000) });
const id = store.current().trail.id;
store.rename(id, "Notes");
const note = store.freeNote(id, { x: 0, y: 0, text: "# Plan\n\n- mix\n- rest", font: "serif", by: "Sven" });
assert.strictEqual(note.font, "serif");
assert.ok(note.h > 110);
assert.strictEqual(store.freeNote(id, { x: 0, y: 0, text: "x".repeat(25000) }).text.length, 20000, "up to 20,000 characters");
assert.strictEqual(store.freeNote(id, { x: 0, y: 0, text: "a", font: "comic" }).font, undefined, "unknown fonts are sans");
store.resizeCard(id, note.id, 500, 300);
const e = store.editNote(id, note.id, { text: "Short now", font: "mono" });
assert.strictEqual(e.text, "Short now");
assert.strictEqual(e.font, "mono");
assert.strictEqual(e.w, 500, "keeps the width the person gave it");
assert.strictEqual(e.h, 110, "the height follows the text");
const evs = store.get(id).events || store.events?.(id) || [];
assert.strictEqual(store.editNote(id, note.id, { text: "" }), null, "an empty note is not kept");
assert.strictEqual(store.editNote(id, note.id, { font: "sans" }).font, undefined);
ok("notes: a font, 20,000 characters, edits keep the width");

// The trail file: the font, headings written as \#, read back.
const md = TF.toTrailMd(store.snapshot(id), { by: "Sven" });
store.editNote(id, note.id, { text: "# Plan\n## Steps\n- **mix**", font: "serif" });
const md2 = TF.toTrailMd(store.snapshot(id), { by: "Sven" });
assert.ok(/font:serif -->/.test(md2) && /^\\# Plan$/m.test(md2) && /^\\## Steps$/m.test(md2));
const back = TF.parseTrailMd(md2);
const nb = back.cards.find((c) => c.id === note.id);
assert.strictEqual(nb.text, "# Plan\n## Steps\n- **mix**");
assert.strictEqual(nb.font, "serif");
assert.strictEqual(back.groups.length, 0, "a note's heading is not a group");
assert.ok(md2.includes("Plan Steps mix") || /Plan Steps mix/.test(md2), "titles without the marks");
assert.ok(md);
ok("the trail file keeps the font and the headings");

console.log(`\n${n} passed`);
