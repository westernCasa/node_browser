// Offline items (B96). A photo or scan on the canvas (a media card) has
// "Archive details…" in its bar: archive or library, box, folder and page.
// The card shows them, and the trail file carries them as an Archive line.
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
fs.copyFileSync(path.join(__dirname, "..", "..", "browser", "extension", "src", "ui", "icons", "png", "suggest-on-dark-32.png"), path.join(desk, "Mill letter 1921.png"));

(async () => {
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(1800);
  await ui.evaluate(() => window.scout.trailRename("Mill history"));
  await ui.evaluate(() => window.scout.canvasShow());
  await ui.evaluate((p) => window.scout.libraryImportPaths([p], { x: 200, y: 200 }), path.join(desk, "Mill letter 1921.png"));
  await ui.evaluate(() => refreshCanvasData());
  await sleep(1200);
  const snap = () => ui.evaluate(() => window.scout.trailGet());
  let scan = (await snap()).cards.find((c) => c.kind === "media");
  await ui.evaluate((id) => trailCanvas.select(id, { reveal: true }), scan.id);
  await sleep(400);
  const bar = await ui.evaluate(() => [...document.querySelectorAll("#canvas .cv-selbar button")].filter((b) => !b.hidden).map((b) => b.textContent));
  check("a photo's bar has Archive details…", bar.includes("Archive details…"), bar.join());
  await ui.evaluate(() => [...document.querySelectorAll("#canvas .cv-selbar button")].find((b) => b.textContent === "Archive details…").click());
  await sleep(300);
  check("the form asks for archive, box, folder and page", (await ui.evaluate(() => [...document.querySelectorAll("#archive-form .af-row span")].map((s) => s.textContent).join())) === "Archive or library,Box,Folder,Page");
  await ui.fill("#archive-form .af-archive input", "City Archives");
  await ui.fill("#archive-form .af-box input", "3");
  await ui.fill("#archive-form .af-folder input", "12");
  await ui.fill("#archive-form .af-page input", "4");
  await ui.keyboard.press("Enter");
  await sleep(1200);
  scan = (await snap()).cards.find((c) => c.id === scan.id);
  check("saved on the card", JSON.stringify(scan.archive) === JSON.stringify({ archive: "City Archives", box: "3", folder: "12", page: "4" }), JSON.stringify(scan.archive));
  const line = await ui.evaluate((id) => document.querySelector(`#canvas .cv-card[data-id="${id}"] .cv-card-archive`)?.textContent, scan.id);
  check("the card shows where the original is kept", line === "City Archives · Box 3 · Folder 12 · Page 4", line);
  const md = await ui.evaluate(() => window.scout.trailShareText({}));
  check("the trail file carries it", /^Archive: City Archives · Box 3 · Folder 12 · Page 4$/m.test(md));
  await ui.screenshot({ path: path.join(OUT, "68-offline.png") });

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
