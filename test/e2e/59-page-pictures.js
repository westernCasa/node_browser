// Page pictures (B125): when a page becomes a card, NODE takes a picture of
// the page from its tab and keeps it in the trail's files on this computer.
// The card shows it after the tab is closed too. Private tabs take none, and
// the picture never goes in a trail file.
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
  await ui.evaluate(() => window.scout.trailRename("Pictures"));
  const url = `${BASE}/article.html`;
  await ui.evaluate((u) => window.scout.createTab(u), url);
  await sleep(3500);
  await ui.evaluate((u) => window.scout.researchVisit(u, "Why sourdough starters fail", []), url);
  await sleep(400);
  await ui.evaluate((u) => window.scout.trailPlace({ url: u }), url);
  let card = null;
  for (let i = 0; i < 20 && !card?.shot; i++) {
    await sleep(300);
    card = (await ui.evaluate(() => window.scout.trailGet())).cards.find((c) => c.kind === "page" && c.url === url);
  }
  const trail = (await ui.evaluate(() => window.scout.trailGet())).trail.id;
  const file = card?.shot && path.join(userData, "trails", trail, "files", card.shot.file);
  check("a page that becomes a card gets a picture of the page", Boolean(card?.shot?.file) && fs.existsSync(file) && fs.statSync(file).size > 2000, JSON.stringify(card?.shot));
  check("kept in the trail's files on this computer, as a JPEG at most 640 px wide", file && fs.readFileSync(file).subarray(0, 2).toString("hex") === "ffd8" && card.shot.w > 0 && card.shot.w <= 640, `${card?.shot?.w}×${card?.shot?.h}`);

  // Close the tab: the card still shows the picture.
  const tabId = await ui.evaluate((u) => tabs.find((t) => t.url === u)?.id, url);
  await ui.evaluate((id) => window.scout.closeTab(id), tabId);
  await sleep(800);
  await ui.evaluate(() => window.scout.canvasShow());
  await sleep(1500);
  const img = await ui.evaluate((id) => {
    const el = document.querySelector(`#canvas .cv-card[data-id="${id}"] img.cv-shot`);
    return el && { src: el.getAttribute("src"), w: el.naturalWidth };
  }, card?.id);
  check("with the tab closed, the card shows the picture it took", img && /^scoutlib:\/\/shot\//.test(img.src) && img.w > 0, JSON.stringify(img));
  await ui.locator(`#canvas .cv-card[data-id="${card?.id}"]`).screenshot({ path: path.join(OUT, "59-card.png") }).catch(() => {});

  // Never in a trail file.
  const md = await ui.evaluate(() => window.scout.trailShareText({ timeline: true }).then((r) => (typeof r === "string" ? r : r?.text || JSON.stringify(r))));
  check("the picture is not in the trail file", typeof md === "string" && md.includes("article.html") && !/shot-|scoutlib/.test(md));

  // Only well-formed names are served.
  const bad = await ui.evaluate(() => fetch("scoutlib://shot/../settings.json").then((r) => r.status).catch(() => "refused"));
  check("the picture address can't reach other files", bad === 404 || bad === 400 || bad === "refused", String(bad));

  // Private tabs take none.
  await ui.evaluate(() => window.scout.privateTab());
  await sleep(1000);
  const before = fs.readdirSync(path.join(userData, "trails", trail, "files")).length;
  const priv = await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((w) => /private\.html/.test(w.getURL()))?.id);
  if (priv) await app.evaluate(({ webContents }, [id, u]) => webContents.fromId(id).loadURL(u), [priv, `${BASE}/other.html`]);
  await sleep(3000);
  check("a private tab's pages take no pictures", fs.readdirSync(path.join(userData, "trails", trail, "files")).length === before);

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
