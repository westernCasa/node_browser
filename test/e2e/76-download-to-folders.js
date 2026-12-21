// Downloads into NODE (B152). A download goes into the Library first and a
// small form asks where it belongs: a Library folder (or a new one), the
// trail (images, video and audio become a card), a copy in Downloads too.
// Downloads Only moves it out of the Library into the Downloads folder.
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
const downloadsDir = fs.mkdtempSync(path.join(OUT, "dl-"));

(async () => {
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(({ app: a }, dir) => a.setPath("downloads", dir), downloadsDir);
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(1800);
  await ui.evaluate(() => window.scout.trailRename("Bakes"));
  await ui.evaluate(() => window.scout.libraryFolderNew("Clips"));
  await ui.evaluate((u) => window.scout.createTab(u), `${BASE}/media.html`);
  await sleep(2500);
  const download = (file) => app.evaluate(({ webContents }, u) => webContents.getAllWebContents().find((w) => /media\.html/.test(w.getURL())).downloadURL(u), `${BASE}/${file}`);
  const lib = () => JSON.parse(fs.readFileSync(path.join(userData, "library", "index.json"), "utf8"));
  const libFiles = () => fs.readdirSync(path.join(userData, "library", "downloads"));

  // 1: into a folder and the trail, with a copy in Downloads.
  await download("clip.webm");
  await sleep(1200);
  const ask = await ui.evaluate(() => ({ shown: !document.getElementById("dl-ask").hidden, title: document.getElementById("dl-ask-title").textContent, folders: [...document.querySelectorAll("#dl-ask-folder option")].map((o) => o.textContent), trail: document.getElementById("dl-ask-trail-text").textContent, checked: document.getElementById("dl-ask-trail").checked }));
  check("a download asks where it goes", ask.shown && /clip\.webm/.test(ask.title) && ask.folders.join("|") === "Library, no folder|Clips|New folder…" && /Bakes/.test(ask.trail) && ask.checked, JSON.stringify(ask));
  // The form is under the page views: the page must shrink to show it (Mac, 2026-12-20).
  const pageBottom = () => app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    const [, h] = w.getContentSize();
    const pages = w.contentView.children.filter((v) => v.webContents && /^https?:/.test(v.webContents.getURL()) && v.getBounds().width > 0);
    return { h, bottom: Math.max(0, ...pages.map((v) => v.getBounds().y + v.getBounds().height)) };
  });
  await sleep(400);
  const open = await pageBottom();
  check("the page makes room for the form", open.bottom > 0 && open.bottom <= open.h - 76, JSON.stringify(open));
  await ui.screenshot({ path: path.join(OUT, "76-download-ask.png") });
  check("the form has the keyboard", await ui.evaluate(() => document.hasFocus() && document.activeElement?.id === "dl-ask-save"));
  await ui.selectOption("#dl-ask-folder", { label: "Clips" });
  await ui.check("#dl-ask-disk");
  await ui.click("#dl-ask-save");
  await sleep(1500);
  let rows = lib();
  const clips = (await ui.evaluate(() => window.scout.libraryFolders())).find((f) => f.name === "Clips");
  const r1 = rows.find((r) => r.folder === "downloads" && /clip/.test(r.name));
  check("it is in the Library, in the folder, from this trail", r1 && r1.collections?.includes(clips.id) && r1.session?.name === "Bakes" && fs.existsSync(r1.file) && r1.file.includes(path.join("library", "downloads")), JSON.stringify(r1));
  let s = await ui.evaluate(() => window.scout.trailGet());
  check("a video becomes a card on the trail", s.cards.some((c) => c.kind === "media" && c.media === "video" && c.lib === r1?.id), JSON.stringify(s.cards.map((c) => [c.kind, c.media, c.lib])));
  check("and a copy is in Downloads", fs.readdirSync(downloadsDir).some((f) => /^clip.*\.webm$/.test(f)), fs.readdirSync(downloadsDir).join());
  check("the form closes", await ui.evaluate(() => document.getElementById("dl-ask").hidden));
  await sleep(400);
  const shut = await pageBottom();
  check("the page takes the room back", shut.bottom > open.bottom, JSON.stringify(shut));

  // 2: Downloads only.
  const before = libFiles().length;
  const dlBefore = fs.readdirSync(downloadsDir).length;
  await download("long.webm");
  await sleep(800);
  await ui.click("#dl-ask-only");
  await sleep(2500);
  rows = lib();
  check("Downloads Only: in Downloads, not in the Library", !rows.some((r) => /long/.test(r.name)) && libFiles().length === before && fs.readdirSync(downloadsDir).length === dlBefore + 1, JSON.stringify({ lib: libFiles(), dl: fs.readdirSync(downloadsDir) }));

  // 3: a new folder from the form, not on the trail.
  const cards = (await ui.evaluate(() => window.scout.trailGet())).cards.length;
  await download("moment.vtt");
  await sleep(800);
  await ui.selectOption("#dl-ask-folder", "__new");
  await ui.fill("#dl-ask-new", "Captions");
  await ui.uncheck("#dl-ask-trail");
  await ui.click("#dl-ask-save");
  await sleep(1500);
  rows = lib();
  const caps = (await ui.evaluate(() => window.scout.libraryFolders())).find((f) => f.name === "Captions");
  const r3 = rows.find((r) => /moment/.test(r.name));
  s = await ui.evaluate(() => window.scout.trailGet());
  check("a new folder from the form; not on the trail", caps && r3?.collections?.includes(caps.id) && !r3.session && s.cards.length === cards, JSON.stringify({ r3, caps }));
  const list = await ui.evaluate(() => window.scout.downloads());
  check("the Downloads list says where each went", list.some((d) => /clip/.test(d.name) && /Clips/.test(d.where) && /Bakes/.test(d.where)) && list.some((d) => /long/.test(d.name) && d.where === "Downloads"), JSON.stringify(list.map((d) => [d.name, d.where])));

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("TEST ERROR", e.message);
  process.exit(1);
});
