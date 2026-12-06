// Offline items (B96): archive, box, folder and page on media cards; phone
// files (localFile) that never leave the phone. Run: node test/offline-items-demo.js
const assert = require("assert");
const { TrailStore, cleanArchive } = require("../core/trail");
const T = require("../core/trail-file");
const { itemsOf, putItem } = require("../core/sync");
const { memoryStorage } = require("../core/storage");

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);

assert.strictEqual(cleanArchive(null), null);
assert.strictEqual(cleanArchive({ archive: "  ", box: "" }), null);
assert.deepStrictEqual(cleanArchive({ archive: "  National   Archives ", box: 3, folder: "12", page: "4–5", other: "x" }), { archive: "National Archives", box: "3", folder: "12", page: "4–5" });
assert.strictEqual(cleanArchive({ archive: "x".repeat(500) }).archive.length, 160);
ok("cleanArchive keeps the four fields, trimmed and short");

const store = new TrailStore(memoryStorage(), { device: "phone" });
const id = store.current().trail.id;
const scan = store.mediaCard(id, { media: "image", title: "Mill letter, 1921", localFile: "file:///var/mobile/app/Documents/offline/o1.jpg", archive: { archive: "City Archives", box: "3", folder: "12", page: "4" } });
assert.ok(scan && scan.localFile.startsWith("file:///") && scan.archive.box === "3");
assert.strictEqual(store.mediaCard(id, { media: "image", localFile: "javascript:alert(1)" }), null, "only file:// on the phone");
assert.strictEqual(store.mediaCard(id, { media: "image", title: "again", localFile: scan.localFile }).id, scan.id, "the same file is the same card");
const rec = store.mediaCard(id, { media: "audio", title: "Interview", localFile: "file:///x/offline/o2.m4a" });
assert.deepStrictEqual(store.setArchive(id, rec.id, { archive: "Oral history collection", page: "Tape 2" }), { archive: "Oral history collection", page: "Tape 2" });
assert.strictEqual(store.setArchive(id, rec.id, {}), null, "cleared");
assert.ok(!store.card(id, rec.id).archive);
assert.strictEqual(store.setArchive(id, "nope", { box: "1" }), undefined);
ok("phone photos, scans and recordings become media cards with archive details");

const md = T.toTrailMd(store.snapshot(id), { by: "Ada" });
assert.ok(md.includes("Archive: City Archives · Box 3 · Folder 12 · Page 4"), md);
assert.ok(!md.includes("file:///"), "the phone's file path never goes in the file");
assert.deepStrictEqual(T.parseTrailMd(md).cards.find((c) => c.id === scan.id).archive, { archive: "City Archives", box: "3", folder: "12", page: "4" });
ok("trail files carry the archive line, never the phone's file");

const item = itemsOf(store.get(id))[`c:${scan.id}`];
assert.ok(!("localFile" in item) && item.archive.folder === "12", "sync sends the card without the file");
// Another device edits the card (moves it): the phone keeps its file.
putItem(store.get(id), `c:${scan.id}`, { ...item, x: 999 });
assert.strictEqual(store.card(id, scan.id).x, 999);
assert.strictEqual(store.card(id, scan.id).localFile, scan.localFile, "an edit from another device keeps this phone's file");
ok("sync sends offline items without their file, and an edit from elsewhere keeps it");

console.log(`\n${n} passed`);
