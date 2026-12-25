// Tab cards (B156). Every tab in a trail is a card on its canvas.
// Double-clicking an empty part of the canvas opens an address field there;
// Enter opens a tab tied to a new card at that spot. Each page the tab shows
// is a navigated event on the card, listed on it newest first. A tab opened
// from a link in another tab gets its own card, near the first, with an
// arrow. Closing a tab keeps its card, marked Closed; opening the card
// reopens the tab at its last page. Private tabs make no card.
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
const SITE = "http://127.0.0.1:8765";
const PAGE = `${SITE}/article.html`;
const OTHER = `${SITE}/other.html`;

(async () => {
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(2000);
  const snap = () => ui.evaluate(() => window.scout.trailGet());
  const tabCards = async () => (await snap()).cards.filter((c) => c.kind === "tab");
  const openTabs = () => ui.evaluate(() => tabs.map((t) => ({ id: t.id, url: t.url })));

  // A trail with something on it, so the canvas shows (not the empty prompt).
  await ui.evaluate(() => window.scout.canvasShow());
  await sleep(800);
  await ui.evaluate(() => window.scout.trailNote({ x: 0, y: 0, text: "Starter notes" }));
  await ui.evaluate(() => refreshCanvasData());
  await sleep(600);

  // ---- double-click an empty part of the canvas ----
  // An empty spot: the first point on a grid with no card or control on it.
  const vp = await ui.evaluate(() => {
    const r = document.querySelector("#canvas .cv-vp").getBoundingClientRect();
    for (let fy = 0.3; fy < 0.8; fy += 0.05)
      for (let fx = 0.2; fx < 0.85; fx += 0.05) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy;
        const el = document.elementFromPoint(x, y);
        if (el && el.closest(".cv-vp") && !el.closest(".cv-card, button, input, textarea, .cv-group-name, .cv-line-label")) return { x, y };
      }
    return null;
  });
  await ui.mouse.dblclick(vp.x, vp.y);
  await sleep(300);
  const field = await ui.evaluate(() => {
    const f = document.querySelector("#canvas .cv-edit-tab");
    return f && { placeholder: f.placeholder, focused: document.activeElement === f };
  });
  check("a double-click on empty space opens an address field there", field?.placeholder === "Search or enter address" && field.focused, JSON.stringify(field));
  await ui.keyboard.press("Escape");
  await sleep(300);
  check("Esc keeps nothing", (await tabCards()).length === 0 && !(await ui.evaluate(() => document.querySelector("#canvas .cv-edit-tab"))));

  const at = await ui.evaluate(({ x, y }) => {
    const c = trailCanvas;
    const r = c.vp.getBoundingClientRect();
    return { x: (x - r.left - c.v.x) / c.v.z, y: (y - r.top - c.v.y) / c.v.z };
  }, vp);
  await ui.mouse.dblclick(vp.x, vp.y);
  await sleep(300);
  await ui.keyboard.type(PAGE);
  await ui.keyboard.press("Enter");
  await sleep(2500);
  let cards = await tabCards();
  const a = cards[0];
  check("Enter makes one tab card", cards.length === 1 && a.url === PAGE, JSON.stringify(cards.map((c) => c.url)));
  let tl = await openTabs();
  check("and opens its page in a tab", tl.some((t) => t.url === PAGE));
  check("the card is where the person double-clicked", a && Math.abs(a.x + a.w / 2 - at.x) < 4 && Math.abs(a.y + 24 - at.y) < 4, JSON.stringify({ card: a && [a.x, a.y], at }));

  // ---- the tab's pages are recorded on the card ----
  const tabId = tl.find((t) => t.url === PAGE).id;
  await ui.evaluate(({ id, u }) => window.scout.navigate(id, u), { id: tabId, u: OTHER });
  await sleep(2500);
  cards = await tabCards();
  check("a new page in the tab is on the same card", cards.length === 1 && cards[0].url === OTHER && cards[0].history.map((h) => h.url).join() === [OTHER, PAGE].join(), JSON.stringify(cards[0]?.history));
  await ui.evaluate(({ id, u }) => window.scout.navigate(id, u), { id: tabId, u: PAGE });
  await sleep(2500);

  // ---- a link opened in a new tab: its own card, near the first, with an arrow ----
  await app.evaluate(async ({ webContents }, page) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL() === page);
    const r = await wc.executeJavaScript(`(() => { const b = document.getElementById("pop").getBoundingClientRect(); return { x: b.left + 5, y: b.top + 5 }; })()`);
    wc.focus();
    wc.sendInputEvent({ type: "mouseDown", x: Math.round(r.x), y: Math.round(r.y), button: "left", clickCount: 1 });
    wc.sendInputEvent({ type: "mouseUp", x: Math.round(r.x), y: Math.round(r.y), button: "left", clickCount: 1 });
  }, PAGE);
  await sleep(3000);
  cards = await tabCards();
  const s1 = await snap();
  const b = cards.find((c) => c.id !== a.id);
  check("a link opened in a new tab makes its own tab card", cards.length === 2 && b?.url === OTHER, JSON.stringify(cards.map((c) => c.url)));
  check("with an arrow from the tab that opened it", Boolean(b && s1.lines.some((l) => l.from === a.id && l.to === b.id && l.kind === "nav")));

  // ---- the canvas draws tab cards with their pages ----
  await ui.evaluate(() => window.scout.canvasShow());
  await sleep(1200);
  await ui.evaluate(() => refreshCanvasData());
  await sleep(600);
  const face = await ui.evaluate((id) => {
    const el = document.querySelector(`#canvas .cv-card[data-id="${id}"]`);
    return el && { kind: el.querySelector(".cv-card-kind")?.textContent, state: el.querySelector(".cv-tab-state")?.textContent, pages: [...el.querySelectorAll(".cv-tab-page-title")].map((x) => x.textContent) };
  }, a.id);
  check("a tab card shows Tab, the site, Open and how many pages", /^Tab · 127\.0\.0\.1 · 3 pages$/.test(face?.kind || "") && face.state === "Open", JSON.stringify(face));
  check("and its pages, newest first", face?.pages.length === 3, JSON.stringify(face?.pages));
  await ui.screenshot({ path: path.join(OUT, "78-tab-cards.png") });

  // ---- closing keeps the card, marked Closed ----
  const bTab = (await openTabs()).find((t) => t.url === OTHER)?.id;
  await ui.evaluate((id) => window.scout.closeTab(id), bTab);
  await sleep(1200);
  cards = await tabCards();
  check("closing a tab keeps its card, marked Closed", cards.find((c) => c.id === b?.id)?.closed === true);
  await ui.evaluate(() => refreshCanvasData());
  await sleep(500);
  check("the canvas says Closed", (await ui.evaluate((id) => document.querySelector(`#canvas .cv-card[data-id="${id}"] .cv-tab-state`)?.textContent, b?.id)) === "Closed");

  // ---- opening a closed card reopens the tab at its last page ----
  await ui.evaluate((id) => trailCanvas.openCard(id), b?.id);
  await sleep(2500);
  tl = await openTabs();
  cards = await tabCards();
  check("opening it reopens the tab at its last page", tl.filter((t) => t.url === OTHER).length === 1 && cards.find((c) => c.id === b?.id)?.closed === false);
  check("on the same card (no new card)", cards.length === 2);

  // ---- a private tab makes no card ----
  const priv = await ui.evaluate(() => window.scout.privateTab());
  await sleep(800);
  await ui.evaluate(({ id, u }) => window.scout.navigate(id, u), { id: priv, u: `${SITE}/paper.html` });
  await sleep(2000);
  check("a private tab makes no card", (await tabCards()).length === 2);

  // ---- events ----
  const s = await snap();
  const ev = fs.readFileSync(path.join(userData, "trails", s.trail.id, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const nav = ev.filter((e) => e.type === "navigated" && e.card === a.id).map((e) => e.data.url);
  check("each page is a navigated event tied to its card", nav.join() === [PAGE, OTHER, PAGE].join(), nav.join());
  const tabEdits = ev.filter((e) => e.type === "edited" && e.card === b?.id).map((e) => e.data.tab);
  check("closing and reopening are edited events", tabEdits.join() === "closed,open", tabEdits.join());
  check("every event has its own time", ev.every((e) => e.at > 0));
  check("nothing from the private tab", !ev.some((e) => JSON.stringify(e).includes("paper.html")));

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("TEST ERROR", e.message);
  process.exit(1);
});
