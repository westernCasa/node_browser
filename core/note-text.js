// Longer notes (B153): a note's text is plain Markdown, a small part of it:
// "# " and "## " headings, "- " (or "* ") and "1. " lists, **bold** and
// *italic* (or _italic_). Everything else is text, so other tools (Obsidian,
// Notion, the trail file) read the same note. Plus the note's font: sans
// (Barlow), serif (Source Serif 4) or mono (JetBrains Mono).
// No Electron or DOM imports; the desktop (in the page too) and the phone use this.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NodeNoteText = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const FONTS = ["sans", "serif", "mono"];
  const FONT_LABEL = { sans: "Sans", serif: "Serif", mono: "Mono" };
  const isFont = (f) => FONTS.includes(f);
  const MAX = 20000; // characters in a note

  // "**bold** and *italic*" → [{ text, bold, italic }]. Markers without a
  // partner stay as text.
  function inline(s) {
    const out = [];
    const str = String(s ?? "");
    const re = /(\*\*|__)(?=\S)([\s\S]*?\S)\1|(\*|_)(?=\S)([\s\S]*?\S)\3/g;
    let last = 0;
    let m;
    while ((m = re.exec(str))) {
      // "_" inside a word (snake_case) is text.
      if (m[3] === "_" && ((m.index > 0 && /\w/.test(str[m.index - 1])) || /\w/.test(str[re.lastIndex] || ""))) continue;
      if (m.index > last) out.push({ text: str.slice(last, m.index) });
      if (m[1]) for (const part of inline(m[2])) out.push({ ...part, bold: true });
      else for (const part of inline(m[4])) out.push({ ...part, italic: true });
      last = re.lastIndex;
    }
    if (last < str.length) out.push({ text: str.slice(last) });
    return out.filter((p) => p.text);
  }

  // The note as blocks: { type: "h1" | "h2" | "p" | "ul" | "ol" | "gap",
  // parts } (lists: { type, items: [{ parts, n }] }). A blank line is a gap.
  function blocks(text) {
    const out = [];
    for (const raw of String(text ?? "").replace(/\r\n?/g, "\n").split("\n")) {
      const line = raw.replace(/\s+$/, "");
      let m;
      if (!line.trim()) {
        if (out.length && out.at(-1).type !== "gap") out.push({ type: "gap" });
      } else if ((m = /^\s*##\s+(.*)$/.exec(line))) out.push({ type: "h2", parts: inline(m[1]) });
      else if ((m = /^\s*#\s+(.*)$/.exec(line))) out.push({ type: "h1", parts: inline(m[1]) });
      else if ((m = /^\s*[-*•]\s+(.*)$/.exec(line))) {
        const last = out.at(-1);
        if (last?.type === "ul") last.items.push({ parts: inline(m[1]) });
        else out.push({ type: "ul", items: [{ parts: inline(m[1]) }] });
      } else if ((m = /^\s*(\d{1,4})[.)]\s+(.*)$/.exec(line))) {
        const last = out.at(-1);
        if (last?.type === "ol") last.items.push({ parts: inline(m[2]), n: Number(m[1]) });
        else out.push({ type: "ol", items: [{ parts: inline(m[2]), n: Number(m[1]) }] });
      } else out.push({ type: "p", parts: inline(line) });
    }
    while (out.at(-1)?.type === "gap") out.pop();
    return out;
  }

  // The note as one line without markers (titles, lists, search).
  function plain(text) {
    return blocks(text)
      .flatMap((b) => (b.items ? b.items.map((it) => it.parts) : b.parts ? [b.parts] : []))
      .map((parts) => parts.map((p) => p.text).join(""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // The size a note card needs (world units): wider for long notes, as tall
  // as its lines, at most 640 (longer notes scroll inside the card).
  function size(text, font = "sans") {
    const t = String(text ?? "");
    const w = t.length > 280 ? 340 : 260;
    const perLine = Math.floor((w - 24) / (font === "mono" ? 8.4 : 7.4));
    let h = 24 + 20 + 22; // padding, the NOTE label and the author line
    for (const b of blocks(t)) {
      if (b.type === "gap") h += 8;
      else if (b.type === "h1") h += 32 * Math.max(1, Math.ceil(plainParts(b.parts).length / (perLine * 0.65)));
      else if (b.type === "h2") h += 24 * Math.max(1, Math.ceil(plainParts(b.parts).length / (perLine * 0.8)));
      else if (b.items) for (const it of b.items) h += 20 * Math.max(1, Math.ceil((plainParts(it.parts).length + 3) / perLine));
      else h += 20 * Math.max(1, Math.ceil(plainParts(b.parts).length / perLine));
    }
    return { w, h: Math.max(110, Math.min(640, Math.round(h))) };
  }
  const plainParts = (parts) => parts.map((p) => p.text).join("");

  // Editing helpers for the toolbars: text and a selection [start, end) in,
  // { text, start, end } out.
  function wrap(text, start, end, mark) {
    const t = String(text ?? "");
    const sel = t.slice(start, end);
    // Already wrapped: take the marks off.
    if (t.slice(start - mark.length, start) === mark && t.slice(end, end + mark.length) === mark) {
      return { text: t.slice(0, start - mark.length) + sel + t.slice(end + mark.length), start: start - mark.length, end: end - mark.length };
    }
    const body = sel || (mark === "**" ? "bold" : "italic");
    return { text: t.slice(0, start) + mark + body + mark + t.slice(end), start: start + mark.length, end: start + mark.length + body.length };
  }
  // A line prefix ("# ", "## ", "- ", "1. ") on every line of the selection;
  // pressing it again takes it off.
  const PREFIX_RE = /^(#{1,2}\s+|[-*•]\s+|\d{1,4}[.)]\s+)/;
  function prefix(text, start, end, kind) {
    const t = String(text ?? "");
    const a = t.lastIndexOf("\n", start - 1) + 1;
    const bEnd = t.indexOf("\n", end);
    const b = bEnd < 0 ? t.length : bEnd;
    const lines = t.slice(a, b).split("\n");
    const want = (i) => (kind === "ol" ? `${i + 1}. ` : { h1: "# ", h2: "## ", ul: "- " }[kind]);
    const has = lines.every((l, i) => l.startsWith(want(i)) || (kind === "ol" && /^\d{1,4}[.)]\s+/.test(l)));
    const next = lines.map((l, i) => (has ? l.replace(PREFIX_RE, "") : want(i) + l.replace(PREFIX_RE, ""))).join("\n");
    const out = t.slice(0, a) + next + t.slice(b);
    // No selection: the caret stays where it was in the line's text.
    if (start === end && lines.length === 1) {
      const caret = Math.max(a, start + next.length - lines[0].length);
      return { text: out, start: caret, end: caret };
    }
    return { text: out, start: a, end: a + next.length };
  }
  // Enter in a list line continues the list ("- " or the next number); Enter
  // on an empty list line ends the list. Returns null when nothing special.
  function enter(text, caret) {
    const t = String(text ?? "");
    const a = t.lastIndexOf("\n", caret - 1) + 1;
    const line = t.slice(a, caret);
    const m = /^(\s*)([-*•]|\d{1,4}[.)])\s+(.*)$/.exec(line);
    if (!m) return null;
    if (!m[3].trim()) return { text: t.slice(0, a) + t.slice(caret), caret: a };
    const next = /\d/.test(m[2]) ? `${Number(m[2].replace(/\D/g, "")) + 1}${m[2].slice(-1)} ` : `${m[2]} `;
    const ins = `\n${m[1]}${next}`;
    return { text: t.slice(0, caret) + ins + t.slice(caret), caret: caret + ins.length };
  }

  return { FONTS, FONT_LABEL, isFont, MAX, inline, blocks, plain, size, wrap, prefix, enter };
});
