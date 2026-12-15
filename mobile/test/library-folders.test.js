// Library folders on the phone (B150): src/libraryFolders.js over
// core/library-folders.js. Run: node mobile/test/library-folders.test.js
const assert = require("assert");
const core = require("../../core");
const LF = require("../src/libraryFolders");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
};
const storage = core.memoryStorage();
const media = [
  { trail: "t1", trailName: "Bread", card: "c1", title: "Crumb", uri: "file:///a.jpg", at: 3 },
  { trail: "t1", trailName: "Bread", card: "c2", title: "Crust", uri: "file:///b.jpg", at: 2 },
  { trail: "t2", trailName: "Starters", card: "c3", title: "Levain", uri: "file:///c.jpg", at: 1 },
];
let st = LF.load(storage);

test("a folder is made, names are unique, and it is saved", () => {
  let r = LF.create(storage, st, "Crumb shots");
  st = r.state;
  assert.strictEqual(r.folder.name, "Crumb shots");
  assert.ok(/already a folder/.test(LF.create(storage, st, "crumb shots").error));
  assert.deepStrictEqual(LF.load(storage).folders.map((f) => f.name), ["Crumb shots"]);
});

test("items go in any number of folders; the filter shows a folder or a trail", () => {
  st = LF.create(storage, st, "Bake-off").state;
  const [crumb, bake] = [st.folders[0].id, st.folders[1].id];
  st = LF.setIn(storage, st, media[0], crumb, true).state;
  st = LF.setIn(storage, st, media[0], bake, true).state;
  st = LF.setIn(storage, st, media[2], crumb, true).state;
  const items = LF.withFolders(st, media);
  assert.deepStrictEqual(LF.filter(items, { folder: crumb }).map((m) => m.title), ["Crumb", "Levain"]);
  assert.deepStrictEqual(LF.filter(items, { trail: "t1" }).map((m) => m.title), ["Crumb", "Crust"]);
  assert.deepStrictEqual(LF.listed(st.folders, items).map((f) => [f.name, f.count]), [["Bake-off", 1], ["Crumb shots", 2]]);
  st = LF.setIn(storage, st, media[0], bake, false).state;
  assert.deepStrictEqual(LF.withFolders(st, media)[0].collections, [crumb]);
});

test("renaming and deleting a folder; its items stay", () => {
  const crumb = st.folders.find((f) => f.name === "Crumb shots").id;
  st = LF.rename(storage, st, crumb, "Crumb").state;
  assert.strictEqual(st.folders.find((f) => f.id === crumb).name, "Crumb");
  st = LF.remove(storage, st, crumb).state;
  assert.ok(!st.folders.some((f) => f.id === crumb));
  assert.ok(Object.values(LF.load(storage).members).every((ids) => !ids.includes(crumb)));
});

console.log(`\n${passed} passed`);
