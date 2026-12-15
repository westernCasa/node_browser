// Sub-points on a question (B154). A question card has a checklist: Add
// sub-point in its bar (Enter adds and keeps the box open), tick a point,
// remove one, or make one its own question card (↗), placed next to it with
// a drawn "part of" line. Each change is an "edited" event with its own time.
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
  const r = await ui.evaluate(() => window.scout.trailQuestion({ x: 0, y: 0, title: "Why do starters fail in winter?" }));
  const qid = r.result.id;
  await ui.evaluate(() => refreshCanvasData());
  await sleep(800);
  await ui.evaluate((id) => trailCanvas.select(id, { reveal: true }), qid);
  await sleep(400);

  // Add sub-points from the bar.
  const btn = await ui.evaluate(() => {
    const b = [...document.querySelectorAll(".cv-selbar-btn")].find((x) => x.textContent === "Add sub-point");
    return b && !b.hidden;
  });
  check("a question's bar has Add sub-point", btn);
  await ui.evaluate(() => [...document.querySelectorAll(".cv-selbar-btn")].find((x) => x.textContent === "Add sub-point").click());
  await sleep(300);
  for (const t of ["Room temperature", "Flour type", "Feeding times"]) {
    await ui.keyboard.type(t);
    await ui.keyboard.press("Enter");
    await sleep(400);
  }
  await ui.keyboard.press("Escape");
  await sleep(300);
  let s = await snap();
  let q = s.cards.find((c) => c.id === qid);
  check("Enter adds each sub-point and keeps the box open", q.points?.map((p) => p.text).join("|") === "Room temperature|Flour type|Feeding times", JSON.stringify(q.points));
  check("the card grows with its points", q.h > 170, String(q.h));
  const shown = await ui.evaluate((id) => {
    const el = document.querySelector(`.cv-card[data-id="${id}"]`);
    return { rows: [...el.querySelectorAll(".cv-point-text")].map((x) => x.textContent), count: el.querySelector(".cv-points-count")?.textContent };
  }, qid);
  check("the card lists them with a count", shown.rows.length === 3 && shown.count === "0 of 3 done", JSON.stringify(shown));

  // Tick one.
  await ui.evaluate((id) => document.querySelector(`.cv-card[data-id="${id}"] .cv-point-box`).click(), qid);
  await sleep(600);
  s = await snap();
  q = s.cards.find((c) => c.id === qid);
  const ticked = await ui.evaluate((id) => document.querySelector(`.cv-card[data-id="${id}"] .cv-points-count`)?.textContent, qid);
  check("ticking a point marks it done", q.points[0].done === true && ticked === "1 of 3 done", JSON.stringify({ p: q.points[0], ticked }));

  // Remove one.
  await ui.evaluate((id) => [...document.querySelectorAll(`.cv-card[data-id="${id}"] .cv-point`)][2].querySelector(".cv-point-act[aria-label^='Remove']").click(), qid);
  await sleep(600);
  s = await snap();
  q = s.cards.find((c) => c.id === qid);
  check("× removes a point", q.points.length === 2 && !q.points.some((p) => p.text === "Feeding times"));

  // Make one its own question.
  await ui.evaluate((id) => [...document.querySelectorAll(`.cv-card[data-id="${id}"] .cv-point`)][1].querySelector(".cv-point-act[aria-label^='Make']").click(), qid);
  await sleep(800);
  s = await snap();
  q = s.cards.find((c) => c.id === qid);
  const sub = s.cards.find((c) => c.kind === "question" && c.title === "Flour type");
  const line = s.lines.find((l) => l.from === sub?.id && l.to === qid);
  check("↗ makes it a question card next to it", sub && q.points[1].card === sub.id && Math.abs(sub.x - q.x) < 800 && Math.abs(sub.y - q.y) < 800, JSON.stringify(sub && { x: sub.x, y: sub.y }));
  check("with a drawn \"part of\" line", line && line.kind === "you" && line.label === "part of", JSON.stringify(line));
  const th = (await ui.evaluate(() => window.scout.researchGet())).threadList || [];
  check("the new question is a thread too", th.some((t) => t.id === sub?.id));
  const arrow = await ui.evaluate((id) => [...document.querySelectorAll(`.cv-card[data-id="${id}"] .cv-point`)][1].querySelector(".cv-point-act")?.textContent, qid);
  check("the point now shows → to its question", arrow === "→", arrow);
  await ui.evaluate((id) => [...document.querySelectorAll(`.cv-card[data-id="${id}"] .cv-point`)][1].querySelector(".cv-point-act").click(), qid);
  await sleep(400);
  check("→ selects that question", (await ui.evaluate(() => trailCanvas.selected)) === sub.id);

  // Events.
  const ev = fs.readFileSync(path.join(userData, "trails", s.trail.id, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const ops = ev.filter((e) => e.type === "edited" && e.card === qid).map((e) => e.data.point.op);
  check("each change is an \"edited\" event with its own time", ops.join() === "add,add,add,change,remove,question" && ev.filter((e) => e.type === "edited").every((e) => e.at > 0), ops.join());

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("TEST ERROR", e.message);
  process.exit(1);
});
