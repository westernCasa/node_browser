// Reasons (B90): close a tab into its trail as To read, Reference or
// Reminder (tab menu → Close into Trail As); the page stays in the timeline
// with its reason. Each timeline entry has a … menu for its reason. The
// timeline header filters by reason, and a page card shows its reason.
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

(async () => {
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(1800);
  await ui.evaluate(() => window.scout.trailRename("Reading list"));
  const one = `${BASE}/other.html?n=read`;
  const two = `${BASE}/other.html?n=ref`;
  await ui.evaluate((u) => window.scout.createTab(u), one);
  await sleep(1500);
  const t1 = await ui.evaluate(() => activeId);
  await ui.evaluate((u) => window.scout.createTab(u), two);
  await sleep(1500);
  const t2 = await ui.evaluate(() => activeId);

  // Close into the trail with a reason.
  await app.evaluate((_e, id) => global.nodeTest.closeIntoTrail(id, "read"), t1);
  await app.evaluate((_e, id) => global.nodeTest.closeIntoTrail(id, "reference"), t2);
  await sleep(1500);
  const open = await ui.evaluate(() => tabs.map((t) => t.url));
  check("the tabs close", !open.some((u) => /n=(read|ref)/.test(u)), JSON.stringify(open));
  await ui.evaluate(() => refreshTimeline(true));
  await sleep(600);
  const rows = await ui.evaluate(() => [...document.querySelectorAll("#sb-timeline-list .sb-tl-row")].map((r) => ({ nm: r.querySelector(".nm").textContent, k: r.querySelector(".k").textContent })));
  const r1 = rows.find((r) => r.k === "To read");
  const r2 = rows.find((r) => r.k === "Reference");
  check("they stay in the timeline marked To read and Reference", Boolean(r1 && r2), JSON.stringify(rows));
  check("each entry has a … menu", (await ui.evaluate(() => document.querySelectorAll("#sb-timeline-list .sb-tl-more").length)) >= 2);

  // The filter.
  const chips = await ui.evaluate(() => [...document.querySelectorAll("#sb-tl-marks .sb-tl-mark-chip")].map((b) => b.textContent));
  check("the timeline offers All, To read and Reference", chips.join() === "All,To read,Reference", chips.join());
  await ui.evaluate(() => [...document.querySelectorAll("#sb-tl-marks .sb-tl-mark-chip")].find((b) => b.textContent === "To read").click());
  const filtered = await ui.evaluate(() => [...document.querySelectorAll("#sb-timeline-list .sb-tl-row .k")].map((k) => k.textContent));
  check("To read shows only those", filtered.length === 1 && filtered[0] === "To read", JSON.stringify(filtered));
  await ui.evaluate(() => [...document.querySelectorAll("#sb-tl-marks .sb-tl-mark-chip")].find((b) => b.textContent === "All").click());

  // Change a reason (the … menu sets it through trail:mark), and a card shows it.
  await ui.evaluate((u) => window.scout.trailMark(u, "reminder"), two);
  await ui.evaluate((u) => window.scout.trailPlace({ url: u }), two);
  await ui.evaluate(() => window.scout.canvasShow());
  await ui.waitForSelector("#canvas:not([hidden]) .cv-card", { timeout: 8000 });
  await sleep(1200);
  const kind = await ui.evaluate((u) => {
    const snap = trailCanvas.data;
    const c = snap.cards.find((x) => x.kind === "page" && x.url === u); // B156: not the tab card
    return document.querySelector(`#canvas .cv-card[data-id="${c?.id}"] .cv-card-kind`)?.textContent || "";
  }, two);
  check("its card says Reminder", /Reminder/.test(kind), kind);
  await ui.evaluate((u) => window.scout.trailMark(u, null), one);
  await ui.evaluate(() => refreshTimeline(true));
  await sleep(500);
  const after = await ui.evaluate(() => [...document.querySelectorAll("#sb-timeline-list .sb-tl-row .k.mark")].map((k) => k.textContent));
  check("No reason takes it off", after.join() === "Reminder", JSON.stringify(after));
  await ui.screenshot({ path: path.join(OUT, "66-reasons.png") });

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
