// Tab cards (B156): every tab in a trail is a card on its canvas, so tabs can
// be moved, grouped and linked like other cards instead of being only
// history (Sven, 2026-12-25).
//
// A tab card is { kind: "tab", url, title, closed }. url and title are the
// page the tab shows now (or showed last, when closed). Each page the tab
// shows is a "navigated" event tied to the card ({ card, data: { url, title } }),
// with its own time, so the tab's history is part of the trail's events and
// the timeline. Closing and reopening are "edited" events with data.tab
// "closed" or "open". A trail file keeps the history on the card instead
// (card.history), since it has no events.
//
// Private tabs, and sign-in, account and payment pages, are never recorded
// (B66): the caller checks with recordable() before anything is written.
// No Electron or DOM imports; the desktop (in the page too) and the phone use this.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./urls").isSensitiveUrl);
  else root.NodeTabCard = factory(null);
})(typeof window !== "undefined" ? window : globalThis, function (isSensitiveUrl) {
  const SIZE = [300, 290];
  const HISTORY_MAX = 200; // pages kept in a trail file's tab card
  const SHOWN = 4; // pages listed on the card
  const TITLE_MAX = 300;
  const NEW_TITLE = "New tab";

  // A page that can be in a tab's history: a web page that is not a
  // sign-in, account or payment page (core/urls.js). In the page, where
  // core/urls.js isn't loaded, nothing is recordable: only main.js and the
  // phone record.
  function recordable(url) {
    if (!isSensitiveUrl || !/^https?:\/\//i.test(String(url || ""))) return false;
    return !isSensitiveUrl(url);
  }

  const oneLine = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
  const cleanTitle = (t) => oneLine(t).slice(0, TITLE_MAX);

  function hostOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch (_) {
      return "";
    }
  }

  // The tab's pages from the trail's events, newest first:
  // [{ url, title, at }]. The same page twice in a row (a reload) counts
  // once. titleOf(url): a better title than the event's (the page's title
  // once it loaded), or "". A card from a trail file (no events) uses its
  // own history.
  function history(events, card, titleOf) {
    if (!card) return [];
    const out = [];
    for (const e of events || []) {
      if (e.type !== "navigated" || e.card !== card.id || !e.data?.url) continue;
      const last = out[out.length - 1];
      if (last && last.url === e.data.url) {
        last.at = e.at;
        if (e.data.title) last.title = cleanTitle(e.data.title);
        continue;
      }
      out.push({ url: e.data.url, title: cleanTitle(e.data.title || ""), at: e.at });
    }
    let list = out.length ? out.reverse() : (card.history || []).map((h) => ({ url: h.url, title: cleanTitle(h.title || ""), at: h.at || 0 }));
    list = list.filter((h) => /^https?:/i.test(h.url || ""));
    const own = cleanTitle(card.title);
    for (const h of list) h.title = (titleOf && titleOf(h.url)) || (own && h.url === card.url ? own : "") || h.title || hostOf(h.url) || h.url;
    return list;
  }

  // What the card shows: its title, the site, "Open" or "Closed", how many
  // pages, and the last few pages (newest first, the current one first).
  function face(card, list) {
    const pages = list || [];
    const title = cleanTitle(card?.title) || pages[0]?.title || (card?.url ? hostOf(card.url) : "") || NEW_TITLE;
    const n = pages.length;
    return {
      title,
      host: card?.url ? hostOf(card.url) : "",
      state: card?.closed ? "Closed" : "Open",
      count: n ? `${n} ${n === 1 ? "page" : "pages"}` : "",
      pages: pages.slice(0, SHOWN),
      more: Math.max(0, n - SHOWN),
    };
  }

  // A tab card's history for a trail file: newest first, at most HISTORY_MAX.
  function fileHistory(list) {
    return (list || []).slice(0, HISTORY_MAX).map((h) => ({ url: h.url, title: cleanTitle(h.title), ...(h.at ? { at: h.at } : {}) }));
  }

  return { SIZE, SHOWN, NEW_TITLE, HISTORY_MAX, recordable, cleanTitle, history, face, fileHistory, hostOf };
});
