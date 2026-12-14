// Entry screen (B151). NODE starts on a clear prompt with three ways in:
// a search that starts a new trail named after it, the trails to pick up
// (newest first), and the media library. Home (⇧⌘O, or Home in the trail
// menu) brings it back; Esc shows the canvas under it.
const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const path = require("path"), fs = require("fs"), os = require("os");
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "node-e2e-"));
const BASE = "http://127.0.0.1:8765";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(ok ? "✓" : "✗", name, detail ? `(${detail})` : "");
};
const userData = fs.mkdtempSync(path.join(OUT, "ud-"));
fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ firstRunDone: true, displayName: "Sven" }));
const desk = fs.mkdtempSync(path.join(OUT, "desk-"));
fs.copyFileSync(path.join(__dirname, "..", "..", "browser", "extension", "src", "ui", "icons", "png", "suggest-on-dark-32.png"), path.join(desk, "Crumb.png"));

(async () => {
  const app = await electron.launch({ executablePath: require("electron"), env: { ...process.env, NODE_ENTRY: "1" }, args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(2200);
  const look = () =>
    ui.evaluate(() => ({
      shown: !document.getElementById("entry").hidden,
      title: document.getElementById("entry-title").textContent,
      focused: document.activeElement?.id,
      trails: [...document.querySelectorAll("#entry-trails .entry-trail")].map((b) => b.querySelector(".entry-trail-name").textContent),
      empty: document.querySelector("#entry-trails .entry-help")?.textContent || "",
      lib: document.getElementById("entry-lib-count").textContent,
      thumbs: document.querySelectorAll("#entry-media img, #entry-media video").length,
    }));

  let e = await look();
  check("NODE starts on the entry screen, the search ready", e.shown && e.title === "What are you looking into?" && e.focused === "entry-input", JSON.stringify(e));
  check("with no trails yet, it says to start one", /No trails yet/.test(e.empty) && /go here/.test(e.lib), JSON.stringify(e));

  // An older trail with a card, and an image in the library.
  await ui.evaluate(() => window.scout.trailRename("Levain"));
  const url = `${BASE}/article.html`;
  await ui.evaluate((u) => window.scout.researchVisit(u, "Why sourdough starters fail", []), url);
  await ui.evaluate((u) => window.scout.trailPlace({ url: u }), url);
  await ui.evaluate((p) => window.scout.libraryImportPaths(p, { x: 900, y: 100 }), [path.join(desk, "Crumb.png")]);
  await sleep(800);

  // Home, from the menu.
  await app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu().items.flatMap((m) => m.submenu?.items || []).find((i) => i.label === "Home");
    item.click();
  });
  await sleep(1200);
  e = await look();
  check("Home shows it again, with the trail to pick up", e.shown && e.trails[0] === "Levain", JSON.stringify(e));
  check("the library: its count and a picture", /1 item/.test(e.lib) && e.thumbs === 1, JSON.stringify(e));

  // Esc: the canvas under it.
  await ui.press("#entry-input", "Escape");
  await sleep(300);
  check("Esc shows the canvas", !(await look()).shown && (await ui.evaluate(() => !document.getElementById("canvas").hidden)));

  // A search starts a new trail named after it, with the search as a card.
  await ui.evaluate(() => window.scout.canvasShow({ entry: true }));
  await sleep(800);
  await ui.fill("#entry-input", "rye starter hydration");
  await ui.click("#entry-go");
  await sleep(2500);
  const s = await ui.evaluate(() => window.scout.trailGet());
  check("a search starts a new trail named after it", s.trail.name === "rye starter hydration" && !(await look()).shown, s.trail.name);
  check("the search is its first card", s.cards.some((c) => c.kind === "search" && /rye starter hydration/.test(c.query || c.title || "")), JSON.stringify(s.cards.map((c) => [c.kind, c.query || c.title])));

  // Pick up the older trail.
  await ui.evaluate(() => window.scout.canvasShow({ entry: true }));
  await sleep(1200);
  e = await look();
  check("the newest trail comes first", e.trails[0] === "rye starter hydration" && e.trails.includes("Levain"), JSON.stringify(e.trails));
  await ui.evaluate(() => [...document.querySelectorAll("#entry-trails .entry-trail")].find((b) => /Levain/.test(b.textContent)).click());
  await sleep(1200);
  const s2 = await ui.evaluate(() => window.scout.trailGet());
  check("picking a trail opens it", s2.trail.name === "Levain" && !(await look()).shown && (await ui.evaluate(() => !document.getElementById("canvas").hidden)), s2.trail.name);

  // The trail menu has Home.
  await ui.click("#sb-switch-name");
  await sleep(300);
  const home = await ui.evaluate(() => [...document.querySelectorAll("#sb-switch-menu [role=menuitem], #sb-switch-menu button")].map((b) => b.textContent).find((t) => /^.?Home/.test(t.trim()) || /Home/.test(t)));
  check("the trail menu has Home", Boolean(home), String(home));
  await ui.keyboard.press("Escape");

  // Open the Library.
  await ui.evaluate(() => window.scout.canvasShow({ entry: true }));
  await sleep(800);
  await ui.click("#entry-library");
  await sleep(1000);
  const libOpen = await ui.evaluate(() => document.getElementById("entry").hidden && typeof menuOpen !== "undefined" && menuOpen && menuSection === "library");
  check("Open the Library opens it", libOpen);

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("TEST ERROR", e.message);
  process.exit(1);
});
