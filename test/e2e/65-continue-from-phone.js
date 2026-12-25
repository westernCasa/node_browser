// Continue from phone (B111). Pages read on the phone arrive by sync as phone
// events. The sidebar shows "From your phone" with the trail and how many are
// new; the switcher menu has "Continue from phone · n new". Continue here
// switches to that trail, opens the canvas on the card the phone was last on,
// and the card goes away. The timeline's phone session has Put all on canvas
// for its pages that aren't on the canvas. Not now hides the card until the
// phone does more.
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
  await ui.evaluate(() => window.scout.trailRename("Levain"));
  const url = `${BASE}/article.html`;
  await ui.evaluate((u) => window.scout.trailPlace({ url: u, title: "Why sourdough starters fail" }), url);
  const levain = (await ui.evaluate(() => window.scout.trailGet())).trail.id;
  const start = (await ui.evaluate(() => window.scout.trailGet())).cards.find((c) => c.kind === "page" && c.url === url); // B156: not the tab card
  await ui.evaluate(() => window.scout.trailNew());
  await sleep(800);
  await ui.evaluate(() => window.scout.trailRename("Ovens"));
  await sleep(500);

  const menuItem = () => ui.evaluate(async () => {
    document.getElementById("sb-switch-name").click();
    await new Promise((r) => setTimeout(r, 300));
    const it = [...document.querySelectorAll("#sb-switch-menu .sb-menu-item")].find((b) => /Continue from phone/.test(b.textContent));
    const out = it && { text: it.textContent.replace(/\s+/g, " ").trim(), disabled: it.disabled };
    closeSwitchMenu();
    return out;
  });
  const before = await menuItem();
  check("with nothing from the phone, the menu item says so and is off", before?.disabled === true && /Nothing new/.test(before.text), JSON.stringify(before));
  check("and there is no phone card", await ui.evaluate(() => document.getElementById("sb-phone").hidden));

  // The phone reads three pages in Levain (one is the start card's page).
  await app.evaluate((_e, [t, u]) => global.nodeTest.phoneEvent(t, { type: "opened", data: { url: `${u}/other.html?n=1`, title: "Feeding ratios" } }), [levain, BASE]);
  await app.evaluate((_e, [t, u]) => global.nodeTest.phoneEvent(t, { type: "opened", data: { url: `${u}/other.html?n=2`, title: "Rye flour" } }), [levain, BASE]);
  await app.evaluate((_e, [t, c, u]) => global.nodeTest.phoneEvent(t, { type: "captured", card: c, data: { url: u } }), [levain, start.id, url]);
  await sleep(1500);
  const card = await ui.evaluate(() => ({ hidden: document.getElementById("sb-phone").hidden, what: document.getElementById("sb-phone-what").textContent, time: document.getElementById("sb-phone-time").textContent }));
  check("the sidebar shows From your phone with the trail and how many are new", !card.hidden && card.what === "Levain · 3 new" && /\d/.test(card.time), JSON.stringify(card));
  const after = await menuItem();
  check("the switcher menu has Continue from phone · 3 new", after && !after.disabled && /3 new/.test(after.text), JSON.stringify(after));

  // Continue here.
  await ui.evaluate(() => document.getElementById("sb-phone-go").click());
  await sleep(2500);
  const now = await ui.evaluate(() => window.scout.trailGet());
  check("Continue here switches to that trail", now.trail.id === levain && now.trail.name === "Levain");
  const sel = await ui.evaluate(() => ({ canvas: !document.getElementById("canvas").hidden, selected: [...document.querySelectorAll("#canvas .cv-card.selected, #canvas .cv-card.sel, #canvas .cv-card[aria-selected=true]")].map((x) => x.dataset.id) }));
  check("the canvas opens on the card the phone was last on", sel.canvas && sel.selected.includes(start.id), JSON.stringify(sel));
  check("and the card goes away", await ui.evaluate(() => document.getElementById("sb-phone").hidden));

  // The phone session in the timeline: Put all on canvas.
  const head = await ui.evaluate(() => {
    const h = [...document.querySelectorAll("#sb-timeline-list .sb-tl-session")].find((x) => /phone/i.test(x.textContent));
    return h && { text: h.textContent, put: Boolean(h.querySelector(".sb-tl-putall")) };
  });
  check("the timeline has the phone session with Put all on canvas", head?.put === true, JSON.stringify(head));
  await ui.evaluate(() => [...document.querySelectorAll("#sb-timeline-list .sb-tl-putall")][0].click());
  await sleep(2000);
  const placed = (await ui.evaluate(() => window.scout.trailGet())).cards.filter((c) => /other\.html\?n=[12]/.test(c.url || ""));
  check("Put all on canvas puts both phone pages on the canvas", placed.length === 2, JSON.stringify(placed.map((c) => c.url)));
  check("and the button goes", !(await ui.evaluate(() => Boolean(document.querySelector("#sb-timeline-list .sb-tl-putall")))));

  // Not now hides it until the phone does more.
  await app.evaluate((_e, [t, u]) => global.nodeTest.phoneEvent(t, { type: "opened", data: { url: `${u}/other.html?n=3`, title: "Proofing" } }), [levain, BASE]);
  await sleep(1500);
  check("more from the phone shows the card again", !(await ui.evaluate(() => document.getElementById("sb-phone").hidden)));
  await ui.evaluate(() => document.getElementById("sb-phone-hide").click());
  await sleep(800);
  check("Not now hides it", await ui.evaluate(() => document.getElementById("sb-phone").hidden));
  const still = await menuItem();
  check("the menu item stays", still && !still.disabled && /1 new/.test(still.text), JSON.stringify(still));
  await app.evaluate((_e, [t, u]) => global.nodeTest.phoneEvent(t, { type: "opened", data: { url: `${u}/other.html?n=4`, title: "Shaping" } }), [levain, BASE]);
  await sleep(1500);
  check("until the phone does more", !(await ui.evaluate(() => document.getElementById("sb-phone").hidden)));
  await ui.screenshot({ path: path.join(OUT, "65-phone.png") });

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
