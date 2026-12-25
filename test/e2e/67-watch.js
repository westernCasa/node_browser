// Watch a saved page (B95). A page card with a saved copy has Watch in its
// bar. NODE loads a watched page once a day, with no cookies, and compares
// its text with the newest copy: the card says Unchanged or "Changed since
// your copy · +n −n"; Compare shows the lines added and removed, and Save a
// New Copy makes the page as it is now the one to compare with.
const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const path = require("path"), fs = require("fs"), os = require("os"), http = require("http");
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "node-e2e-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(ok ? "✓" : "✗", name, detail ? `(${detail})` : "");
};
let version = 1;
const cookies = [];
const server = http.createServer((req, res) => {
  cookies.push(req.headers.cookie || "");
  res.setHeader("content-type", "text/html");
  res.setHeader("set-cookie", "seen=1");
  const extra = version > 1 ? "<p>Refunds now take 30 days, not 14.</p>" : "<p>Refunds take 14 days.</p>";
  res.end(`<title>Refund policy</title><body><h1>Refund policy</h1><p>We accept returns of unused items.</p>${extra}<p>Contact us to start a return.</p></body>`);
});
const userData = fs.mkdtempSync(path.join(OUT, "ud-"));
fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ firstRunDone: true, displayName: "Sven" }));

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/policy.html`;
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(1800);
  await ui.evaluate(() => window.scout.trailRename("Policies"));
  await ui.evaluate((u) => window.scout.trailPlace({ url: u, title: "Refund policy" }), url);
  const card = () => ui.evaluate((u) => window.scout.trailGet().then((s) => s.cards.find((c) => c.kind === "page" && c.url === u)), url);
  let c = await card();
  await ui.evaluate(() => window.scout.canvasShow());
  await ui.waitForSelector("#canvas:not([hidden]) .cv-card", { timeout: 8000 });
  await ui.evaluate((id) => trailCanvas.select(id, { reveal: true }), c.id);
  await sleep(500);
  const bar = () => ui.evaluate(() => [...document.querySelectorAll("#canvas .cv-selbar button")].filter((b) => !b.hidden).map((b) => b.textContent));
  check("without a saved copy there is no Watch", !(await bar()).includes("Watch"), (await bar()).join());
  await ui.evaluate((id) => window.scout.trailCopySave(id), c.id);
  await sleep(4000);
  await ui.evaluate(() => refreshCanvasData());
  await sleep(800);
  await ui.evaluate((id) => trailCanvas.select(id, { reveal: true }), c.id);
  await sleep(400);
  check("with a copy, the card's bar has Watch", (await bar()).includes("Watch"), (await bar()).join());
  await ui.evaluate(() => [...document.querySelectorAll("#canvas .cv-selbar button")].find((b) => b.textContent === "Watch").click());
  await sleep(800);
  c = await card();
  check("Watch turns it on", c.watch?.on === true, JSON.stringify(c.watch));
  check("and the button says Stop watching", (await bar()).includes("Stop watching"));

  // The daily check (run now through the test hook).
  const n0 = cookies.length;
  await app.evaluate((_e, id) => global.nodeTest.watchCheck(null, id), c.id);
  await sleep(800);
  c = await card();
  check("unchanged page: Unchanged", c.watch.state === "same" && c.watch.at > 0, JSON.stringify(c.watch));
  check("checked with no cookies", cookies.slice(n0).length > 0 && cookies.slice(n0).every((x) => x === ""), JSON.stringify(cookies.slice(n0)));
  const line = () => ui.evaluate((id) => document.querySelector(`#canvas .cv-card[data-id="${id}"] .cv-card-watch`)?.textContent || "", c.id);
  check("the card says so", /^Unchanged · checked /.test(await line()), await line());

  version = 2;
  await app.evaluate((_e, id) => global.nodeTest.watchCheck(null, id), c.id);
  await sleep(1000);
  c = await card();
  check("a changed page: Changed, with counts", c.watch.state === "changed" && c.watch.added === 1 && c.watch.removed === 1, JSON.stringify(c.watch));
  check("the card says Changed since your copy · +1 −1", (await line()) === "Changed since your copy · +1 −1", await line());

  // Compare.
  await ui.evaluate((id) => document.querySelector(`#canvas .cv-card[data-id="${id}"] .cv-card-watch`).click(), c.id);
  await sleep(800);
  const cmp = await ui.evaluate(() => ({
    title: document.querySelector("#watch-compare .wc-title")?.textContent,
    add: [...document.querySelectorAll("#watch-compare .wc-row.add .wc-text")].map((x) => x.textContent),
    del: [...document.querySelectorAll("#watch-compare .wc-row.del .wc-text")].map((x) => x.textContent),
  }));
  check("Compare shows what was added and removed", Boolean(cmp.title) && cmp.add.join() === "Refunds now take 30 days, not 14." && cmp.del.join() === "Refunds take 14 days.", JSON.stringify(cmp));
  await ui.screenshot({ path: path.join(OUT, "67-compare.png") });
  await ui.evaluate(() => [...document.querySelectorAll("#watch-compare .chip")].find((b) => b.textContent === "Save a New Copy").click());
  await sleep(4000);
  c = await card();
  check("Save a New Copy makes it the one to compare with", c.copies.length === 2 && c.watch.state === "same" && c.watch.copy === c.copies.at(-1).sha256 && !(await ui.evaluate(() => Boolean(document.getElementById("watch-compare")))), JSON.stringify(c.watch));

  // Stop watching.
  await ui.evaluate((id) => trailCanvas.select(id, { reveal: true }), c.id);
  await sleep(400);
  await ui.evaluate(() => [...document.querySelectorAll("#canvas .cv-selbar button")].find((b) => b.textContent === "Stop watching").click());
  await sleep(800);
  c = await card();
  check("Stop watching turns it off and the line goes", c.watch?.on === false && !(await line()));

  await app.close();
  server.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
