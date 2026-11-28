// Site icons (2026-11-27): a card and its timeline row show the site's icon.
// The icon is the one the page names (kept while you read it), else the
// site's /favicon.ico, fetched without cookies; a site with neither shows its
// first letter. Icons stay on this computer and never go in trail files.
const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const path = require("path"), fs = require("fs"), os = require("os"), http = require("http");
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "node-e2e-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(ok ? "✓" : "✗", name, detail ? `(${detail})` : "");
};
// A 2×2 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4nGP4z8DwHwyBNAMDAE2bBfvYBXd/AAAAAElFTkSuQmCC", "base64");
const asked = [];
const server = http.createServer((req, res) => {
  asked.push({ url: req.url, cookie: req.headers.cookie || "" });
  if (req.url === "/icon.png") return res.setHeader("content-type", "image/png"), res.end(PNG);
  if (req.url === "/favicon.ico") return (res.statusCode = 404), res.end("no");
  res.setHeader("content-type", "text/html");
  res.setHeader("set-cookie", "seen=1");
  const icon = req.url.startsWith("/named") ? '<link rel="icon" href="/icon.png">' : "";
  res.end(`<title>Page ${req.url}</title>${icon}<body><h1>Page ${req.url}</h1><p>Enough words on the page to read for a while.</p></body>`);
});

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const BASE = `http://127.0.0.1:${server.address().port}`;
  const userData = fs.mkdtempSync(path.join(OUT, "ud-"));
  fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ firstRunDone: true }));
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(1500);
  await ui.evaluate(() => window.scout.trailRename("Icons"));

  const named = `${BASE}/named.html`;
  await ui.evaluate((u) => window.scout.createTab(u), named);
  await sleep(2000);
  await ui.evaluate((u) => window.scout.researchVisit(u, "Named page", []), named);
  await ui.evaluate((u) => window.scout.trailPlace({ url: u }), named);
  const file = path.join(userData, "icons", "127.0.0.1");
  for (let i = 0; i < 20 && !fs.existsSync(file); i++) await sleep(250);
  check("the icon the page names is kept on this computer", fs.existsSync(file) && fs.readFileSync(file).equals(PNG));
  const kept = JSON.parse(fs.readFileSync(path.join(userData, "site-icons.json"), "utf8"));
  check("site-icons.json remembers the page's icon address", kept.hosts?.["127.0.0.1"]?.href === `${BASE}/icon.png`, JSON.stringify(kept.hosts));
  const iconAsk = asked.filter((a) => a.url === "/icon.png");
  check("the icon is asked for without cookies", iconAsk.length >= 1 && iconAsk.some((a) => a.cookie === ""), JSON.stringify(iconAsk));

  await ui.evaluate(() => window.scout.canvasShow());
  await ui.waitForSelector("#canvas:not([hidden]) .cv-card", { timeout: 8000 });
  await sleep(1200);
  const card = await ui.evaluate(() => {
    const img = document.querySelector("#canvas .cv-card .cv-card-head .site-icon img");
    return img && { src: img.getAttribute("src"), w: img.naturalWidth, box: img.getBoundingClientRect().width };
  });
  check("the card shows the site's icon in its top line", card?.src === "scoutlib://icon/127.0.0.1" && card.w === 2 && card.box === 16, JSON.stringify(card));
  const row = await ui.evaluate(() => {
    const r = [...document.querySelectorAll("#sb-timeline-list .sb-tl-row")].find((x) => /Named page/.test(x.textContent));
    const img = r?.querySelector(".site-icon img");
    return r && { img: img?.getAttribute("src") || "", w: img?.naturalWidth || 0, order: [...r.children].map((c) => c.className.split(" ")[0]) };
  });
  check("its timeline row shows it too, after the time", row?.img === "scoutlib://icon/127.0.0.1" && row.w === 2 && row.order[1] === "site-icon", JSON.stringify(row));

  await ui.screenshot({ path: path.join(OUT, "site-icons.png") });

  // A site that names no icon and has no /favicon.ico: its first letter.
  const letter = await ui.evaluate(async () => {
    const el = TrailCanvasHelpers.siteIcon("https://no-icon.invalid/page");
    document.body.append(el);
    for (let i = 0; i < 40 && !el.classList.contains("letter"); i++) await new Promise((r) => setTimeout(r, 250));
    const out = { letter: el.classList.contains("letter"), text: el.textContent };
    el.remove();
    return out;
  });
  check("a site with no icon shows its first letter", letter.letter && letter.text === "N", JSON.stringify(letter));

  // Bigger text (2026-11-27).
  const sizes = await ui.evaluate(() => ({
    title: getComputedStyle(document.querySelector("#canvas .cv-card-title")).fontSize,
    row: getComputedStyle(document.querySelector("#sb-timeline-list .sb-tl-row")).fontSize,
  }));
  check("card titles are 16 px and timeline rows 13 px", sizes.title === "16px" && sizes.row === "13px", JSON.stringify(sizes));

  const md = await ui.evaluate(() => window.scout.trailShareText({ timeline: true }).then((r) => (typeof r === "string" ? r : r?.text || JSON.stringify(r))));
  check("the trail file has no icons", !/icon\.png|scoutlib:\/\/icon|site-icons/.test(md));

  await app.close();
  server.close();
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
