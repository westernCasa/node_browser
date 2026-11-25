// The sidebar after full-screen videos in Mosaic (Sven, 2026-11-24): two
// tiles' videos go full screen, the first one ends first, and the sidebar
// must still come back at the left edge.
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
fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ firstRunDone: true }));

(async () => {
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await sleep(1800);
  for (let i = 0; i < 2; i++) {
    await ui.evaluate((u) => window.scout.createTab(u), `${BASE}/loop.html`);
    await sleep(1500);
  }
  await ui.evaluate(() => window.scout.setLayout("mosaic"));
  await sleep(1500);
  // setSideOver answers whether the sidebar could come over the page.
  const side = () => ui.evaluate(async () => {
    const r = await window.scout.setSideOver(true);
    await window.scout.setSideOver(false);
    return r;
  });
  const ids = await app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((w) => /loop\.html/.test(w.getURL())).map((w) => w.id));
  const js = (id, code) => app.evaluate(({ webContents }, [id, code]) => webContents.fromId(id).executeJavaScript(code, true), [id, code]);
  const on = (id) => js(id, "document.getElementById('v').requestFullscreen().then(() => 'on', (e) => String(e))");
  const off = (id) => js(id, "document.fullscreenElement ? document.exitFullscreen().then(() => 'off') : 'none'");
  const pageFs = (id) => js(id, "Boolean(document.fullscreenElement)");
  const winFs = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());

  check("two Mosaic tiles", ids.length === 2, String(ids.length));
  check("the sidebar comes over Mosaic", await side());
  await on(ids[0]);
  await sleep(1200);
  check("a video's own full screen keeps the sidebar away", (await winFs()) && !(await side()));
  await on(ids[1]);
  await sleep(1200);
  await off(ids[0]); // the first one ends first
  await sleep(1800);
  check("when the window leaves full screen, no page stays full screen", !(await winFs()) && !(await pageFs(ids[0])) && !(await pageFs(ids[1])));
  check("and the sidebar comes back", await side());

  // One video, ended the usual way.
  await on(ids[1]);
  await sleep(1200);
  await off(ids[1]);
  await sleep(1500);
  check("one video full screen and back: the sidebar comes back", await side());

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
