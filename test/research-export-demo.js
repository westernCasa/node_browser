// Exports for researchers' tools (B148): core/research-export.js (Obsidian
// and Logseq, Zotero RIS, Notion, CSV) and core/zip-store.js (the phone's
// ZIP writer). Run: node test/research-export-demo.js
const assert = require("assert");
const X = require("../core/research-export");
const { storeZip, crc32 } = require("../core/zip-store");
const { readZip } = require("../core/zip");

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);
const t0 = Date.parse("2026-12-07T15:00:00Z");

const snap = {
  trail: { id: "t1", name: "Sourdough: starters / levain", note: "", startHere: "" },
  groups: [{ id: "g1", label: "Science", x: 0, y: 0, w: 600, h: 400 }, { id: "g2", label: "Ideas", x: 0, y: 0, w: 0, h: 0, suggested: true }],
  cards: [
    { id: "c-page1", kind: "page", url: "https://journal.example.org/article/42?utm_source=x&token=abc", title: "Wild yeast in [rye] starters", excerpt: "Rye starters keep more #wild yeast.", keywords: ["rye", "yeast"], x: 10, y: 10, w: 200, h: 120, placedAt: t0, mark: "reference", cite: { type: "article-journal", title: "Wild yeast in rye starters", authors: [{ family: "Smith", given: "Jane" }, { literal: "Bread Lab" }], date: "2024-03-01", container: "Journal of Bread", doi: "10.1234/bread.42", volume: "7", pages: "10-19" } },
    { id: "c-cap1", kind: "capture", captureKind: "shot", url: "https://journal.example.org/article/42", title: "Figure 2", source: "journal.example.org", x: 250, y: 10, w: 200, h: 120, placedAt: t0 + 1000 },
    { id: "c-note1", kind: "note", text: "Try 100% hydration.\n=SUM(A1) is not a formula", author: "Sven", at: t0 + 2000, x: 900, y: 900, w: 200, h: 100, placedAt: t0 + 2000 },
    { id: "c-q1", kind: "question", title: "Does rye matter?", status: "resolved", conclusion: "Yes, more yeast.", review: "sourced", replies: [{ by: "Ada", text: "See the journal", replies: [{ by: "Sven", text: "Agreed" }] }], x: 20, y: 200, w: 200, h: 100, placedAt: t0 + 3000 },
    { id: "c-media1", kind: "media", media: "image", title: "Archive scan", archive: { archive: "City Archives", box: "3", page: "4" }, localFile: "file:///phone/offline/a.jpg", x: 1000, y: 1000, w: 100, h: 100, placedAt: t0 + 4000 },
    { id: "c-bank", kind: "page", url: "https://accounts.google.com/signin/v2", title: "Sign in", x: 30, y: 30, w: 100, h: 100 },
    { id: "c-gone", kind: "page", url: "https://example.com/gone", title: "Removed", removed: true, x: 30, y: 30, w: 100, h: 100 },
    { id: "c-note2", kind: "note", text: "Same title", x: 1200, y: 1200, w: 100, h: 100 },
    { id: "c-note3", kind: "note", text: "Same title", x: 1300, y: 1300, w: 100, h: 100 },
  ],
  lines: [
    { from: "c-cap1", to: "c-page1", kind: "nav" },
    { from: "c-q1", to: "c-page1", kind: "you", label: "answered by" },
    { from: "c-bank", to: "c-page1", kind: "you" },
    { from: "c-note1", to: "c-q1", kind: "suggested" },
  ],
  timeline: [
    { device: "desktop", startAt: t0, endAt: t0 + 5000, items: [
      { type: "opened", at: t0, url: "https://journal.example.org/article/42?utm_source=x&token=abc", card: "c-page1", mark: "reference" },
      { type: "opened", at: t0 + 1000, url: "https://accounts.google.com/signin/v2", title: "Sign in" },
      { type: "opened", at: t0 + 2000, url: "https://blog.example.com/levain", title: "Levain tips", dwell: 42000 },
    ] },
  ],
};
const media = [
  { card: "c-cap1", what: "file", file: "/lib/shot 1.png" },
  { card: "c-page1", what: "picture", file: "pic.jpg" },
  { card: "c-bank", what: "file", file: "/lib/bank.png" },
  { card: "c-note1", what: "file", file: "evil.exe" },
];
const byPath = (out, end) => out.files.find((f) => f.path.endsWith(end));
const all = (out) => out.files.map((f) => f.text).join("\n");

// ---- Shared rules ----
{
  for (const f of Object.keys(X.FORMATS)) {
    const out = X.exportTrail(snap, f, { by: "Sven", at: t0, media });
    const text = all(out);
    assert.ok(!/accounts\.google|Sign in/.test(text), `${f}: no sign-in pages`);
    assert.ok(!/token=abc|utm_source/.test(text), `${f}: no private tokens or tracking codes`);
    assert.ok(!/Removed|example\.com\/gone/.test(text), `${f}: no removed cards`);
    assert.ok(!/file:\/\/\/phone/.test(text), `${f}: the phone's own file paths stay behind`);
    assert.ok(out.files.every((x) => x.path.startsWith(`${out.folder}/`)), `${f}: one folder`);
    assert.deepStrictEqual(out.media.map((m) => m.card).sort(), ["c-cap1", "c-page1"], `${f}: only ticked files of cards that go out, of kinds a reader opens`);
    assert.ok(out.media.every((m) => /^[^/]+\/media\/[^/]+\.(png|jpg)$/.test(m.path)));
  }
  assert.strictEqual(X.exportTrail(snap, "csv", {}).name, "Sourdough starters levain (CSV).zip");
  assert.throws(() => X.exportTrail(snap, "docx"), /can't export/);
  assert.strictEqual(X.fileSafe('  .a/b:c*?"<>|#^[x]  '), "a b c x");
  ok("every format leaves out sign-in pages, removed cards, tokens and the phone's paths, and keeps to one folder");
}

// ---- CSV ----
{
  const out = X.exportTrail(snap, "csv", { media });
  const cards = byPath(out, "/cards.csv").text;
  assert.ok(cards.startsWith("﻿id,title,kind,group"), "UTF-8 mark and a header row");
  assert.ok(cards.includes('"Try 100% hydration. =SUM(A1) is not a formula"') || cards.includes("Try 100% hydration. =SUM(A1) is not a formula"));
  assert.ok(cards.includes("Smith; Bread Lab") && cards.includes("Jane Smith; Bread Lab"), "authors");
  assert.ok(cards.includes(",Science,"), "the group");
  assert.ok(cards.includes("Reference"), "the reason");
  assert.ok(cards.includes("https://journal.example.org/article/42,"), "the clean address");
  assert.strictEqual(X.csvCell("=1+1"), "'=1+1", "formulas are read as text");
  assert.strictEqual(X.csvCell('a "b", c'), '"a ""b"", c"');
  const links = byPath(out, "/links.csv").text.trim().split("\r\n");
  assert.strictEqual(links.length, 3, "two links (the sign-in page's and the suggested one are left out)");
  const tl = byPath(out, "/timeline.csv").text;
  assert.ok(tl.includes("Levain tips") && tl.includes(",yes,") && tl.includes(",42,"), "timeline-only pages and time on page");
  ok("CSV: cards, links and timeline, with a UTF-8 mark and formulas read as text");
}

// ---- Obsidian and Logseq ----
{
  const out = X.exportTrail(snap, "obsidian", { by: "Sven", at: t0, note: "Start with the journal", startHere: "c-q1", media });
  const index = byPath(out, "/Sourdough starters levain.md").text;
  assert.ok(index.includes("**Start here:** [[Does rye matter]]"), index);
  assert.ok(index.includes("## Science") && index.includes("- [[Wild yeast in rye starters]]"));
  assert.ok(index.includes("[[Figure 2]] → [[Wild yeast in rye starters]] · opened from"));
  assert.ok(index.includes("## Timeline") && index.includes("Levain tips (timeline only)"));
  const page = byPath(out, "/Wild yeast in rye starters.md").text;
  assert.ok(page.startsWith("---\nnode-id: c-page1\nnode-kind: page\n"), page);
  assert.ok(page.includes("authors:\n  - Jane Smith\n  - Bread Lab"));
  assert.ok(page.includes('doi: "10.1234/bread.42"') || page.includes("doi: 10.1234/bread.42"));
  assert.ok(page.includes("#​wild yeast"), "a # in the text doesn't become a tag");
  assert.ok(/!\[\[media\/.+-picture\.jpg\]\]/.test(page), "the page picture is embedded");
  assert.ok(page.includes("- [[Does rye matter]] → drawn · answered by"));
  assert.ok(byPath(out, "/Same title.md") && byPath(out, "/Same title 2.md"), "names made unique");
  ok("Obsidian and Logseq: an index note, one note per card with properties, [[links]] and embedded files");
}

// ---- Notion ----
{
  const out = X.exportTrail(snap, "notion", { by: "Sven", at: t0, media });
  const page = byPath(out, ".md").text;
  assert.ok(page.startsWith("# Sourdough: starters / levain"));
  assert.ok(page.includes("### [Wild yeast in rye starters](https://journal.example.org/article/42)"));
  assert.ok(/!\[“?Figure 2”?\]\(media\/Figure%202-/.test(page), "images by relative path");
  const db = byPath(out, "cards.csv").text;
  assert.ok(db.startsWith("title,kind,group"), "the first column names each row");
  ok("Notion: a page for the trail and a database of its cards");
}

// ---- Zotero ----
{
  const out = X.exportTrail(snap, "zotero", { by: "Sven", at: t0, note: "For the bake-off", media });
  const ris = byPath(out, ".ris").text;
  const recs = ris.split("ER  - ").filter((r) => r.trim());
  assert.strictEqual(recs.length, 2, "the journal page and the trail itself");
  const j = recs[0];
  for (const want of ["TY  - JOUR", "TI  - Wild yeast in rye starters", "AU  - Smith, Jane", "AU  - Bread Lab", "PY  - 2024", "DA  - 2024/03/01/", "T2  - Journal of Bread", "DO  - 10.1234/bread.42", "SP  - 10", "EP  - 19", "UR  - https://journal.example.org/article/42", "KW  - Science", "KW  - Reference"]) assert.ok(j.includes(want), want);
  assert.ok(/N1  - <p><strong>Capture: “?Figure 2/.test(j), "the capture from that page is a note on it");
  assert.ok(/N1  - <p><strong>Question: Does rye matter\?/.test(j), "a linked question too");
  assert.ok(/L1  - Sourdough starters levain \(Zotero\)\/media\/Figure 2-.+\.png/.test(j) === false && /L1  - media\/Figure 2-.+\.png/.test(j), "files by path inside the folder");
  const tr = recs[1];
  assert.ok(tr.includes("TY  - GEN") && tr.includes("(NODE trail)") && tr.includes("For the bake-off"));
  assert.ok(tr.includes("Try 100% hydration"), "loose notes go on the trail's record");
  assert.ok(tr.includes("City Archives · Box 3 · Page 4"));
  assert.ok(ris.split("\r\n").every((l) => l === "" || /^[A-Z][A-Z0-9]  - /.test(l)), "every line is a RIS field");
  ok("Zotero: RIS records per source with notes and files, and one for the trail");
}

// ---- The phone's ZIP ----
{
  assert.strictEqual(crc32(Buffer.from("123456789")), 0xcbf43926);
  const out = X.exportTrail(snap, "obsidian", { media });
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const zip = storeZip([...out.files.map((f) => ({ name: f.path, data: f.text })), ...out.media.map((m) => ({ name: m.path, data: png }))]);
  const back = readZip(Buffer.from(zip));
  assert.strictEqual(back.length, out.files.length + out.media.length);
  assert.strictEqual(back.find((e) => e.name.endsWith("Wild yeast in rye starters.md")).data.toString(), byPath(out, "/Wild yeast in rye starters.md").text, "UTF-8 text round trip");
  assert.throws(() => storeZip([{ name: "../x", data: "1" }]), /Bad name/);
  ok("storeZip writes a ZIP that reads back, with UTF-8 names and text");
}

console.log(`\n${n} passed`);
