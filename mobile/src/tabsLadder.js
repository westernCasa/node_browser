// B129: the Tabs button's ladder and trail-owned tabs, kept free of React so
// the phone tests can run it in Node.
//   one tap: page → Mosaic → Gallery → trail canvas → page
//   a second tap within DOUBLE_MS: the tab drawer instead
const DOUBLE_MS = 300;
const LADDER = {
  page: { step: 0, label: "Tabs", icon: undefined, spoken: "Tabs", next: "mosaic" },
  mosaic: { step: 1, label: "Mosaic", icon: "grid-outline", spoken: "Mosaic", next: "gallery" },
  gallery: { step: 2, label: "Gallery", icon: "albums-outline", spoken: "Gallery", next: "canvas" },
  canvas: { step: 3, label: "Canvas", icon: "git-network-outline", spoken: "Trail canvas", next: "page" },
};

// With one tab Mosaic has nothing to show, so the ladder skips it.
function nextLevel(from, tabCount) {
  const next = (LADDER[from] || LADDER.page).next;
  return next === "mosaic" && tabCount < 2 ? "gallery" : next;
}

// Each trail keeps its own tabs; only the current trail's are shown.
const tabsOfTrail = (tabs, trail) => tabs.filter((t) => t.trail === trail);

// Another trail became current: keep the active tab if it is the trail's,
// else its last active tab, else its newest; null means "open a new tab".
function tabAfterSwitch(tabs, trail, activeId, lastActiveId) {
  const mine = tabsOfTrail(tabs, trail);
  if (mine.some((t) => t.id === activeId)) return activeId;
  const back = mine.find((t) => t.id === lastActiveId) || mine[mine.length - 1];
  return back ? back.id : null;
}

// Open tabs per trail, for the trail switcher's chips.
function tabCounts(tabs) {
  const n = {};
  for (const t of tabs) if (t.trail) n[t.trail] = (n[t.trail] || 0) + 1;
  return n;
}

module.exports = { DOUBLE_MS, LADDER, nextLevel, tabsOfTrail, tabAfterSwitch, tabCounts };
