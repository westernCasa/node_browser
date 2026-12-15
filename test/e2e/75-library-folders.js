// Library folders (B150). Flat folders outside of trails: New Folder…, put
// an item in any number of folders (Folders… on the item), see a folder,
// rename it, delete it (its items stay). A trail menu shows what each trail
// saved. Kept in the Library folder (folders.json, and each item's row).
const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const path = require("path"), fs = require("fs"), os = require("os");
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "node-e2e-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(ok ? "✓" : "✗", name, detail ? `(${detail})` : "");
};
const userData = fs.mkdtempSync(path.join(OUT, "ud-"));
fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ firstRunDone: true, displayName: "Sven" }));
const desk = fs.mkdtempSync(path.join(OUT, "desk-"));
const png = path.join(__dirname, "..", "..", "browser", "extension", "src", "ui", "icons", "png", "suggest-on-dark-32.png");
for (const n of ["Crumb.png", "Crust.png", "Levain.png"]) fs.copyFileSync(png, path.join(desk, n));

(async () => {
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(1800);
  // Two trails with pictures.
  await ui.evaluate(() => window.scout.trailRename("Bread"));
  await ui.evaluate((p) => window.scout.libraryImportPaths(p, { x: 0, y: 0 }), [path.join(desk, "Crumb.png"), path.join(desk, "Crust.png")]);
  await ui.evaluate(() => window.scout.trailNew("Starters"));
  await ui.evaluate((p) => window.scout.libraryImportPaths(p, { x: 0, y: 0 }), [path.join(desk, "Levain.png")]);
  await sleep(600);
  await ui.evaluate(() => openLibrary());
  await sleep(1200);
  const items = () => ui.evaluate(() => [...document.querySelectorAll("#library-list .poster strong")].map((x) => x.textContent));
  check("the Library shows all three", (await items()).length === 3, JSON.stringify(await items()));
  const trails = await ui.evaluate(() => [...document.querySelectorAll("#shelf-trail option")].map((o) => o.textContent));
  check("the trail menu lists each trail with its count", trails.join("|") === "All trails|Bread · 2|Starters · 1" || (trails.includes("Bread · 2") && trails.includes("Starters · 1")), JSON.stringify(trails));
  await ui.selectOption("#shelf-trail", { label: "Bread · 2" });
  await sleep(600);
  check("choosing a trail shows what it saved", (await items()).length === 2);
  await ui.selectOption("#shelf-trail", "");
  await sleep(500);

  // New Folder…
  await ui.click("#shelf-folder-new");
  await ui.fill(".lib-name-form input", "Crumb shots");
  await ui.press(".lib-name-form input", "Enter");
  await sleep(600);
  let chips = await ui.evaluate(() => [...document.querySelectorAll("#shelf-folders .chip")].map((c) => [c.textContent, c.classList.contains("active")]));
  check("a new folder is made and shown (empty)", chips.some(([t, a]) => t === "Crumb shots · 0" && a) && (await items()).length === 0, JSON.stringify(chips));
  await ui.click("#shelf-folder-new");
  await ui.fill(".lib-name-form input", "crumb SHOTS");
  await ui.press(".lib-name-form input", "Enter");
  await sleep(400);
  check("names are unique", /already a folder called “Crumb shots”/.test(await ui.evaluate(() => document.querySelector(".lib-name-form .help")?.textContent || "")));
  await ui.click(".lib-name-form button[type=button]");

  // Put two items in it, one also in a second folder.
  await ui.click("#shelf-folders .chip"); // All folders
  await sleep(500);
  const pick = async (i) => {
    await ui.evaluate((i) => [...document.querySelectorAll("#library-list .poster")][i].querySelector(".meta button.link:nth-of-type(n)") && [...[...document.querySelectorAll("#library-list .poster")][i].querySelectorAll(".meta button.link")].find((b) => b.textContent === "Folders…").click(), i);
    await sleep(300);
  };
  await pick(0);
  await ui.evaluate(() => document.querySelector(".lib-picker input[type=checkbox]").click());
  await sleep(500);
  await pick(1);
  await ui.evaluate(() => document.querySelector(".lib-picker input[type=checkbox]").click());
  await sleep(500);
  await pick(1);
  await ui.fill(".lib-picker input[type=text]", "Bake-off");
  await ui.press(".lib-picker input[type=text]", "Enter");
  await sleep(600);
  const idx = JSON.parse(fs.readFileSync(path.join(userData, "library", "index.json"), "utf8"));
  const folders = JSON.parse(fs.readFileSync(path.join(userData, "library", "folders.json"), "utf8"));
  const crumb = folders.find((f) => f.name === "Crumb shots");
  const bake = folders.find((f) => f.name === "Bake-off");
  check("folders.json keeps the folders; each item's row its folders", crumb && bake && idx.filter((r) => r.collections?.includes(crumb.id)).length === 2 && idx.filter((r) => r.collections?.includes(bake.id)).length === 1, JSON.stringify({ folders, cols: idx.map((r) => r.collections) }));
  const inLine = await ui.evaluate(() => [...document.querySelectorAll("#library-list .lib-in")].map((x) => x.textContent));
  check("an item says which folders it is in", inLine.some((t) => /Crumb shots/.test(t) && /Bake-off/.test(t)), JSON.stringify(inLine));

  // See the folder.
  await ui.evaluate(() => [...document.querySelectorAll("#shelf-folders .chip")].find((c) => /^Crumb shots/.test(c.textContent)).click());
  await sleep(600);
  check("a folder shows its items", (await items()).length === 2 && !(await ui.evaluate(() => document.getElementById("shelf-folder-head").hidden)));

  // Rename.
  await ui.click("#shelf-folder-rename");
  await ui.fill(".lib-name-form input", "Crumb");
  await ui.press(".lib-name-form input", "Enter");
  await sleep(600);
  chips = await ui.evaluate(() => [...document.querySelectorAll("#shelf-folders .chip")].map((c) => c.textContent));
  check("Rename renames it", chips.includes("Crumb · 2") && (await ui.evaluate(() => document.getElementById("shelf-folder-name").textContent)) === "Crumb", JSON.stringify(chips));

  // Delete: the items stay.
  await ui.click("#shelf-folder-delete");
  await sleep(600);
  chips = await ui.evaluate(() => [...document.querySelectorAll("#shelf-folders .chip")].map((c) => c.textContent));
  const idx2 = JSON.parse(fs.readFileSync(path.join(userData, "library", "index.json"), "utf8"));
  check("Delete Folder keeps its items", !chips.some((c) => /^Crumb ·/.test(c)) && (await items()).length === 3 && idx2.length === 3 && !idx2.some((r) => r.collections?.includes(crumb.id)), JSON.stringify(chips));

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("TEST ERROR", e.message);
  process.exit(1);
});
