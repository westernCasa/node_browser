// Trail sharing (B82, docs/19-trail-sharing.md): a trail as one Markdown file
// that people and AI can read and edit ("<name>.trail.md"), reading it back,
// and merging an incoming trail into one of your own, the way Git merges.
//
// Pure JavaScript with no dependencies, so it also runs in the phone app.
//
// The trail object used here:
//   { id, name, about, pins: [], tags: [],
//     threads: [{ id, title, status: "open"|"resolved", conclusion, tags: [], pages: [url], by, at, replies: [Reply] }],
//     pages:   [{ id, url, title, firstAt, lastAt, keywords: [], tags: [], notes: [{ id, by, at, text }] }],
//     reports: [{ id, title, by, at, text }],
//     extra:   [text]  (text in a file that NODE did not recognize; kept, never lost) }
//   Reply: { id, by, at, text, replies: [Reply] }

const { isSensitiveUrl } = require("./urls");
const { spotLine, parseSpotLine } = require("./spot");
const Cite = require("./citations");
const Prov = require("./provenance");
const NoteText = require("./note-text");

const FORMAT = 1;
const ADDED_IN_FILE = "Added in the file";

// ---- Ids ----
function randomId() {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}
// A stable id for an item that came without one (written into the file by a
// person or an AI), so merging the same file twice adds it only once.
function hashId(...parts) {
  let h = 0x811c9dc5;
  const s = parts.join("\u0001");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return "h" + h.toString(36);
}

// ---- Addresses ----
// Query parameters that carry private tokens or tracking are removed before a
// trail leaves the computer, and before pages are matched in a merge.
const PRIVATE_PARAM = /^(token|access_token|id_token|refresh_token|auth|authorization|key|api_?key|secret|password|pass|pwd|session|sessionid|sid|code|otp|sig|signature|ticket|jwt)$/i;
const TRACKING_PARAM = /^(utm_[a-z]+|fbclid|gclid|dclid|msclkid|mc_eid|mc_cid|igshid|yclid|_hsenc|_hsmi|ref_src)$/i;
function cleanUrl(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return null;
    for (const k of [...u.searchParams.keys()]) if (PRIVATE_PARAM.test(k) || TRACKING_PARAM.test(k)) u.searchParams.delete(k);
    u.hash = /^#?(access_token|id_token|token)=/i.test(u.hash) ? "" : u.hash;
    u.username = "";
    u.password = "";
    return u.toString();
  } catch {
    return null;
  }
}
const pageKey = (url) => {
  const c = cleanUrl(url);
  return c ? c.replace(/\/$/, "").replace(/^http:/, "https:").replace(/\/\/www\./, "//") : null;
};

// ---- From a saved research session ----
// opts.pages: the urls to include (the sender's ticks); default all.
function fromSession(session, { by = "", pages = null, reports = [], includeTabs = [] } = {}) {
  const keep = pages ? new Set(pages) : null;
  const pageRows = (session.trail || [])
    .filter((r) => !isSensitiveUrl(r.url) && (!keep || keep.has(r.url)))
    .map((r) => ({ id: r.id || hashId("page", pageKey(r.url) || r.url), url: cleanUrl(r.url), title: r.title || r.url, firstAt: r.firstAt || 0, lastAt: r.lastAt || 0, keywords: r.keywords || [], tags: r.tags || [], notes: (r.notes || []).map((n) => ({ ...n })) }))
    .filter((r) => r.url);
  // A page left out of the export is left out of threads' page links too.
  const threadPage = (u) => !isSensitiveUrl(u) && (!keep || keep.has(u));
  const threads = (session.threadList || []).map((t) => ({ ...t, pages: (t.pages || []).filter(threadPage).map(cleanUrl).filter(Boolean), replies: cloneReplies(t.replies) }));
  return {
    id: session.id,
    name: session.name,
    about: session.about || "",
    pins: [...(session.pins || [])],
    tags: [...(session.tags || [])],
    threads,
    pages: pageRows,
    reports: reports.map((r) => ({ id: r.id || hashId("report", r.title, r.at), title: r.title, by: r.by || by, at: r.at || 0, text: String(r.text || "") })),
    tabs: includeTabs.map(cleanUrl).filter((u) => u && !isSensitiveUrl(u)),
    extra: [],
  };
}
const cloneReplies = (list) => (list || []).map((r) => ({ ...r, replies: cloneReplies(r.replies) }));

// ---- Writing ----
const day = (ms) => (ms && Number.isFinite(new Date(ms).getTime()) ? new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "");
const idTag = (id) => (id ? ` <!-- id:${id} -->` : "");
const esc = (t) => String(t || "").replace(/\r?\n+/g, " ").trim();
const linkText = (t) => esc(t).replace(/([\[\]])/g, "\\$1");
const yamlStr = (v) => (/^[\w .@:+\-/]*$/.test(v) && !/^\s|\s$/.test(v) && v !== "" ? v : JSON.stringify(v));
const yamlList = (a) => `[${(a || []).map((v) => yamlStr(String(v))).join(", ")}]`;

function toMarkdown(trail, { by = "", at = Date.now() } = {}) {
  const L = [];
  L.push("---", `node-trail: ${FORMAT}`, `id: ${yamlStr(trail.id || randomId())}`, `name: ${yamlStr(esc(trail.name) || "Trail")}`);
  if (by) L.push(`exported-by: ${yamlStr(esc(by))}`);
  L.push(`exported-at: ${new Date(at).toISOString()}`);
  if (trail.pins?.length) L.push(`pins: ${yamlList(trail.pins)}`);
  if (trail.tags?.length) L.push(`tags: ${yamlList(trail.tags)}`);
  if (trail.tabs?.length) L.push(`open-tabs: ${yamlList(trail.tabs)}`);
  L.push("---", `# ${esc(trail.name) || "Trail"}`, "");
  if (trail.about) L.push(esc(trail.about), "");
  L.push("This is a NODE trail. Open it in NODE (Menu → Trail → Open Shared Trail) to read it there or merge it into one of your trails. You can also add replies or pages here by hand, in the same form.", "");

  L.push("## Threads", "");
  if (!trail.threads?.length) L.push("No threads yet.", "");
  for (const t of trail.threads || []) {
    L.push(`### ${esc(t.title)}${idTag(t.id)}`);
    L.push(`Status: ${t.status === "resolved" ? "resolved" : "open"}${t.tags?.length ? ` · Tags: ${t.tags.map(esc).join(", ")}` : ""}${t.by ? ` · Started by: ${esc(t.by)}` : ""}${t.at ? ` · ${day(t.at)}` : ""}`);
    if (t.conclusion) L.push(`Conclusion: ${esc(t.conclusion)}`);
    if (t.pages?.length) L.push(`Pages: ${t.pages.map((u) => `<${u}>`).join(", ")}`);
    L.push("");
    const walk = (list, depth) => {
      for (const r of list || []) {
        L.push(`${"  ".repeat(depth)}- **${esc(r.by) || "Someone"}** · ${day(r.at)}: ${esc(r.text)}${idTag(r.id)}`);
        walk(r.replies, depth + 1);
      }
    };
    walk(t.replies, 0);
    if (t.replies?.length) L.push("");
  }

  L.push("## Pages", "");
  if (!trail.pages?.length) L.push("No pages.", "");
  for (const p of trail.pages || []) {
    L.push(`- [${linkText(p.title || p.url)}](${p.url})${idTag(p.id)}`);
    const read = p.firstAt ? `Read: ${day(p.firstAt).slice(0, 10)}${p.lastAt && day(p.lastAt).slice(0, 10) !== day(p.firstAt).slice(0, 10) ? ` to ${day(p.lastAt).slice(0, 10)}` : ""}` : "";
    const facts = [read, p.keywords?.length ? `Keywords: ${p.keywords.map(esc).join(", ")}` : "", p.tags?.length ? `Tags: ${p.tags.map(esc).join(", ")}` : ""].filter(Boolean);
    if (facts.length) L.push(`  - ${facts.join(" · ")}`);
    for (const n of p.notes || []) L.push(`  - Note: **${esc(n.by) || "Someone"}** · ${day(n.at)}: ${esc(n.text)}${idTag(n.id)}`);
  }
  L.push("");

  if (trail.reports?.length) {
    L.push("## Reports", "");
    for (const r of trail.reports) {
      L.push(`### ${esc(r.title) || "Report"}${idTag(r.id)}`);
      if (r.by || r.at) L.push(`By **${esc(r.by) || "Someone"}** · ${day(r.at)}`);
      L.push("");
      // Report text keeps its own Markdown, with its headings moved below ###.
      L.push(String(r.text || "").trim().replace(/^(#{1,3}) /gm, "#### "), "");
    }
  }
  for (const x of trail.extra || []) L.push(x, "");
  return L.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

// ---- Reading ----
function parseYaml(lines) {
  const out = {};
  for (const line of lines) {
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (/^\[.*\]$/.test(v)) {
      v = v
        .slice(1, -1)
        .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => (/^".*"$/.test(x) ? JSON.parse(x) : x));
    } else if (/^".*"$/.test(v)) {
      try {
        v = JSON.parse(v);
      } catch {}
    }
    out[m[1]] = v;
  }
  return out;
}
const takeId = (s) => {
  const m = String(s).match(/<!--\s*id:([\w-]+)\s*-->\s*$/);
  return { id: m ? m[1] : "", text: m ? s.slice(0, m.index).trimEnd() : String(s).trimEnd() };
};
const parseDay = (s) => {
  const t = Date.parse(String(s || "").replace(" UTC", "Z").replace(" ", "T"));
  return Number.isNaN(t) ? 0 : t;
};
const splitList = (s) =>
  String(s || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const unescLink = (t) => String(t).replace(/\\([\[\]])/g, "$1");

function isTrailFile(text) {
  return /^\s*---\s*\n[\s\S]*?\bnode-trail:\s*\d+/.test(String(text || ""));
}

function fromMarkdown(text) {
  const src = String(text || "").replace(/\r\n?/g, "\n");
  if (!isTrailFile(src)) throw new Error("This is not a NODE trail file: it has no \"node-trail\" line at the top.");
  const end = src.indexOf("\n---", 4);
  const front = parseYaml(src.slice(src.indexOf("---") + 3, end).split("\n"));
  if (Number(front["node-trail"]) > FORMAT) throw new Error(`This trail file was made by a newer NODE (format ${front["node-trail"]}). Update NODE to open it.`);
  const body = src.slice(src.indexOf("\n", end + 1) + 1).split("\n");
  const trail = {
    id: String(front.id || ""),
    name: String(front.name || "Shared trail"),
    exportedBy: String(front["exported-by"] || ""),
    exportedAt: Date.parse(front["exported-at"] || "") || 0,
    pins: Array.isArray(front.pins) ? front.pins.map(String) : [],
    tags: Array.isArray(front.tags) ? front.tags.map(String) : [],
    tabs: Array.isArray(front["open-tabs"]) ? front["open-tabs"].map(String) : [],
    about: "",
    threads: [],
    pages: [],
    reports: [],
    extra: [],
  };
  let section = "intro";
  let thread = null;
  let page = null;
  let report = null;
  const stack = []; // [{ depth, reply }] for nested replies
  const extraBuf = [];
  const flushExtra = () => {
    const t = extraBuf.join("\n").trim();
    if (t) trail.extra.push(t);
    extraBuf.length = 0;
  };
  const author = (s) => {
    // "**Author** · 2026-10-27 14:02 UTC: text" (the date is optional).
    const m = s.match(/^\*\*(.+?)\*\*\s*(?:·\s*(\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?(?:\s*UTC|Z)?)?)?\s*:\s*([\s\S]*)$/);
    return m ? { by: m[1].trim(), at: parseDay(m[2]), text: m[3].trim() } : { by: ADDED_IN_FILE, at: 0, text: s.trim() };
  };

  for (const raw of body) {
    const line = raw.replace(/\s+$/, "");
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2 && !line.startsWith("###")) {
      flushExtra();
      const name = h2[1].trim().toLowerCase();
      section = name === "threads" ? "threads" : name === "pages" ? "pages" : name === "reports" ? "reports" : "other";
      thread = page = report = null;
      stack.length = 0;
      if (section === "other") extraBuf.push(line);
      continue;
    }
    if (section === "intro") {
      if (/^#\s/.test(line) || /^This is a NODE trail\./.test(line) || !line.trim()) continue;
      trail.about = trail.about ? `${trail.about} ${line.trim()}` : line.trim();
      continue;
    }
    if (section === "other") {
      extraBuf.push(line);
      continue;
    }
    if (section === "threads") {
      const h3 = line.match(/^###\s+(.+)$/);
      if (h3) {
        const { id, text } = takeId(h3[1]);
        thread = { id: id || hashId("thread", text), title: text.trim(), status: "open", conclusion: "", tags: [], pages: [], by: "", at: 0, replies: [] };
        trail.threads.push(thread);
        stack.length = 0;
        continue;
      }
      if (!thread || !line.trim() || /^No threads yet\.$/.test(line)) continue;
      const status = line.match(/^Status:\s*(.+)$/i);
      if (status) {
        for (const part of status[1].split("·").map((x) => x.trim())) {
          if (/^resolved$/i.test(part)) thread.status = "resolved";
          else if (/^open$/i.test(part)) thread.status = "open";
          else if (/^tags:/i.test(part)) thread.tags = splitList(part.replace(/^tags:/i, ""));
          else if (/^started by:/i.test(part)) thread.by = part.replace(/^started by:/i, "").trim();
          else if (parseDay(part)) thread.at = parseDay(part);
        }
        continue;
      }
      const concl = line.match(/^Conclusion:\s*(.*)$/i);
      if (concl) {
        thread.conclusion = concl[1].trim();
        continue;
      }
      const pages = line.match(/^Pages:\s*(.*)$/i);
      if (pages) {
        thread.pages = [...pages[1].matchAll(/<([^>]+)>|\((https?:[^)\s]+)\)/g)].map((m) => cleanUrl(m[1] || m[2])).filter(Boolean);
        continue;
      }
      const item = line.match(/^(\s*)[-*]\s+(.*)$/);
      if (item) {
        const depth = Math.floor(item[1].replace(/\t/g, "  ").length / 2);
        const { id, text } = takeId(item[2]);
        const a = author(text);
        while (stack.length && stack.at(-1).depth >= depth) stack.pop();
        const parent = stack.at(-1)?.reply;
        const reply = { id: id || hashId("reply", thread.id, parent?.id || "", a.by, a.text), by: a.by, at: a.at, text: a.text, replies: [] };
        (parent ? parent.replies : thread.replies).push(reply);
        stack.push({ depth, reply });
        continue;
      }
      // A continuation line of the last reply, or free text under a thread.
      const last = stack.at(-1)?.reply;
      if (last) last.text = `${last.text} ${line.trim()}`;
      else thread.replies.push({ id: hashId("reply", thread.id, "", ADDED_IN_FILE, line.trim()), by: ADDED_IN_FILE, at: 0, text: line.trim(), replies: [] });
      continue;
    }
    if (section === "pages") {
      if (!line.trim() || /^No pages\.$/.test(line)) continue;
      const top = line.match(/^[-*]\s+(.*)$/);
      if (top) {
        const { id, text } = takeId(top[1]);
        const link = text.match(/^\[((?:\\.|[^\]])*)\]\(([^)\s]+)\)/) || text.match(/^<?(https?:\/\/[^>\s]+)>?/);
        const url = cleanUrl(link ? link[2] || link[1] : "");
        if (!url) {
          trail.extra.push(line);
          page = null;
          continue;
        }
        page = { id: id || hashId("page", pageKey(url)), url, title: link[2] ? unescLink(link[1]) : url, firstAt: 0, lastAt: 0, keywords: [], tags: [], notes: [] };
        trail.pages.push(page);
        continue;
      }
      const sub = line.match(/^\s+[-*]\s+(.*)$/);
      if (sub && page) {
        const { id, text } = takeId(sub[1]);
        const note = text.match(/^Note:\s*(.*)$/i);
        if (note) {
          const a = author(note[1]);
          page.notes.push({ id: id || hashId("note", page.id, a.by, a.text), by: a.by, at: a.at, text: a.text });
          continue;
        }
        let matched = false;
        for (const part of text.split("·").map((x) => x.trim())) {
          const read = part.match(/^Read:\s*(\S+)(?:\s+to\s+(\S+))?/i);
          if (read) {
            page.firstAt = parseDay(read[1]);
            page.lastAt = parseDay(read[2] || read[1]);
            matched = true;
          } else if (/^keywords:/i.test(part)) {
            page.keywords = splitList(part.replace(/^keywords:/i, ""));
            matched = true;
          } else if (/^tags:/i.test(part)) {
            page.tags = splitList(part.replace(/^tags:/i, ""));
            matched = true;
          }
        }
        if (!matched) page.notes.push({ id: id || hashId("note", page.id, ADDED_IN_FILE, text), by: ADDED_IN_FILE, at: 0, text: text.trim() });
        continue;
      }
      trail.extra.push(line);
      continue;
    }
    if (section === "reports") {
      const h3 = line.match(/^###\s+(.+)$/);
      if (h3 && !line.startsWith("####")) {
        const { id, text } = takeId(h3[1]);
        report = { id: id || hashId("report", text), title: text.trim(), by: "", at: 0, text: "" };
        trail.reports.push(report);
        continue;
      }
      if (!report) continue;
      const by = line.match(/^By \*\*(.+?)\*\*\s*(?:·\s*(.*))?$/);
      if (by && !report.text) {
        report.by = by[1];
        report.at = parseDay(by[2]);
        continue;
      }
      report.text += (report.text ? "\n" : "") + line.replace(/^#### /, "### ");
    }
  }
  flushExtra();
  for (const r of trail.reports) r.text = r.text.trim();
  // A file can be edited by anyone: sign-in and payment pages, and addresses
  // that are not web pages, are never taken in.
  trail.pages = trail.pages.filter((p) => /^https?:/i.test(p.url) && !isSensitiveUrl(p.url));
  trail.tabs = trail.tabs.filter((u) => /^https?:/i.test(u) && !isSensitiveUrl(u));
  for (const t of trail.threads) t.pages = (t.pages || []).filter((u) => /^https?:/i.test(u) && !isSensitiveUrl(u));
  return trail;
}

// ---- Merging ----
const uniq = (a) => {
  const seen = new Set();
  return a.filter((x) => {
    const k = String(x).toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};
const sameSet = (a = [], b = []) => uniq(a).length === uniq([...a, ...b]).length && uniq(b).length === uniq([...a, ...b]).length;
function flatReplies(list, out = []) {
  for (const r of list || []) {
    out.push(r);
    flatReplies(r.replies, out);
  }
  return out;
}

// What merging "incoming" into "base" would do: counts and the questions to ask.
// Questions: { kind: "status", threadId, title, ours, theirs }
//            { kind: "tags", count }  (tags that differ on matching threads and pages, and trail tags)
//            { kind: "pins", ours, theirs }
function mergePlan(base, incoming) {
  const plan = { newPages: 0, combinedPages: 0, newThreads: 0, newReplies: 0, newNotes: 0, newReports: 0, questions: [] };
  const basePages = new Map((base.pages || []).map((p) => [pageKey(p.url), p]));
  let tagDiffs = 0;
  for (const p of incoming.pages || []) {
    const mine = basePages.get(pageKey(p.url));
    if (!mine) {
      plan.newPages++;
      plan.newNotes += (p.notes || []).length;
      continue;
    }
    plan.combinedPages++;
    const ids = new Set((mine.notes || []).map((n) => n.id));
    plan.newNotes += (p.notes || []).filter((n) => !ids.has(n.id)).length;
    if (!sameSet(mine.tags, p.tags)) tagDiffs++;
  }
  const baseThreads = new Map((base.threads || []).map((t) => [t.id, t]));
  for (const t of incoming.threads || []) {
    const mine = baseThreads.get(t.id);
    if (!mine) {
      plan.newThreads++;
      plan.newReplies += flatReplies(t.replies).length;
      continue;
    }
    const ids = new Set(flatReplies(mine.replies).map((r) => r.id));
    plan.newReplies += flatReplies(t.replies).filter((r) => !ids.has(r.id)).length;
    if ((mine.status || "open") !== (t.status || "open")) plan.questions.push({ kind: "status", threadId: t.id, title: mine.title, ours: mine.status || "open", theirs: t.status || "open" });
    if (!sameSet(mine.tags, t.tags)) tagDiffs++;
  }
  if (!sameSet(base.tags, incoming.tags)) tagDiffs++;
  if (tagDiffs) plan.questions.push({ kind: "tags", count: tagDiffs });
  if (!sameSet(base.pins, incoming.pins)) plan.questions.push({ kind: "pins", ours: [...(base.pins || [])], theirs: [...(incoming.pins || [])] });
  const reportIds = new Set((base.reports || []).map((r) => r.id));
  plan.newReports = (incoming.reports || []).filter((r) => !reportIds.has(r.id)).length;
  return plan;
}

// Merges a copy of "incoming" into a copy of "base". Nothing is ever deleted.
// answers: { status: { [threadId]: "ours"|"theirs" }, tags: "ours"|"theirs"|"both", pins: "ours"|"theirs"|"both" }
// Unanswered questions keep "ours" for status and "both" for tags and pins.
function merge(base, incoming, answers = {}) {
  const out = JSON.parse(JSON.stringify(base));
  const inc = JSON.parse(JSON.stringify(incoming));
  const pick = (mine = [], theirs = [], how = "both") => (how === "ours" ? mine : how === "theirs" ? theirs : uniq([...mine, ...theirs]));
  const tagHow = answers.tags || "both";
  out.pins = pick(out.pins, inc.pins, answers.pins || "both");
  out.tags = pick(out.tags, inc.tags, tagHow);
  out.pages = out.pages || [];
  out.threads = out.threads || [];
  out.reports = out.reports || [];

  // Pages: matched by address; first read the earliest, last read the latest,
  // keywords from both, every note kept.
  const pages = new Map(out.pages.map((p) => [pageKey(p.url), p]));
  for (const p of inc.pages || []) {
    const mine = pages.get(pageKey(p.url));
    if (!mine) {
      out.pages.push(p);
      pages.set(pageKey(p.url), p);
      continue;
    }
    mine.firstAt = Math.min(...[mine.firstAt, p.firstAt].filter(Boolean)) || 0;
    mine.lastAt = Math.max(mine.lastAt || 0, p.lastAt || 0);
    if (!mine.title || mine.title === mine.url) mine.title = p.title;
    mine.keywords = uniq([...(mine.keywords || []), ...(p.keywords || [])]).slice(0, 8);
    mine.tags = pick(mine.tags, p.tags, tagHow);
    const ids = new Set((mine.notes || []).map((n) => n.id));
    mine.notes = [...(mine.notes || []), ...(p.notes || []).filter((n) => !ids.has(n.id))].sort((a, b) => (a.at || 0) - (b.at || 0));
  }

  // Threads: matched by id; replies added in their place, by id.
  const threads = new Map(out.threads.map((t) => [t.id, t]));
  const mergeReplies = (mine, theirs) => {
    const byId = new Map(mine.map((r) => [r.id, r]));
    for (const r of theirs || []) {
      const have = byId.get(r.id);
      if (have) mergeReplies((have.replies = have.replies || []), r.replies);
      else {
        mine.push(r);
        byId.set(r.id, r);
      }
    }
    mine.sort((a, b) => (a.at || 0) - (b.at || 0) || String(a.id).localeCompare(String(b.id)));
  };
  for (const t of inc.threads || []) {
    const mine = threads.get(t.id);
    if (!mine) {
      out.threads.push(t);
      threads.set(t.id, t);
      continue;
    }
    mine.replies = mine.replies || [];
    mergeReplies(mine.replies, t.replies);
    if ((mine.status || "open") !== (t.status || "open") && answers.status?.[t.id] === "theirs") mine.status = t.status;
    if (!mine.conclusion && t.conclusion) mine.conclusion = t.conclusion;
    else if (t.conclusion && mine.conclusion !== t.conclusion && !flatReplies(mine.replies).some((r) => r.text === `Conclusion: ${t.conclusion}`))
      mine.replies.push({ id: hashId("conclusion", t.id, t.conclusion), by: t.by || "", at: t.at || 0, text: `Conclusion: ${t.conclusion}`, replies: [] });
    mine.tags = pick(mine.tags, t.tags, tagHow);
    mine.pages = uniq([...(mine.pages || []), ...(t.pages || [])]);
  }

  const reportIds = new Set(out.reports.map((r) => r.id));
  for (const r of inc.reports || []) if (!reportIds.has(r.id)) out.reports.push(r);
  out.extra = uniq([...(out.extra || []), ...(inc.extra || [])]);
  return out;
}

// ---- node-trail v2 (B108, docs/26-trail-file-format.md) ----
// A canvas trail as one Markdown file: front matter, the title and the
// sender's note, one section per group with its cards, cards outside groups,
// links, the timeline and (optionally) open tabs. Layout sits in HTML
// comments so the file reads as plain Markdown.
//
// toTrailMd(snapshot, options) writes a trail store snapshot
// ({ trail, cards, groups, lines, timeline }); parseTrailMd(text) reads one
// back into the same shape. Text NODE writes from data it cannot keep exactly
// (a question's status line, a note's signature, timeline lines) is kept as
// read, so export → import → export gives the same file.
// Never in the file: removed cards, suggested groups and lines, sign-in and
// payment pages, screenshots (only the capture's text and source go in).

const FORMAT_V2 = 2;
const SIZE_V2 = { page: [260, 200], video: [260, 220], capture: [260, 210], report: [260, 240], question: [260, 170], note: [260, 150], voice: [260, 170], search: [260, 140], media: [300, 240], moment: [280, 190], tab: [300, 290] }; // B156: tab
// Saved copies (B87): "7 Nov 2026 21:40".
const copyTime = (t) => {
  const d = new Date(t);
  return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Media moments (B88): "41:12" and back, in seconds.
const clockOf = (t) => {
  t = Math.max(0, Math.round(Number(t) || 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};
const secsOf = (s) => String(s).split(":").reduce((n, p) => n * 60 + Number(p), 0);
// Media cards (B114). The file never carries the media itself: it links to
// where the media came from on the web (src), so the reader's NODE can show
// a large preview from there. Screenshots, recordings and files added from
// the computer have no address on the web; their card says the file stayed
// with the sender.
const MEDIA_WORD = { image: "Image", screenshot: "Screenshot", video: "Video", audio: "Audio" };
const MEDIA_TAG = { video: "video clip", audio: "audio" };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const two = (n) => String(n).padStart(2, "0");
const hhmm = (t) => {
  const d = new Date(t);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
const dayLabel = (t) => {
  const d = new Date(t);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
};
const oneLine = (t) => String(t ?? "").replace(/\s*\n\s*/g, " ").trim();
const mdText = (t) => oneLine(t).replace(/\]\(/g, "] (");

// The title a card shows in links, the timeline and Start here.
function cardTitle(c) {
  if (c.kind === "capture") return `“${oneLine(c.quote || c.title || c.source || "Capture")}”`;
  if (c.kind === "note") return NoteText.plain(c.text).slice(0, 200) || "Note"; // B153: without the Markdown marks
  if (c.kind === "voice") return oneLine(c.title) || `Voice note${c.durationText ? `, ${c.durationText}` : ""}`;
  return oneLine(c.title || c.text || c.url || "Item");
}

function cardHeading(c) {
  switch (c.kind) {
    case "page":
      return `### [${mdText(c.title || c.url)}](${c.url})`;
    case "video":
      return `### [${mdText(c.title || c.url)}](${c.url}) · video`;
    case "search":
      return `### [${mdText(c.title || `Search: ${c.query || ""}`)}](${c.url}) · search`;
    case "tab": // B156
      return c.url ? `### [${mdText(c.title || c.url)}](${c.url}) · tab` : `### Tab: ${mdText(c.title || "New tab")}`;
    case "moment":
      return `### [${mdText(c.title || c.url)}](${c.url}) · moment ${clockOf(c.a)}–${clockOf(c.b)}`;
    case "capture":
      return `### > ${mdText(c.quote || c.title || c.source || "Capture")}`;
    case "report":
      return `### Report: ${mdText(c.title)}`;
    case "question":
      return `### ? ${mdText(c.title)}`;
    case "voice":
      return `### Voice note${c.durationText ? ` · ${c.durationText}` : ""}`;
    case "media":
      if (c.src && c.media === "image") return `### ![${mdText(c.title || "Image")}](${c.src})`;
      if (c.src && MEDIA_TAG[c.media]) return `### [${mdText(c.title || MEDIA_WORD[c.media])}](${c.src}) · ${MEDIA_TAG[c.media]}`;
      return `### ${MEDIA_WORD[c.media] || "Image"}: ${mdText(c.title || "untitled")}`;
    default:
      return "### Note";
  }
}

function countReplies(list) {
  return (list || []).reduce((n, r) => n + 1 + countReplies(r.replies), 0);
}
function lastReply(list) {
  let last = null;
  const walk = (l) => (l || []).forEach((r) => {
    if (!last || (r.at || 0) >= (last.at || 0)) last = r;
    walk(r.replies);
  });
  walk(list);
  return last;
}

// B96: "Archive: National Archives · Box 3 · Folder 12 · Page 4".
function archiveLine(a) {
  if (!a) return "";
  const parts = [a.archive, a.box && `Box ${a.box}`, a.folder && `Folder ${a.folder}`, a.page && `Page ${a.page}`].filter(Boolean).map(oneLine);
  return parts.length ? `Archive: ${parts.join(" · ")}` : "";
}
function parseArchiveLine(line) {
  const m = /^Archive:\s*(.+)$/.exec(String(line || "").trim());
  if (!m) return null;
  const out = {};
  const rest = [];
  for (const p of m[1].split(" · ").map((x) => x.trim()).filter(Boolean)) {
    const k = /^(Box|Folder|Page)\s+(.+)$/.exec(p);
    if (k) out[k[1].toLowerCase()] = k[2];
    else rest.push(p);
  }
  if (rest.length) out.archive = rest.join(" · ");
  return Object.keys(out).length ? out : null;
}
// B135: a file packed with the trail (a package), "media/<name>".
const PACK_RE = /^media\/[A-Za-z0-9._-]+$/;
const packLink = (word, file) => (PACK_RE.test(file || "") ? `[${word}](${file})` : "");
function cardBody(c, packed = {}) {
  const out = [];
  const pk = packed[c.id] || {};
  switch (c.kind) {
    case "page": {
      if (c.excerpt) out.push(oneLine(c.excerpt));
      if (c.keywords?.length) out.push(`Keywords: ${c.keywords.map(oneLine).join(", ")}`);
      // How the page was reached (B83).
      const via = Prov.viaText(c.via, c.played);
      if (via) out.push(`Reached: ${via}`);
      // B91: citation details, "Cite: article-journal · by Smith, Jane · 2024 · …"
      if (c.cite) out.push(Cite.citeLine(c.cite));
      // B135: the page's picture, in the package.
      if (packLink("page picture", pk.picture)) out.push(`Picture: ${packLink("page picture", pk.picture)}`);
      break;
    }
    case "tab": {
      // B156: "Closed", then the tab's pages, newest first.
      if (c.closed) out.push("Closed");
      for (const p of (c.history || []).slice(0, 200)) if (cleanUrl(p.url) && !isSensitiveUrl(p.url)) out.push(`- [${mdText(p.title || p.url)}](${p.url})`);
      break;
    }
    case "video":
      if (c.savedText) out.push(c.savedText);
      else if (c.savedAt || c.duration) out.push(`Saved at ${c.savedAt || "0:00"} of ${c.duration || "?"}`);
      break;
    case "capture":
      out.push(c.fromText || `Captured from ${c.source || "a page"}${c.time ? ` · ${c.device || "desktop"} ${hhmm(c.time)}` : ""}`);
      // B134: where on the page it was taken, so the reader's NODE can draw it again.
      if (c.spot && spotLine(c.spot)) out.push(spotLine(c.spot));
      if (packLink("screenshot", pk.file)) out.push(`File: ${packLink("screenshot", pk.file)}`);
      break;
    case "report":
      if (c.excerpt) out.push(oneLine(c.excerpt));
      out.push(c.sourcesText || `AI-assisted · ${(c.sources || []).length} sources`);
      break;
    case "question": {
      const n = countReplies(c.replies);
      // B93: "· sourced" or "· verified" at the end (a draft says nothing).
      out.push(c.statusText || `Status: ${c.status === "resolved" ? "resolved" : "open"}${c.status !== "resolved" && (n || c.replyCount) ? ` · ${n || c.replyCount} ${(n || c.replyCount) === 1 ? "reply" : "replies"}` : ""}${c.review === "sourced" || c.review === "verified" ? ` · ${c.review}` : ""}`);
      if (c.latestText) out.push(`- ${c.latestText}`);
      else if (c.status === "resolved" && c.conclusion) out.push(`- Conclusion: ${oneLine(c.conclusion)}`);
      else {
        const r = lastReply(c.replies);
        if (r) out.push(`- ${r.by ? `${oneLine(r.by)}: ` : ""}${oneLine(r.text)}`);
      }
      // B154: sub-points, "[ ] text" or "[x] text".
      for (const p of c.points || []) out.push(`[${p.done ? "x" : " "}] ${oneLine(p.text)}`);
      break;
    }
    case "note":
      // B153: a note's own "# " and "## " headings are written as "\#", so the
      // file doesn't read them as its own headings.
      if (c.text) out.push(...String(c.text).split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => l.replace(/^#/, "\\#")));
      if (c.signText) out.push(c.signText);
      else if (c.author || c.at) out.push(`— ${[c.author, c.at ? dayLabel(c.at) : ""].filter(Boolean).join(" · ")}`);
      break;
    case "voice":
      if (c.text) out.push(oneLine(c.text));
      break;
    case "media":
      if (c.url) out.push(`From [${mdText(hostOf(c.url) || c.url)}](${c.url})`);
      if (archiveLine(c.archive)) out.push(archiveLine(c.archive));
      if (c.spot && c.url && spotLine(c.spot)) out.push(spotLine(c.spot));
      if (packLink(MEDIA_WORD[c.media] || "Image", pk.file)) out.push(`File: ${packLink((MEDIA_WORD[c.media] || "Image").toLowerCase(), pk.file)}`);
      else if (!c.src) out.push(c.spot && c.url ? "The file stayed on the sender's computer; NODE draws it again from the page." : "The file stayed on the sender's computer.");
      break;
    case "moment":
      // The captions shown during the moment, when the site had them.
      if (c.transcript) out.push(`> ${oneLine(c.transcript)}`);
      break;
  }
  return out;
}
function hostOf(u) {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch (_) {
    return "";
  }
}

function layoutComment(c) {
  // B153: a note's font (sans is the default and not written).
  const font = c.kind === "note" && (c.font === "serif" || c.font === "mono") ? ` font:${c.font}` : "";
  return `<!-- id:${c.id} type:${c.kind}${c.kind === "media" ? ` media:${c.media}` : ""} at:${Math.round(c.x)},${Math.round(c.y)} size:${Math.round(c.w)}x${Math.round(c.h)}${font} -->`;
}
const inGroup = (c, g) => {
  const x = c.x + c.w / 2, y = c.y + c.h / 2;
  return x >= g.x && x <= g.x + g.w && y >= g.y && y <= g.y + g.h;
};
const sendable = (c) => !c.removed && !(c.url && isSensitiveUrl(c.url)) && !(["page", "video", "search", "moment"].includes(c.kind) && !cleanUrl(c.url));
// Addresses leave without private tokens or tracking codes (cleanUrl). A
// media card's file and Library id stay behind.
const forFile = (c) => {
  const o = c.url ? { ...c, url: cleanUrl(c.url) || undefined } : { ...c };
  delete o.localFile; // B96: a file in the phone app's own folder
  delete o.live; // B134: this device's drawing of a screenshot
  delete o.packed; // B135: a file that came in a package, on this device
  if (o.kind === "media") {
    delete o.lib;
    if (o.src) o.src = cleanUrl(o.src) || undefined;
    if (o.media === "screenshot") delete o.src;
  }
  return o;
};

function linkLabel(l) {
  if (l.kind === "nav") return "opened from";
  if (l.kind === "you") return `drawn${l.label ? ` · ${l.label}` : ""}`;
  return l.label || "captured from";
}

function timelineLine(sess, byId) {
  if (sess.raw) return sess.raw;
  const parts = (sess.items || [])
    .map((it) => {
      if (it.resume) return null; // B155: the resume note is private
      const c = it.card && byId.get(it.card);
      const title = c ? cardTitle(c) : oneLine(it.title);
      if (!title || (it.url && isSensitiveUrl(it.url))) return null;
      const via = c ? "" : Prov.viaText(it.via, it.played);
      return `${hhmm(it.at)} ${title}${c ? "" : ` (timeline only${via ? ` · ${via}` : ""})`}`;
    })
    .filter(Boolean);
  if (!parts.length) return null;
  const end = Math.max(...(sess.items || []).map((i) => i.at || 0), sess.endAt || 0);
  return `- ${dayLabel(sess.startAt)} · ${sess.device || "desktop"} · ${hhmm(sess.startAt)} – ${hhmm(end)}: ${parts.join("; ")}`;
}

// options: { by, at (ms or ISO), note, startHere (card id), timeline (true),
// openTabs: [card ids] (none by default) }
// copies (B87): { folder, include: [sha256] } — saved copies sent beside the
// file, in that folder. Copies not sent are still listed, as kept by the sender.
// packed (B135): { [card id]: { file, picture } }, files in the package.
function toTrailMd(snap, { by = "", at = Date.now(), note, startHere, timeline = true, openTabs = [], copies = null, packed = {} } = {}) {
  const t = snap.trail || {};
  const cards = (snap.cards || []).filter(sendable).map(forFile);
  const byId = new Map(cards.map((c) => [c.id, c]));
  const groups = (snap.groups || []).filter((g) => !g.suggested);
  const start = byId.get(startHere ?? t.startHere) || null;
  const words = note ?? t.note ?? "";
  const iso = typeof at === "string" ? at : new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z");
  const L = ["---", "node-trail: 2", `id: ${t.id}`, `name: ${oneLine(t.name) || "Trail"}`, `exported-by: ${oneLine(by || t.by) || "Someone"}`, `exported-at: ${iso}`];
  if (start) L.push(`start-here: ${start.id}`);
  L.push("---", `# ${oneLine(t.name) || "Trail"}`, "");
  if (oneLine(words)) L.push(oneLine(words), "");
  if (start) L.push(`**Start here:** [${mdText(cardTitle(start))}](#${start.id})`, "");
  const sent = new Set(copies?.include || []);
  const copyLines = (c) =>
    (c.copies || []).map((x) => `Copy: ${x.atText || copyTime(x.at)} · SHA-256 ${x.sha256}${copies?.folder && sent.has(x.sha256) ? ` · [saved copy](${encodeURI(`${copies.folder}/${x.sha256}.mhtml`)})` : ""}`);
  const block = (c) => L.push(cardHeading(c), layoutComment(c), ...cardBody(c, packed || {}), ...(c.kind === "page" ? copyLines(c) : []), "");
  const placed = new Set();
  for (const g of groups) {
    L.push(`## ${oneLine(g.label) || "New group"}`, `<!-- group:${g.id} at:${Math.round(g.x)},${Math.round(g.y)} size:${Math.round(g.w)}x${Math.round(g.h)}${g.resolved ? " resolved" : ""} -->`, "");
    for (const c of cards) if (!placed.has(c.id) && inGroup(c, g)) {
      placed.add(c.id);
      block(c);
    }
  }
  const loose = cards.filter((c) => !placed.has(c.id));
  if (loose.length) {
    L.push("## Not in a group", "");
    loose.forEach(block);
  }
  const lines = (snap.lines || []).filter((l) => l.kind !== "suggested" && byId.has(l.from) && byId.has(l.to));
  if (lines.length) {
    L.push("## Links", "");
    for (const l of lines) L.push(`- [${mdText(cardTitle(byId.get(l.from)))}](#${l.from}) → [${mdText(cardTitle(byId.get(l.to)))}](#${l.to}) · ${linkLabel(l)} <!-- from:${l.from} to:${l.to} kind:${l.kind} -->`);
    L.push("");
  }
  if (timeline) {
    const tl = (snap.timeline || []).map((s) => timelineLine(s, byId)).filter(Boolean);
    if (tl.length) L.push("## Timeline", "", ...tl, "");
  }
  const tabs = (openTabs || []).filter((id) => byId.has(id));
  if (tabs.length) L.push("## Open tabs", "", ...tabs.map((id) => `- [${mdText(cardTitle(byId.get(id)))}](#${id})`), "");
  return L.join("\n");
}

// Reads a node-trail v2 file. Returns { trail, cards, groups, lines,
// timeline, openTabs }. Throws an Error whose message can be shown as is
// when the file is not one NODE can open.
function parseTrailMd(text) {
  const lines = String(text ?? "").replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  if ((lines[0] || "").trim() !== "---") throw new Error("This is not a NODE trail file: it does not start with a \"---\" header.");
  const fm = {};
  let i = 1;
  for (; i < lines.length && lines[i].trim() !== "---"; i++) {
    const m = lines[i].match(/^([\w-]+):\s*(.*)$/);
    if (m) fm[m[1]] = m[2].trim();
  }
  if (i >= lines.length) throw new Error("This trail file is cut short: its header never ends.");
  const version = Number(fm["node-trail"]);
  if (!fm["node-trail"]) throw new Error("This is not a NODE trail file: it has no \"node-trail\" line at the top.");
  if (version !== FORMAT_V2) throw new Error(version > FORMAT_V2 ? `This trail file was made by a newer NODE (format ${version}). Update NODE to open it.` : `This trail file uses format ${fm["node-trail"]}; this reader opens format 2.`);
  if (!fm.name) throw new Error("This trail file has no trail name.");
  i++;
  const out = {
    trail: { id: fm.id || "", name: fm.name, by: fm["exported-by"] || "", at: fm["exported-at"] || "", startHere: fm["start-here"] || "", note: "" },
    cards: [],
    groups: [],
    lines: [],
    timeline: [],
    openTabs: [],
  };
  const note = [];
  const attr = (c, k) => (c.match(new RegExp(`${k}:(\\S+)`)) || [])[1] || null;
  const pair = (v, sep) => (v ? v.split(sep).map(Number) : null);
  let section = "head";
  let group = null;
  let card = null;
  let n = 0;
  const finish = () => {
    if (!card) return;
    out.cards.push(readCard(card));
    card = null;
  };
  for (; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (/^# /.test(line) && section === "head") {
      section = "note";
      continue;
    }
    if (/^## /.test(line)) {
      finish();
      const name = line.slice(3).trim();
      const next = (lines[i + 1] || "").trim();
      group = null;
      if (/^<!-- group:/.test(next)) {
        const at = pair(attr(next, "at"), ",");
        const size = pair(attr(next, "size"), "x");
        group = { id: attr(next, "group") || `g${++n}`, label: name, resolved: /\bresolved\b/.test(next), suggested: false, x: at?.[0], y: at?.[1], w: size?.[0], h: size?.[1], cards: [] };
        out.groups.push(group);
        section = "cards";
        i++;
      } else if (/^Links$/i.test(name)) section = "links";
      else if (/^Timeline$/i.test(name)) section = "timeline";
      else if (/^Open tabs$/i.test(name)) section = "tabs";
      else if (/^Not in a group$/i.test(name)) section = "cards";
      else {
        // A group written by hand, without a layout comment.
        group = { id: `g${++n}`, label: name, resolved: false, suggested: false, cards: [] };
        out.groups.push(group);
        section = "cards";
      }
      continue;
    }
    if (section === "note") {
      const sh = t.match(/^\*\*Start here:\*\*\s*\[.*\]\(#(.+)\)$/);
      if (sh) out.trail.startHere ||= sh[1];
      else if (t) note.push(t);
      continue;
    }
    if (section === "cards") {
      if (/^### /.test(line)) {
        finish();
        const meta = (lines[i + 1] || "").trim();
        card = { head: line.slice(4).trim(), body: [], group };
        if (/^<!-- id:/.test(meta)) {
          const at = pair(attr(meta, "at"), ",");
          const size = pair(attr(meta, "size"), "x");
          Object.assign(card, { id: attr(meta, "id"), kind: attr(meta, "type"), media: attr(meta, "media"), font: attr(meta, "font"), x: at?.[0], y: at?.[1], w: size?.[0], h: size?.[1] });
          i++;
        } else card.id = `fc${++n}`;
        group?.cards.push(card.id);
        continue;
      }
      if (card && t) card.body.push(t);
      continue;
    }
    if (section === "links") {
      const m = line.match(/<!-- from:(\S+) to:(\S+) kind:(\S+) -->/);
      if (!m) continue;
      const shown = line.replace(/\s*<!--.*-->\s*$/, "");
      let label = shown.slice(shown.lastIndexOf(") · ") + 4);
      if (m[3] === "nav") label = "";
      else if (m[3] === "you") label = label.replace(/^drawn( · )?/, "");
      out.lines.push({ id: `fl${out.lines.length + 1}`, from: m[1], to: m[2], kind: m[3], label });
      continue;
    }
    if (section === "timeline" && /^- /.test(line)) {
      out.timeline.push(readTimelineLine(line));
      continue;
    }
    if (section === "tabs") {
      const m = line.match(/\(#([^)]+)\)\s*$/);
      if (m) out.openTabs.push(m[1]);
    }
  }
  finish();
  out.trail.note = note.join(" ");
  const ids = new Set(out.cards.map((c) => c.id));
  out.lines = out.lines.filter((l) => ids.has(l.from) && ids.has(l.to));
  if (out.trail.startHere && !ids.has(out.trail.startHere)) out.trail.startHere = "";
  layoutMissing(out);
  for (const g of out.groups) delete g.cards;
  // Timeline items that are cards point at them.
  const byTitle = new Map(out.cards.map((c) => [cardTitle(c), c.id]));
  for (const s of out.timeline) for (const it of s.items) if (!it.timelineOnly && byTitle.has(it.title)) it.card = byTitle.get(it.title);
  return out;
}

function guessKind(head) {
  if (/^!\[.*\]\(.*\)/.test(head) || /^(Image|Screenshot|Video|Audio):\s/.test(head) || /^\[.*\]\(.*\)\s*·\s*(video clip|audio)$/.test(head)) return "media";
  if (/^\?\s/.test(head)) return "question";
  if (/^>\s?/.test(head)) return "capture";
  if (/^Report:/i.test(head)) return "report";
  if (/^Voice note/i.test(head)) return "voice";
  if (/^\[.*\]\(.*\)\s*·\s*video$/.test(head)) return "video";
  if (/^\[.*\]\(.*\)\s*·\s*search$/.test(head)) return "search";
  if (/^\[.*\]\(.*\)\s*·\s*tab$/.test(head) || /^Tab:\s/.test(head)) return "tab"; // B156
  if (/^\[.*\]\(.*\)\s*·\s*moment \d/.test(head)) return "moment";
  if (/^\[.*\]\(.*\)/.test(head)) return "page";
  return "note";
}

function readCard(raw) {
  const kind = SIZE_V2[raw.kind] ? raw.kind : guessKind(raw.head);
  const [w, h] = SIZE_V2[kind];
  const c = { id: raw.id, kind, x: raw.x, y: raw.y, w: raw.w || w, h: raw.h || h, pinned: false };
  const b = raw.body;
  const link = raw.head.match(/^\[(.*)\]\((\S*)\)/);
  if (link) {
    c.title = link[1];
    c.url = link[2];
  }
  if (c.url && !/^https?:\/\//i.test(c.url)) delete c.url;
  // B135: files packed with the trail ("File: [screenshot](media/…)",
  // "Picture: [page picture](media/…)"). Only a package's opener uses them.
  const fileRow = b.find((l) => /^File: \[[^\]]*\]\(media\/[A-Za-z0-9._-]+\)$/.test(l));
  const picRow = b.find((l) => /^Picture: \[page picture\]\(media\/[A-Za-z0-9._-]+\)$/.test(l));
  if (fileRow && (kind === "media" || kind === "capture")) c.packFile = fileRow.match(/\((media\/[^)]+)\)$/)[1];
  if (picRow && kind === "page") c.packPicture = picRow.match(/\((media\/[^)]+)\)$/)[1];
  switch (kind) {
    case "page": {
      const kw = b.find((l) => /^Keywords:/.test(l));
      const reached = b.find((l) => /^Reached: /.test(l));
      const citeRow = b.find((l) => /^Cite: /.test(l));
      const cite = citeRow && Cite.parseCiteLine(citeRow);
      if (cite) c.cite = cite;
      // Saved copies (B87): "Copy: <time> · SHA-256 <hash>[ · [saved copy](folder/<hash>.mhtml)]"
      const copyRows = b.filter((l) => /^Copy: .+ · SHA-256 [0-9a-f]{64}/.test(l));
      for (const l of copyRows) {
        const m = l.match(/^Copy: (.+?) · SHA-256 ([0-9a-f]{64})(?: · \[saved copy\]\((\S+)\))?$/);
        if (!m) continue;
        (c.copies = c.copies || []).push({ atText: m[1], sha256: m[2], ...(m[3] ? { file: decodeURI(m[3]) } : {}) });
      }
      const ex = b.filter((l) => l !== kw && l !== reached && l !== citeRow && l !== picRow && !copyRows.includes(l));
      if (ex.length) c.excerpt = ex.join(" ");
      c.keywords = kw ? kw.replace(/^Keywords:\s*/, "").split(/,\s*/).filter(Boolean) : [];
      if (reached) {
        const r = Prov.parseViaText(reached.replace(/^Reached: /, ""));
        if (r.via) c.via = r.via;
        if (r.played) c.played = true;
      }
      break;
    }
    case "video":
      if (b[0]) c.savedText = b[0];
      break;
    case "search":
      c.query = (c.title || "").replace(/^Search:\s*/, "");
      break;
    case "tab": {
      // B156: its pages, newest first, kept on the card (a file has no events).
      if (!link) c.title = raw.head.replace(/^Tab:\s*/, "");
      c.closed = b.includes("Closed");
      c.history = b.map((l) => /^- \[(.*)\]\((https?:\/\/\S+)\)$/.exec(l)).filter(Boolean).slice(0, 200).map((m) => ({ url: m[2], title: m[1] }));
      if (!c.url) c.url = "";
      break;
    }
    case "moment": {
      const m = raw.head.match(/·\s*moment ([\d:]+)–([\d:]+)\s*$/);
      if (m) Object.assign(c, { a: secsOf(m[1]), b: secsOf(m[2]) });
      const q = b.find((l) => /^> /.test(l));
      if (q) c.transcript = q.slice(2);
      break;
    }
    case "capture":
      c.quote = raw.head.replace(/^>\s*/, "");
      c.fromText = b[0] || "";
      c.source = ((b[0] || "").match(/^Captured from (.*?)(?: · |$)/) || [])[1] || "";
      {
        const sp = parseSpotLine(b.find((l) => /^Spot: /.test(l)));
        if (sp) c.spot = sp;
      }
      break;
    case "report":
      c.title = raw.head.replace(/^Report:\s*/, "");
      if (b.length > 1) c.excerpt = b.slice(0, -1).join(" ");
      c.sourcesText = b.at(-1) || "AI-assisted";
      c.sources = [];
      break;
    case "question": {
      c.title = raw.head.replace(/^\?\s*/, "");
      const st = b.find((l) => /^Status:/.test(l)) || "Status: open";
      c.statusText = st;
      c.status = /resolved/i.test(st) ? "resolved" : "open";
      c.review = (st.match(/ · (sourced|verified)$/) || [])[1] || "draft";
      const latest = b.find((l) => /^- /.test(l));
      if (latest) {
        c.latestText = latest.slice(2);
        const con = c.latestText.match(/^Conclusion:\s*(.*)$/);
        if (con) c.conclusion = con[1];
      }
      c.replies = [];
      c.pages = [];
      const pts = b.map((l) => /^\[([ xX])\] (.+)$/.exec(l)).filter(Boolean);
      if (pts.length) c.points = pts.map((m, i) => ({ id: `fp${i + 1}`, text: m[2].trim().slice(0, 300), done: m[1] !== " ", by: "", at: 0 }));
      break;
    }
    case "note": {
      const sign = b.length > 1 && /^— /.test(b.at(-1)) ? b.at(-1) : null;
      c.text = (sign ? b.slice(0, -1) : b).map((l) => l.replace(/^\\#/, "#")).join("\n");
      if (raw.font === "serif" || raw.font === "mono") c.font = raw.font;
      if (sign) {
        c.signText = sign;
        c.author = sign.slice(2).split(" · ")[0];
      }
      break;
    }
    case "voice":
      c.durationText = (raw.head.match(/·\s*(.+)$/) || [])[1] || "";
      if (b.length) c.text = b.join(" ");
      break;
    case "media": {
      const img = raw.head.match(/^!\[(.*)\]\((\S*)\)/);
      const word = raw.head.match(/^(Image|Screenshot|Video|Audio):\s*(.*)$/);
      const tag = raw.head.match(/·\s*(video clip|audio)$/);
      if (img) Object.assign(c, { media: "image", title: img[1], src: img[2] });
      else if (link && tag) Object.assign(c, { media: tag[1] === "audio" ? "audio" : "video", src: c.url });
      else if (word) Object.assign(c, { media: word[1].toLowerCase(), title: word[2] });
      if (MEDIA_WORD[raw.media]) c.media = raw.media;
      if (!MEDIA_WORD[c.media]) c.media = "image";
      if (c.src && !/^https?:\/\//i.test(c.src)) delete c.src;
      delete c.url;
      const from = b.find((l) => /^From \[/.test(l));
      const fu = from && from.match(/\]\((\S+)\)/);
      if (fu && /^https?:\/\//i.test(fu[1])) c.url = fu[1];
      const sp = parseSpotLine(b.find((l) => /^Spot: /.test(l)));
      if (sp && c.media === "screenshot" && c.url) c.spot = sp;
      const ar = parseArchiveLine(b.find((l) => /^Archive: /.test(l)));
      if (ar) c.archive = ar;
      break;
    }
  }
  return c;
}

function readTimelineLine(line) {
  const cut = line.indexOf(": ");
  const head = cut > 0 ? line.slice(2, cut) : line.slice(2);
  const [label = "", device = "desktop"] = head.split(" · ");
  const items = (cut > 0 ? line.slice(cut + 2).split(/;\s(?=\d{1,2}:\d{2}\s)/) : [])
    .map((it) => {
      const m = it.match(/^(\d{1,2}:\d{2})\s+(.*)$/);
      if (!m) return null;
      // "(timeline only · suggested by NODE …)": how it was reached (B83).
      const tm = m[2].match(/\s*\(timeline only(?: · (.*))?\)\s*$/);
      const item = { time: m[1], title: tm ? m[2].slice(0, tm.index) : m[2], timelineOnly: Boolean(tm) };
      if (tm?.[1]) {
        const r = Prov.parseViaText(tm[1]);
        if (r.via) item.via = r.via;
        if (r.played) item.played = true;
      }
      return item;
    })
    .filter(Boolean);
  return { raw: line, label, device, items };
}

// Cards and groups without layout comments: groups one under another, their
// cards in rows of three, in file order; loose cards below them.
function layoutMissing(out) {
  const has = (o) => [o.x, o.y].every((v) => typeof v === "number" && !Number.isNaN(v));
  const byId = new Map(out.cards.map((c) => [c.id, c]));
  let bottom = Math.max(0, ...out.groups.filter(has).map((g) => g.y + g.h + 80), ...out.cards.filter(has).map((c) => c.y + c.h + 80));
  const grid = (list, x0, y0) => {
    let rowH = 0;
    list.forEach((c, k) => {
      if (k % 3 === 0 && k) {
        y0 += rowH + 24;
        rowH = 0;
      }
      c.x = x0 + (k % 3) * (c.w + 40);
      c.y = y0;
      rowH = Math.max(rowH, c.h);
    });
    return y0 + rowH;
  };
  for (const g of out.groups) {
    const cards = (g.cards || []).map((id) => byId.get(id)).filter(Boolean);
    const loose = cards.filter((c) => !has(c));
    if (has(g)) {
      if (loose.length) grid(loose, g.x + 24, Math.max(g.y + 48, ...cards.filter(has).map((c) => c.y + c.h + 24)));
      continue;
    }
    g.x = 0;
    g.y = bottom;
    const end = grid(loose, g.x + 24, g.y + 48);
    g.w = Math.max(308, ...cards.map((c) => c.x + c.w + 24 - g.x));
    g.h = Math.max(272, end + 24 - g.y);
    bottom = g.y + g.h + 80;
  }
  const rest = out.cards.filter((c) => !has(c));
  if (rest.length) grid(rest, 0, bottom);
}

module.exports = { FORMAT, ADDED_IN_FILE, cleanUrl, pageKey, fromSession, toMarkdown, fromMarkdown, isTrailFile, mergePlan, merge, hashId, randomId, FORMAT_V2, toTrailMd, parseTrailMd, cardTitle, sendable, forFile, inGroup, linkLabel, archiveLine };
