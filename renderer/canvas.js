// Trail canvas renderer (B101). Draws one trail from trail:get: cards, groups
// and lines in one transformed layer over a dot grid, with zoom controls, Fit,
// a line key and a minimap. Pan and zoom only change transforms, so they stay
// on the compositor.
//
// The view is { x, y, z }: a world point (wx, wy) shows at
// (x + wx * z, y + wy * z) in the canvas. World units are pixels at 100%.
//
// The pure helpers at the top have no DOM use and are tested in
// test/canvas-demo.js. Behaviour follows the handoff's prototype (board C1);
// the markup and styles are NODE's own (renderer/styles.css, .cv-*).
(function (root) {
  "use strict";

  const Z_MIN = 0.2;
  const Z_MAX = 2.5;
  const DOT_GAP = 24; // dot grid spacing at 100%
  // Depth: the dot grid moves 1.25 times as far as the cards when the canvas
  // pans, so it reads as a layer in front of them. With reduced motion it
  // moves with the cards.
  const DOT_DEPTH = 1.25;
  const MINI = { w: 180, h: 116 };

  const clampZ = (z) => Math.max(Z_MIN, Math.min(Z_MAX, Number(z) || 1));

  // Zoom to nz keeping the canvas point (px, py) over the same world point.
  function zoomAt(v, nz, px, py) {
    nz = clampZ(nz);
    return { x: px - (px - v.x) * (nz / v.z), y: py - (py - v.y) * (nz / v.z), z: nz };
  }

  // The box around every card and group, or null when there are none.
  function worldBounds(cards, groups) {
    const all = [...(cards || []), ...(groups || [])];
    if (!all.length) return null;
    const x = Math.min(...all.map((o) => o.x));
    const y = Math.min(...all.map((o) => o.y));
    const x2 = Math.max(...all.map((o) => o.x + o.w));
    // Group names sit 28 px above the group.
    const y0 = Math.min(y, ...(groups || []).map((g) => g.y - 28));
    const y2 = Math.max(...all.map((o) => o.y + o.h));
    return { x, y: y0, w: x2 - x, h: y2 - y0 };
  }

  // Fit everything in a canvas of size (w, h) with a 40 px margin, centred.
  // Never zooms in past 100%.
  function fitView(bounds, w, h) {
    if (!bounds) return { x: w / 2, y: h / 2, z: 1 };
    const z = clampZ(Math.min(1, (w - 80) / Math.max(1, bounds.w), (h - 80) / Math.max(1, bounds.h)));
    return { x: (w - bounds.w * z) / 2 - bounds.x * z, y: (h - bounds.h * z) / 2 - bounds.y * z, z };
  }

  // Centre the world point (wx, wy) in a canvas of size (w, h) at zoom z.
  function centreOn(wx, wy, w, h, z) {
    return { x: w / 2 - wx * z, y: h / 2 - wy * z, z };
  }

  // A line from card a to card b, cut where it leaves each card plus a gap.
  // nav lines stop 4 px short of the target to leave room for the arrow.
  function lineEnds(a, b, kind) {
    const acx = a.x + a.w / 2, acy = a.y + a.h / 2, bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
    const dx = bcx - acx, dy = bcy - acy;
    const exit = (r, gap) => Math.min(dx === 0 ? Infinity : (r.w / 2 + gap) / Math.abs(dx), dy === 0 ? Infinity : (r.h / 2 + gap) / Math.abs(dy));
    const ta = exit(a, 6), tb = exit(b, kind === "nav" ? 4 : 6);
    if (ta + tb >= 1) return null; // the cards overlap: no line
    return { x1: acx + dx * ta, y1: acy + dy * ta, x2: bcx - dx * tb, y2: bcy - dy * tb };
  }

  // B157: a flow arrow from card a to card b, when b is to the right of a:
  // out of a's right side, across, down or up, and into b's left side, as in
  // a flow map. { d (SVG path), x2, y2 (arrow tip), mx, my (label) }, or null
  // when b isn't to the right (then a straight line is drawn).
  function flowEnds(a, b) {
    const sx = a.x + a.w + 6, ex = b.x - 4;
    if (ex - sx < 24) return null;
    const sy = a.y + Math.min(a.h / 2, 60), ey = b.y + Math.min(b.h / 2, 60);
    const mx = Math.round((sx + ex) / 2);
    const d = Math.abs(ey - sy) < 1 ? `M${sx},${sy} H${ex - 10}` : `M${sx},${sy} H${mx} V${ey} H${ex - 10}`;
    return { d, x1: sx, y1: sy, x2: ex, y2: ey, mx, my: Math.round((sy + ey) / 2) };
  }

  // The minimap: scale m, world-to-map positions and the visible box.
  function minimap(bounds, view, w, h) {
    const pad = 80;
    const b = bounds ? { x: bounds.x - pad, y: bounds.y - pad, w: bounds.w + pad * 2, h: bounds.h + pad * 2 } : { x: 0, y: 0, w: 1000, h: 640 };
    const m = Math.min(MINI.w / b.w, MINI.h / b.h);
    const ox = (MINI.w - b.w * m) / 2, oy = (MINI.h - b.h * m) / 2;
    const map = (r) => ({ x: ox + (r.x - b.x) * m, y: oy + (r.y - b.y) * m, w: r.w * m, h: r.h * m });
    const seen = map({ x: -view.x / view.z, y: -view.y / view.z, w: w / view.z, h: h / view.z });
    const toWorld = (mx, my) => ({ x: b.x + (mx - ox) / m, y: b.y + (my - oy) / m });
    return { m, map, seen, toWorld };
  }

  // Dot grid: spacing on screen and the offset that keeps dots on world points.
  // Below 50% every other dot is left out so the grid does not turn to noise.
  function gridFor(v, depth = DOT_DEPTH) {
    const gap = DOT_GAP * v.z * (v.z < 0.5 ? 2 : 1);
    const mod = (n) => ((n % gap) + gap) % gap;
    return { gap, ox: mod(v.x * depth), oy: mod(v.y * depth) };
  }

  function hostOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch (_) {
      return "";
    }
  }

  // The site's icon, as a browser's tab shows it (2026-11-27): an <img> from
  // scoutlib://icon/<host> (main fetches and keeps it), or the site's first
  // letter when it has none. Needs a document; returns null without one.
  function siteIcon(url, cls = "site-icon") {
    if (typeof document === "undefined" || !/^https?:/i.test(url || "")) return null;
    const host = hostOf(url).toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(host) || !host.includes(".")) return null;
    const box = document.createElement("span");
    box.className = cls;
    box.setAttribute("aria-hidden", "true");
    box.dataset.host = host;
    const img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    img.draggable = false;
    img.addEventListener("error", () => {
      img.remove();
      box.classList.add("letter");
      box.textContent = (host.match(/[a-z0-9]/)?.[0] || "·").toUpperCase();
    });
    img.src = `scoutlib://icon/${encodeURIComponent(host)}`;
    box.append(img);
    return box;
  }

  const TOOLS = [
    ["select", "Select", "V"],
    ["hand", "Hand", "H"],
    ["group", "Group", "G"],
    ["link", "Link", "L"],
    ["question", "Question", "Q"],
    ["note", "Note", "N"],
  ];
  const LABELS = [
    ["supports", "Supports"],
    ["contradicts", "Contradicts"],
    ["answers", "Answers"],
    ["raises", "Raises"],
    ["samples", "Samples"], // B94
    ["same source as", "Same source as"],
    ["part of", "Part of"], // B154: a sub-question
    ["", "No label"],
  ];
  const LABEL_TEXT = { supports: "Supports", contradicts: "Contradicts", answers: "Answers", raises: "Raises", samples: "Samples", "same source as": "Same source as", "part of": "Part of" };
  const looksLikeAddress = (q) => /^[a-z][a-z0-9+.-]*:\/\//i.test(q) || /^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?(\/\S*)?$/i.test(q);
  // "41:12" and back, for moments (B88).
  const clockText = (t) => {
    t = Math.max(0, Math.round(Number(t) || 0));
    const hh = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, "0");
    return hh ? `${hh}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
  };
  // "7 Nov 21:40", for saved copies (B87).
  const copyText = (t) => {
    const d = new Date(t);
    return `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  const secsText = (s) => String(s).split(":").reduce((n, p) => n * 60 + Number(p), 0);
  const KIND_LABEL = { page: "Page", video: "Video", capture: "Capture", report: "Report", question: "Question", note: "Note", voice: "Voice", search: "Search", media: "Media", moment: "Moment", tab: "Tab" };
  const MEDIA_LABEL = { image: "Image", screenshot: "Screenshot", video: "Video", audio: "Audio" };
  // B124: cards can be resized from their corner, within these limits; at
  // BIG_W × BIG_H or more a page card shows its details too.
  const MIN_W = 180, MIN_H = 110, MAX_W = 1200, MAX_H = 1200, BIG_W = 380, BIG_H = 300;
  const clampSize = (w, h) => ({ w: Math.round(Math.min(MAX_W, Math.max(MIN_W, w))), h: Math.round(Math.min(MAX_H, Math.max(MIN_H, h))) });
  // B114: what a card shows as media, and from where: the Library file on
  // this computer, or (in an opened file) the address it came from. Older
  // capture cards of a screenshot show it too.
  // B134: a screenshot taken on another device (own === false) shows this
  // device's drawing of its page (c.live), or what became of it.
  function liveOf(c, trail) {
    const st = c.live?.state || "waiting";
    const src = c.live?.file && trail ? `scoutlib://shot/${encodeURIComponent(trail)}/${encodeURIComponent(c.live.file)}` : "";
    return { media: "screenshot", src, live: st, spot: c.spot };
  }
  function mediaOf(c, trail = "") {
    // B135: a file that came in a trail package, kept in the trail's folder.
    if (c.packed && trail) return { media: c.kind === "capture" ? "screenshot" : c.media, src: `scoutlib://shot/${trail}/${c.packed}`, spot: c.spot };
    if (c.kind === "media" && c.media === "screenshot" && c.spot && c.own === false) return liveOf(c, trail);
    if (c.kind === "media") return { media: c.media, src: c.lib ? `scoutlib://item/${c.lib}` : c.src || "", spot: c.spot };
    if (c.kind === "capture" && c.spot && c.url && c.own === false) return liveOf(c, trail);
    if (c.kind === "capture" && c.libraryId && c.captureKind === "shot") return { media: "screenshot", src: `scoutlib://item/${c.libraryId}`, spot: c.spot };
    return null;
  }
  // What a live screenshot says under its picture (B134).
  const LIVE_TEXT = {
    waiting: "Drawing it from the page…",
    live: "Drawn from the page",
    changed: "Page changed since capture",
    gone: "Page gone",
    signin: "The page asks to sign in now",
    skipped: "This site changes all the time, so NODE doesn't draw it again",
  };
  const clock = (t) => {
    if (!Number.isFinite(t)) return "0:00";
    const s = Math.max(0, Math.round(t));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  const helpers = { Z_MIN, Z_MAX, DOT_GAP, clampZ, zoomAt, worldBounds, fitView, centreOn, lineEnds, flowEnds, minimap, gridFor, hostOf, siteIcon };
  if (typeof module === "object" && module.exports) {
    module.exports = helpers;
    return;
  }

  // ---- DOM ----
  const SVG = "http://www.w3.org/2000/svg";
  const h = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  const svg = (tag, attrs) => {
    const el = document.createElementNS(SVG, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  };
  const reducedMotion = () => root.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const FLY_MS = 320;
  const PLAY_MS = 2400; // Replay: one step every 2.4 s while playing

  // "Today 14:02 · Desktop", "Oct 27 14:02 · Phone".
  function stepWhen(st) {
    const dev = st.device === "phone" ? "Phone" : "Desktop";
    if (st.at === null || st.at === undefined) return dev;
    const d = new Date(st.at), now = new Date();
    const day0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day0(now) - day0(d)) / 86400000);
    const day = diff === 0 ? "Today" : diff === 1 ? "Yesterday" : d.toLocaleDateString("en-CA", { month: "short", day: "numeric" });
    const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    return `${day} ${time} · ${dev}`;
  }

  // B153: a note's Markdown as DOM (headings, lists, bold, italic), in its font.
  function noteBody(text, font) {
    const NT = window.NodeNoteText;
    const box = h("div", `cv-note-body f-${NT && NT.isFont(font) ? font : "sans"}`);
    if (!NT) {
      box.textContent = text || "";
      return box;
    }
    const parts = (list) =>
      list.map((p) => {
        const el = p.bold && p.italic ? h("strong") : p.bold ? h("strong") : p.italic ? h("em") : document.createTextNode(p.text);
        if (p.bold && p.italic) el.append(h("em", "", p.text));
        else if (p.bold || p.italic) el.textContent = p.text;
        return el;
      });
    for (const b of NT.blocks(text)) {
      if (b.type === "gap") box.append(h("div", "cv-note-gap"));
      else if (b.type === "h1" || b.type === "h2" || b.type === "p") {
        const el = h("div", `cv-note-${b.type}`);
        el.append(...parts(b.parts));
        box.append(el);
      } else {
        const list = h(b.type);
        if (b.type === "ol" && b.items[0]?.n > 1) list.start = b.items[0].n;
        for (const it of b.items) {
          const li = h("li");
          li.append(...parts(it.parts));
          list.append(li);
        }
        box.append(list);
      }
    }
    return box;
  }

  class TrailCanvas {
    constructor(el, api, hooks = {}) {
      this.el = el;
      this.api = api;
      this.hooks = hooks;
      this.v = { x: 0, y: 0, z: 1 };
      this.data = null;
      this.previews = {};
      this.selected = null;
      this.build();
    }

    build() {
      const el = this.el;
      el.textContent = "";
      this.vp = h("div", "cv-vp");
      this.vp.tabIndex = 0;
      this.vp.setAttribute("role", "application");
      this.vp.setAttribute("aria-roledescription", "trail canvas");
      this.grid = h("div", "cv-grid");
      this.grid.setAttribute("aria-hidden", "true");
      this.layer = h("div", "cv-layer");
      this.lines = svg("svg", { class: "cv-lines", width: "1", height: "1", "aria-hidden": "true" });
      this.groupsEl = h("div", "cv-groups");
      this.labelsEl = h("div", "cv-labels");
      this.cardsEl = h("div", "cv-cards");
      this.cardsEl.setAttribute("role", "list");
      this.layer.append(this.groupsEl, this.lines, this.labelsEl, this.cardsEl);
      this.vp.append(this.grid, this.layer);

      // Line key, bottom left.
      const key = h("div", "cv-key");
      key.setAttribute("aria-label", "Line key");
      for (const [kind, text] of [
        ["nav", "Opened from"],
        ["auto", "Captured or reported from"],
        ["you", "Drawn by you"],
        ["suggested", "Suggested"],
      ]) {
        const row = h("div", "cv-key-row");
        const s = svg("svg", { width: "28", height: "8", "aria-hidden": "true" });
        s.append(svg("line", { class: `cv-line ${kind}`, x1: "2", y1: "4", x2: kind === "nav" ? "20" : "26", y2: "4" }));
        if (kind === "nav") s.append(svg("polygon", { class: "cv-arrow", points: "20,0 28,4 20,8" }));
        if (kind === "you") s.append(svg("circle", { class: "cv-end", cx: "2", cy: "4", r: "3" }), svg("circle", { class: "cv-end", cx: "26", cy: "4", r: "3" }));
        row.append(s, h("span", "", text));
        key.append(row);
      }

      // Minimap and zoom controls, bottom right.
      const corner = h("div", "cv-corner");
      this.mini = h("div", "cv-mini");
      this.mini.setAttribute("role", "img");
      this.mini.setAttribute("aria-label", "Minimap. Click to move there.");
      this.miniRects = h("div", "cv-mini-rects");
      this.miniSeen = h("div", "cv-mini-seen");
      this.mini.append(this.miniRects, this.miniSeen);
      const zoom = h("div", "cv-zoom");
      zoom.setAttribute("role", "toolbar");
      zoom.setAttribute("aria-label", "Zoom");
      const btn = (cls, text, label, fn) => {
        const b = h("button", `cv-zbtn ${cls}`, text);
        b.type = "button";
        b.setAttribute("aria-label", label);
        b.title = label;
        b.addEventListener("click", fn);
        return b;
      };
      this.zoomLabel = h("button", "cv-zbtn cv-zpct", "100%");
      this.zoomLabel.type = "button";
      this.zoomLabel.title = "Zoom to 100%";
      this.zoomLabel.setAttribute("aria-label", "Zoom to 100%");
      this.zoomLabel.addEventListener("click", () => this.zoomCentre(1, true));
      zoom.append(
        btn("cv-zout", "−", "Zoom out", () => this.zoomCentre(this.v.z / 1.25, true)),
        this.zoomLabel,
        btn("cv-zin", "+", "Zoom in", () => this.zoomCentre(this.v.z * 1.25, true)),
        btn("cv-fit", "Fit", "Fit the trail on screen", () => this.fit(true)),
      );
      corner.append(this.mini, zoom);

      // Top centre: the search bar (⌘T puts the cursor here), then the beta
      // survey when it is due (B98). Both are part of the canvas, not pop-ups.
      // On an empty trail they sit in the middle under "What are you looking
      // into?", with "Pick up where you left off" below.
      this.top = h("div", "cv-top");
      this.heading = h("h1", "cv-heading", "What are you looking into?");
      this.form = h("form", "cv-search");
      this.form.setAttribute("role", "search");
      this.input = h("input");
      this.input.type = "text";
      this.input.spellcheck = false;
      this.input.autocomplete = "off";
      this.input.placeholder = "Search or enter an address";
      this.input.setAttribute("aria-label", "Search or enter an address");
      this.form.append(this.input);
      // Search bar (B106): typing finds cards in the trail (matches stay, the
      // rest dims) and lists what Enter can do: open an address, search the
      // web (a search card plus the results in a tab), ask about the trail,
      // or search in a private tab.
      this.input.setAttribute("role", "combobox");
      this.input.setAttribute("aria-expanded", "false");
      this.input.setAttribute("aria-controls", "cv-drop");
      this.drop = h("div", "cv-drop");
      this.drop.id = "cv-drop";
      this.drop.setAttribute("role", "listbox");
      this.drop.hidden = true;
      this.dropSel = 0;
      this.dropRows = [];
      this.form.addEventListener("submit", (e) => {
        e.preventDefault();
        this.runDrop(this.dropSel);
      });
      this.input.addEventListener("input", () => {
        this.dropSel = 0;
        this.find(this.input.value);
      });
      this.input.addEventListener("keydown", (e) => {
        const n = this.dropRows.length;
        if (e.key === "Escape") {
          this.clearSearch();
          this.vp.focus({ preventScroll: true });
        } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && n) {
          e.preventDefault();
          this.dropSel = (this.dropSel + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
          this.paintDrop();
        }
      });
      this.drop.addEventListener("mousedown", (e) => e.preventDefault());
      this.drop.addEventListener("click", (e) => {
        const row = e.target.closest("[data-i]");
        if (row) this.runDrop(Number(row.dataset.i));
      });
      this.survey = this.surveyEl();
      this.resume = h("section", "cv-resume");
      this.resume.setAttribute("aria-labelledby", "cv-resume-title");
      this.resume.hidden = true;
      const rt = h("h2", "cv-label", "Pick up where you left off");
      rt.id = "cv-resume-title";
      this.resumeList = h("div", "cv-resume-list");
      this.resume.append(rt, this.resumeList);
      this.top.append(this.heading, this.form, this.drop, this.survey, this.resume);
      // The selected card's actions (B104), drawn at screen size above it.
      this.selBar = h("div", "cv-selbar");
      this.selBar.hidden = true;
      this.selMeta = h("span", "cv-selbar-meta");
      const openB = h("button", "cv-selbar-btn", "Open");
      openB.type = "button";
      openB.addEventListener("click", () => this.selected && this.openCard(this.selected));
      this.selOpen = openB;
      const rm = h("button", "cv-selbar-btn quiet", "Remove from canvas");
      rm.type = "button";
      rm.addEventListener("click", () => this.selected && this.hooks.remove?.(this.selected));
      this.selRemove = rm;
      // B87: a copy of the page as it looks now, kept on this computer.
      const cp = h("button", "cv-selbar-btn", "Save a copy");
      cp.type = "button";
      cp.addEventListener("click", async () => {
        if (!this.selected) return;
        cp.disabled = true;
        cp.textContent = "Saving…";
        try {
          await this.hooks.copySave?.(this.selected);
        } finally {
          cp.disabled = false;
          cp.textContent = "Save a copy";
        }
      });
      this.selCopy = cp;
      // B96: where a photo, scan or recording of a document is kept.
      const ar = h("button", "cv-selbar-btn", "Archive details…");
      ar.type = "button";
      ar.title = "The archive, box, folder and page this item comes from";
      ar.addEventListener("click", () => {
        const c = this.selected && this.data?.cards.find((k) => k.id === this.selected);
        if (c) this.hooks.archiveEdit?.(c);
      });
      this.selArchive = ar;
      // B95: watch the page for changes against its newest copy.
      const wt = h("button", "cv-selbar-btn", "Watch");
      wt.type = "button";
      wt.title = "Check this page once a day against its saved copy";
      wt.addEventListener("click", async () => {
        const c = this.selected && this.data?.cards.find((k) => k.id === this.selected);
        if (c) await this.hooks.watch?.(c.id, !c.watch?.on);
      });
      this.selWatch = wt;
      // B154: a sub-point on a question.
      const ap = h("button", "cv-selbar-btn", "Add sub-point");
      ap.type = "button";
      ap.addEventListener("click", () => this.selected && this.openPointInput(this.selected));
      this.selPoint = ap;
      // B153: edit a note after it was added.
      const ed = h("button", "cv-selbar-btn", "Edit note");
      ed.type = "button";
      ed.addEventListener("click", () => {
        const c = this.selected && this.data?.cards.find((k) => k.id === this.selected);
        if (c?.kind === "note") this.openNoteEditor(c, c);
      });
      this.selEdit = ed;
      this.selBar.append(this.selMeta, openB, ed, ap, cp, wt, ar, rm);
      // Opened trail files are read only (B109): trying to change one says so.
      this.roMsg = h("div", "cv-readonly-msg", "Read only. Save as new trail to change it.");
      this.roMsg.setAttribute("role", "status");
      // Tools (B105), bottom centre: Select V, Hand H, Group G, Link L, Question Q, Note N.
      this.tool = "select";
      this.multi = new Set();
      this.toolsEl = h("div", "cv-tools");
      this.toolsEl.setAttribute("role", "toolbar");
      this.toolsEl.setAttribute("aria-label", "Canvas tools");
      for (const [id, name, key] of TOOLS) {
        const b = h("button", "cv-tool");
        b.type = "button";
        b.dataset.tool = id;
        b.title = `${name} (${key})`;
        b.setAttribute("aria-pressed", String(id === "select"));
        b.append(h("span", "", name), h("kbd", "", key));
        b.addEventListener("click", () => this.setTool(id));
        this.toolsEl.append(b);
      }
      // Several cards selected: "n selected · View in Mosaic".
      this.multiBar = h("div", "cv-multibar");
      this.multiBar.hidden = true;
      this.multiText = h("span", "");
      const mos = h("button", "cv-selbar-btn", "View in Mosaic");
      mos.type = "button";
      mos.addEventListener("click", () => this.hooks.mosaic?.([...this.multi]));
      this.multiBar.append(this.multiText, mos);
      this.draft = svg("line", { class: "cv-line you draft", x1: 0, y1: 0, x2: 0, y2: 0 });
      // Top right (B110): Replay and Share.
      const actions = h("div", "cv-actions");
      this.replayBtn = h("button", "cv-act", "Replay");
      this.replayBtn.type = "button";
      this.replayBtn.title = "Replay this trail, oldest first";
      this.replayBtn.setAttribute("aria-pressed", "false");
      this.replayBtn.addEventListener("click", () => (this.replay ? this.endReplay() : this.hooks.replay?.()));
      const share = h("button", "cv-act", "Share");
      share.type = "button";
      share.title = "Share this trail as a file";
      share.addEventListener("click", () => this.hooks.share?.());
      // B155: the resume note, where you left off (shown in the sidebar's header).
      this.resumeBtn = h("button", "cv-act", "Resume note");
      this.resumeBtn.type = "button";
      this.resumeBtn.title = "Where you left off: a note for when you come back";
      this.resumeBtn.addEventListener("click", () => this.openResume());
      actions.append(this.resumeBtn, this.replayBtn, share);
      // The search bar stays clear of these buttons (B155 made them wider).
      if (typeof ResizeObserver === "function") new ResizeObserver(() => el.style.setProperty("--cv-act-w", `${actions.offsetWidth}px`)).observe(actions);
      // Replay caption, bottom centre where the tools are (they hide during Replay).
      this.rpBar = h("div", "cv-rp");
      this.rpBar.hidden = true;
      this.rpBar.setAttribute("role", "status");
      this.rpMeta = h("div", "cv-rp-meta");
      this.rpText = h("div", "cv-rp-text");
      this.rpBar.append(this.rpMeta, this.rpText);
      this.rpBadge = h("div", "cv-rp-badge");
      this.rpBadge.hidden = true;
      el.append(this.vp, key, corner, this.top, this.selBar, this.toolsEl, this.multiBar, actions, this.rpBar);
      this.bind();
      this.bindKeys();
    }

    bind() {
      const vp = this.vp;
      // Wheel: two-finger scroll pans; pinch (ctrl-wheel) and ⌘-wheel zoom at the pointer.
      vp.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          const r = vp.getBoundingClientRect();
          if (e.ctrlKey || e.metaKey) this.setView(zoomAt(this.v, this.v.z * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top));
          else this.setView({ x: this.v.x - e.deltaX, y: this.v.y - e.deltaY, z: this.v.z });
        },
        { passive: false },
      );
      // Pointer: depends on the tool (B105). Select: drag a card to move it,
      // shift-click to select several, drag the background to pan. Hand: drag
      // pans. Group: drag a box. Link: drag from card to card. Question and
      // Note: click to place. A group's name drags the group with its cards.
      let drag = null;
      const world = (e) => {
        const r = vp.getBoundingClientRect();
        return { x: (e.clientX - r.left - this.v.x) / this.v.z, y: (e.clientY - r.top - this.v.y) / this.v.z };
      };
      vp.addEventListener("pointerdown", (e) => {
        // Media controls on a card (B114) take their own clicks.
        if (e.target.closest?.(".cv-media-ctl, video[controls], .cv-point-ctl")) return; // B154: sub-point controls too
        if (e.button !== 0 || e.target.closest(".cv-edit, .cv-menu")) return;
        this.closeMenu();
        const card = e.target.closest?.(".cv-card");
        const name = e.target.closest?.(".cv-group-name");
        const label = e.target.closest?.("[data-line]");
        if (this.replay) {
          if (card) {
            const i = this.replay.steps.findIndex((st) => st.kind === "card" && st.card === card.dataset.id);
            if (i >= 0) return this.replayGo(i);
          }
          drag = { mode: "pan", sx: e.clientX, sy: e.clientY, x: this.v.x, y: this.v.y, moved: false, replay: true };
          vp.classList.add("panning");
          vp.setPointerCapture(e.pointerId);
          return;
        }
        const tool = this.readonly ? "select" : this.tool;
        if (label && !this.readonly && tool === "select") {
          e.preventDefault();
          return this.openLabelMenu(label.dataset.line);
        }
        const grip = e.target.closest?.(".cv-resize");
        if (grip && card && !this.readonly) {
          // B124: resize from the corner.
          e.preventDefault();
          const c = this.data.cards.find((k) => k.id === card.dataset.id);
          this.clearMulti();
          this.select(c.id);
          drag = { mode: "resize", id: c.id, sx: e.clientX, sy: e.clientY, w: c.w, h: c.h, el: card, moved: false };
          vp.setPointerCapture(e.pointerId);
          return;
        }
        if (name && tool === "select" && !this.readonly) {
          const g = this.data.groups.find((k) => k.id === name.closest(".cv-group").dataset.id);
          drag = { mode: "group", id: g.id, sx: e.clientX, sy: e.clientY, gx: g.x, gy: g.y, el: name.closest(".cv-group"), moved: false };
        } else if (card && tool === "link") {
          drag = { mode: "link", from: card.dataset.id, start: world(e) };
        } else if (card && tool === "select") {
          const id = card.dataset.id;
          if (e.shiftKey) return this.toggleMulti(id);
          // B123: dragging one of several selected cards moves them all.
          if (this.multi.size > 1 && this.multi.has(id) && !this.readonly) {
            const items = [...this.multi].map((cid) => ({ id: cid, c: this.data.cards.find((k) => k.id === cid), el: this.cardsEl.querySelector(`.cv-card[data-id="${CSS.escape(cid)}"]`) })).filter((it) => it.c && it.el);
            drag = { mode: "multi", id, sx: e.clientX, sy: e.clientY, items, moved: false };
            vp.setPointerCapture(e.pointerId);
            return;
          }
          this.clearMulti();
          this.select(id);
          if (this.readonly) {
            drag = { mode: "ro", sx: e.clientX, sy: e.clientY, moved: false };
            vp.setPointerCapture(e.pointerId);
            return;
          }
          const c = this.data.cards.find((k) => k.id === id);
          drag = { mode: "card", id, sx: e.clientX, sy: e.clientY, cx: c.x, cy: c.y, el: card, moved: false };
        } else if (!card && tool === "select" && e.shiftKey && !this.readonly) {
          // B123: shift-drag on the background draws a box that selects the
          // cards whose centre is in it (added to the ones already selected).
          drag = { mode: "lasso", start: world(e), box: h("div", "cv-box cv-lasso"), sx: e.clientX, sy: e.clientY, moved: false };
          this.labelsEl.append(drag.box);
        } else if (tool === "group") {
          const p = world(e);
          drag = { mode: "box", start: p, box: h("div", "cv-box") };
          this.labelsEl.append(drag.box);
        } else if ((tool === "question" || tool === "note") && !card) {
          e.preventDefault();
          return this.openEditor(tool, world(e));
        } else if (!card || tool === "hand") {
          drag = { mode: "pan", sx: e.clientX, sy: e.clientY, x: this.v.x, y: this.v.y, moved: false };
          vp.classList.add("panning");
        }
        if (drag) vp.setPointerCapture(e.pointerId);
      });
      vp.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        if (drag.mode === "ro" && drag.moved && !drag.said) {
          drag.said = true;
          this.sayReadonly();
        } else if (drag.mode === "pan") this.setView({ x: drag.x + dx, y: drag.y + dy, z: this.v.z });
        else if (drag.mode === "card" && drag.moved) drag.el.style.transform = `translate(${drag.cx + dx / this.v.z}px, ${drag.cy + dy / this.v.z}px)`;
        else if (drag.mode === "resize" && drag.moved) {
          const sz = clampSize(drag.w + dx / this.v.z, drag.h + dy / this.v.z);
          drag.el.style.width = `${sz.w}px`;
          drag.el.style.height = `${sz.h}px`;
          drag.el.classList.toggle("big", sz.w >= BIG_W && sz.h >= BIG_H);
        } else if (drag.mode === "multi" && drag.moved) for (const it of drag.items) it.el.style.transform = `translate(${it.c.x + dx / this.v.z}px, ${it.c.y + dy / this.v.z}px)`;
        else if (drag.mode === "lasso") {
          const p = world(e), a = drag.start;
          drag.rect = { x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y) };
          Object.assign(drag.box.style, { transform: `translate(${drag.rect.x}px, ${drag.rect.y}px)`, width: `${drag.rect.w}px`, height: `${drag.rect.h}px` });
          drag.ids = this.cardsIn(drag.rect);
          for (const el of this.cardsEl.querySelectorAll(".cv-card")) el.classList.toggle("lasso", drag.ids.includes(el.dataset.id));
          drag.box.dataset.count = drag.ids.length ? `${drag.ids.length} ${drag.ids.length === 1 ? "card" : "cards"}` : "";
        }
        else if (drag.mode === "group" && drag.moved) drag.el.style.transform = `translate(${drag.gx + dx / this.v.z}px, ${drag.gy + dy / this.v.z}px)`;
        else if (drag.mode === "box") {
          const p = world(e), a = drag.start;
          drag.rect = { x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y) };
          Object.assign(drag.box.style, { transform: `translate(${drag.rect.x}px, ${drag.rect.y}px)`, width: `${drag.rect.w}px`, height: `${drag.rect.h}px` });
          const n = this.data.cards.filter((c) => c.x + c.w / 2 >= drag.rect.x && c.x + c.w / 2 <= drag.rect.x + drag.rect.w && c.y + c.h / 2 >= drag.rect.y && c.y + c.h / 2 <= drag.rect.y + drag.rect.h).length;
          drag.box.dataset.count = n ? `${n} ${n === 1 ? "card" : "cards"}` : "";
        } else if (drag.mode === "link") this.drawDraft(drag.from, world(e));
      });
      const end = async (e) => {
        const d = drag;
        drag = null;
        vp.classList.remove("panning");
        if (!d) return;
        if (d.mode === "pan" && !d.moved && d.replay) {
          // A click on the background during Replay keeps the step.
        } else if (d.mode === "pan" && !d.moved) {
          this.select(null);
          this.clearMulti();
        } else if (d.mode === "card" && d.moved) {
          const x = d.cx + (e.clientX - d.sx) / this.v.z, y = d.cy + (e.clientY - d.sy) / this.v.z;
          this.apply(await this.hooks.move?.(d.id, x, y));
        } else if (d.mode === "resize" && d.moved) {
          const sz = clampSize(d.w + (e.clientX - d.sx) / this.v.z, d.h + (e.clientY - d.sy) / this.v.z);
          this.apply(await this.hooks.resize?.(d.id, sz.w, sz.h));
        } else if (d.mode === "multi") {
          if (!d.moved) {
            // A click (no drag) on one of them selects just that card.
            this.clearMulti();
            this.select(d.id);
          } else {
            const dx = (e.clientX - d.sx) / this.v.z, dy = (e.clientY - d.sy) / this.v.z;
            this.apply(await this.hooks.moveMany?.(d.items.map((it) => ({ card: it.id, x: it.c.x + dx, y: it.c.y + dy }))));
            this.paintMulti();
          }
        } else if (d.mode === "lasso") {
          d.box.remove();
          for (const el of this.cardsEl.querySelectorAll(".cv-card.lasso")) el.classList.remove("lasso");
          if (d.ids?.length) {
            if (this.selected) this.multi.add(this.selected);
            for (const id of d.ids) this.multi.add(id);
            this.select(null);
            this.paintMulti();
          }
        } else if (d.mode === "group" && d.moved) {
          const x = d.gx + (e.clientX - d.sx) / this.v.z, y = d.gy + (e.clientY - d.sy) / this.v.z;
          this.apply(await this.hooks.groupMove?.(d.id, x, y));
        } else if (d.mode === "box") {
          d.box.remove();
          if (d.rect && (d.rect.w > 20 || d.rect.h > 20)) {
            const r = await this.hooks.group?.(d.rect);
            this.apply(r);
            if (r?.result) this.openRename(r.result.id);
          }
          this.setTool("select");
        } else if (d.mode === "link") {
          this.drawDraft(null);
          const under = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".cv-card");
          if (under && under.dataset.id !== d.from) {
            const r = await this.hooks.link?.(d.from, under.dataset.id);
            this.apply(r);
            if (r?.result) this.openLabelMenu(r.result.id);
          }
          this.setTool("select");
        }
      };
      vp.addEventListener("pointerup", end);
      vp.addEventListener("pointercancel", () => {
        if (drag?.box) drag.box.remove();
        if (drag?.mode === "resize") Object.assign(drag.el.style, { width: `${drag.w}px`, height: `${drag.h}px` });
        if (drag?.mode === "multi") for (const it of drag.items) it.el.style.transform = `translate(${it.c.x}px, ${it.c.y}px)`;
        drag = null;
        this.drawDraft(null);
      });
      vp.addEventListener("dblclick", (e) => {
        const name = e.target.closest?.(".cv-group-name");
        if (name && !this.readonly) return this.openRename(name.closest(".cv-group").dataset.id);
        // B156: a double-click on an empty part of the canvas opens a new tab card there.
        const under = document.elementFromPoint(e.clientX, e.clientY) || e.target;
        if (this.readonly || this.replay || !this.hooks.tabNew || under.closest?.(".cv-card, .cv-line-label, .cv-edit, .cv-menu, button, input, textarea")) return;
        if (this.tool !== "select" && this.tool !== "hand") return;
        e.preventDefault();
        this.openTabEditor(world(e));
      });
      // Put on canvas by dragging a timeline row here (B104).
      // B114: a Library item dragged from the Library, or image, video and
      // audio files from Finder or Explorer, become media cards where dropped.
      const mediaFiles = (dt) => [...(dt?.items || [])].some((i) => i.kind === "file" && /^(image|video|audio)\//.test(i.type));
      vp.addEventListener("dragover", (e) => {
        const types = [...e.dataTransfer.types];
        if (!types.includes("text/node-url") && !types.includes("text/node-lib") && !mediaFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      });
      vp.addEventListener("drop", (e) => {
        const url = e.dataTransfer.getData("text/node-url");
        const lib = e.dataTransfer.getData("text/node-lib");
        const files = [...(e.dataTransfer.files || [])].filter((f) => /^(image|video|audio)\//.test(f.type));
        if (!url && !lib && !files.length) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.readonly) return this.sayReadonly();
        const r = vp.getBoundingClientRect();
        const wx = (e.clientX - r.left - this.v.x) / this.v.z, wy = (e.clientY - r.top - this.v.y) / this.v.z;
        if (url) this.hooks.put?.({ url, x: wx - 130, y: wy - 100 });
        else if (lib) this.hooks.libraryPlace?.(lib, { x: wx - 150, y: wy - 120 });
        else this.hooks.libraryImport?.(files, { x: wx - 150, y: wy - 120 });
      });
      vp.addEventListener("dblclick", (e) => {
        // The viewport holds the pointer while a card is pressed, so the
        // double-click arrives on it: find the card under the pointer.
        const under = document.elementFromPoint(e.clientX, e.clientY) || e.target;
        const card = under.closest?.(".cv-card");
        if (!card || this.replay || under.closest?.(".cv-media-ctl, video[controls], .cv-resize")) return;
        const c = this.data?.cards.find((k) => k.id === card.dataset.id);
        const md = c && mediaOf(c, this.data?.trail?.id);
        // B134: a screenshot not drawn here (gone, sign-in, not drawn) opens its page at the spot.
        if (md && md.live && !md.src && c.url) return this.api?.trailOpenSpot?.(c.url, md.spot);
        if (md) return this.openViewer(c);
        if (c?.kind === "note" && !this.readonly && this.hooks.noteEdit) return this.openNoteEditor(c, c); // B153
        this.openCard(card.dataset.id);
      });
      // One video or audio card plays at a time.
      this.el.addEventListener("play", (e) => {
        for (const m of this.el.querySelectorAll("video, audio")) if (m !== e.target && !m.paused) m.pause();
      }, true);
      vp.addEventListener("keydown", (e) => {
        const step = e.shiftKey ? 240 : 60;
        const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
        if (moves[e.key] && !e.target.closest(".cv-card")) {
          e.preventDefault();
          this.setView({ x: this.v.x + moves[e.key][0], y: this.v.y + moves[e.key][1], z: this.v.z });
        } else if ((e.key === "=" || e.key === "+") && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          this.zoomCentre(this.v.z * 1.25, true);
        } else if (e.key === "-" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          this.zoomCentre(this.v.z / 1.25, true);
        } else if (e.key === "0" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          this.fit(true);
        } else if (e.key === "Enter" && e.target.closest(".cv-card")) {
          this.openCard(e.target.closest(".cv-card").dataset.id);
        } else if (e.key.toLowerCase() === "a" && (e.metaKey || e.ctrlKey) && !this.replay) {
          // B123: ⌘A selects every card on the canvas.
          e.preventDefault();
          this.selectAll();
        } else if (e.key === "Escape" && this.multi.size) {
          this.clearMulti();
        }
      });
      this.cardsEl.addEventListener("focusin", (e) => {
        const card = e.target.closest(".cv-card");
        if (card && this.selected !== card.dataset.id) this.select(card.dataset.id, { reveal: true });
      });
      // Minimap: click or drag moves the view there.
      let miniDrag = false;
      const miniGo = (e) => {
        const r = this.mini.getBoundingClientRect();
        const mm = this.miniMap();
        const p = mm.toWorld(e.clientX - r.left, e.clientY - r.top);
        const s = this.size();
        this.setView(centreOn(p.x, p.y, s.w, s.h, this.v.z));
      };
      this.mini.addEventListener("pointerdown", (e) => {
        miniDrag = true;
        this.mini.setPointerCapture(e.pointerId);
        miniGo(e);
      });
      this.mini.addEventListener("pointermove", (e) => miniDrag && miniGo(e));
      this.mini.addEventListener("pointerup", () => (miniDrag = false));
      root.addEventListener("resize", () => this.data && this.paintView());
    }

    size() {
      return { w: this.vp.clientWidth || 1, h: this.vp.clientHeight || 1 };
    }

    // ---- data ----
    // snap: the trail:get result. previews: { url: { thumb, tabId } } for open tabs.
    // seenAt: when the person last saw this trail's canvas; cards placed after
    // it are new (violet) until selected.
    show(snap, previews = {}, { seenAt = 0 } = {}) {
      if (this.replay && snap?.trail?.id !== this.data?.trail?.id) this.endReplay();
      this.seenAt = seenAt;
      const sameTrail = snap?.trail?.id && snap.trail.id === this.data?.trail?.id;
      this.data = snap;
      // Tools are off for opened files (read-only trails) (B105).
      this.readonly = Boolean(snap?.trail?.readonly);
      this.toolsEl.hidden = this.readonly || Boolean(this.replay);
      this.selRemove.hidden = this.readonly;
      this.resumeBtn.hidden = this.readonly || !this.hooks.resumeNote || !window.NodeResumeNote;
      this.resumeBtn.classList.toggle("has", Boolean(snap?.trail?.resume?.text));
      this.el.classList.toggle("readonly", this.readonly);
      this.setTool("select");
      // B123: a redraw of the same trail keeps the cards selected.
      if (sameTrail) for (const id of [...this.multi]) !snap.cards.some((c) => c.id === id && !c.removed) && this.multi.delete(id);
      else this.multi.clear();
      this.paintMulti();
      this.previews = previews || {};
      this.selected = snap?.view?.selected || null;
      this.bounds = worldBounds(snap?.cards, snap?.groups);
      this.render();
      const v = snap?.view;
      if (v && typeof v.z === "number" && (v.x || v.y || v.z !== 1)) this.setView({ x: v.x, y: v.y, z: v.z }, { save: false });
      else this.fit(false, { save: false });
      this.applyFound();
    }
    // B89: a card looked for from past trails. It stays selected through
    // the redraws that follow a trail switch (for 2 s).
    showFound(id) {
      this.found = { id, until: Date.now() + 2000 };
      this.applyFound();
    }
    applyFound() {
      const f = this.found;
      if (!f || f.until < Date.now() || !this.data?.cards.some((c) => c.id === f.id)) return;
      this.selected = null;
      this.select(f.id, { reveal: true });
      // A redraw makes new card elements: the ring goes back on.
      if (!this.cardsEl.querySelector(`.cv-card.found[data-id="${CSS.escape(f.id)}"]`)) this.flashCard(f.id);
    }

    render() {
      this.mediaUsed = new Set();
      const d = this.data || { cards: [], groups: [], lines: [] };
      const byId = new Map(d.cards.map((c) => [c.id, c]));
      this.paintEmpty();
      if (this.matches) queueMicrotask(() => this.find(this.input.value));

      // Groups.
      const gFrag = document.createDocumentFragment();
      for (const g of d.groups) {
        const el = h("div", "cv-group");
        if (g.resolved) el.classList.add("resolved");
        if (g.suggested) el.classList.add("suggested");
        el.style.transform = `translate(${g.x}px, ${g.y}px)`;
        el.style.width = `${g.w}px`;
        el.style.height = `${g.h}px`;
        el.dataset.id = g.id;
        const name = h("div", "cv-group-name", (g.label || "New group") + (g.resolved ? " · Resolved" : ""));
        el.append(name);
        // A group with two or more pages: "Mosaic · n" shows them as tiles (B107).
        const pages = d.cards.filter((c) => c.url && (c.kind === "page" || c.kind === "video") && c.x + c.w / 2 >= g.x && c.x + c.w / 2 <= g.x + g.w && c.y + c.h / 2 >= g.y && c.y + c.h / 2 <= g.y + g.h);
        if (pages.length >= 2 && !g.suggested) {
          const mb = h("button", "cv-group-mosaic", `Mosaic · ${pages.length}`);
          mb.type = "button";
          mb.title = `View this group's ${pages.length} pages at once`;
          mb.addEventListener("pointerdown", (e) => e.stopPropagation());
          mb.addEventListener("click", () => this.hooks.mosaic?.(pages.map((c) => c.id)));
          el.append(mb);
        }
        gFrag.append(el);
      }
      this.groupsEl.replaceChildren(gFrag);

      // Lines and their labels.
      const lFrag = document.createDocumentFragment();
      const labFrag = document.createDocumentFragment();
      for (const ln of d.lines) {
        const a = byId.get(ln.from), b = byId.get(ln.to);
        if (!a || !b) continue;
        const kind = ["nav", "auto", "you", "suggested"].includes(ln.kind) ? ln.kind : "auto";
        // B157: flow lines are arrows from the card a card came from.
        const fp = ln.flow ? flowEnds(a, b) : null;
        if (fp) {
          const g = svg("g", { class: `cv-ln ${kind} flow`, "data-id": ln.id });
          g.append(svg("path", { class: `cv-line ${kind} flow`, d: fp.d }), svg("polygon", { class: "cv-arrow", points: `${fp.x2},${fp.y2} ${fp.x2 - 10},${fp.y2 - 5} ${fp.x2 - 10},${fp.y2 + 5}` }));
          lFrag.append(g);
          if (ln.label || kind === "you") {
            const lab = h(kind === "you" ? "button" : "div", `cv-line-label ${kind}${ln.label ? "" : " empty"}`, ln.label ? LABEL_TEXT[ln.label] || ln.label : "");
            lab.dataset.lid = ln.id;
            lab.style.transform = `translate(${fp.mx}px, ${fp.my}px) translate(-50%, -50%)`;
            if (kind === "you") {
              lab.type = "button";
              lab.dataset.line = ln.id;
              lab.title = "Change label";
              lab.setAttribute("aria-label", ln.label ? `Link: ${ln.label}. Change label` : "Link. Add a label");
            }
            labFrag.append(lab);
          }
          continue;
        }
        const p = lineEnds(a, b, ln.kind);
        if (!p) continue;
        const g = svg("g", { class: `cv-ln ${kind}`, "data-id": ln.id });
        let x2 = p.x2, y2 = p.y2;
        if (kind === "nav" || ln.flow) {
          // Arrowhead 10 x 10 at the target end; the line stops at its base.
          const len = Math.hypot(p.x2 - p.x1, p.y2 - p.y1) || 1;
          const ux = (p.x2 - p.x1) / len, uy = (p.y2 - p.y1) / len;
          x2 = p.x2 - ux * 10;
          y2 = p.y2 - uy * 10;
          g.append(svg("polygon", { class: "cv-arrow", points: `${p.x2},${p.y2} ${x2 - uy * 5},${y2 + ux * 5} ${x2 + uy * 5},${y2 - ux * 5}` }));
        }
        g.prepend(svg("line", { class: `cv-line ${kind}`, x1: p.x1, y1: p.y1, x2, y2 }));
        if (kind === "you") g.append(svg("circle", { class: "cv-end", cx: p.x1, cy: p.y1, r: 4 }), svg("circle", { class: "cv-end", cx: p.x2, cy: p.y2, r: 4 }));
        lFrag.append(g);
        // Drawn lines: the label (or a small target where it would be) opens
        // the label menu (B105).
        if (ln.label || kind === "you") {
          const lab = h(kind === "you" ? "button" : "div", `cv-line-label ${kind}${ln.label ? "" : " empty"}`, ln.label ? LABEL_TEXT[ln.label] || ln.label : "");
          lab.dataset.lid = ln.id;
          lab.style.transform = `translate(${(p.x1 + p.x2) / 2}px, ${(p.y1 + p.y2) / 2}px) translate(-50%, -50%)`;
          if (kind === "you") {
            lab.type = "button";
            lab.dataset.line = ln.id;
            lab.title = "Change label";
            lab.setAttribute("aria-label", ln.label ? `Link: ${ln.label}. Change label` : "Link. Add a label");
          }
          labFrag.append(lab);
        }
      }
      this.lines.replaceChildren(lFrag);
      this.labelsEl.replaceChildren(labFrag);

      // Cards.
      const cFrag = document.createDocumentFragment();
      for (const c of d.cards) cFrag.append(this.cardEl(c));
      this.cardsEl.replaceChildren(cFrag);
      // Media parts of cards no longer shown are let go.
      for (const k of this.mediaEls?.keys() || []) if (!this.mediaUsed.has(k)) this.mediaEls.delete(k);
      this.paintMiniRects();
      if (this.replay) this.paintReplay();
    }

    // ---- Replay (B110, handoff spec 5) ----
    // steps: from trail:replay (core/replay.js). Runs on the real canvas:
    // cards not reached yet are faint and dashed, the current one has a violet
    // border and STEP n, NODE's lines show once both ends are shown, drawn
    // lines and groups from their own step. The canvas moves to each step.
    // Play: one step every 2.4 s, stopping at the last.
    startReplay(steps, i = 0) {
      if (!steps?.length) return false;
      this.closeMenu();
      this.clearMulti();
      this.select(null);
      this.clearSearch();
      this.replay = { steps, i: -1, playing: false };
      this.el.classList.add("replaying");
      this.toolsEl.hidden = true;
      this.replayBtn.setAttribute("aria-pressed", "true");
      this.rpBar.hidden = false;
      this.replayGo(i);
      return true;
    }
    replayGo(i, { playing = false } = {}) {
      const r = this.replay;
      if (!r) return;
      i = Math.max(0, Math.min(r.steps.length - 1, i));
      clearTimeout(this.playTimer);
      r.i = i;
      r.playing = playing && i < r.steps.length - 1;
      this.paintReplay();
      this.flyToStep(r.steps[i]);
      if (r.playing) this.playTimer = setTimeout(() => this.replay?.playing && this.replayGo(this.replay.i + 1, { playing: true }), PLAY_MS);
      this.hooks.replayChanged?.(this.replayState());
    }
    replayToggle() {
      const r = this.replay;
      if (!r) return;
      if (r.playing) {
        clearTimeout(this.playTimer);
        r.playing = false;
        this.hooks.replayChanged?.(this.replayState());
      } else this.replayGo(r.i >= r.steps.length - 1 ? 0 : r.i + 1, { playing: true });
    }
    endReplay() {
      if (!this.replay) return;
      clearTimeout(this.playTimer);
      this.replay = null;
      this.el.classList.remove("replaying");
      this.toolsEl.hidden = this.readonly;
      this.replayBtn.setAttribute("aria-pressed", "false");
      this.rpBar.hidden = true;
      this.rpBadge.hidden = true;
      for (const el of this.el.querySelectorAll(".rp-future, .rp-current")) el.classList.remove("rp-future", "rp-current");
      for (const el of this.lines.querySelectorAll(".cv-ln.rp-hidden")) el.classList.remove("rp-hidden");
      for (const el of this.labelsEl.querySelectorAll(".rp-hidden")) el.classList.remove("rp-hidden");
      this.hooks.replayChanged?.(null);
    }
    stepWhen(st) {
      return stepWhen(st);
    }
    replayState() {
      const r = this.replay;
      return r ? { steps: r.steps, i: r.i, playing: r.playing } : null;
    }
    paintReplay() {
      const r = this.replay;
      const st = r.steps[r.i];
      const cards = new Set(), drawn = new Set(), groups = new Set(), stepGroups = new Set();
      r.steps.forEach((x, k) => {
        if (x.kind === "group") stepGroups.add(x.group);
        if (k > r.i) return;
        if (x.kind === "card") cards.add(x.card);
        else if (x.kind === "link") drawn.add(x.line);
        else if (x.kind === "group") groups.add(x.group);
      });
      const current = st.kind === "card" ? st.card : null;
      for (const el of this.cardsEl.children) {
        const id = el.dataset.id;
        el.classList.toggle("rp-future", !cards.has(id));
        el.classList.toggle("rp-current", id === current);
      }
      for (const el of this.groupsEl.children) el.classList.toggle("rp-future", stepGroups.has(el.dataset.id) && !groups.has(el.dataset.id));
      const lineOn = new Map();
      for (const ln of this.data?.lines || []) lineOn.set(ln.id, ln.kind === "you" ? drawn.has(ln.id) : cards.has(ln.from) && cards.has(ln.to));
      for (const el of this.lines.children) el.classList.toggle("rp-hidden", lineOn.get(el.dataset.id) === false);
      for (const el of this.labelsEl.querySelectorAll(".cv-line-label")) el.classList.toggle("rp-hidden", lineOn.get(el.dataset.lid) === false);
      // STEP n above the current card.
      const c = current && this.data.cards.find((k) => k.id === current);
      this.rpBadge.hidden = !c;
      if (c) {
        this.rpBadge.textContent = `Step ${st.n}`;
        this.rpBadge.style.transform = `translate(${c.x}px, ${c.y - 30}px)`;
        if (this.rpBadge.parentNode !== this.labelsEl) this.labelsEl.append(this.rpBadge);
      }
      this.rpMeta.textContent = `Step ${st.n} of ${r.steps.length} · ${stepWhen(st)}`;
      this.rpText.textContent = st.caption;
    }
    flyToStep(st) {
      const d = this.data;
      if (!d || !st) return;
      let box = null;
      const byId = (id) => d.cards.find((c) => c.id === id);
      if (st.card) box = byId(st.card);
      else if (st.line) {
        const ln = d.lines.find((l) => l.id === st.line);
        const a = ln && byId(ln.from), b = ln && byId(ln.to);
        if (a && b) box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x), h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) };
      } else if (st.group) box = d.groups.find((g) => g.id === st.group);
      if (!box) return;
      const s = this.size();
      const z = Math.max(this.v.z, 0.7);
      // Leave room for the caption at the bottom.
      this.fly(centreOn(box.x + box.w / 2, box.y + box.h / 2, s.w, s.h - 120, z));
    }

    cardEl(c) {
      const el = h("div", `cv-card k-${c.kind}`);
      el.dataset.id = c.id;
      el.tabIndex = 0;
      el.setAttribute("role", "listitem");
      el.style.transform = `translate(${c.x}px, ${c.y}px)`;
      el.style.width = `${c.w}px`;
      el.style.height = `${c.h}px`;
      if (c.id === this.selected) el.classList.add("selected");
      if (this.multi?.has(c.id)) el.classList.add("multi");
      if (this.seenAt && c.placedAt > this.seenAt && c.id !== this.selected) el.classList.add("new");
      if (c.kind === "question" && c.status === "resolved") el.classList.add("resolved");
      const pv = c.url && c.kind !== "moment" ? this.previews[c.url] : null;
      if (pv) el.classList.add("open");

      const head = h("div", "cv-card-head");
      const icon = c.url && ["page", "video", "moment", "media", "capture", "tab"].includes(c.kind) ? siteIcon(c.url, "site-icon cv-site-icon") : null;
      if (icon) head.append(icon);
      const label = [c.kind === "media" ? MEDIA_LABEL[c.media] || "Media" : KIND_LABEL[c.kind] || "Card"];
      if (c.kind === "media" && c.url) label.push(hostOf(c.url));
      if (c.kind === "page" || c.kind === "video" || c.kind === "moment") label.push(hostOf(c.url));
      if (c.kind === "capture" && c.source) label.push(c.source);
      if (c.kind === "question" && (c.review === "sourced" || c.review === "verified")) label.push(c.review === "verified" ? "Verified" : "Sourced"); // B93
      if (c.mark) label.push({ read: "To read", reference: "Reference", reminder: "Reminder" }[c.mark] || ""); // B90
      if (c.kind === "question") {
        const n = (c.replies || []).length;
        label.push(c.status === "resolved" ? "Resolved" : "Open", `${n} ${n === 1 ? "reply" : "replies"}`);
      }
      if (c.kind === "report" && c.sources?.length) label.push(`${c.sources.length} sources`);
      // B156: a tab card: its site, Open or Closed, and how many pages.
      const tf = c.kind === "tab" && root.NodeTabCard ? root.NodeTabCard.face(c, c.history) : null;
      if (tf) label.push(tf.host, tf.count);
      head.append(h("span", "cv-card-kind", label.filter(Boolean).join(" · ")));
      if (tf) {
        el.classList.toggle("closed", c.closed === true);
        head.append(h("span", `cv-tab-state${c.closed ? " closed" : ""}`, tf.state));
      } else if (pv) head.append(h("span", "cv-tab-mark", "Tab"));
      el.append(head);

      const md = mediaOf(c, this.data?.trail?.id);
      if (md) {
        el.classList.add("media", `media-${md.media}`);
        el.append(this.mediaBox(c, md));
      }
      // The page's picture: live from its open tab, else the one taken when it
      // became a card (B125, on this computer only).
      const shotSrc = pv?.thumb || (!md && c.kind === "page" && c.shot?.file && this.data?.trail?.id ? `scoutlib://shot/${encodeURIComponent(this.data.trail.id)}/${encodeURIComponent(c.shot.file)}` : "");
      if (shotSrc && !md) {
        const img = h("img", "cv-shot");
        img.alt = "";
        img.decoding = "async";
        img.loading = "lazy";
        img.draggable = false;
        img.src = shotSrc;
        img.addEventListener("error", () => img.remove());
        el.append(img);
      }
      const title =
        tf ? tf.title : c.kind === "note" ? "" : c.kind === "capture" && c.quote ? `“${c.quote}”` : c.title || c.text || (c.url ? hostOf(c.url) : KIND_LABEL[c.kind]);
      // B153: a note shows its formatting and font; long ones scroll inside.
      if (c.kind === "note") el.append(noteBody(c.text, c.font));
      else el.append(h("div", "cv-card-title", title || ""));
      if (c.kind === "question" && c.points?.length) el.append(this.pointsEl(c)); // B154
      if (tf) el.append(this.tabPagesEl(c, tf)); // B156
      if (c.kind === "moment") el.append(...this.momentParts(c));
      const sub = md || c.kind === "moment" ? "" : this.cardSub(c);
      // B124: a card made bigger shows more: the excerpt even with a picture,
      // and the page's details (authors, date, source, keywords, address).
      const big = c.w >= BIG_W && c.h >= BIG_H;
      if (big) el.classList.add("big");
      if (sub && (!shotSrc || big)) el.append(h("div", "cv-card-sub", sub));
      if (big && !md) {
        const more = this.cardMore(c);
        if (more) el.append(more);
      }
      // How the page was reached (B83). NODE's own picks are marked.
      const via = c.kind === "page" && root.NodeProvenance ? root.NodeProvenance.viaText(c.via, c.played) : "";
      if (via) {
        const line = h("div", "cv-card-via", root.NodeProvenance.cap(via));
        if (root.NodeProvenance.CHOSEN_BY_NODE.has(c.via?.how) || (!c.via && c.played)) line.classList.add("node");
        el.append(line);
      }
      // B87: the newest saved copy. Opens it; says when it changed or stayed
      // with the sender.
      const copy = c.kind === "page" && c.copies?.length ? c.copies[c.copies.length - 1] : null;
      if (copy) {
        const when = copy.atText || copyText(copy.at);
        const changed = c.copies.filter((x) => x.changed).length;
        const b = h("button", "cv-card-copy cv-media-ctl", copy.changed ? `Copy changed since ${when}` : copy.here === false ? `Copy ${when} · kept by the sender` : `Copy · ${when}${c.copies.length > 1 ? ` · ${c.copies.length} copies` : ""}${changed ? ` · ${changed} changed` : ""}`);
        b.type = "button";
        b.title = `SHA-256 ${copy.sha256}${changed ? `\n${changed === 1 ? "One copy has" : `${changed} copies have`} changed since it was saved, so ${changed === 1 ? "it isn't" : "they aren't"} trusted.` : ""}`;
        if (changed) b.classList.add("changed");
        b.disabled = Boolean(copy.changed) || copy.here === false;
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          this.hooks.copyOpen?.(copy.sha256);
        });
        el.append(b);
      }
      // B96: where an offline item is kept.
      if (c.kind === "media" && c.archive) {
        const a = c.archive;
        el.append(h("div", "cv-card-archive", [a.archive, a.box && `Box ${a.box}`, a.folder && `Folder ${a.folder}`, a.page && `Page ${a.page}`].filter(Boolean).join(" · ")));
      }
      // B95: a watched page: checked once a day against its newest copy.
      if (c.kind === "page" && c.watch?.on) {
        const day = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
        const w = c.watch;
        const text = !w.at ? "Watching for changes" : w.state === "changed" ? `Changed since your copy · +${w.added || 0} −${w.removed || 0}` : w.state === "gone" ? `Page not loading · checked ${day(w.at)}` : `Unchanged · checked ${day(w.at)}`;
        const line = h(w.state === "changed" ? "button" : "div", `cv-card-watch cv-media-ctl${w.state === "changed" ? " changed" : ""}`, text);
        if (w.state === "changed") {
          line.type = "button";
          line.title = "Compare with your saved copy";
          line.addEventListener("click", (e) => {
            e.stopPropagation();
            this.hooks.watchCompare?.(c.id);
          });
        }
        el.append(line);
      }
      const foot = this.cardFoot(c);
      if (foot) el.append(h("div", "cv-card-foot", foot));
      // B124: drag the corner to resize (not in opened files or Replay).
      if (!this.readonly) {
        const grip = h("div", "cv-resize");
        grip.setAttribute("aria-hidden", "true");
        grip.title = "Drag to resize";
        el.append(grip);
      }
      el.setAttribute("aria-label", `${KIND_LABEL[c.kind] || "Card"}: ${title || ""}${tf ? `, ${tf.state.toLowerCase()}${tf.count ? `, ${tf.count}` : ""}` : pv ? ", open in a tab" : ""}`);
      return el;
    }

    // B156: a tab card's pages, newest first (the page it shows now first).
    // Clicking one opens it in the card's tab.
    tabPagesEl(c, tf) {
      const list = h("ol", "cv-tab-pages");
      list.setAttribute("aria-label", "Pages in this tab");
      tf.pages.forEach((p, i) => {
        const li = h("li", `cv-tab-page${i === 0 ? " now" : ""}`);
        const b = h("button", "cv-tab-page-btn cv-media-ctl");
        b.type = "button";
        b.title = p.url;
        b.append(siteIcon(p.url, "site-icon"), h("span", "cv-tab-page-title", p.title));
        b.addEventListener("pointerdown", (e) => e.stopPropagation());
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!this.replay) this.hooks.tabOpen?.(c.id, i === 0 ? "" : p.url);
        });
        li.append(b);
        list.append(li);
      });
      if (tf.more) list.append(h("li", "cv-tab-more", `${tf.more} more`));
      return list;
    }

    // B88: a moment's times (click to change them), the captions shown
    // during it, Play and Ask for ID.
    momentParts(c) {
      const times = h("button", "cv-moment-times cv-media-ctl", `${clockText(c.a)} – ${clockText(c.b)}`);
      times.type = "button";
      times.title = this.readonly ? "" : "Change the start and end";
      times.disabled = this.readonly;
      times.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.readonly) return;
        const input = h("input", "cv-moment-edit cv-media-ctl");
        input.value = `${clockText(c.a)}–${clockText(c.b)}`;
        input.setAttribute("aria-label", "Start and end, like 41:12–42:30");
        times.replaceWith(input);
        input.focus();
        input.select();
        let done = false;
        const finish = async (keep) => {
          if (done) return;
          done = true;
          const m = input.value.match(/^\s*([\d:.]+)\s*[–-]\s*([\d:.]+)\s*$/);
          const a = m && secsText(m[1]), b = m && secsText(m[2]);
          if (keep && m && b > a) this.apply(await this.hooks.momentTimes?.(c.id, a, b));
          else {
            if (keep) this.say("Type the start and end like 41:12–42:30.");
            input.replaceWith(times);
          }
        };
        input.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Enter") finish(true);
          if (e.key === "Escape") finish(false);
        });
        input.addEventListener("blur", () => finish(true));
      });
      const parts = [times];
      if (c.transcript) parts.push(h("div", "cv-moment-text", c.transcript));
      const acts = h("div", "cv-moment-acts cv-media-ctl");
      const play = h("button", "chip", "Play");
      play.type = "button";
      play.addEventListener("click", (e) => {
        e.stopPropagation();
        this.hooks.momentPlay?.(c.id);
      });
      const id = h("button", "chip", "Ask for ID");
      id.type = "button";
      id.disabled = this.readonly;
      if (this.readonly) id.title = "Read only. Save as new trail to change it.";
      id.addEventListener("click", async (e) => {
        e.stopPropagation();
        const out = await this.hooks.momentId?.(c.id);
        this.apply(out);
        if (out?.result?.id) this.select(out.result.id, { reveal: true });
      });
      acts.append(play, id);
      parts.push(acts);
      return parts;
    }

    surveyEl() {
      const box = h("section", "cv-survey");
      box.hidden = true;
      box.setAttribute("aria-labelledby", "cv-survey-title");
      const text = h("div", "cv-survey-text");
      const t = h("h2", "", "Help decide what NODE fixes next");
      t.id = "cv-survey-title";
      this.surveyText = h("p", "");
      text.append(h("p", "cv-survey-eyebrow", "Beta survey"), t, this.surveyText);
      const row = h("div", "cv-survey-row");
      for (const [act, label, cls] of [
        ["take", "Take survey", "primary"],
        ["later", "Later", "quiet"],
        ["never", "Don't ask again", "link"],
      ]) {
        const b = h("button", cls, label);
        b.type = "button";
        b.dataset.act = act;
        b.addEventListener("click", () => {
          box.hidden = true;
          this.api?.surveyCardAnswer?.(act);
        });
        row.append(b);
      }
      box.append(text, row);
      return box;
    }

    // Days of use when the survey is due (0: not shown).
    setSurvey(days) {
      this.survey.hidden = !(days >= 3);
      if (days >= 3) this.surveyText.textContent = `You've used NODE on ${days} days. Would you answer a short survey? About 4 minutes, anonymous.`;
    }

    // Other trails, for an empty trail: [{ id, name, mono, cards, lastAt }].
    setResume(trails) {
      this.resumeList.replaceChildren(
        ...trails.slice(0, 6).map((t) => {
          const b = h("button", "cv-resume-item");
          b.type = "button";
          b.append(h("span", "cv-mono", t.mono || ""), h("span", "cv-resume-name", t.name || "Trail"), h("span", "cv-resume-meta", `${t.cards} ${t.cards === 1 ? "card" : "cards"}`));
          b.addEventListener("click", () => this.hooks.pickTrail?.(t.id));
          return b;
        }),
      );
      this.paintEmpty();
    }

    paintEmpty() {
      const d = this.data;
      const empty = !d || (!d.cards.length && !d.groups.length);
      this.el.classList.toggle("is-empty", empty);
      this.resume.hidden = !empty || !this.resumeList.children.length;
    }

    focusSearch() {
      this.input.focus({ preventScroll: true });
    }

    selectUrl(url) {
      const c = url && this.data?.cards.find((k) => k.url === url);
      if (c) this.select(c.id, { reveal: true });
    }

    // ---- tools (B105) ----
    bindKeys() {
      document.addEventListener("keydown", (e) => {
        if (this.el.hidden || !this.el.offsetParent) return;
        const t = e.target;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        // Replay: ← → step, Space plays or pauses, Esc ends.
        if (this.replay) {
          if (e.key === " " && t?.tagName === "BUTTON") return; // the button handles it
          const i = this.replay.i;
          if (e.key === "ArrowRight") this.replayGo(i + 1);
          else if (e.key === "ArrowLeft") this.replayGo(i - 1);
          else if (e.key === " ") this.replayToggle();
          else if (e.key === "Escape") this.endReplay();
          else return;
          e.preventDefault();
          return;
        }
        const tool = { v: "select", h: "hand", g: "group", l: "link", q: "question", n: "note" }[e.key.toLowerCase()];
        if (tool && !this.readonly) {
          e.preventDefault();
          this.setTool(tool);
        } else if (e.key === "Escape") {
          if (this.closeMenu()) return;
          if (this.tool !== "select") this.setTool("select");
          else {
            this.select(null);
            this.clearMulti();
          }
        }
      });
    }
    setTool(tool) {
      this.tool = this.readonly ? "select" : tool;
      for (const b of this.toolsEl.children) b.setAttribute("aria-pressed", String(b.dataset.tool === this.tool));
      this.el.dataset.tool = this.tool;
    }
    toggleMulti(id) {
      if (!this.multi.size && this.selected && this.selected !== id) this.multi.add(this.selected);
      this.multi.has(id) ? this.multi.delete(id) : this.multi.add(id);
      this.select(null);
      this.paintMulti();
    }
    // B123: the cards whose centre is inside a rectangle (world coordinates).
    cardsIn(r) {
      return (this.data?.cards || []).filter((c) => !c.removed && c.x + c.w / 2 >= r.x && c.x + c.w / 2 <= r.x + r.w && c.y + c.h / 2 >= r.y && c.y + c.h / 2 <= r.y + r.h).map((c) => c.id);
    }
    selectAll() {
      this.multi = new Set((this.data?.cards || []).filter((c) => !c.removed).map((c) => c.id));
      this.select(null);
      this.paintMulti();
    }
    clearMulti() {
      if (!this.multi.size) return;
      this.multi.clear();
      this.paintMulti();
    }
    paintMulti() {
      for (const el of this.cardsEl.querySelectorAll(".cv-card")) el.classList.toggle("multi", this.multi.has(el.dataset.id));
      this.multiBar.hidden = this.multi.size < 2;
      this.multiText.textContent = this.readonly ? `${this.multi.size} selected` : `${this.multi.size} selected · drag one to move them`;
    }
    // A hook's result: { result, snap }. Draws the new snapshot, keeping the view.
    apply(r) {
      if (!r?.snap) {
        this.render();
        return;
      }
      this.data = r.snap;
      this.bounds = worldBounds(r.snap.cards, r.snap.groups);
      this.render();
      this.paintMulti();
      this.paintView();
    }
    toScreen(wx, wy) {
      const vp = this.vp.getBoundingClientRect(), el = this.el.getBoundingClientRect();
      return { x: vp.left - el.left + this.v.x + wx * this.v.z, y: vp.top - el.top + this.v.y + wy * this.v.z };
    }
    drawDraft(from, p) {
      if (!from) return this.draft.remove();
      const c = this.data.cards.find((k) => k.id === from);
      if (!c) return;
      Object.entries({ x1: c.x + c.w / 2, y1: c.y + c.h / 2, x2: p.x, y2: p.y }).forEach(([k, v]) => this.draft.setAttribute(k, v));
      if (!this.draft.parentNode) this.lines.append(this.draft);
    }
    closeMenu() {
      const m = this.el.querySelector(".cv-menu, .cv-edit");
      if (!m) return false;
      m.remove();
      return true;
    }
    // The label menu on a drawn line: supports, contradicts, answers, raises, samples, same source as,
    // No label, Remove link.
    openLabelMenu(lineId) {
      this.closeMenu();
      const ln = this.data.lines.find((l) => l.id === lineId);
      const a = ln && this.data.cards.find((c) => c.id === ln.from), b = ln && this.data.cards.find((c) => c.id === ln.to);
      if (!ln || !a || !b) return;
      const p = lineEnds(a, b, ln.kind) || { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
      const at = this.toScreen((p.x1 + p.x2) / 2, (p.y1 + p.y2) / 2);
      const menu = h("div", "cv-menu");
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-label", "Link label");
      const add = (text, run, cls = "") => {
        const b2 = h("button", `cv-menu-item ${cls}`, text);
        b2.type = "button";
        b2.setAttribute("role", "menuitemradio");
        b2.addEventListener("click", async () => {
          menu.remove();
          this.apply(await run());
        });
        menu.append(b2);
        return b2;
      };
      for (const [val, text] of LABELS) add(text, () => this.hooks.linkLabel?.(lineId, val)).setAttribute("aria-checked", String((ln.label || "") === val));
      add("Remove link", () => this.hooks.unlink?.(lineId), "danger");
      menu.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
      menu.addEventListener("keydown", (e) => {
        const items = [...menu.querySelectorAll("button")];
        const i = items.indexOf(document.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
        } else if (e.key === "Escape") {
          menu.remove();
          this.vp.focus();
        }
      });
      this.el.append(menu);
      menu.querySelector("button").focus();
    }
    // The name field of a group: Enter names it, Esc keeps the name it has.
    openRename(groupId) {
      this.closeMenu();
      const g = this.data.groups.find((k) => k.id === groupId);
      if (!g) return;
      const at = this.toScreen(g.x, g.y);
      const input = h("input", "cv-edit cv-edit-name");
      input.value = g.label === "New group" ? "" : g.label;
      input.placeholder = "NEW GROUP";
      input.setAttribute("aria-label", "Group name");
      input.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y - 32)}px)`;
      let done = false;
      const finish = async (keep) => {
        if (done) return;
        done = true;
        const v = input.value.trim();
        input.remove();
        if (keep && v && v !== g.label) this.apply(await this.hooks.groupRename?.(g.id, v));
        this.vp.focus({ preventScroll: true });
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      });
      input.addEventListener("blur", () => finish(true));
      this.el.append(input);
      input.focus();
    }
    // Question or Note: type where clicked. Enter adds (Shift+Enter: a new line
    // in a note), Esc cancels; empty ones are not kept.
    openEditor(kind, p) {
      this.closeMenu();
      if (kind === "note") return this.openNoteEditor(null, p); // B153
      const at = this.toScreen(p.x, p.y);
      const box = h("textarea", `cv-edit cv-edit-card k-${kind}`);
      box.placeholder = kind === "question" ? "Ask a question" : "Write a note";
      box.setAttribute("aria-label", kind === "question" ? "New question" : "New note");
      box.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
      let done = false;
      const finish = async (keep) => {
        if (done) return;
        done = true;
        const v = box.value.trim();
        box.remove();
        this.setTool("select");
        if (keep && v) this.apply(kind === "question" ? await this.hooks.question?.({ x: p.x, y: p.y, title: v }) : await this.hooks.note?.({ x: p.x, y: p.y, text: v }));
        this.vp.focus({ preventScroll: true });
      };
      box.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !(kind === "note" && e.shiftKey)) {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Escape") finish(false);
      });
      box.addEventListener("blur", () => finish(true));
      this.el.append(box);
      box.focus();
    }

    // B156: the new tab card's address field, where the person double-clicked.
    // Enter opens the address or search in a tab tied to a new card; Esc or
    // an empty field keeps nothing.
    openTabEditor(p) {
      this.closeMenu();
      const at = this.toScreen(p.x, p.y);
      const box = h("input", "cv-edit cv-edit-tab");
      box.type = "text";
      box.placeholder = "Search or enter address";
      box.setAttribute("aria-label", "New tab: search or enter address");
      box.spellcheck = false;
      box.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, -50%)`;
      let done = false;
      const finish = async (keep) => {
        if (done) return;
        done = true;
        const v = box.value.trim();
        box.remove();
        if (keep && v) this.apply(await this.hooks.tabNew?.({ x: p.x, y: p.y, text: v }));
        else this.vp.focus({ preventScroll: true });
      };
      box.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Escape") finish(false);
      });
      box.addEventListener("blur", () => finish(false));
      this.el.append(box);
      box.focus();
    }

    // ---- sub-points on a question (B154) ----
    // A checklist in the card: tick a point, make it its own question (↗),
    // or remove it (×). A point that became a question shows → and selects it.
    pointsEl(c) {
      const list = h("ul", "cv-points");
      list.setAttribute("aria-label", "Sub-points");
      const done = c.points.filter((p) => p.done).length;
      for (const p of c.points) {
        const li = h("li", `cv-point${p.done ? " done" : ""}`);
        const box = h("button", "cv-point-ctl cv-point-box");
        box.type = "button";
        box.setAttribute("role", "checkbox");
        box.setAttribute("aria-checked", String(Boolean(p.done)));
        box.setAttribute("aria-label", p.text);
        box.disabled = this.readonly || !this.hooks.point;
        box.addEventListener("click", async (e) => {
          e.stopPropagation();
          this.apply(await this.hooks.point?.(c.id, "set", { point: p.id, done: !p.done }));
        });
        const text = h("span", "cv-point-text", p.text);
        li.append(box, text);
        if (p.card && this.data?.cards.some((k) => k.id === p.card && !k.removed)) {
          const go = h("button", "cv-point-ctl cv-point-act", "→");
          go.type = "button";
          go.title = "Show its question";
          go.setAttribute("aria-label", `Show the question “${p.text}”`);
          go.addEventListener("click", (e) => {
            e.stopPropagation();
            this.select(p.card, { reveal: true });
          });
          li.append(go);
        } else if (!this.readonly && this.hooks.point) {
          const up = h("button", "cv-point-ctl cv-point-act", "↗");
          up.type = "button";
          up.title = "Make it its own question";
          up.setAttribute("aria-label", `Make “${p.text}” its own question`);
          up.addEventListener("click", async (e) => {
            e.stopPropagation();
            this.apply(await this.hooks.point?.(c.id, "question", { point: p.id }));
          });
          const rm = h("button", "cv-point-ctl cv-point-act", "×");
          rm.type = "button";
          rm.title = "Remove";
          rm.setAttribute("aria-label", `Remove “${p.text}”`);
          rm.addEventListener("click", async (e) => {
            e.stopPropagation();
            this.apply(await this.hooks.point?.(c.id, "remove", { point: p.id }));
          });
          li.append(up, rm);
        }
        list.append(li);
      }
      const wrap = h("div", "cv-points-box");
      wrap.append(h("div", "cv-points-count", `${done} of ${c.points.length} done`), list);
      return wrap;
    }
    // Type a sub-point under the question; Enter adds it and keeps the box
    // open for the next one, Esc closes.
    openPointInput(cardId) {
      const c = this.data?.cards.find((k) => k.id === cardId);
      if (!c || c.kind !== "question") return;
      this.el.querySelector(".cv-edit.k-point")?.remove();
      const at = this.toScreen(c.x, c.y + c.h);
      const input = h("input", "cv-edit k-point");
      input.type = "text";
      input.maxLength = 300;
      input.placeholder = "Add a sub-point";
      input.setAttribute("aria-label", "New sub-point");
      input.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y + 6)}px)`;
      input.style.width = `${Math.max(220, Math.round(c.w * this.v.z))}px`;
      let busy = false;
      input.addEventListener("keydown", async (e) => {
        if (e.key === "Escape") {
          input.remove();
          this.vp.focus({ preventScroll: true });
        } else if (e.key === "Enter" && !busy) {
          e.preventDefault();
          const v = input.value.trim();
          if (!v) return input.remove();
          busy = true;
          this.apply(await this.hooks.point?.(cardId, "add", { text: v }));
          busy = false;
          input.value = "";
          const nc = this.data?.cards.find((k) => k.id === cardId);
          if (nc) {
            const p2 = this.toScreen(nc.x, nc.y + nc.h);
            input.style.transform = `translate(${Math.round(p2.x)}px, ${Math.round(p2.y + 6)}px)`;
          }
          input.focus();
        }
      });
      input.addEventListener("blur", () => setTimeout(() => input.isConnected && document.activeElement !== input && input.remove(), 150));
      this.el.append(input);
      input.focus();
    }

    // B155: the resume note editor, under the top-right buttons. One box with
    // prompts to tap (none required), and an optional source to go back to.
    // ⌘Enter or Save saves; Esc cancels; Clear takes the note off the trail.
    openResume() {
      const RN = window.NodeResumeNote;
      if (!RN || this.readonly || !this.hooks.resumeNote) return;
      this.closeMenu();
      const old = this.el.querySelector(".cv-leftoff");
      if (old) return old.querySelector("textarea")?.focus();
      const cur = this.data?.trail?.resume || null;
      const box = h("div", "cv-leftoff");
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-label", "Where you left off");
      const head = h("div", "cv-leftoff-head");
      head.append(h("span", "cv-leftoff-title", "Where you left off"), h("span", "cv-leftoff-help", "Optional. One sentence is enough."));
      const prompts = h("div", "cv-leftoff-prompts");
      const area = h("textarea", "cv-leftoff-text");
      area.placeholder = RN.PLACEHOLDER;
      area.setAttribute("aria-label", "Resume note");
      area.maxLength = RN.MAX;
      area.value = cur?.text || "";
      for (const p of RN.PROMPTS) {
        const b = h("button", "cv-leftoff-prompt", p.label);
        b.type = "button";
        b.title = `Start a line: “${p.start.trim()}”`;
        b.addEventListener("mousedown", (e) => e.preventDefault());
        b.addEventListener("click", () => {
          const r = RN.addPrompt(area.value, p.id);
          area.value = r.text;
          area.setSelectionRange(r.caret, r.caret);
          area.focus();
        });
        prompts.append(b);
      }
      const srcRow = h("label", "cv-leftoff-src");
      srcRow.append(h("span", "", "Source"));
      const sel = h("select", "cv-leftoff-select");
      sel.setAttribute("aria-label", "Source to go back to");
      const list = RN.sources(this.data?.cards || []);
      sel.append(Object.assign(document.createElement("option"), { value: "", textContent: "None" }));
      for (const s of list) sel.append(Object.assign(document.createElement("option"), { value: s.card, textContent: s.title }));
      const selected = this.selected && list.find((s) => s.card === this.selected);
      sel.value = (cur?.card && list.some((s) => s.card === cur.card) && cur.card) || (!cur && selected?.card) || "";
      srcRow.append(sel);
      const foot = h("div", "cv-note-foot");
      const clear = h("button", "cv-selbar-btn quiet", "Clear");
      clear.type = "button";
      clear.hidden = !cur;
      clear.title = "Take the note off this trail (older notes stay in the timeline)";
      const cancel = h("button", "cv-selbar-btn quiet", "Cancel");
      cancel.type = "button";
      const save = h("button", "cv-selbar-btn", "Save");
      save.type = "button";
      const mod = navigator.platform.includes("Mac") ? "⌘" : "Ctrl+";
      save.title = `Save (${mod}Enter)`;
      foot.append(clear, h("span", "cv-grow"), cancel, save);
      box.append(head, prompts, area, srcRow, foot);
      let closed = false;
      const finish = async (how) => {
        if (closed) return;
        closed = true;
        box.remove();
        if (how === "save" || how === "clear") {
          const text = how === "clear" ? "" : area.value;
          const r = await this.hooks.resumeNote({ text, source: sel.value });
          if (r) this.apply(r);
          this.say(how === "clear" ? "Note cleared." : RN.clean(text) ? "Note saved. It shows when you come back to this trail." : "Nothing to save.");
        }
        this.vp.focus({ preventScroll: true });
      };
      save.addEventListener("click", () => finish(area.value.trim() ? "save" : cur ? "clear" : "cancel"));
      cancel.addEventListener("click", () => finish("cancel"));
      clear.addEventListener("click", () => finish("clear"));
      box.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish("cancel");
        } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          finish(area.value.trim() ? "save" : cur ? "clear" : "cancel");
        }
        e.stopPropagation(); // canvas keys (V, H, N…) stay off while typing
      });
      this.el.append(box);
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    }

    // B153: the note editor. A box where the note is (or was clicked) with a
    // toolbar: font (Sans, Serif, Mono), Bold, Italic, two headings, lists.
    // Enter is a new line (and continues a list); ⌘Enter or Done saves; Esc
    // cancels. card: the note being edited, or null for a new one at p.
    openNoteEditor(card, p) {
      this.closeMenu();
      this.el.querySelector(".cv-note-editor")?.remove();
      const NT = window.NodeNoteText;
      const at = this.toScreen(p.x, p.y);
      const box = h("div", "cv-note-editor");
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-label", card ? "Edit note" : "New note");
      // Kept inside the canvas: at most 520 wide, about 340 tall at first.
      const ex = Math.max(8, Math.min(at.x, this.el.clientWidth - Math.min(520, this.el.clientWidth - 16) - 8));
      const ey = Math.max(8, Math.min(at.y, this.el.clientHeight - 340));
      box.style.transform = `translate(${Math.round(ex)}px, ${Math.round(ey)}px)`;
      let font = card?.font || "sans";
      const bar = h("div", "cv-note-tools");
      bar.setAttribute("role", "toolbar");
      bar.setAttribute("aria-label", "Formatting");
      const fonts = h("div", "cv-note-fonts");
      fonts.setAttribute("role", "radiogroup");
      fonts.setAttribute("aria-label", "Font");
      const area = h("textarea", `cv-note-text f-${font}`);
      area.placeholder = "Write a note. Lines starting with # are headings, - is a list.";
      area.setAttribute("aria-label", "Note");
      area.value = card?.text || "";
      area.maxLength = NT.MAX;
      const paintFonts = () => {
        for (const b of fonts.children) b.setAttribute("aria-checked", String(b.dataset.font === font));
        area.className = `cv-note-text f-${font}`;
      };
      for (const f of NT.FONTS) {
        const b = h("button", `cv-note-font f-${f}`, NT.FONT_LABEL[f]);
        b.type = "button";
        b.dataset.font = f;
        b.setAttribute("role", "radio");
        b.addEventListener("click", () => {
          font = f;
          paintFonts();
          area.focus();
        });
        fonts.append(b);
      }
      const set = (r) => {
        area.value = r.text;
        area.setSelectionRange(r.start ?? r.caret, r.end ?? r.caret);
        area.focus();
        grow();
      };
      const tool = (label, title, fn, cls = "") => {
        const b = h("button", `cv-note-tool ${cls}`, label);
        b.type = "button";
        b.title = title;
        b.setAttribute("aria-label", title);
        b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the selection
        b.addEventListener("click", fn);
        return b;
      };
      const mod = navigator.platform.includes("Mac") ? "⌘" : "Ctrl+";
      bar.append(
        fonts,
        tool("B", `Bold (${mod}B)`, () => set(NT.wrap(area.value, area.selectionStart, area.selectionEnd, "**")), "b"),
        tool("I", `Italic (${mod}I)`, () => set(NT.wrap(area.value, area.selectionStart, area.selectionEnd, "*")), "i"),
        tool("H1", "Heading", () => set(NT.prefix(area.value, area.selectionStart, area.selectionEnd, "h1"))),
        tool("H2", "Small heading", () => set(NT.prefix(area.value, area.selectionStart, area.selectionEnd, "h2"))),
        tool("•", "Bulleted list", () => set(NT.prefix(area.value, area.selectionStart, area.selectionEnd, "ul"))),
        tool("1.", "Numbered list", () => set(NT.prefix(area.value, area.selectionStart, area.selectionEnd, "ol"))),
      );
      const foot = h("div", "cv-note-foot");
      const count = h("span", "cv-note-count");
      const cancel = h("button", "cv-selbar-btn quiet", "Cancel");
      cancel.type = "button";
      const done = h("button", "cv-selbar-btn", "Done");
      done.type = "button";
      done.title = `Save (${mod}Enter)`;
      foot.append(count, cancel, done);
      box.append(bar, area, foot);
      const grow = () => {
        area.style.height = "auto";
        area.style.height = `${Math.min(window.innerHeight * 0.6, Math.max(120, area.scrollHeight + 2))}px`;
        count.textContent = area.value.length > NT.MAX * 0.8 ? `${area.value.length.toLocaleString()} / ${NT.MAX.toLocaleString()}` : "";
      };
      let closed = false;
      const finish = async (keep) => {
        if (closed) return;
        closed = true;
        const v = area.value.trim();
        box.remove();
        this.setTool("select");
        if (keep && v) {
          if (card) {
            if (v !== card.text || font !== (card.font || "sans")) this.apply(await this.hooks.noteEdit?.(card.id, { text: v, font }));
          } else this.apply(await this.hooks.note?.({ x: p.x, y: p.y, text: v, font }));
        }
        this.vp.focus({ preventScroll: true });
      };
      area.addEventListener("input", grow);
      area.addEventListener("keydown", (e) => {
        const modKey = e.metaKey || e.ctrlKey;
        if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        } else if (e.key === "Enter" && modKey) {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Enter" && !e.shiftKey) {
          const r = NT.enter(area.value, area.selectionStart);
          if (r && area.selectionStart === area.selectionEnd) {
            e.preventDefault();
            set(r);
          }
        } else if (modKey && (e.key === "b" || e.key === "i")) {
          e.preventDefault();
          set(NT.wrap(area.value, area.selectionStart, area.selectionEnd, e.key === "b" ? "**" : "*"));
        }
      });
      cancel.addEventListener("click", () => finish(false));
      done.addEventListener("click", () => finish(true));
      // A click outside the editor keeps what was written.
      const outside = (e) => {
        if (box.contains(e.target)) return;
        document.removeEventListener("pointerdown", outside, true);
        finish(true);
      };
      setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
      this.el.append(box);
      paintFonts();
      grow();
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    }

    // ---- media cards (B114) ----
    // The media part of a card. Kept between redraws (by card and address),
    // so a video or audio card that is playing keeps playing.
    mediaBox(c, md) {
      this.mediaEls = this.mediaEls || new Map();
      const key = `${c.id}|${md.src}|${md.live || ""}`;
      this.mediaUsed?.add(key);
      const have = this.mediaEls.get(key);
      if (have) return have;
      const box = h("div", "cv-media");
      const missing = (text) => {
        box.replaceChildren(h("div", "cv-media-missing", text));
        box.classList.add("missing");
      };
      if (!md.src) missing(md.live ? LIVE_TEXT[md.live] || LIVE_TEXT.waiting : md.media === "screenshot" ? "The screenshot stayed with the sender." : !this.readonly ? "The file is on the device that added it." : "The file stayed with the sender.");
      else if (md.media === "image" || md.media === "screenshot") {
        const img = h("img", "cv-media-img");
        img.alt = c.title || "";
        img.decoding = "async";
        img.loading = "lazy";
        img.draggable = false;
        img.addEventListener("error", () => missing(c.lib || c.libraryId ? "Not in the Library any more." : "Could not load the image."));
        img.src = md.src;
        box.append(img);
      } else if (md.media === "video") {
        const v = h("video", "cv-media-video");
        v.preload = "metadata";
        v.playsInline = true;
        v.src = md.src;
        v.addEventListener("error", () => missing(c.lib ? "Not in the Library any more." : "Could not load the video."));
        const play = h("button", "cv-media-play cv-media-ctl", "Play");
        play.type = "button";
        play.setAttribute("aria-label", `Play ${c.title || "video"}`);
        play.addEventListener("click", (e) => {
          e.stopPropagation();
          v.controls = true;
          play.hidden = true;
          v.play().catch(() => {});
        });
        v.addEventListener("pointerdown", (e) => v.controls && e.stopPropagation());
        box.append(v, play);
      } else if (md.media === "audio") {
        const a = h("audio", "");
        a.preload = "metadata";
        a.src = md.src;
        const ctl = h("div", "cv-audio cv-media-ctl");
        const btn = h("button", "cv-audio-btn", "Play");
        btn.type = "button";
        btn.setAttribute("aria-label", `Play ${c.title || "audio"}`);
        const bar = h("div", "cv-audio-bar");
        const fill = h("span", "");
        bar.append(fill);
        const time = h("span", "cv-audio-time", "0:00");
        const paint = () => {
          fill.style.transform = `scaleX(${a.duration ? a.currentTime / a.duration : 0})`;
          time.textContent = a.duration ? `${clock(a.currentTime)} / ${clock(a.duration)}` : clock(a.currentTime);
          btn.textContent = a.paused ? "Play" : "Pause";
          btn.setAttribute("aria-label", `${a.paused ? "Play" : "Pause"} ${c.title || "audio"}`);
        };
        for (const ev of ["loadedmetadata", "timeupdate", "play", "pause", "ended"]) a.addEventListener(ev, paint);
        a.addEventListener("error", () => missing(c.lib ? "Not in the Library any more." : "Could not load the audio."));
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (a.paused) a.play().catch(() => {});
          else a.pause();
        });
        bar.addEventListener("pointerdown", (e) => {
          e.stopPropagation();
          const r = bar.getBoundingClientRect();
          if (a.duration) a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * a.duration;
        });
        ctl.append(btn, bar, time);
        ctl.addEventListener("pointerdown", (e) => e.stopPropagation());
        box.append(a, ctl);
      }
      // B134: a screenshot with its spot opens its page there; one drawn on
      // this device says so (or what became of the page).
      if (md.media === "screenshot" && md.spot && c.url) {
        const bar = h("div", "cv-media-spot");
        if (md.live && md.src) bar.append(h("span", `cv-live ${md.live}`, LIVE_TEXT[md.live] || ""));
        const go = h("button", "cv-media-ctl cv-spot-open", "Open here");
        go.type = "button";
        go.setAttribute("aria-label", `Open ${c.title || "the page"} where this screenshot was taken`);
        go.addEventListener("pointerdown", (e) => e.stopPropagation());
        go.addEventListener("click", (e) => {
          e.stopPropagation();
          this.api?.trailOpenSpot?.(c.url, md.spot);
        });
        bar.append(go);
        box.append(bar);
      }
      this.mediaEls.set(key, box);
      return box;
    }
    // Every video and audio card stops (leaving the canvas, opening the viewer).
    stopMedia() {
      for (const m of this.el.querySelectorAll("video, audio")) if (!m.paused) m.pause();
    }
    // The viewer: the media large over the canvas. Esc, ✕ or a click outside
    // closes it.
    openViewer(c) {
      const md = mediaOf(c, this.data?.trail?.id);
      if (!md) return;
      this.closeViewer();
      this.stopMedia();
      const back = h("div", "cv-viewer");
      back.setAttribute("role", "dialog");
      back.setAttribute("aria-modal", "true");
      back.setAttribute("aria-label", c.title || MEDIA_LABEL[md.media]);
      const panel = h("div", "cv-viewer-panel");
      const top = h("div", "cv-viewer-top");
      top.append(h("span", "cv-card-kind", [MEDIA_LABEL[md.media], c.url ? hostOf(c.url) : ""].filter(Boolean).join(" · ")));
      const x = h("button", "cv-viewer-close", "✕");
      x.type = "button";
      x.setAttribute("aria-label", "Close");
      x.addEventListener("click", () => this.closeViewer());
      top.append(x);
      let body;
      if (!md.src) body = h("div", "cv-media-missing", "The file stayed with the sender.");
      else if (md.media === "video") {
        body = h("video", "cv-viewer-media");
        body.controls = true;
        body.autoplay = true;
        body.src = md.src;
      } else if (md.media === "audio") {
        body = h("audio", "cv-viewer-audio");
        body.controls = true;
        body.autoplay = true;
        body.src = md.src;
      } else {
        body = h("img", "cv-viewer-media");
        body.alt = c.title || "";
        body.src = md.src;
      }
      const foot = h("div", "cv-viewer-foot");
      foot.append(h("span", "cv-viewer-title", c.title || ""));
      if (c.url) {
        const go = h("button", "cv-viewer-link", "Open the page it came from");
        go.type = "button";
        go.addEventListener("click", () => {
          this.closeViewer();
          this.hooks.open?.({ ...c, kind: "page" }, null);
        });
        foot.append(go);
      }
      panel.append(top, body, foot);
      back.append(panel);
      back.addEventListener("pointerdown", (e) => e.target === back && this.closeViewer());
      back.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          this.closeViewer();
        }
      });
      this.viewer = back;
      this.el.append(back);
      x.focus();
    }
    closeViewer() {
      if (!this.viewer) return;
      for (const m of this.viewer.querySelectorAll("video, audio")) m.pause();
      this.viewer.remove();
      this.viewer = null;
      this.vp.focus?.();
    }

    // B124: details shown on a big page card.
    cardMore(c) {
      if (!["page", "video", "search", "report"].includes(c.kind)) return null;
      const rows = [];
      const ci = c.cite || {};
      const who = (ci.authors || []).map((a) => (typeof a === "string" ? a : [a.given, a.family].filter(Boolean).join(" ") || a.literal || "")).filter(Boolean);
      if (who.length) rows.push(["By", who.slice(0, 4).join(", ") + (who.length > 4 ? ` and ${who.length - 4} more` : "")]);
      const src = [ci.container, ci.publisher].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" · ");
      if (src) rows.push(["In", src]);
      if (ci.date) rows.push(["Date", String(ci.date)]);
      if (ci.doi) rows.push(["DOI", ci.doi]);
      if (c.keywords?.length) rows.push(["Keywords", c.keywords.slice(0, 10).join(" · ")]);
      if (c.url) rows.push(["Address", c.url]);
      if (!rows.length) return null;
      const box = h("dl", "cv-card-more");
      for (const [k, v] of rows) box.append(h("dt", "", k), h("dd", "", v));
      return box;
    }
    cardSub(c) {
      if (c.kind === "question") {
        if (c.conclusion) return c.conclusion;
        const last = (c.replies || []).at(-1);
        return last ? `${last.by ? last.by + ": " : ""}${last.text || ""}` : "No replies yet.";
      }
      if (c.excerpt) return c.excerpt;
      return "";
    }

    // ---- search bar (B106) ----
    find(q) {
      const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
      const text = (c) => [c.title, c.text, c.quote, c.excerpt, c.url, c.query, ...(c.keywords || []), c.conclusion].filter(Boolean).join(" ").toLowerCase();
      this.matches = words.length ? new Set((this.data?.cards || []).filter((c) => words.every((w) => text(c).includes(w))).map((c) => c.id)) : null;
      for (const el of this.cardsEl.querySelectorAll(".cv-card")) {
        el.classList.toggle("dim", Boolean(this.matches) && !this.matches.has(el.dataset.id));
        el.classList.toggle("match", Boolean(this.matches?.has(el.dataset.id)));
      }
      this.el.classList.toggle("finding", Boolean(this.matches));
      const v = String(q || "").trim();
      this.dropRows = [];
      if (v) {
        if (looksLikeAddress(v)) this.dropRows.push({ act: "open", text: `Open ${v}` });
        else {
          this.dropRows.push({ act: "search", text: `Search the web: ${v}`, meta: "Adds a search card" });
          this.dropRows.push({ act: "ask", text: `Ask about this trail: ${v}` });
          this.dropRows.push({ act: "private", text: `Private search: ${v}`, meta: "Not in any trail" });
          this.findInTrails(v);
        }
      }
      this.paintDrop();
    }
    // B89: things in past trails that match, under the other choices.
    async findInTrails(v) {
      if (!this.hooks.recall || v.length < 2) return;
      const seq = (this.recallSeq = (this.recallSeq || 0) + 1);
      let found = [];
      try {
        found = (await this.hooks.recall(v)) || [];
      } catch (_) {}
      if (seq !== this.recallSeq || this.input.value.trim() !== v) return;
      for (const r of found) this.dropRows.push({ act: "recall", text: r.title || r.url || "Untitled", meta: r.why, item: r, head: !this.dropRows.some((x) => x.act === "recall") });
      this.paintDrop();
    }
    // A short ring around a card that was looked for (B89).
    flashCard(id) {
      const el = this.cardsEl.querySelector(`.cv-card[data-id="${CSS.escape(id)}"]`);
      if (!el) return;
      el.classList.remove("found");
      void el.offsetWidth;
      el.classList.add("found");
      setTimeout(() => el.classList.remove("found"), 2200);
    }
    paintDrop() {
      const n = this.matches ? this.matches.size : null;
      this.drop.replaceChildren(
        ...this.dropRows.map((r, i) => {
          const row = h("div", "cv-drop-row" + (i === this.dropSel ? " sel" : ""));
          row.setAttribute("role", "option");
          row.setAttribute("aria-selected", String(i === this.dropSel));
          row.dataset.i = i;
          row.id = `cv-drop-${i}`;
          row.append(h("span", "nm", r.text), h("span", "k", i === this.dropSel && r.act !== "recall" ? "↵" : r.meta || ""));
          if (r.act === "recall") row.classList.add("recall");
          if (!r.head) return row;
          // The first result from past trails comes under a heading.
          const wrap = document.createDocumentFragment();
          wrap.append(h("div", "cv-drop-head", "In your trails"), row);
          return wrap;
        }),
      );
      if (n !== null) this.drop.append(h("div", "cv-drop-meta", n === 1 ? "1 card on this trail matches" : `${n} cards on this trail match`));
      this.drop.hidden = !this.dropRows.length;
      this.input.setAttribute("aria-expanded", String(!this.drop.hidden));
      if (this.dropRows.length) this.input.setAttribute("aria-activedescendant", `cv-drop-${this.dropSel}`);
      else this.input.removeAttribute("aria-activedescendant");
    }
    runDrop(i) {
      const v = this.input.value.trim();
      const r = this.dropRows?.[i];
      if (!v || !r) return;
      this.clearSearch();
      if (r.act === "recall") return this.hooks.goRecall?.(r.item);
      if (this.readonly && r.act !== "private") return this.sayReadonly();
      if (r.act === "open") this.hooks.search?.(v);
      else if (r.act === "search") this.hooks.webSearch?.(v);
      else if (r.act === "ask") this.hooks.ask?.(v);
      else if (r.act === "private") this.hooks.privateSearch?.(v);
    }
    clearSearch() {
      this.input.value = "";
      this.dropRows = [];
      this.find("");
    }

    cardFoot(c) {
      if (c.kind === "search") return "Open results from Brave";
      if (c.kind === "page" || c.kind === "video") return (c.keywords || []).slice(0, 4).join(" · ");
      if (c.kind === "note" && c.author) return `— ${c.author}`;
      if (c.kind === "question" && c.by) return c.by;
      return "";
    }

    // ---- view ----
    setView(v, { save = true } = {}) {
      this.stopFly();
      this.v = { x: v.x, y: v.y, z: clampZ(v.z) };
      this.paintView();
      if (save) this.saveSoon();
    }

    paintView() {
      const v = this.v;
      // Promote the layer while it moves; drop the hint once it settles so
      // text is drawn sharp at the new zoom.
      this.layer.classList.add("moving");
      clearTimeout(this.settleTimer);
      this.settleTimer = setTimeout(() => this.layer.classList.remove("moving"), 160);
      this.layer.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
      const g = gridFor(v, reducedMotion() ? 1 : DOT_DEPTH);
      if (g.gap !== this.gridGap) {
        this.gridGap = g.gap;
        this.grid.style.backgroundSize = `${g.gap}px ${g.gap}px`;
        this.grid.style.width = `calc(100% + ${g.gap * 2}px)`;
        this.grid.style.height = `calc(100% + ${g.gap * 2}px)`;
      }
      this.grid.style.transform = `translate(${g.ox - g.gap}px, ${g.oy - g.gap}px)`;
      const pct = `${Math.round(v.z * 100)}%`;
      if (this.zoomLabel.textContent !== pct) this.zoomLabel.textContent = pct;
      this.el.dataset.zoom = String(Math.round(v.z * 100));
      this.paintMiniSeen();
      this.paintSelBar();
    }

    say(text) {
      this.roMsg.textContent = text;
      this.sayShow();
    }
    sayReadonly() {
      this.roMsg.textContent = "Read only. Save as new trail to change it.";
      this.sayShow();
    }
    sayShow() {
      if (!this.roMsg.isConnected) this.el.append(this.roMsg);
      this.roMsg.classList.add("on");
      clearTimeout(this.roTimer);
      this.roTimer = setTimeout(() => this.roMsg.classList.remove("on"), 2400);
    }
    paintSelBar() {
      const c = this.selected && this.data?.cards.find((k) => k.id === this.selected);
      this.selBar.hidden = !c;
      if (!c) return;
      this.selMeta.textContent = c.url ? hostOf(c.url) : KIND_LABEL[c.kind] || "";
      this.selOpen.hidden = !c.url;
      this.selCopy.hidden = this.readonly || c.kind !== "page" || !this.hooks.copySave;
      this.selArchive.hidden = this.readonly || c.kind !== "media" || !this.hooks.archiveEdit;
      this.selPoint.hidden = this.readonly || c.kind !== "question" || !this.hooks.point;
      this.selEdit.hidden = this.readonly || c.kind !== "note" || !this.hooks.noteEdit;
      const copyHere = c.kind === "page" && c.copies?.length && c.copies.at(-1).here !== false;
      this.selWatch.hidden = this.readonly || !copyHere || !this.hooks.watch;
      this.selWatch.textContent = c.watch?.on ? "Stop watching" : "Watch";
      const vp = this.vp.getBoundingClientRect(), el = this.el.getBoundingClientRect();
      const x = vp.left - el.left + this.v.x + c.x * this.v.z;
      const y = vp.top - el.top + this.v.y + c.y * this.v.z - 8;
      this.selBar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translateY(-100%)`;
    }

    zoomCentre(z, animate) {
      const s = this.size();
      const to = zoomAt(this.v, z, s.w / 2, s.h / 2);
      animate ? this.fly(to) : this.setView(to);
    }

    fit(animate, opts) {
      const s = this.size();
      const to = fitView(this.bounds, s.w, s.h);
      animate ? this.fly(to) : this.setView(to, opts);
    }

    // Fly-to: 320 ms, interpolated each frame (transform only). Reduced motion: jump.
    fly(to) {
      if (reducedMotion()) return this.setView(to);
      this.stopFly();
      const from = { ...this.v };
      const t0 = performance.now();
      const ease = (t) => 1 - Math.pow(1 - t, 3);
      const step = (now) => {
        const t = Math.min(1, (now - t0) / FLY_MS);
        const e = ease(t);
        // Zoom moves in log space so the speed looks even.
        const z = Math.exp(Math.log(from.z) + (Math.log(to.z) - Math.log(from.z)) * e);
        this.v = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, z };
        this.paintView();
        if (t < 1) this.flyRaf = requestAnimationFrame(step);
        else {
          this.flyRaf = 0;
          this.v = { ...to };
          this.paintView();
          this.saveSoon();
        }
      };
      this.flyRaf = requestAnimationFrame(step);
    }

    stopFly() {
      if (this.flyRaf) cancelAnimationFrame(this.flyRaf);
      this.flyRaf = 0;
    }

    saveSoon() {
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.api?.trailView?.({ x: Math.round(this.v.x), y: Math.round(this.v.y), z: Math.round(this.v.z * 1000) / 1000, selected: this.selected }), 400);
    }

    // ---- selection and opening ----
    select(id, { reveal = false } = {}) {
      if (this.selected === id) return;
      this.cardsEl.querySelector(".cv-card.selected")?.classList.remove("selected");
      this.selected = id || null;
      const el = id && this.cardsEl.querySelector(`.cv-card[data-id="${CSS.escape(id)}"]`);
      if (el) el.classList.add("selected");
      el?.classList.remove("new");
      this.paintSelBar();
      if (reveal && el) {
        const c = this.data.cards.find((k) => k.id === id);
        const s = this.size();
        const sx = this.v.x + c.x * this.v.z, sy = this.v.y + c.y * this.v.z;
        if (sx < 0 || sy < 0 || sx + c.w * this.v.z > s.w || sy + c.h * this.v.z > s.h) this.fly(centreOn(c.x + c.w / 2, c.y + c.h / 2, s.w, s.h, this.v.z));
      }
      this.saveSoon();
    }

    openCard(id) {
      const c = this.data?.cards.find((k) => k.id === id);
      if (c?.kind === "tab") return this.hooks.tabOpen?.(c.id, ""); // B156: its tab, or reopens it
      if (!c?.url) return;
      this.hooks.open?.(c, this.previews[c.url] || null);
    }

    // ---- minimap ----
    miniMap() {
      const s = this.size();
      return minimap(this.bounds, this.v, s.w, s.h);
    }

    paintMiniRects() {
      const mm = this.miniMap();
      const frag = document.createDocumentFragment();
      const d = this.data || { cards: [], groups: [] };
      const put = (r, cls) => {
        const p = mm.map(r);
        const el = h("div", cls);
        el.style.transform = `translate(${p.x}px, ${p.y}px)`;
        el.style.width = `${Math.max(1, p.w)}px`;
        el.style.height = `${Math.max(1, p.h)}px`;
        frag.append(el);
      };
      for (const g of d.groups) put(g, g.suggested ? "cv-mini-group suggested" : "cv-mini-group");
      for (const c of d.cards) put(c, "cv-mini-card");
      this.miniRects.replaceChildren(frag);
    }

    paintMiniSeen() {
      const p = this.miniMap().seen;
      const s = this.miniSeen.style;
      s.transform = `translate(${p.x}px, ${p.y}px)`;
      s.width = `${p.w}px`;
      s.height = `${p.h}px`;
    }
  }

  root.TrailCanvas = TrailCanvas;
  root.TrailCanvasHelpers = helpers;
})(typeof window !== "undefined" ? window : globalThis);
