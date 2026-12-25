// Canvas tools (B105, handoff spec 4; the handoff calls this 41-canvas-tools).
// Link with a label, Group with a name, Question, Note, moving cards and
// groups, shift-click to Mosaic; keys V H G L Q N; tools go back to Select.
// B106: the search bar finds cards in the trail, adds search cards, asks
// about the trail and searches in a private tab; the address bar adds search
// cards too.
const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const path = require("path"), fs = require("fs"), os = require("os"), http = require("http");
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "node-e2e-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(ok ? "✓" : "✗", name, detail ? `(${detail})` : "");
};
const server = http.createServer((req, res) => {
  res.setHeader("content-type", "text/html");
  res.end(`<title>Page ${req.url}</title><body><h1>Page ${req.url}</h1></body>`);
});

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const BASE = `http://127.0.0.1:${server.address().port}`;
  const userData = fs.mkdtempSync(path.join(OUT, "ud-"));
  fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ firstRunDone: true }));
  fs.mkdirSync(path.join(userData, "sessions"));
  const t0 = Date.parse("2026-10-27T14:00:00Z");
  const pages = ["a", "b", "c"].map((n, i) => ({ url: `${BASE}/${n}`, title: `Page ${n}`, firstAt: t0 + i * 60000, lastAt: t0 + i * 60000 + 30000, visits: 2, keywords: [] }));
  fs.writeFileSync(path.join(userData, "sessions", "s-tools.json"), JSON.stringify({ id: "s-tools", name: "Tools", started: t0, updated: t0, pins: [], trail: pages, opened: [], dismissed: [] }));
  fs.writeFileSync(path.join(userData, "sessions", "current.txt"), "s-tools");
  // search.brave.com goes nowhere, so the results tab keeps the address it was given (CI has the internet).
  const app = await electron.launch({ executablePath: require("electron"), args: ["--no-sandbox", "--host-resolver-rules=MAP search.brave.com 127.0.0.1:9", `--user-data-dir=${userData}`, path.join(__dirname, "..", "..")] });
  await app.evaluate(() => {
    const o = globalThis.fetch;
    globalThis.fetch = async (u, opt) => (/wikipedia|duckduckgo|brave\.com/.test(String(u)) ? new Response("{}", { status: 200 }) : o(u, opt));
  });
  const ui = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await ui.waitForSelector("#canvas:not([hidden]) .cv-card", { timeout: 8000 });
  await sleep(500);
  // 100% zoom, cards near the top left of the canvas.
  await ui.evaluate(() => trailCanvas.setView({ x: 40, y: 140, z: 1 }));
  await sleep(300);
  const snap = () => ui.evaluate(() => window.scout.trailGet());
  let t = await snap();
  const [A, B, C] = ["a", "b", "c"].map((n) => t.cards.find((c) => c.url === `${BASE}/${n}`));
  const centre = (id) => ui.evaluate((id) => {
    const r = document.querySelector(`#canvas .cv-card[data-id="${id}"]`).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, r: r.toJSON() };
  }, id);
  const tool = () => ui.evaluate(() => trailCanvas.tool);
  const key = async (k) => {
    await ui.evaluate(() => trailCanvas.vp.focus());
    await ui.keyboard.press(k);
    await sleep(150);
  };
  const dragTo = async (from, to, steps = 8) => {
    await ui.mouse.move(from.x, from.y);
    await ui.mouse.down();
    await ui.mouse.move(to.x, to.y, { steps });
    await ui.mouse.up();
    await sleep(700);
  };

  // Keys.
  const keys = [];
  for (const [k, name] of [["h", "hand"], ["g", "group"], ["l", "link"], ["q", "question"], ["n", "note"], ["v", "select"]]) {
    await key(k);
    keys.push((await tool()) === name);
  }
  check("keys V H G L Q N pick the tools", keys.every(Boolean), JSON.stringify(keys));
  await key("g");
  await key("Escape");
  check("Esc leaves a tool", (await tool()) === "select");

  // Link with a label.
  await key("l");
  await dragTo(await centre(A.id), await centre(B.id));
  t = await snap();
  const line = t.lines.find((l) => l.kind === "you" && l.from === A.id && l.to === B.id);
  check("Link: drag from card to card draws a line", Boolean(line));
  check("the label menu opens on the line", await ui.evaluate(() => [...document.querySelectorAll("#canvas .cv-menu .cv-menu-item")].map((b) => b.textContent).join("|")) === "Supports|Contradicts|Answers|Raises|Samples|Same source as|Part of|No label|Remove link"); // B154: Part of
  check("the tool goes back to Select", (await tool()) === "select");
  await ui.click("#canvas .cv-menu .cv-menu-item:text-is('Supports')");
  await sleep(600);
  t = await snap();
  check("picking a label puts it on the line", t.lines.find((l) => l.id === line?.id)?.label === "supports");
  check("the line shows its label", (await ui.evaluate((id) => document.querySelector(`#canvas [data-line="${id}"]`)?.textContent, line?.id)) === "Supports");
  await ui.click(`#canvas [data-line="${line?.id}"]`);
  await sleep(300);
  check("clicking a drawn label opens the menu again", await ui.evaluate(() => Boolean(document.querySelector("#canvas .cv-menu"))));
  await ui.click("#canvas .cv-menu .cv-menu-item:text-is('Contradicts')");
  await sleep(600);
  check("and changes it", (await snap()).lines.find((l) => l.id === line?.id)?.label === "contradicts");
  // B94: Same source as.
  await ui.click(`#canvas [data-line="${line?.id}"]`);
  await sleep(300);
  await ui.click("#canvas .cv-menu .cv-menu-item:text-is('Same source as')");
  await sleep(600);
  check("Same source as is a label too (B94)", (await snap()).lines.find((l) => l.id === line?.id)?.label === "same source as" && /Same source as/.test(await ui.evaluate((id) => document.querySelector(`#canvas [data-line="${id}"]`)?.textContent || "", line?.id)));

  // Group with a name.
  const a = await centre(A.id), b = await centre(B.id);
  await key("g");
  await dragTo({ x: Math.min(a.r.x, b.r.x) - 30, y: Math.min(a.r.y, b.r.y) - 30 }, { x: Math.max(a.r.x + a.r.width, b.r.x + b.r.width) + 30, y: Math.max(a.r.y + a.r.height, b.r.y + b.r.height) + 30 }, 12);
  t = await snap();
  const g = t.groups[0];
  const minX = Math.min(A.x, B.x), minY = Math.min(A.y, B.y), maxX = Math.max(A.x + A.w, B.x + B.w), maxY = Math.max(A.y + A.h, B.y + B.h);
  check("Group: drag a box; the group fits its cards (24 px sides and bottom, 48 px top)", g && g.x === minX - 24 && g.y === minY - 48 && g.x + g.w === maxX + 24 && g.y + g.h === maxY + 24, JSON.stringify(g));
  check("the name field opens", await ui.evaluate(() => document.activeElement?.classList.contains("cv-edit-name")));
  await ui.keyboard.type("Levain");
  await ui.keyboard.press("Enter");
  await sleep(600);
  t = await snap();
  check("Enter names it", t.groups[0]?.label === "Levain");
  check("the name shows above the group", (await ui.evaluate(() => document.querySelector("#canvas .cv-group-name")?.textContent)) === "Levain");
  // Rename by double-click; Esc keeps the name.
  await ui.dblclick("#canvas .cv-group-name");
  await sleep(200);
  await ui.keyboard.type("Other");
  await ui.keyboard.press("Escape");
  await sleep(400);
  check("double-click renames; Esc keeps the name it had", (await snap()).groups[0]?.label === "Levain");
  // Drag the name: the group and its cards move.
  const nm = await ui.evaluate(() => document.querySelector("#canvas .cv-group-name").getBoundingClientRect().toJSON());
  await dragTo({ x: nm.x + 10, y: nm.y + 8 }, { x: nm.x + 10, y: nm.y + 8 + 120 });
  t = await snap();
  const a2 = t.cards.find((c) => c.id === A.id);
  check("dragging the group's name moves the group with its cards", t.groups[0].y === g.y + 120 && a2.y === A.y + 120 && a2.pinned, JSON.stringify({ g: t.groups[0].y, a: a2.y }));

  // Move a card: it is pinned. Bring it into view first: on the Windows
  // runner the canvas is narrower and C starts past its right edge.
  const keepView = await ui.evaluate(() => ({ ...trailCanvas.v }));
  await ui.evaluate((c) => trailCanvas.setView({ x: Math.round(trailCanvas.vp.clientWidth / 2 - (c.x + c.w / 2)), y: trailCanvas.v.y, z: 1 }), C);
  await sleep(300);
  const cc = await centre(C.id);
  await dragTo(cc, { x: cc.x + 60, y: cc.y + 300 });
  t = await snap();
  const c2 = t.cards.find((c) => c.id === C.id);
  check("dragging a card moves it and pins it", c2.y === C.y + 300 && c2.x === C.x + 60 && c2.pinned, JSON.stringify(c2 && [c2.x, c2.y]));
  await ui.evaluate((v) => trailCanvas.setView(v), keepView);
  await sleep(300);

  // Question and Note.
  // An empty spot on the canvas, with room for a card.
  const emptySpot = () =>
    ui.evaluate(() => {
      const r = document.querySelector("#canvas .cv-vp").getBoundingClientRect();
      for (let y = r.y + 90; y < r.bottom - 300; y += 20)
        for (let x = r.x + 20; x < r.right - 300; x += 20) {
          const free = [[0, 0], [260, 0], [0, 180], [260, 180]].every(([dx, dy]) => {
            const el = document.elementFromPoint(x + dx, y + dy);
            return el && el.closest(".cv-vp") && !el.closest(".cv-card, .cv-group, .cv-top, .cv-key, .cv-corner, .cv-tools, button");
          });
          if (free) return { x, y };
        }
      return null;
    });
  let spot = await emptySpot();
  await key("q");
  await ui.mouse.click(spot.x, spot.y);
  await sleep(300);
  await ui.keyboard.type("Does hydration matter in winter?");
  await ui.keyboard.press("Enter");
  await sleep(800);
  t = await snap();
  const q = t.cards.find((c) => c.kind === "question");
  check("Question: click, type, Enter adds a question card", q?.title === "Does hydration matter in winter?");
  check("it is a thread too", (await ui.evaluate(() => window.scout.researchGet())).threadList.some((th) => th.id === q?.id));
  check("the tool goes back to Select", (await tool()) === "select");
  spot = await emptySpot();
  await key("n");
  await ui.mouse.click(spot.x, spot.y);
  await sleep(300);
  await ui.keyboard.type("Throw away");
  await ui.keyboard.press("Escape");
  await sleep(500);
  check("Esc cancels", !(await snap()).cards.some((c) => c.kind === "note"));
  spot = await emptySpot();
  await key("n");
  await ui.mouse.click(spot.x, spot.y);
  await sleep(300);
  await ui.keyboard.press("Control+Enter"); // B153: Enter is a new line in a note; Ctrl/⌘+Enter saves
  await sleep(500);
  check("an empty one is not kept", !(await snap()).cards.some((c) => c.kind === "note"));
  spot = await emptySpot();
  await key("n");
  await ui.mouse.click(spot.x, spot.y);
  await sleep(300);
  await ui.keyboard.type("Feed it twice a day in summer.");
  await ui.keyboard.press("Control+Enter");
  await sleep(800);
  check("Note: click, type, Ctrl+Enter adds a note card", (await snap()).cards.some((c) => c.kind === "note" && c.text === "Feed it twice a day in summer."));

  // Events with their own times.
  const ev = fs.readFileSync(path.join(userData, "trails", "s-tools", "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const types = new Set(ev.map((e) => e.type));
  check("link, group, rename and move are events with their own times", ["linked", "grouped", "renamed", "moved", "asked", "noted"].every((x) => types.has(x)), [...types].join());

  // Remove link.
  await ui.click(`#canvas [data-line="${line?.id}"]`);
  await sleep(300);
  await ui.click("#canvas .cv-menu .cv-menu-item:text-is('Remove link')");
  await sleep(600);
  check("Remove link removes it", !(await snap()).lines.some((l) => l.id === line?.id));

  // Shift-click: several selected, View in Mosaic.
  await ui.click(`#canvas .cv-card[data-id="${A.id}"]`);
  await ui.click(`#canvas .cv-card[data-id="${B.id}"]`, { modifiers: ["Shift"] });
  await sleep(300);
  check("shift-click selects several: 2 selected, View in Mosaic", await ui.evaluate(() => !document.querySelector("#canvas .cv-multibar").hidden && /2 selected/.test(document.querySelector("#canvas .cv-multibar").textContent)));

  // B123: drag one of the selected cards: both move by the same amount, and
  // stay selected.
  const box = async (id) => ui.evaluate((id) => { const r = document.querySelector(`#canvas .cv-card[data-id="${id}"]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 20 }; }, id);
  const pos0 = Object.fromEntries((await snap()).cards.filter((c) => c.id === A.id || c.id === B.id).map((c) => [c.id, [c.x, c.y]]));
  const zoom = await ui.evaluate(() => trailCanvas.v?.z || 1).catch(() => 1);
  const pa = await box(A.id);
  await ui.mouse.move(pa.x, pa.y);
  await ui.mouse.down();
  await ui.mouse.move(pa.x + 60, pa.y + 40, { steps: 6 });
  await ui.mouse.up();
  await sleep(800);
  const pos1 = Object.fromEntries((await snap()).cards.filter((c) => c.id === A.id || c.id === B.id).map((c) => [c.id, [c.x, c.y]]));
  const dA = [pos1[A.id][0] - pos0[A.id][0], pos1[A.id][1] - pos0[A.id][1]], dB = [pos1[B.id][0] - pos0[B.id][0], pos1[B.id][1] - pos0[B.id][1]];
  check("dragging one of the selected cards moves them all by the same amount", dA[0] > 10 && dA[1] > 5 && dA[0] === dB[0] && dA[1] === dB[1], JSON.stringify({ dA, dB, zoom }));
  check("and they stay selected", await ui.evaluate(() => document.querySelectorAll("#canvas .cv-card.multi").length === 2 && !document.querySelector("#canvas .cv-multibar").hidden));
  const evMoved = fs.readFileSync(path.join(userData, "trails", "s-tools", "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.type === "moved" && (e.card === A.id || e.card === B.id));
  check("each card's move is its own event", new Set(evMoved.slice(-2).map((e) => e.card)).size === 2);
  // A click on one of them (no drag) selects just that card.
  await ui.click(`#canvas .cv-card[data-id="${B.id}"]`);
  await sleep(300);
  check("a click on one selects just that card", await ui.evaluate(() => document.querySelectorAll("#canvas .cv-card.multi").length === 0 && document.querySelector("#canvas .cv-multibar").hidden));
  // Shift-drag on the background draws a box that selects the cards in it.
  const all = (await snap()).cards.filter((c) => !c.removed);
  const vpBox = await ui.evaluate(() => { const r = document.querySelector("#canvas .cv-vp").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await ui.evaluate(() => trailCanvas.fit(false));
  await sleep(500);
  await ui.keyboard.down("Shift");
  await ui.mouse.move(vpBox.x + 4, vpBox.y + 4);
  await ui.mouse.down();
  await ui.mouse.move(vpBox.x + vpBox.w - 4, vpBox.y + vpBox.h - 4, { steps: 8 });
  await ui.mouse.up();
  await ui.keyboard.up("Shift");
  await sleep(400);
  const lasso = await ui.evaluate(() => document.querySelectorAll("#canvas .cv-card.multi").length);
  check("shift-drag on the background selects the cards in the box", lasso >= 2 && lasso <= all.length, `${lasso} of ${all.length}`);
  await ui.keyboard.press("Escape");
  await sleep(200);
  check("Esc clears the selection", await ui.evaluate(() => document.querySelectorAll("#canvas .cv-card.multi").length === 0));
  await ui.click("#canvas .cv-vp", { position: { x: 10, y: 10 } });
  await ui.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A");
  await sleep(300);
  check("⌘A selects every card", (await ui.evaluate(() => document.querySelectorAll("#canvas .cv-card.multi").length)) === all.length, String(all.length));
  await ui.click(`#canvas .cv-card[data-id="${A.id}"]`);
  await ui.click(`#canvas .cv-card[data-id="${B.id}"]`, { modifiers: ["Shift"] });
  await sleep(300);

  // B124: drag a card's corner to resize it; a big page card shows more.
  // A page card whose corner nothing covers (cards moved above may overlap).
  const R = await ui.evaluate(() => [...document.querySelectorAll("#canvas .cv-card.k-page")].map((el) => {
    const r = el.querySelector(".cv-resize").getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(".cv-card") === el ? el.dataset.id : null;
  }).find(Boolean));
  await ui.click(`#canvas .cv-card[data-id="${R}"]`, { position: { x: 20, y: 20 } });
  await sleep(200);
  const grip = await ui.evaluate((id) => { const r = document.querySelector(`#canvas .cv-card[data-id="${id}"] .cv-resize`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, R);
  const w0 = (await snap()).cards.find((c) => c.id === R);
  await ui.mouse.move(grip.x, grip.y);
  await ui.mouse.down();
  await ui.mouse.move(grip.x + 220, grip.y + 200, { steps: 8 });
  await ui.mouse.up();
  await sleep(800);
  const w1 = (await snap()).cards.find((c) => c.id === R);
  const z = await ui.evaluate(() => trailCanvas.v.z);
  check("dragging a card's corner resizes it", Math.abs(w1.w - (w0.w + 220 / z)) <= 2 && Math.abs(w1.h - (w0.h + 200 / z)) <= 2 && w1.x === w0.x && w1.y === w0.y, JSON.stringify({ w0: [w0.w, w0.h], w1: [w1.w, w1.h], z }));
  const big = await ui.evaluate((id) => { const el = document.querySelector(`#canvas .cv-card[data-id="${id}"]`); return { big: el.classList.contains("big"), more: [...el.querySelectorAll(".cv-card-more dt")].map((d) => d.textContent), w: el.offsetWidth }; }, R);
  await ui.locator(`#canvas .cv-card[data-id="${R}"]`).screenshot({ path: path.join(OUT, "43-big-card.png") });
  check("a big page card shows its details (address and more)", big.big && big.more.includes("Address"), JSON.stringify(big));
  const ev2 = fs.readFileSync(path.join(userData, "trails", "s-tools", "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.type === "moved" && e.card === R).at(-1);
  check("the new size is saved with the trail and recorded", ev2?.data?.w === w1.w && ev2?.data?.h === w1.h);
  await ui.evaluate(() => trailCanvas.setView({ x: trailCanvas.v.x - 300, y: trailCanvas.v.y - 300, z: trailCanvas.v.z })); // clear of the minimap
  await sleep(300);
  const grip2 = await ui.evaluate((id) => { const el = document.querySelector(`#canvas .cv-card[data-id="${id}"]`); el.parentNode.append(el); const r = el.querySelector(".cv-resize").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, R);
  await ui.mouse.move(grip2.x, grip2.y);
  await ui.mouse.down();
  await ui.mouse.move(grip2.x - 600, grip2.y - 600, { steps: 6 });
  await ui.mouse.up();
  await sleep(800);
  const w2 = (await snap()).cards.find((c) => c.id === R);
  check("it can't get smaller than 180 × 110", w2.w === 180 && w2.h === 110, `${w2.w}×${w2.h}`);
  await ui.evaluate(() => trailCanvas.fit(false));
  await sleep(400);
  await ui.click(`#canvas .cv-card[data-id="${A.id}"]`);
  await ui.click(`#canvas .cv-card[data-id="${B.id}"]`, { modifiers: ["Shift"] });
  await sleep(300);
  await ui.click("#canvas .cv-multibar button");
  await sleep(2500);
  const mos = await ui.evaluate(() => ({ layout, tiles: tabs.filter((x) => x.tile).map((x) => x.url) }));
  check("View in Mosaic shows those pages as tiles", mos.layout === "mosaic" && mos.tiles.length === 2 && mos.tiles.every((u) => /\/a$|\/b$/.test(u)), JSON.stringify(mos));

  // ---- B106: the search bar ----
  await ui.evaluate(() => window.scout.canvasShow());
  await sleep(1200);
  await ui.click("#canvas .cv-search input");
  await ui.keyboard.type("127.0.0.1 /a");
  await sleep(300);
  let st = await ui.evaluate((id) => ({
    rows: [...document.querySelectorAll("#canvas .cv-drop-row .nm")].map((r) => r.textContent),
    meta: document.querySelector("#canvas .cv-drop-meta")?.textContent,
    matchA: document.querySelector(`#canvas .cv-card[data-id="${id}"]`).classList.contains("match"),
    dimmed: document.querySelectorAll("#canvas .cv-card.dim").length,
    cards: document.querySelectorAll("#canvas .cv-card").length,
    // B156: the tab showing /a (opened by Mosaic) is a card too, and matches.
    matches: document.querySelectorAll("#canvas .cv-card.match").length,
    tabMatches: document.querySelectorAll("#canvas .cv-card.k-tab.match").length,
  }), A.id);
  check("typing finds cards in the trail: the match stays, the rest dims", st.matchA && st.matches === 1 + st.tabMatches && st.dimmed === st.cards - st.matches && st.meta === `${st.matches} ${st.matches === 1 ? "card on this trail matches" : "cards on this trail match"}`, JSON.stringify(st));
  check("the list offers Search the web, Ask about this trail and Private search", st.rows.join("|") === "Search the web: 127.0.0.1 /a|Ask about this trail: 127.0.0.1 /a|Private search: 127.0.0.1 /a", st.rows.join("|"));
  await ui.keyboard.press("Escape");
  await sleep(300);
  check("Esc clears the search and the dimming", await ui.evaluate(() => !document.querySelector("#canvas .cv-card.dim") && document.querySelector("#canvas .cv-drop").hidden));
  // Every address a page starts loading, from the main process: the results
  // tab's address is checked there, the same on every system.
  await app.evaluate(({ app: eapp, webContents }) => {
    globalThis.__navs = [];
    for (const wc of webContents.getAllWebContents()) wc.on("did-start-navigation", (d) => globalThis.__navs.push(d.url || ""));
    eapp.on("web-contents-created", (_e, wc) => wc.on("did-start-navigation", (d) => globalThis.__navs.push(d.url || "")));
  });
  const before6 = (await snap()).cards.length;
  await ui.click("#canvas .cv-search input");
  await ui.keyboard.type("rye bread history");
  await ui.keyboard.press("Enter");
  await sleep(2000);
  t = await snap();
  const sc = t.cards.find((c) => c.kind === "search");
  check("Enter: a search card titled \"Search: rye bread history\"", sc?.title === "Search: rye bread history" && t.cards.length === before6 + 1, JSON.stringify(sc));
  // The tab's address, as asked for: on CI the real page may answer with a
  // redirect or a check page, so compare the query, not the whole address.
  const resultTab = (await app.evaluate(() => globalThis.__navs)).find((u) => /search\.brave\.com/.test(u)) || "";
  check("and the results open in a tab", /rye(%20|\+| )bread(%20|\+| )history/.test(resultTab) && !(await ui.evaluate(() => canvasShown)), resultTab);
  await ui.evaluate(() => window.scout.canvasShow());
  await sleep(1200);
  check("the card says Open results from Brave", (await ui.evaluate((id) => document.querySelector(`#canvas .cv-card[data-id="${id}"] .cv-card-foot`)?.textContent, sc?.id)) === "Open results from Brave");
  await ui.click("#canvas .cv-search input");
  await ui.keyboard.type("secret starter");
  await ui.keyboard.press("ArrowDown");
  await ui.keyboard.press("ArrowDown");
  await ui.keyboard.press("Enter");
  await sleep(1800);
  check("Private search: a private tab, no card", (await ui.evaluate(() => tabs.find((x) => x.id === activeId)?.private)) && (await snap()).cards.length === before6 + 1);
  // The address bar on a page: a search adds a search card too.
  const pg = await ui.evaluate(() => tabs.find((x) => !x.private)?.id);
  await ui.evaluate((id) => window.scout.activateTab(id), pg);
  await sleep(600);
  await ui.fill("#omni", "levain hydration");
  await ui.press("#omni", "Enter");
  await sleep(1500);
  check("a search typed in the address bar adds a search card", (await snap()).cards.some((c) => c.kind === "search" && c.query === "levain hydration"));
  await ui.evaluate(() => window.scout.canvasShow());
  await sleep(1000);
  await ui.click("#canvas .cv-search input");
  await ui.keyboard.type("hydration");
  await ui.keyboard.press("ArrowDown");
  await ui.keyboard.press("Enter");
  await sleep(1200);
  check("Ask about this trail opens Ask with the trail's pages and the question", await ui.evaluate(() => !document.getElementById("ask-pane").hidden && askScope === "session" && ask.messages.some((m) => m.role === "user" && /hydration/.test(m.content))));

  await app.close();
  server.close();
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
