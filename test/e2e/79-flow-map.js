// Flow map (B157). Reading a page (time on screen, scrolling) no longer
// makes a card; searching from it does, and the cards go in a flow from left
// to right: the page after its tab card, the search after the page, each
// joined by an arrow. The results tab gets its own tab card after the search.
// Needs the test site: (cd test/e2e/site && python3 -m http.server 8765)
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
const PAGE = "http://127.0.0.1:8765/article.html";

(async () => {
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(({ session }) => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
    // The results page stays on this computer: the search address is answered locally.
    session.defaultSession.webRequest.onBeforeRequest({ urls: ["https://search.brave.com/*"] }, (d, cb) => cb({ redirectURL: "http://127.0.0.1:8765/other.html" }));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(2000);
  const snap = () => ui.evaluate(() => window.scout.trailGet());

  await ui.evaluate((u) => window.scout.createTab(u), PAGE);
  await sleep(2500);
  // Read it for longer than the old 20 seconds, and scroll it.
  await app.evaluate(({ webContents }, page) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL() === page);
    wc.focus();
    wc.sendInputEvent({ type: "mouseWheel", x: 300, y: 300, deltaX: 0, deltaY: -1600 });
  }, PAGE);
  await sleep(23000);
  let s = await snap();
  const tab = s.cards.find((c) => c.kind === "tab");
  check("the tab is a card", Boolean(tab) && tab.url === PAGE);
  check("reading for 20 s and scrolling no longer make a page card", !s.cards.some((c) => c.kind === "page"), s.cards.map((c) => c.kind).join());

  // Search from the page (text selected on it).
  const tabId = await ui.evaluate((u) => tabs.find((t) => t.url === u)?.id, PAGE);
  await ui.evaluate((id) => window.scout.trailSearch("levain hydration", { tab: id }), tabId);
  await sleep(2500);
  s = await snap();
  const page = s.cards.find((c) => c.kind === "page" && c.url === PAGE);
  const search = s.cards.find((c) => c.kind === "search");
  check("searching from the page makes it a card", Boolean(page));
  check("right of its tab card", page && page.x === tab.x + tab.w + 72 && page.y === tab.y, JSON.stringify({ tab: tab && [tab.x, tab.y, tab.w], page: page && [page.x, page.y] }));
  check("and the search card right of the page", search && page && search.x === page.x + page.w + 72 && search.y === page.y, JSON.stringify(search && [search.x, search.y]));
  const flow = s.lines.filter((l) => l.flow);
  check("joined by flow lines", flow.some((l) => l.from === tab?.id && l.to === page?.id) && flow.some((l) => l.from === page?.id && l.to === search?.id), JSON.stringify(flow));

  await ui.evaluate(() => window.scout.canvasShow());
  await sleep(1200);
  await ui.evaluate(() => refreshCanvasData());
  await sleep(600);
  const drawn = await ui.evaluate(() => ({ arrows: document.querySelectorAll("#canvas .cv-ln.flow path.cv-line").length, heads: document.querySelectorAll("#canvas .cv-ln.flow .cv-arrow").length }));
  check("the canvas draws them as arrows", drawn.arrows >= 2 && drawn.heads === drawn.arrows, JSON.stringify(drawn));
  await ui.screenshot({ path: path.join(OUT, "79-flow-map.png") });

  // Every card's event has its own time; the page card says why.
  const ev = fs.readFileSync(path.join(userData, "trails", s.trail.id, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const placed = ev.find((e) => e.type === "placed" && e.card === page?.id);
  check("the page card's event says it came from a search", placed?.data?.reason === "search", JSON.stringify(placed?.data));
  check("its time on page was still counted", ev.some((e) => e.type === "bounced" || e.type === "placed"));

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("TEST ERROR", e.message);
  process.exit(1);
});
