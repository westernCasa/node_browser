// Pages becoming cards on the phone, by the desktop rule (B104, B157): a page
// becomes a card when the person saves from it (capture, moment), searches
// from it or asks AI about it. Time on screen and scrolling no longer make a
// card (B157, Sven 2026-12-25); time on page is still counted, so other
// visits stay in the timeline as "timeline only" with it. The card goes in
// the flow after its tab card, with an arrow (core/trail.js placePage, core/flow.js).
// Sign-in and payment pages never become cards. Applies to every trail
// (Sven, 2026-11-15). No React Native imports (tested in Node).
const Prov = require("../../core/provenance");

const ENGAGE_MS = 20000;

function createEngagement({ store, trailOf, onCard = () => {}, onNamed = () => {}, now = () => Date.now() }) {
  const pages = new Map(); // tab id -> { url, from, via, trail, shownMs, engaged }
  const lastUrl = new Map(); // tab id -> the page before

  function ended(tabId) {
    const p = pages.get(tabId);
    if (!p) return;
    lastUrl.set(tabId, p.url);
    if (!p.engaged && p.shownMs > 0) store.bounce(p.trail, p.url, p.shownMs, { via: p.via, at: now() });
    pages.delete(tabId);
  }

  // B128: a new trail takes its name from its first search, or else from its
  // first page's title (core/trail.js nameFromPage).
  function nameTrail(p) {
    if (!store.get(p.trail)?.trail.autoName) return;
    const named = (p.via?.how === "search" && p.via.query && store.autoName(p.trail, p.via.query)) || store.nameFromPage(p.trail, p.url, p.title);
    if (named) onNamed(p.trail);
  }

  return {
    ENGAGE_MS,
    // A tab loaded a new page. openedFrom: the page that opened this tab.
    started(tabId, url, { openedFrom = "", title = "" } = {}) {
      const prev = pages.get(tabId);
      if (prev && prev.url === url) return;
      ended(tabId);
      if (!/^https?:/i.test(url || "")) return;
      const from = lastUrl.get(tabId) || openedFrom || "";
      const p = { url, from, via: Prov.fromPage(from), trail: trailOf(tabId), title, shownMs: 0, engaged: false };
      pages.set(tabId, p);
      nameTrail(p);
    },
    title(tabId, title) {
      const p = pages.get(tabId);
      if (p && title) {
        p.title = title;
        nameTrail(p);
      }
    },
    ended,
    closed(tabId) {
      ended(tabId);
      lastUrl.delete(tabId);
    },
    // Once a second, with the tabs on screen: time on page (B157: it no
    // longer makes a card). Returns [] (kept for callers).
    tick(onScreenIds, ms = 1000) {
      for (const id of onScreenIds) {
        const p = pages.get(id);
        if (p && !p.engaged) p.shownMs += ms;
      }
      return [];
    },
    // Captured, searched from, asked about: the page becomes a card now.
    // Scrolling no longer counts (B157).
    engage(tabId, reason) {
      if (reason === "scroll" || reason === "dwell") return null;
      const p = pages.get(tabId);
      if (!p || p.engaged) return null;
      p.engaged = true;
      const card = store.placePage(p.trail, p.url, { title: p.title, from: p.from, via: p.via, reason, at: now() });
      if (card) onCard(card, p.trail);
      return card;
    },
    page: (tabId) => pages.get(tabId) || null,
  };
}

module.exports = { createEngagement, ENGAGE_MS };
