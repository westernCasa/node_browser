// Exports for researchers' tools (B148). The share sheet's Format picker
// offers NODE's own file, Obsidian or Logseq, Zotero, Notion and a
// spreadsheet. Another tool's format hides open tabs and saved copies, names
// the button Export…, shows the export's main file in the preview, and
// writes one .zip with a folder in it. Media goes only when ticked; sign-in
// pages never go in.
const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const path = require("path"), fs = require("fs"), os = require("os");
const { readZip } = require("../../core/zip");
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
const desk = fs.mkdtempSync(path.join(OUT, "desk-"));
fs.copyFileSync(path.join(__dirname, "..", "..", "browser", "extension", "src", "ui", "icons", "png", "suggest-on-dark-32.png"), path.join(desk, "Crumb.png"));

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
  await ui.evaluate(() => window.scout.canvasShow?.());
  const snap = () => ui.evaluate(() => window.scout.trailGet());

  // A page card, a note on it, an image, and a sign-in page.
  const url = `${BASE}/article.html`;
  await ui.evaluate((u) => window.scout.createTab(u), url);
  await sleep(3000);
  await ui.evaluate((u) => window.scout.researchVisit(u, "Why sourdough starters fail", []), url);
  await ui.evaluate((u) => window.scout.trailPlace({ url: u }), url);
  await ui.evaluate((u) => window.scout.noteAdd(u, "Rye keeps more wild yeast"), url);
  await ui.evaluate((paths) => window.scout.libraryImportPaths(paths, { x: 900, y: 100 }), [path.join(desk, "Crumb.png")]);
  await ui.evaluate(() => window.scout.researchVisit("https://accounts.google.com/signin/v2", "Sign in", []));
  await sleep(1500);
  const s = await snap();
  const page = s.cards.find((c) => c.kind === "page" && c.url === url); // B156: not the tab card
  check("the trail has a page, a note and an image", Boolean(page && s.cards.some((c) => c.kind === "note") && s.cards.some((c) => c.kind === "media")), JSON.stringify(s.cards.map((c) => c.kind)));

  // The sheet.
  await ui.evaluate(() => openShareSheet());
  await sleep(1200);
  const opts = await ui.evaluate(() => [...document.querySelectorAll("#share-format option")].map((o) => [o.value, o.textContent]));
  check("Format offers NODE's file and four tools", JSON.stringify(opts.map((o) => o[0])) === JSON.stringify(["node", "obsidian", "zotero", "notion", "csv"]), JSON.stringify(opts));
  check("NODE's file is chosen first", (await ui.evaluate(() => document.getElementById("share-format").value)) === "node" && (await ui.evaluate(() => document.getElementById("share-save").textContent)) === "Save File…");
  await ui.selectOption("#share-format", "obsidian");
  const look = await ui.evaluate(async () => {
    for (let i = 0; i < 20 && !/node-trail: export/.test(document.getElementById("share-preview-text").textContent); i++) await new Promise((r) => setTimeout(r, 150));
    return {
      button: document.getElementById("share-save").textContent,
      help: document.getElementById("share-format-help").textContent,
      tabs: document.getElementById("share-tabs-row").hidden,
      copies: document.getElementById("share-copies-row").hidden,
      media: document.getElementById("share-media").closest("label").hidden,
      preview: document.getElementById("share-preview-text").textContent,
    };
  });
  check("another tool: Export…, its help, no open tabs or saved copies, media still offered", look.button === "Export…" && /vault/.test(look.help) && look.tabs && look.copies && !look.media, JSON.stringify({ ...look, preview: "" }));
  check("the preview shows the index note", /^Levain\.md\n\n---\nnode-trail: export/.test(look.preview) && /\[\[Why sourdough starters fail\]\]/.test(look.preview), look.preview.slice(0, 200));
  await ui.selectOption("#share-format", "node");
  check("back to NODE's file", (await ui.evaluate(() => document.getElementById("share-save").textContent)) === "Save File…" && !(await ui.evaluate(() => document.getElementById("share-tabs-row").hidden)));
  await ui.evaluate(() => (document.getElementById("share-sheet").hidden = true));

  // Each format, saved.
  const dir = fs.mkdtempSync(path.join(OUT, "exports-"));
  await app.evaluate((_e, f) => global.nodeTest.setTrailSavePath(f), path.join(dir, "Levain.trail.md"));
  const save = (o) => ui.evaluate((x) => window.scout.trailShareSave(x), o);
  const entries = (r) => (r.ok ? readZip(fs.readFileSync(r.file)) : []);
  const text = (es) => es.map((e) => e.data.toString("utf8")).join("\n");

  const ob = await save({ format: "obsidian" });
  let es = entries(ob);
  check("Obsidian: one .zip with a folder, an index note and one note per card", ob.ok && ob.export && path.basename(ob.file) === "Levain (Obsidian).zip" && es.every((e) => e.name.startsWith("Levain (Obsidian)/")) && es.some((e) => e.name === "Levain (Obsidian)/Levain.md") && es.some((e) => e.name === "Levain (Obsidian)/Why sourdough starters fail.md"), JSON.stringify({ ob, names: es.map((e) => e.name) }));
  check("without the tick, no media", !es.some((e) => e.name.includes("/media/")));
  check("no sign-in pages", !/accounts\.google|Sign in/.test(text(es)));
  const obm = await save({ format: "obsidian", media: true });
  es = entries(obm);
  const img = es.find((e) => /\/media\/.+\.png$/.test(e.name));
  check("ticked: the image goes in media/ and its note embeds it", obm.media >= 1 && img && img.data.equals(fs.readFileSync(path.join(desk, "Crumb.png"))) && new RegExp(`!\\[\\[${img.name.split("/").slice(1).join("/").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]\\]`).test(text(es)), JSON.stringify(es.map((e) => e.name)));

  const z = await save({ format: "zotero", note: "For the bake-off" });
  const ris = entries(z).find((e) => e.name.endsWith(".ris"))?.data.toString() || "";
  check("Zotero: a RIS file with the page, its note and the trail", z.ok && /UR {2}- http:\/\/127\.0\.0\.1:8765\/article\.html/.test(ris) && /TI {2}- Why sourdough starters fail/.test(ris) && /Rye keeps more wild yeast/.test(ris) && /TY {2}- GEN/.test(ris) && /For the bake-off/.test(ris), ris.slice(0, 400));

  const n = await save({ format: "notion" });
  const nn = entries(n).map((e) => e.name);
  check("Notion: a page and a database", n.ok && nn.includes("Levain (Notion)/Levain.md") && nn.includes("Levain (Notion)/Levain cards.csv"), JSON.stringify(nn));

  const c = await save({ format: "csv", timeline: false });
  const cn = entries(c);
  const cards = cn.find((e) => e.name.endsWith("/cards.csv"))?.data.toString() || "";
  const tl = cn.find((e) => e.name.endsWith("/timeline.csv"))?.data.toString() || "";
  check("CSV: cards, links and timeline files", c.ok && cn.length === 3 && cards.startsWith("﻿id,title,kind") && cards.includes("Why sourdough starters fail"), JSON.stringify(cn.map((e) => e.name)));
  check("the timeline is part of the CSV export", /article\.html/.test(tl));

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("TEST ERROR", e.message);
  process.exit(1);
});
