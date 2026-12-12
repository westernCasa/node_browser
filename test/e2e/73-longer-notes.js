// Longer notes (B153). The note editor has a font choice (Sans, Serif, Mono),
// Bold, Italic, two headings and lists; Enter is a new line and continues a
// list; Ctrl/⌘+Enter or Done saves. The card shows the formatting in its
// font and is sized to the text. A note can be edited after it was added
// (double-click, or Edit note), recorded as an "edited" event.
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
  const vp = await ui.evaluate(() => {
    const r = trailCanvas.vp.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });

  // A new note.
  await ui.evaluate(() => trailCanvas.vp.focus());
  await ui.keyboard.press("n");
  await ui.mouse.click(vp.x - 200, vp.y - 100);
  await sleep(400);
  const ed = await ui.evaluate(() => {
    const e = document.querySelector(".cv-note-editor");
    return e && { fonts: [...e.querySelectorAll(".cv-note-font")].map((b) => b.textContent), tools: [...e.querySelectorAll(".cv-note-tool")].map((b) => b.getAttribute("aria-label")), focused: document.activeElement?.classList.contains("cv-note-text") };
  });
  check("the editor: fonts, Bold, Italic, headings, lists", ed && ed.fonts.join() === "Sans,Serif,Mono" && ed.tools.length === 6 && /Bold/.test(ed.tools[0]) && /Numbered/.test(ed.tools[5]) && ed.focused, JSON.stringify(ed));
  await ui.click(".cv-note-font.f-serif");
  await ui.click(".cv-note-tool[aria-label='Heading']");
  await ui.keyboard.type("Feeding plan");
  await ui.keyboard.press("Enter");
  await ui.keyboard.press("Enter");
  await ui.keyboard.type("- Twice a day");
  await ui.keyboard.press("Enter"); // continues the list
  await ui.keyboard.type("Keep it ");
  await ui.keyboard.press("Control+b");
  await ui.keyboard.type("warm");
  await ui.keyboard.press("End");
  await ui.keyboard.press("Enter");
  await ui.keyboard.press("Enter"); // an empty list line ends the list
  await ui.keyboard.type("Rye works best.");
  const typed = await ui.evaluate(() => document.querySelector(".cv-note-text").value);
  check("Enter makes new lines and continues the list; Ctrl+B makes bold", typed === "# Feeding plan\n\n- Twice a day\n- Keep it **warm**\nRye works best.", JSON.stringify(typed));
  await ui.click(".cv-note-foot .cv-selbar-btn:not(.quiet)");
  await sleep(800);
  let s = await snap();
  let note = s.cards.find((c) => c.kind === "note");
  check("Done saves the note with its font", note && note.font === "serif" && note.text === typed, JSON.stringify(note && { font: note.font, text: note.text }));
  check("the card is sized to the text", note && note.h > 110 && note.h <= 640, String(note?.h));
  const card = await ui.evaluate((id) => {
    const el = document.querySelector(`.cv-card[data-id="${id}"] .cv-note-body`);
    return el && { serif: el.classList.contains("f-serif"), h1: el.querySelector(".cv-note-h1")?.textContent, li: [...el.querySelectorAll("li")].map((l) => l.textContent), bold: el.querySelector("strong")?.textContent, family: getComputedStyle(el).fontFamily };
  }, note?.id);
  check("the card shows a heading, a list and bold, in the serif", card && card.serif && card.h1 === "Feeding plan" && card.li.join("|") === "Twice a day|Keep it warm" && card.bold === "warm" && /Source Serif 4/.test(card.family), JSON.stringify(card));

  // Edit it: double-click.
  const box = await ui.evaluate((id) => {
    const r = document.querySelector(`.cv-card[data-id="${id}"]`).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + 20 };
  }, note.id);
  await ui.mouse.dblclick(box.x, box.y);
  await sleep(500);
  const pre = await ui.evaluate(() => ({ value: document.querySelector(".cv-note-text")?.value, font: document.querySelector(".cv-note-font[aria-checked='true']")?.textContent }));
  check("double-click opens the note to edit, with its text and font", pre.value === typed && pre.font === "Serif", JSON.stringify(pre));
  await ui.click(".cv-note-font.f-mono");
  await ui.keyboard.press("Control+End");
  await ui.keyboard.type(" Spelt too.");
  await ui.keyboard.press("Control+Enter");
  await sleep(800);
  s = await snap();
  note = s.cards.find((c) => c.kind === "note");
  check("the edit is saved: text and font", note.font === "mono" && /Spelt too\.$/.test(note.text) && s.cards.filter((c) => c.kind === "note").length === 1, JSON.stringify({ font: note.font, text: note.text }));
  const ev = fs.readFileSync(path.join(userData, "trails", s.trail.id, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const edited = ev.filter((e) => e.type === "edited" && e.card === note.id);
  check("an edit is an \"edited\" event with its own time", edited.length === 1 && edited[0].at > 0 && edited[0].data.font === "mono", JSON.stringify(edited));

  // Edit note from the selection bar; Esc cancels.
  await ui.mouse.click(box.x, box.y);
  await sleep(300);
  const editBtn = await ui.evaluate(() => {
    const b = [...document.querySelectorAll(".cv-selbar-btn")].find((x) => x.textContent === "Edit note");
    return b && !b.hidden;
  });
  check("the selection bar has Edit note", editBtn);
  await ui.evaluate(() => [...document.querySelectorAll(".cv-selbar-btn")].find((x) => x.textContent === "Edit note").click());
  await sleep(300);
  await ui.keyboard.type(" gone");
  await ui.keyboard.press("Escape");
  await sleep(500);
  s = await snap();
  check("Esc cancels an edit", !/gone/.test(s.cards.find((c) => c.kind === "note").text));

  // A long note scrolls inside its card.
  const long = Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of a long note about starters.`).join("\n");
  await ui.evaluate((t) => window.scout.trailNote({ x: 900, y: 0, text: t }), long);
  await ui.evaluate(() => refreshCanvasData());
  await sleep(800);
  s = await snap();
  const big = s.cards.find((c) => c.kind === "note" && /Line 80/.test(c.text));
  const scroll = await ui.evaluate((id) => {
    const el = document.querySelector(`.cv-card[data-id="${id}"] .cv-note-body`);
    return el && el.scrollHeight > el.clientHeight + 10;
  }, big?.id);
  check("a long note: the card stops at 640 and scrolls inside", big && big.h === 640 && big.w === 340 && scroll, JSON.stringify(big && { w: big.w, h: big.h, scroll }));

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("TEST ERROR", e.message);
  process.exit(1);
});
