// Live screenshots (B134). A screenshot records its spot; a trail file from
// another computer carries the spot but not the picture. When the canvas
// opens, NODE draws each such screenshot again from the page at its spot,
// offscreen, and keeps the drawing on this computer only. A page whose text
// moved says "Page changed since capture", a missing page says "Page gone",
// and a site that changes all the time (maps, feeds, search) is not loaded.
// Open here opens the page at the spot.
const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const path = require("path"), fs = require("fs"), os = require("os"), http = require("http");
const { TrailStore } = require("../../core/trail");
const { toTrailMd } = require("../../core/trail-file");
const { memoryStorage } = require("../../core/storage");
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "node-e2e-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(ok ? "✓" : "✗", name, detail ? `(${detail})` : "");
};
const QUOTE = "The levain doubles in six to eight hours at twenty-six degrees, which is the sign it is ready.";
const filler = (k) => Array.from({ length: 30 }, (_, i) => `<p>Filler paragraph ${k}-${i} about flour, water, salt and time, long enough to wrap a line.</p>`).join("");
let hits = { maps: 0 };
const server = http.createServer((req, res) => {
  res.setHeader("content-type", "text/html");
  if (req.url.startsWith("/missing")) return (res.statusCode = 404), res.end("<title>Not found</title><h1>Not found</h1>");
  if (req.url.includes("maps")) hits.maps++;
  const body = req.url.startsWith("/moved") ? filler("a") + filler("b") : filler("a") + `<p id="spot">${QUOTE}</p>` + filler("b");
  res.end(`<title>Levain ${req.url}</title><body style="font:16px/1.5 sans-serif;max-width:640px;margin:20px auto">${body}</body>`);
});

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const BASE = `http://127.0.0.1:${server.address().port}`;
  const userData = fs.mkdtempSync(path.join(OUT, "ud-"));
  fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ firstRunDone: true, displayName: "Ada" }));

  // The sender's trail: four screenshots with spots. The pictures stay on
  // the sender's computer; the file has their spots.
  const sender = new TrailStore(memoryStorage(), { now: () => Date.parse("2026-11-27T14:00:00Z") });
  const tid = sender.current().trail.id;
  sender.rename(tid, "Levain timing");
  const spot = { pct: 50, vw: 1024, vh: 700, quote: QUOTE };
  const shots = {
    live: `${BASE}/levain.html`,
    changed: `${BASE}/moved.html`,
    gone: `${BASE}/missing.html`,
    skipped: "https://www.google.com/maps/place/Tartine",
  };
  for (const [k, url] of Object.entries(shots)) {
    sender.visit(tid, url, { title: `Levain ${k}` });
    sender.mediaCard(tid, { lib: `lib-${k}`, media: "screenshot", url, title: `Screenshot ${k}`, spot });
  }
  const file = path.join(OUT, "Levain timing.trail.md");
  const text = toTrailMd(sender.get(tid), { by: "Sven", at: "2026-11-27T14:00:00Z" });
  fs.writeFileSync(file, text);
  check("the file has the Spot lines and no picture", (text.match(/^Spot: 50% · 1024×700 · “The levain/gm) || []).length === 4 && !/scoutlib|shot-live|lib-live/.test(text));

  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(1500);

  await app.evaluate((_e, f) => global.nodeTest.openSharedTrail(f), file);
  await ui.waitForSelector("#canvas:not([hidden]) .cv-card", { timeout: 8000 });
  const state = () => ui.evaluate(() => {
    const out = {};
    for (const el of document.querySelectorAll("#canvas .cv-card")) {
      const t = el.textContent;
      const k = (/Screenshot (live|changed|gone|skipped)/.exec(t) || [])[1];
      if (!k) continue;
      out[k] = { label: el.querySelector(".cv-live")?.textContent || "", img: el.querySelector(".cv-media img")?.getAttribute("src") || "", text: t, open: !!el.querySelector(".cv-spot-open"), id: el.dataset.id };
    }
    return out;
  });
  let s = await state();
  check("the four screenshot cards come in", Object.keys(s).length === 4, Object.keys(s).join(","));
  const until = Date.now() + 40000;
  while (Date.now() < until) {
    s = await state();
    if (s.live?.img && s.changed?.img && /Page gone/.test(s.gone?.text || "")) break;
    await sleep(500);
  }
  check("a page that is there is drawn again from the page", /^scoutlib:\/\/shot\/[^/]+\/shot-live-[a-z0-9-]+\.jpg/.test(s.live?.img || "") && s.live.label === "Drawn from the page", JSON.stringify(s.live && { img: s.live.img, label: s.live.label }));
  check("a page whose text moved says it changed", /shot-live-/.test(s.changed?.img || "") && s.changed.label === "Page changed since capture", s.changed?.label);
  check("a missing page says Page gone", /Page gone/.test(s.gone?.text || "") && !s.gone.img, s.gone?.text?.slice(0, 80));
  check("a maps page is not loaded, and says why", /changes all the time/.test(s.skipped?.text || "") && hits.maps === 0, `maps hits ${hits.maps}`);
  check("every screenshot card has Open here", ["live", "changed", "gone", "skipped"].every((k) => s[k]?.open));

  // The drawing is on this computer, and it is the screen at the spot.
  const snap = await ui.evaluate(() => window.scout.trailGet());
  const liveCard = snap.cards.find((c) => c.id === s.live.id);
  const drawn = path.join(userData, "trails", snap.trail.id, "files", liveCard?.live?.file || "none");
  check("the drawing is saved with the trail, not in the Library", fs.existsSync(drawn) && fs.statSync(drawn).size > 2000 && liveCard.own === false, drawn);
  check("the drawing is the screen's size (≤ 640 wide)", liveCard?.live?.w === 640 && liveCard.live.h > 400, `${liveCard?.live?.w}×${liveCard?.live?.h}`);

  // Opening the canvas again does not load the pages again.
  const before = (await ui.evaluate(() => window.scout.trailGet())).cards.find((c) => c.id === s.live.id).live.at;
  await ui.evaluate((id) => window.scout.trailLiveDraw(id), snap.trail.id);
  await sleep(1500);
  const again = (await ui.evaluate(() => window.scout.trailGet())).cards.find((c) => c.id === s.live.id).live.at;
  check("the pages are drawn once per run", before === again);

  // Open here: the page, at the spot.
  await ui.evaluate((id) => document.querySelector(`#canvas .cv-card[data-id="${id}"] .cv-spot-open`).click(), s.live.id);
  let where = null;
  for (let i = 0; i < 30 && !where; i++) {
    await sleep(300);
    where = await app.evaluate(async ({ webContents }, url) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL() === url);
      if (!wc) return null;
      const y = await wc.executeJavaScript("scrollY > 0 ? Math.round(document.getElementById('spot').getBoundingClientRect().top) : -1");
      return y >= 0 ? { y } : null;
    }, shots.live);
  }
  const all = where ? "" : JSON.stringify(await app.evaluate(async ({ webContents }) => Promise.all(webContents.getAllWebContents().map(async (w) => [w.getType(), w.getURL(), await w.executeJavaScript("scrollY").catch(() => "x")]))));
  check("Open here opens the page with the quote at the top", where && where.y >= 0 && where.y < 40, JSON.stringify(where) + all);

  await app.close();
  server.close();
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
