// Watch a saved page (B95, Sven 2026-12-03): once a day while NODE is open,
// a watched page is loaded again (logged out) and its text compared with its
// newest saved copy (B87). The card says when it changed; Compare shows what
// was added and removed. No Electron or DOM imports.

const DAY = 24 * 60 * 60 * 1000;
const MAX_LINES = 3000; // per side, for the comparison

// Text as lines worth comparing: spaces collapsed, empty lines dropped.
function lines(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, MAX_LINES);
}

// Line diff (longest common subsequence). Returns [{ op: "=", "+", "-", text }]
// in order. Large inputs fall back to set differences, still in order.
function diffLines(before, after) {
  const a = lines(before), b = lines(after);
  if (a.length * b.length > 4e6) {
    const sa = new Set(a), sb = new Set(b);
    return [...a.filter((x) => !sb.has(x)).map((text) => ({ op: "-", text })), ...b.map((text) => ({ op: sa.has(text) ? "=" : "+", text }))];
  }
  const n = a.length, m = b.length;
  const w = m + 1;
  const L = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = a[i] === b[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) out.push({ op: "=", text: a[i++] }), j++;
    else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) out.push({ op: "-", text: a[i++] });
    else out.push({ op: "+", text: b[j++] });
  }
  while (i < n) out.push({ op: "-", text: a[i++] });
  while (j < m) out.push({ op: "+", text: b[j++] });
  return out;
}

const summarize = (diff) => ({ added: diff.filter((d) => d.op === "+").length, removed: diff.filter((d) => d.op === "-").length });

// The same words in the same order, however the lines break (a copy saved
// by an older NODE has its text on fewer lines).
const sameText = (a, b) => String(a || "").replace(/\s+/g, "") === String(b || "").replace(/\s+/g, "");

// Only the changes, with up to `context` unchanged lines around each, and a
// "…" row for each gap.
function changesOnly(diff, context = 2) {
  const keep = new Array(diff.length).fill(false);
  diff.forEach((d, i) => {
    if (d.op === "=") return;
    for (let k = Math.max(0, i - context); k <= Math.min(diff.length - 1, i + context); k++) keep[k] = true;
  });
  const out = [];
  let gap = false;
  diff.forEach((d, i) => {
    if (keep[i]) {
      if (gap) out.push({ op: "…", text: "" });
      gap = false;
      out.push(d);
    } else gap = true;
  });
  if (gap && out.length) out.push({ op: "…", text: "" });
  return out;
}

// Is a watched card due for a check?
function due(watch, now = Date.now(), every = DAY) {
  return Boolean(watch?.on) && (!watch.at || now - watch.at >= every);
}

module.exports = { DAY, lines, diffLines, summarize, sameText, changesOnly, due };
