// Changing trail from the sidebar over a page (B132): the sidebar there is a
// copy in its own layer, and a two-finger sideways swipe or a drag across the
// switcher must change trail there too, as in the window's sidebar.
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
  await ui.evaluate(() => window.scout.trailRename("Starters"));
  await ui.evaluate(() => window.scout.researchNew("Rye breads"));
  await sleep(500);
  await ui.evaluate(() => window.scout.researchNew("Scoring"));
  await sleep(500);
  await ui.evaluate((u) => window.scout.createTab(u), `${BASE}/article.html`);
  await sleep(2500);
  const current = () => ui.evaluate(() => window.scout.trailList().then((l) => l.find((t) => t.current)?.name));
  const layer = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().find((w) => /chrome-overlay\.html/.test(w.getURL()))?.id);
  const inLayer = async (code) => app.evaluate(({ webContents }, [id, code]) => webContents.fromId(id).executeJavaScript(code), [await layer(), code]);

  // Over a page, bring the sidebar over it.
  const page = await current();
  await ui.evaluate(() => window.scout.setSideOver(true));
  await sleep(800);
  check("the sidebar is over the page, in its layer", Boolean(await layer()) && (await inLayer(`Boolean(document.querySelector("#bar #sb-switcher"))`)));

  const swipe = (dx) =>
    inLayer(`(async () => { const b = document.querySelector("#bar #sb-switcher"); for (let i = 0; i < 6; i++) { b.dispatchEvent(new WheelEvent("wheel", { deltaX: ${dx}, deltaY: 0, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 16)); } })()`);
  await swipe(30);
  await sleep(1200);
  const afterSwipe = await current();
  check("a two-finger swipe on the sidebar over a page changes trail", afterSwipe && afterSwipe !== page, `${page} → ${afterSwipe}`);
  await sleep(500);
  await swipe(30);
  await sleep(1200);
  const third = await current();
  check("swiping on again reaches the next trail, not the one before (B132)", third !== page && third !== afterSwipe, `${page} → ${afterSwipe} → ${third}`);
  // These trails have no tabs, so their canvas shows, with the window's sidebar.
  const dots = () => ui.evaluate(() => [...document.querySelectorAll("#sb-dots .sb-dot")].map((d) => d.getAttribute("aria-selected") === "true"));
  await sleep(400);
  const d = await dots();
  const order = ["Starters", "Rye breads", "Scoring"]; // oldest first
  check("the current dot moves along with it, in the order the trails were made", d.length === 3 && d.indexOf(true) === order.indexOf(third), `${JSON.stringify(d)} ${third}`);
  await swipe(-30);
  await sleep(1200);
  check("swiping back goes back one", (await current()) === afterSwipe, await current());

  const drag = (from, to) =>
    inLayer(`(() => { const s = document.querySelector("#bar #sb-switch-title") || document.querySelector("#bar #sb-switcher"); const o = { bubbles: true, pointerId: 1 }; s.dispatchEvent(new PointerEvent("pointerdown", { ...o, clientX: ${from}, clientY: 30 })); s.dispatchEvent(new PointerEvent("pointerup", { ...o, clientX: ${to}, clientY: 30 })); })()`);
  await drag(220, 120);
  await sleep(1200);
  check("a drag across the switcher over a page changes trail", (await current()) !== page, await current());

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
