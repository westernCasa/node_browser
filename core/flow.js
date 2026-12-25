// Flow map (B157): where a new card goes on the trail canvas. Cards land in
// a flow from left to right, like a Miro flow map (Sven, 2026-12-25), not
// in the nearest free spot (B104's core/placement.js, still used for nothing
// new): a card goes to the right of the card it came from (its parent: the
// tab card a page was read in, the page a quote was saved from), below the
// parent's other children, so branches stack downward. Cards the person
// moved stay where they are; new cards flow from wherever their parent is
// now. Nothing else moves.
// No Electron or DOM imports.
//
// view: { cards: [{ id, x, y, w, h, removed }], groups: [{ id, x, y, w, h, suggested }],
//         lines: [{ from, to, flow }] }

const GAP_X = 72; // between a card and the column of its children (room for the arrow)
const GAP_Y = 24; // between cards in a column
const ROOT_GAP = 64; // above a new root under everything
const STEP = 8; // how far down the search for a free spot moves each time

const live = (cards) => (cards || []).filter((c) => c && !c.removed && [c.x, c.y, c.w, c.h].every(Number.isFinite));
const hits = (a, b, m = 0) => !(a.x + a.w + m <= b.x || b.x + b.w + m <= a.x || a.y + a.h + m <= b.y || b.y + b.h + m <= a.y);
const inside = (p, g) => p.x >= g.x && p.x <= g.x + g.w && p.y >= g.y && p.y <= g.y + g.h;

// The cards that flow from parent: joined by a flow line from it and to the
// right of it, top to bottom.
function childrenOf(view, parent) {
  const ids = new Set((view.lines || []).filter((l) => l.flow && l.from === parent.id).map((l) => l.to));
  return live(view.cards).filter((c) => ids.has(c.id) && c.x >= parent.x + parent.w).sort((a, b) => a.y - b.y);
}

// The first free spot for a w × h card at x, from y down. Groups the parent
// is not in are kept clear too (a card does not land inside another group).
function freeAt(view, x, y, w, h, parent) {
  const cards = live(view.cards);
  const mid = parent ? { x: parent.x + parent.w / 2, y: parent.y + parent.h / 2 } : null;
  const groups = (view.groups || []).filter((g) => !g.suggested && !(mid && inside(mid, g)));
  let r = { x, y, w, h };
  for (let i = 0; i < 4000; i++) {
    const blocker = cards.find((c) => hits(r, c, GAP_Y / 2)) || groups.find((g) => hits(r, g, GAP_Y / 2));
    if (!blocker) return { x: Math.round(r.x), y: Math.round(r.y) };
    r = { ...r, y: Math.max(r.y + STEP, blocker.y + blocker.h + GAP_Y) };
  }
  return { x: Math.round(r.x), y: Math.round(r.y) };
}

// Where a new w × h card goes: { x, y }.
//   parent: the card it came from (or null).
//   near: { x, y }, used when the trail is empty.
function placeInFlow(view, parent, w, h, { near } = {}) {
  const cards = live(view.cards);
  if (parent && !parent.removed && [parent.x, parent.y, parent.w, parent.h].every(Number.isFinite)) {
    const kids = childrenOf(view, parent);
    const x = parent.x + parent.w + GAP_X;
    const y = kids.length ? Math.max(...kids.map((c) => c.y + c.h)) + GAP_Y : parent.y;
    return freeAt(view, x, y, w, h, parent);
  }
  // A root (a tab or search card with nothing before it): the left edge of
  // the trail, under everything.
  const groups = (view.groups || []).filter((g) => !g.suggested);
  if (!cards.length && !groups.length) return { x: Math.round(near?.x ?? 0), y: Math.round(near?.y ?? 0) };
  const all = [...cards, ...groups];
  const x = Math.min(...all.map((c) => c.x));
  const y = Math.max(...all.map((c) => c.y + c.h)) + ROOT_GAP;
  return freeAt(view, x, y, w, h, null);
}

module.exports = { placeInFlow, childrenOf, GAP_X, GAP_Y };
