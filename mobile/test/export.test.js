// Exports for other tools on the phone (B148): trailModel.exportMedia and
// exportFiles, and the ZIP the share sheet writes (core/zip-store.js).
// Run: node mobile/test/export.test.js (or `npm test` in mobile/).
const assert = require("assert");
const core = require("../../core");
const { TrailStore } = require("../../core/trail");
const { storeZip } = require("../../core/zip-store");
const { readZip } = require("../../core/zip");
const M = require("../src/trailModel");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
};
let clock = Date.UTC(2026, 11, 7, 9, 0);
const store = new TrailStore(core.memoryStorage(), { device: "phone", now: () => (clock += 1000) });
const id = store.current().trail.id;
store.rename(id, "Archive trip");
store.placePage(id, "https://example.org/letters?session=abc", { title: "Letters 1890" });
const scan = store.mediaCard(id, { media: "image", localFile: "file:///docs/offline/o1.jpg", title: "Box 3 scan", archive: { archive: "City Archives", box: "3" } });
store.mediaCard(id, { media: "image", localFile: "", title: "Not on this phone" });
store.placePage(id, "https://accounts.google.com/signin", { title: "Sign in" });

test("the formats are the four tools", () => {
  assert.deepStrictEqual(M.EXPORT_FORMATS.map((f) => f.id), ["obsidian", "zotero", "notion", "csv"]);
  assert.ok(M.EXPORT_FORMATS.every((f) => f.label && f.help));
});

test("exportMedia lists this phone's files only", () => {
  const list = M.exportMedia(store.snapshot(id));
  assert.deepStrictEqual(list, [{ card: scan.id, what: "file", file: "file:///docs/offline/o1.jpg" }]);
});

test("exportFiles: files only when ticked; no sign-in pages, no private address parts, no phone paths", () => {
  const off = M.exportFiles(store, id, "obsidian", { by: "Sven" });
  assert.strictEqual(off.name, "Archive trip (Obsidian).zip");
  assert.strictEqual(off.media.length, 0);
  const on = M.exportFiles(store, id, "obsidian", { by: "Sven", media: true });
  assert.strictEqual(on.media.length, 1);
  assert.ok(/^Archive trip \(Obsidian\)\/media\/Box 3 scan-.+\.jpg$/.test(on.media[0].path), on.media[0].path);
  const all = on.files.map((f) => f.text).join("\n");
  assert.ok(!/accounts\.google|session=abc|file:\/\/\//.test(all));
  assert.ok(all.includes("City Archives · Box 3"));
  assert.ok(all.includes("![[media/Box 3 scan-"));
});

test("every format builds, and the ZIP reads back", () => {
  for (const f of M.EXPORT_FORMATS) {
    const out = M.exportFiles(store, id, f.id, { media: true });
    const zip = storeZip([...out.files.map((x) => ({ name: x.path, data: x.text })), ...out.media.map((m) => ({ name: m.path, data: Uint8Array.from([0xff, 0xd8, 0xff]) }))]);
    const back = readZip(Buffer.from(zip));
    assert.strictEqual(back.length, out.files.length + out.media.length, f.id);
    assert.ok(back.every((e) => e.name.startsWith(`${out.folder}/`)));
  }
});

console.log(`\n${passed} passed`);
