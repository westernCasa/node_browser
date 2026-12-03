// Settings → Privacy (B74): everything NODE sends, where, and a switch for
// each, with a Private research preset. Switches apply at once: Talk says it
// is off, suggestion pictures aren't fetched, and the mirrored settings
// (updates, the daily count, block lists, Google window) change too.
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
fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ firstRunDone: true, displayName: "Sven", ai: { enabled: true, provider: "grok", local: { url: "http://127.0.0.1:11434/v1", model: "x" }, grok: { model: "grok-3" } } }));

(async () => {
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com|algolia|bsky/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(1800);
  await ui.evaluate(() => openMenu("settings"));
  await sleep(1200);
  const rows = () => ui.evaluate(() => [...document.querySelectorAll("#privacy-list .privacy-row")].map((r) => ({ what: r.querySelector(".privacy-what").textContent, where: r.querySelector(".privacy-where").textContent, on: r.querySelector(".privacy-switch")?.checked ?? null })));
  let list = await rows();
  check("Settings starts with What NODE sends", (await ui.evaluate(() => document.querySelector("#sources-pane .rail-head h1")?.textContent)) === "What NODE sends");
  check("it lists each thing NODE sends, where to", list.length >= 10 && list.some((r) => /Talk/.test(r.what) && /Hacker News/.test(r.where)) && list.some((r) => /new version/.test(r.what) && /GitHub/.test(r.where)) && list.some((r) => /Google/.test(r.what)), JSON.stringify(list.map((r) => r.what)));
  check("with switches, all on by default", list.filter((r) => r.on !== null).length >= 8 && list.filter((r) => r.on !== null).every((r) => r.on), JSON.stringify(list.map((r) => r.on)));
  check("the AI row says where page text goes", list.some((r) => /AI/.test(r.what) && /Grok/.test(r.where)));

  // One switch: Talk.
  await ui.evaluate(() => [...document.querySelectorAll("#privacy-list .privacy-row")].find((r) => /for Talk/.test(r.textContent)).querySelector(".privacy-switch").click());
  await sleep(500);
  let s = await ui.evaluate(() => window.scout.getSettings());
  check("a switch saves at once", s.privacy.talk === false && s.privacy.previews === true, JSON.stringify(s.privacy));
  await ui.evaluate(() => closeMenu());
  await ui.evaluate((u) => window.scout.createTab(u), `${BASE}/article.html`);
  await sleep(2000);
  const talk = await ui.evaluate(() => window.scout.talk());
  check("Talk then says it is off", talk && /Talk is off/.test(talk.off || ""), JSON.stringify(talk?.off));

  // A mirrored one: update checks.
  await ui.evaluate(() => openMenu("settings"));
  await sleep(1000);
  await ui.evaluate(() => [...document.querySelectorAll("#privacy-list .privacy-row")].find((r) => /new version/.test(r.textContent)).querySelector(".privacy-switch").click());
  await sleep(500);
  s = await ui.evaluate(() => window.scout.getSettings());
  check("Update checks switches the same setting as the one below", s.autoUpdate === false && (await ui.evaluate(() => document.getElementById("auto-update").checked)) === false);

  // Private research.
  await ui.evaluate(() => document.getElementById("privacy-private").click());
  await sleep(1200);
  s = await ui.evaluate(() => window.scout.getSettings());
  check("Private research: no previews, icons, live screenshots or Talk", Object.values(s.privacy).every((v) => v === false), JSON.stringify(s.privacy));
  check("local AI only, Google window off", s.ai.provider === "local" && s.google.mode === "off", JSON.stringify({ ai: s.ai.provider, g: s.google.mode }));
  check("search sources are left as they were", Object.values(s.providers).some((p) => p.enabled));
  const pv = await ui.evaluate(() => window.scout.preview("http://127.0.0.1:8765/article.html", ["starter"]));
  check("suggestion pictures are no longer fetched", pv === null || pv === undefined, JSON.stringify(pv));
  list = await rows();
  check("the list shows it", list.find((r) => /AI/.test(r.what)).where === "Your local model (this computer)" && list.find((r) => /Google/.test(r.what)).on === false);
  await ui.screenshot({ path: path.join(OUT, "69-privacy.png") });

  // Kept after a restart.
  await app.close();
  const saved = JSON.parse(fs.readFileSync(path.join(userData, "settings.json"), "utf8"));
  check("kept in settings.json", saved.privacy && Object.values(saved.privacy).every((v) => v === false), JSON.stringify(saved.privacy));
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
