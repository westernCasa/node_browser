// Resume note (B155). The trail canvas's Resume note button opens a box with
// prompts (none required) and an optional source. Saved, the note shows in
// the sidebar's header ("Where you left off") with Back to source, and as a
// timeline entry; older notes stay in the timeline. The entry screen's
// pick-up list shows its first line. Clear takes it off the trail.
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
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await sleep(2000);
  const snap = () => ui.evaluate(() => window.scout.trailGet());

  // A page card to point back to.
  await ui.evaluate((u) => window.scout.createTab(u), PAGE);
  await sleep(2500);
  await ui.evaluate((u) => window.scout.trailPlace({ url: u }), PAGE);
  await ui.evaluate(() => window.scout.canvasShow());
  await sleep(1200);
  await ui.evaluate(() => refreshCanvasData());
  await sleep(600);
  let s = await snap();
  const page = s.cards.find((c) => c.kind === "page" && c.url === PAGE); // B156: not the tab card
  check("the page is a card", Boolean(page));

  check("the canvas has a Resume note button", await ui.evaluate(() => [...document.querySelectorAll(".cv-act")].some((b) => b.textContent === "Resume note" && !b.hidden)));
  check("no note yet: the header block is hidden", await ui.evaluate(() => document.getElementById("sb-resume").hidden));
  await ui.evaluate(() => [...document.querySelectorAll(".cv-act")].find((b) => b.textContent === "Resume note").click());
  await sleep(300);
  const box = await ui.evaluate(() => {
    const b = document.querySelector(".cv-leftoff");
    return b && { prompts: [...b.querySelectorAll(".cv-leftoff-prompt")].map((x) => x.textContent), sources: [...b.querySelectorAll("option")].map((o) => o.textContent), focus: document.activeElement?.className };
  });
  check("the box opens with three prompts", box?.prompts.join("|") === "Still checking|Changed my view|Next", JSON.stringify(box));
  check("and the trail's pages as sources", box?.sources[0] === "None" && box.sources.length === 2, JSON.stringify(box?.sources));
  check("the text box has focus", /cv-leftoff-text/.test(box?.focus || ""), box?.focus);
  await ui.screenshot({ path: path.join(OUT, "77-resume-box.png") });

  // Tap two prompts and type.
  await ui.evaluate(() => [...document.querySelectorAll(".cv-leftoff-prompt")][0].click());
  await ui.keyboard.type("whether rye helps.");
  await ui.evaluate(() => [...document.querySelectorAll(".cv-leftoff-prompt")][2].click());
  await ui.keyboard.type("the winter study.");
  await ui.evaluate((id) => {
    const sel = document.querySelector(".cv-leftoff-select");
    sel.value = id;
  }, page?.id);
  await ui.keyboard.press("Control+Enter");
  await sleep(1200);
  s = await snap();
  const want = "Still checking whether rye helps.\nNext, check the winter study.";
  check("Control+Enter saves the note on the trail", s.trail.resume?.text === want, JSON.stringify(s.trail.resume));
  check("with its source", s.trail.resume?.url === PAGE && s.trail.resume?.card === page?.id);
  check("the box closes", await ui.evaluate(() => !document.querySelector(".cv-leftoff")));

  await ui.evaluate(() => refreshSideTrails(true));
  await sleep(500);
  const head = await ui.evaluate(() => ({
    hidden: document.getElementById("sb-resume").hidden,
    text: document.getElementById("sb-resume-text").textContent,
    src: document.getElementById("sb-resume-src").hidden ? "" : document.getElementById("sb-resume-src-name").textContent,
  }));
  check("the sidebar header shows Where you left off", !head.hidden && head.text === want, JSON.stringify(head));
  check("with Back to source", head.src.length > 0, head.src);
  const row = await ui.evaluate(() => {
    const r = document.querySelector("#sb-timeline-list .sb-tl-row.resume");
    return r && { nm: r.querySelector(".nm").textContent, k: r.querySelector(".k").textContent };
  });
  check("the timeline has a Left off entry", row?.k === "Left off" && row.nm.startsWith("Still checking"), JSON.stringify(row));
  await ui.screenshot({ path: path.join(OUT, "77-resume-saved.png") });

  // Back to source opens (or switches to) the page.
  await ui.evaluate(() => window.scout.createTab("http://127.0.0.1:8765/center.html"));
  await sleep(1500);
  await ui.evaluate(() => document.getElementById("sb-resume-src").click());
  await sleep(1000);
  const active = await ui.evaluate(() => tabs.find((t) => t.id === activeId)?.url || "");
  check("Back to source goes to the page's tab", active === PAGE, active);
  await ui.evaluate(() => window.scout.canvasShow());
  await sleep(800);

  // A second note: the header shows the newest, the timeline keeps both.
  await ui.evaluate(() => document.getElementById("sb-resume-edit").click());
  await sleep(500);
  const prefilled = await ui.evaluate(() => document.querySelector(".cv-leftoff-text")?.value);
  check("Edit opens the box with the note in it", prefilled === want, JSON.stringify(prefilled));
  await ui.evaluate(() => {
    const a = document.querySelector(".cv-leftoff-text");
    a.value = "Rye ruled out: the study used wheat only.";
  });
  await ui.evaluate(() => [...document.querySelectorAll(".cv-leftoff .cv-selbar-btn")].find((b) => b.textContent === "Save").click());
  await sleep(1200);
  await ui.evaluate(() => (refreshSideTrails(true), refreshTimeline(true)));
  await sleep(600);
  const rows = await ui.evaluate(() => [...document.querySelectorAll("#sb-timeline-list .sb-tl-row.resume .nm")].map((x) => x.textContent));
  check("the timeline keeps both notes, newest first", rows.length === 2 && rows[0].startsWith("Rye ruled out"), JSON.stringify(rows));
  check("the header shows the newest", (await ui.evaluate(() => document.getElementById("sb-resume-text").textContent)).startsWith("Rye ruled out"));

  // The entry screen's pick-up list shows the first line.
  await ui.evaluate(() => openEntry());
  await sleep(800);
  const entry = await ui.evaluate(() => [...document.querySelectorAll(".entry-trail-note")].map((x) => x.textContent));
  check("the entry screen shows the note under the trail", entry.includes("Rye ruled out: the study used wheat only."), JSON.stringify(entry));
  await ui.screenshot({ path: path.join(OUT, "77-resume-entry.png") });
  await ui.evaluate(() => closeEntry());
  await sleep(300);

  // Clear.
  await ui.evaluate(() => trailCanvas.openResume());
  await sleep(300);
  await ui.evaluate(() => [...document.querySelectorAll(".cv-leftoff .cv-selbar-btn")].find((b) => b.textContent === "Clear").click());
  await sleep(1000);
  await ui.evaluate(() => refreshSideTrails(true));
  await sleep(500);
  s = await snap();
  check("Clear takes the note off the trail", !s.trail.resume && (await ui.evaluate(() => document.getElementById("sb-resume").hidden)));

  // Events.
  const ev = fs.readFileSync(path.join(userData, "trails", s.trail.id, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const notes = ev.filter((e) => typeof e.data?.resume === "string");
  check("each note is an event with its own time", notes.map((e) => e.type).join() === "noted,noted,edited" && notes.every((e) => e.at > 0), notes.map((e) => e.type).join());

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("TEST ERROR", e.message);
  process.exit(1);
});
