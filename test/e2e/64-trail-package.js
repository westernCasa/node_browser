// A trail as one compressed file with its media (B135). In the share sheet,
// "Screenshots, images, recordings and page pictures" is off by default; the
// plain trail file leaves them behind. Ticked, Save writes one .trail.zip:
// the trail file, media/ with each file, and File / Picture lines naming
// them. Opening the package shows the files on the cards, from the trail's
// own folder, with no live drawing; sign-in pages never go in.
const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const path = require("path"), fs = require("fs"), os = require("os");
const { readZip } = require("../../core/zip");
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "node-e2e-"));
const BASE = "http://127.0.0.1:8765";
const SITE = path.join(__dirname, "site");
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
fs.copyFileSync(path.join(SITE, "tone.wav"), path.join(desk, "Interview.wav"));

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

  // A page card with its picture, a screenshot, and two files from the computer.
  const url = `${BASE}/article.html`;
  await ui.evaluate((u) => window.scout.createTab(u), url);
  await sleep(3000);
  await ui.evaluate((u) => window.scout.researchVisit(u, "Why sourdough starters fail", []), url);
  await ui.evaluate((u) => window.scout.trailPlace({ url: u }), url);
  let page = null;
  for (let i = 0; i < 25 && !page?.shot; i++) {
    await sleep(300);
    page = (await snap()).cards.find((c) => c.kind === "page" && c.url === url); // B156: not the tab card
  }
  const tabId = await ui.evaluate(() => activeId);
  await ui.evaluate((id) => window.scout.shot(id), tabId);
  await ui.evaluate((paths) => window.scout.libraryImportPaths(paths, { x: 900, y: 100 }), [path.join(desk, "Crumb.png"), path.join(desk, "Interview.wav")]);
  await sleep(1500);
  let s = await snap();
  const shot = s.cards.find((c) => (c.kind === "capture" && c.captureKind === "shot") || (c.kind === "media" && c.media === "screenshot"));
  const img = s.cards.find((c) => c.kind === "media" && c.media === "image");
  const rec = s.cards.find((c) => c.kind === "media" && c.media === "audio");
  check("the trail has a page picture, a screenshot, an image and a recording", Boolean(page?.shot && shot && img && rec), JSON.stringify(s.cards.map((c) => [c.kind, c.media || c.captureKind || ""])));

  // The share sheet: off by default, with a count.
  await ui.evaluate(() => openShareSheet());
  await sleep(1200);
  const sheet = await ui.evaluate(() => ({
    label: document.getElementById("share-media-label").textContent,
    checked: document.getElementById("share-media").checked,
    button: document.getElementById("share-save").textContent,
  }));
  check("Screenshots and recordings is off by default, with a count", /\(4\)$/.test(sheet.label) && !sheet.checked && sheet.button === "Save File…", JSON.stringify(sheet));
  await ui.evaluate(() => document.getElementById("share-media").click());
  check("ticking it makes Save write the trail with media", (await ui.evaluate(() => document.getElementById("share-save").textContent)) === "Save with Media…");
  const preview = await ui.evaluate(async () => {
    for (let i = 0; i < 20 && !/File: \[/.test(document.getElementById("share-preview-text").textContent); i++) await new Promise((r) => setTimeout(r, 150));
    return document.getElementById("share-preview-text").textContent;
  });
  check("the preview names the files it will carry", /File: \[screenshot\]\(media\//.test(preview) && /Picture: \[page picture\]\(media\//.test(preview));
  await ui.evaluate(() => (document.getElementById("share-sheet").hidden = true));

  const shareDir = fs.mkdtempSync(path.join(OUT, "share-"));
  await app.evaluate((_e, f) => global.nodeTest.setTrailSavePath(f), path.join(shareDir, "Levain.trail.md"));
  const plain = await ui.evaluate(() => window.scout.trailShareSave({}));
  const plainText = fs.readFileSync(plain.file, "utf8");
  check("without the tick: a plain trail file, files left behind", plain.ok && !plain.package && /\.trail\.md$/.test(plain.file) && /stayed on the sender/.test(plainText) && !/^File: /m.test(plainText));
  const r = await ui.evaluate(() => window.scout.trailShareSave({ media: true }));
  const entries = r.ok ? readZip(fs.readFileSync(r.file)) : [];
  const names = entries.map((e) => e.name).sort();
  check("ticked: one .trail.zip with the trail file and media/", r.ok && r.package && /Levain\.trail\.zip$/.test(r.file) && r.media === 4 && names.filter((n) => n.startsWith("media/")).length === 4 && names.filter((n) => n.endsWith(".trail.md")).length === 1, JSON.stringify({ r, names }));
  const md = entries.find((e) => e.name.endsWith(".trail.md"))?.data.toString() || "";
  const libFile = (await ui.evaluate(() => window.scout.libraryList())).find((x) => /Interview/.test(x.name || x.title || ""));
  const recEntry = entries.find((e) => e.name === `media/${rec.id}-file.wav`);
  check("each file is the same as on this computer", recEntry && recEntry.data.equals(fs.readFileSync(path.join(desk, "Interview.wav"))), JSON.stringify(libFile));
  check("the trail file names them", md.includes(`File: [audio](media/${rec.id}-file.wav)`) && md.includes(`Picture: [page picture](media/${page.id}-picture.jpg)`));

  // Opening the package: the files show on the cards, from the trail's folder.
  await app.evaluate((_e, f) => global.nodeTest.openSharedTrail(f), r.file);
  await ui.waitForSelector("#canvas:not([hidden]) .cv-card", { timeout: 8000 });
  await sleep(2500);
  const o = await snap();
  const oshot = o.cards.find((c) => c.id === shot.id);
  const orec = o.cards.find((c) => c.id === rec.id);
  const opage = o.cards.find((c) => c.id === page.id);
  check("the package opens read only", o.trail.readonly === true && o.trail.id !== s.trail.id);
  const dir = path.join(userData, "trails", o.trail.id, "files");
  check("its files go in the trail's own folder", fs.existsSync(path.join(dir, orec?.packed || "x")) && fs.readFileSync(path.join(dir, orec.packed)).equals(fs.readFileSync(path.join(desk, "Interview.wav"))) && fs.existsSync(path.join(dir, opage?.shot?.file || "x")), JSON.stringify({ rec: orec?.packed, pic: opage?.shot, files: fs.existsSync(dir) ? fs.readdirSync(dir) : [] }));
  check("the screenshot is here, so it isn't drawn again from the page", oshot?.own === true && !oshot.live, JSON.stringify({ own: oshot?.own, live: oshot?.live, packed: oshot?.packed }));
  const shown = await ui.evaluate(([sid, aid]) => ({
    shot: document.querySelector(`#canvas .cv-card[data-id="${sid}"] img`)?.getAttribute("src") || "",
    audio: document.querySelector(`#canvas .cv-card[data-id="${aid}"] audio`)?.getAttribute("src") || "",
  }), [shot.id, rec.id]);
  check("the cards show them", /^scoutlib:\/\/shot\/[^/]+\/pack-/.test(shown.shot) && /^scoutlib:\/\/shot\/[^/]+\/pack-.*\.wav$/.test(shown.audio), JSON.stringify(shown));
  const loaded = await ui.evaluate((sid) => document.querySelector(`#canvas .cv-card[data-id="${sid}"] img`)?.naturalWidth || 0, shot.id);
  check("and NODE serves them", loaded > 0, String(loaded));

  // Save as new keeps them.
  const copy = await ui.evaluate(() => window.scout.trailSaveAsNew());
  const crec = copy?.cards.find((c) => c.title === orec.title && c.kind === "media" && c.media === "audio");
  check("Save as new keeps the files", Boolean(crec?.packed) && fs.existsSync(path.join(userData, "trails", copy.trail.id, "files", crec.packed)), JSON.stringify(crec?.packed));

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
