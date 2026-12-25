// Tab cards on the phone (B156, core/tab-card.js): every phone tab in a
// trail is a card on its canvas, like on the desktop. A tab's first web page
// makes its card (near the card of the tab it was opened from, with an
// arrow); each page after that is a navigated event tied to the card.
// Closing the tab marks the card Closed; opening a card from the canvas
// reopens it. The phone has no double-tap to make one (standing rule: no
// phone canvas editing). Sign-in and payment pages are never recorded.
// No React Native imports (tested in Node: mobile/test/tab-cards.test.js).
const TabCard = require("../../core/tab-card");

function createTabCards({ store, onChange = () => {}, now = () => Date.now() }) {
  const cardOf = new Map(); // tab id -> { trail, card }

  return {
    // A tab showed a web page. tab: { id, trail, private, card, openedFromTab }.
    // Returns the card's id (to keep on the tab), or "".
    page(tab, url, title = "") {
      if (!tab || tab.private || !tab.trail || !store.has(tab.trail) || !TabCard.recordable(url)) return cardOf.get(tab?.id)?.card || "";
      const trail = tab.trail;
      const known = cardOf.get(tab.id);
      const id = (known && known.trail === trail && known.card) || tab.card || "";
      const have = id && store.card(trail, id);
      if (have) {
        cardOf.set(tab.id, { trail, card: have.id });
        const wasClosed = have.closed;
        if (wasClosed) store.tabClosed(trail, have.id, false, { at: now() });
        if (store.tabVisit(trail, have.id, url, { title, at: now() }) || wasClosed) onChange(trail, have.id);
        return have.id;
      }
      if (store.get(trail)?.trail.readonly) return "";
      const opener = tab.openedFromTab ? cardOf.get(tab.openedFromTab) : null;
      const source = opener && opener.trail === trail ? opener.card : "";
      const card = store.tabCard(trail, { url, title, source, at: now() });
      if (!card) return "";
      cardOf.set(tab.id, { trail, card: card.id });
      onChange(trail, card.id);
      return card.id;
    },
    // The page's title once it loaded.
    title(tabId, url, title) {
      const k = cardOf.get(tabId);
      if (k && store.tabTitle(k.trail, k.card, url, title)) onChange(k.trail, k.card);
    },
    // The tab closed: its card stays, marked Closed.
    closed(tabId) {
      const k = cardOf.get(tabId);
      cardOf.delete(tabId);
      if (k && store.tabClosed(k.trail, k.card, true, { at: now() })) onChange(k.trail, k.card);
    },
    // The tab already open for a card, if any.
    tabFor(trail, cardId) {
      for (const [tabId, k] of cardOf) if (k.trail === trail && k.card === cardId) return tabId;
      return "";
    },
    // Can this card be reopened on the phone? (A card still open on another
    // device is not: its page opens in a new tab with its own card.)
    canReopen: (trail, cardId) => store.takeTab(trail, cardId),
    // At start: phone tabs are not kept between runs, so every phone tab card
    // still marked open is closed.
    start() {
      const n = store.closeStrayTabs(new Set(), { at: now() });
      if (n) onChange("", "");
      return n;
    },
    cardOf: (tabId) => cardOf.get(tabId)?.card || "",
  };
}

module.exports = { createTabCards };
