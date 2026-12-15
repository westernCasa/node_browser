// Library folders (B150): core/library-folders.js. Run: node test/library-folders-demo.js
const assert = require("assert");
const L = require("../core/library-folders");
let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);

let r = L.createFolder([], "  Crumb   shots ", { now: 1, id: "f1" });
assert.deepStrictEqual(r.folder, { id: "f1", name: "Crumb shots", createdAt: 1 });
let folders = r.folders;
assert.ok(/already a folder called “Crumb shots”/.test(L.createFolder(folders, "CRUMB SHOTS").error));
assert.ok(/needs a name/.test(L.createFolder(folders, "  ").error));
assert.strictEqual(L.createFolder(folders, "x".repeat(80)).folder.name.length, 60);
folders = L.createFolder(folders, "Bake-off", { id: "f2" }).folders;
ok("folders: trimmed names, unique ignoring case, 60 characters");

assert.ok(L.renameFolder(folders, "f1", "Bake-off").error);
folders = L.renameFolder(folders, "f1", "Crumb").folders;
assert.strictEqual(folders[0].name, "Crumb");
assert.ok(L.renameFolder(folders, "nope", "X").error);
ok("rename, keeping names unique");

let items = [
  { id: "1", folder: "screenshots", session: { id: "t1", name: "Bread" } },
  { id: "2", folder: "media", session: { id: "t1", name: "Bread" } },
  { id: "3", folder: "media", session: { id: "t2", name: "Starters" } },
];
items = L.setInFolder(items, "1", "f1", true);
items = L.setInFolder(items, "1", "f2", true);
items = L.setInFolder(items, "3", "f1", true);
items = L.setInFolder(items, "3", "f1", true);
assert.deepStrictEqual(items.map((i) => i.collections || []), [["f1", "f2"], [], ["f1"]]);
assert.deepStrictEqual(L.foldersOf(folders, items[0]).map((f) => f.name), ["Crumb", "Bake-off"]);
assert.deepStrictEqual(L.listed(folders, items).map((f) => [f.name, f.count]), [["Bake-off", 1], ["Crumb", 2]]);
ok("an item in any number of folders, counted");

assert.deepStrictEqual(L.filter(items, { folder: "f1" }).map((i) => i.id), ["1", "3"]);
assert.deepStrictEqual(L.filter(items, { kind: "media" }).map((i) => i.id), ["2", "3"]);
assert.deepStrictEqual(L.filter(items, { kind: "media", folder: "f1" }).map((i) => i.id), ["3"]);
assert.deepStrictEqual(L.filter(items, { trail: "t1" }).map((i) => i.id), ["1", "2"]);
assert.deepStrictEqual(L.trailsOf(items).map((t) => [t.name, t.count]), [["Bread", 2], ["Starters", 1]]);
ok("filter by kind, folder and trail; the trails items came from");

const d = L.deleteFolder(folders, items, "f1");
assert.deepStrictEqual(d.folders.map((f) => f.id), ["f2"]);
assert.strictEqual(d.items.length, 3, "its items stay");
assert.deepStrictEqual(d.items.map((i) => i.collections || []), [["f2"], [], []]);
ok("deleting a folder keeps its items");

console.log(`\n${n} passed`);
