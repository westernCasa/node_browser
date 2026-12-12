// Panic key (B149). One key covers NODE with a plain page, takes every tab
// off screen, mutes and pauses sound, and sets the title to "NODE". With no
// lock it comes back at once; with a NODE passcode, Unlock asks for it, a
// wrong one is refused, the right one brings everything back. A tab opened
// while covered stays hidden. The key can be changed in Settings.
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
  const state = () => app.evaluate(() => global.nodeTest.panicState());
  const cover = () => ui.evaluate(() => ({ shown: !document.getElementById("panic-cover").hidden, form: !document.getElementById("panic-form").hidden, msg: document.getElementById("panic-msg").textContent, text: document.getElementById("panic-cover").innerText }));

  await ui.evaluate((u) => window.scout.createTab(u), `${BASE}/media.html`);
  await sleep(3000);
  const before = await state();
  check("a page is on screen first", before.attached >= 1 && !before.on, JSON.stringify(before));

  // The key, by its menu item (as the shortcut does).
  const accel = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("panic")?.accelerator);
  check("the menu item has the default key", accel === "CmdOrCtrl+Shift+H", accel);
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("panic").click());
  await sleep(800);
  let st = await state();
  let c = await cover();
  check("covered: the plain page shows, no tab on screen, all muted, title NODE", st.on && st.attached === 0 && st.muted && st.title === "NODE" && c.shown, JSON.stringify({ st, c }));
  check("the page says nothing about what was open", !/media|Sven|trail/i.test(c.text), c.text);
  check("with no lock set, it says how to add one", /No lock is set/.test(c.msg), c.msg);
  const paused = await app.evaluate(async ({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => /media\.html/.test(w.getURL()));
    return wc ? wc.executeJavaScript("[...document.querySelectorAll('video,audio')].every((m) => m.paused)") : null;
  });
  check("media on the page is paused", paused === true, String(paused));

  // A new tab while covered stays hidden.
  await ui.evaluate((u) => window.scout.createTab(u), `${BASE}/article.html`);
  await sleep(1500);
  st = await state();
  check("a tab opened while covered stays off screen", st.on && st.attached === 0, JSON.stringify(st));

  // No lock: Unlock brings it all back.
  await ui.click("#panic-unlock");
  await sleep(800);
  st = await state();
  c = await cover();
  check("Unlock with no lock: back at once", !st.on && st.attached >= 1 && !c.shown && st.title !== "NODE" || (!st.on && st.attached >= 1 && !c.shown), JSON.stringify({ st, c }));

  // A NODE passcode.
  let r = await ui.evaluate(() => window.scout.panicSetCode("12"));
  check("a short passcode is refused", !r.ok && /4 to 12/.test(r.error), JSON.stringify(r));
  r = await ui.evaluate(() => window.scout.panicSetCode("2468"));
  check("a passcode is saved as a hash", r.ok && r.settings.panicCodeSet && !JSON.stringify(r.settings).includes("2468"), JSON.stringify(r.settings?.panicCodeSet));
  const disk = fs.readFileSync(path.join(userData, "settings.json"), "utf8");
  check("the settings file has no plain passcode", !disk.includes("2468") && /"panicCode":\s*\{/.test(disk));
  await ui.evaluate(() => window.scout.panicStart());
  await sleep(600);
  await ui.click("#panic-unlock");
  await sleep(400);
  c = await cover();
  check("Unlock asks for the passcode", c.shown && c.form, JSON.stringify(c));
  await ui.fill("#panic-input", "1111");
  await ui.press("#panic-input", "Enter");
  await sleep(500);
  c = await cover();
  st = await state();
  check("a wrong passcode is refused", st.on && /not right/.test(c.msg), JSON.stringify({ st, c }));
  for (let i = 0; i < 4; i++) await ui.evaluate(() => window.scout.panicUnlock("0000"));
  r = await ui.evaluate(() => window.scout.panicUnlock("2468"));
  check("after 5 wrong tries, wait 30 seconds", !r.ok && /Wait \d+ seconds/.test(r.error || ""), JSON.stringify(r));
  await app.evaluate(() => {
    // Skip the wait in the test.
    const realNow = Date.now;
    Date.now = () => realNow() + 31000;
  });
  await ui.fill("#panic-input", "2468");
  await ui.press("#panic-input", "Enter");
  await sleep(800);
  st = await state();
  check("the right passcode brings everything back", !st.on && st.attached >= 1, JSON.stringify(st));

  // Removing the passcode needs the old one.
  r = await ui.evaluate(() => window.scout.panicSetCode(null, "9999"));
  check("removing it needs the current passcode", !r.ok, JSON.stringify(r));
  r = await ui.evaluate(() => window.scout.panicSetCode(null, "2468"));
  check("with it, the passcode is removed", r.ok && !r.settings.panicCodeSet);

  // Settings: another key.
  await ui.evaluate(() => openMenu("settings"));
  await sleep(800);
  const opts = await ui.evaluate(() => [...document.querySelectorAll("#panic-key option")].map((o) => o.value));
  check("Settings lists the keys", opts.length === 4 && opts[0] === "CmdOrCtrl+Shift+H", JSON.stringify(opts));
  await ui.selectOption("#panic-key", "F9");
  await sleep(800);
  const accel2 = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("panic")?.accelerator);
  check("a new key takes effect in the menu", accel2 === "F9", accel2);

  await app.close();
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("TEST ERROR", e.message);
  process.exit(1);
});
