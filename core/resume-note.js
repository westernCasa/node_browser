// Resume note (B155): a short note on a trail about where the person left
// off, so they can pick it up later without reading the whole history.
// Reddit feedback (r/secondbrain, 2026-12-20): prompts, not required fields;
// even one sentence helps; on return, show the note with a way back to the
// source it names.
//
// The trail keeps its latest note (trail.resume: { text, at, card, url,
// title }); each saved note is also a "noted" event with its own time, so the
// timeline keeps the older ones. Clearing the note is an "edited" event.
// The note is private: it is not put in trail files or exports.
// No Electron or DOM imports; the desktop (in the page too) and the phone use this.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NodeResumeNote = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const MAX = 1000; // characters
  // Prompts the person can tap to start a line. None is required.
  const PROMPTS = [
    { id: "open", label: "Still checking", start: "Still checking " },
    { id: "changed", label: "Changed my view", start: "This changed my view: " },
    { id: "next", label: "Next", start: "Next, check " },
  ];
  const PLACEHOLDER = "Still checking X. This source changed my view. Next, check Y. One sentence is enough.";
  // Cards that can be the note's source: ones with a web address.
  const SOURCE_KINDS = ["page", "video", "media", "moment", "search", "capture"];

  function clean(text) {
    return String(text ?? "")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, MAX);
  }

  // Adds a prompt's start on a new line at the end of the text (or on the
  // first line when the text is empty). Returns { text, caret }.
  function addPrompt(text, id) {
    const p = PROMPTS.find((x) => x.id === id);
    const t = String(text || "");
    if (!p) return { text: t, caret: t.length };
    const before = t.replace(/\s+$/, "");
    const out = (before ? `${before}\n` : "") + p.start;
    return { text: out.slice(0, MAX), caret: Math.min(out.length, MAX) };
  }

  const okUrl = (u) => /^https?:\/\//i.test(String(u || ""));

  // The cards a note can point back to, newest first (cards are kept in the
  // order they were added): { card, title, url }.
  // isSensitive: a function (url) -> true for sign-in and payment pages (B66).
  function sources(cards, { isSensitive = () => false, max = 40 } = {}) {
    return (cards || [])
      .filter((c) => c && !c.removed && SOURCE_KINDS.includes(c.kind) && okUrl(c.url) && !isSensitive(c.url))
      .reverse()
      .slice(0, max)
      .map((c) => ({ card: c.id, title: String(c.title || c.url).slice(0, 200), url: c.url }));
  }

  // The first line of the note, for one-line places (the pick-up list).
  function firstLine(text, max = 120) {
    const line = String(text || "").split("\n").find((l) => l.trim()) || "";
    const t = line.trim();
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  }

  return { MAX, PROMPTS, PLACEHOLDER, SOURCE_KINDS, clean, addPrompt, sources, firstLine };
});
