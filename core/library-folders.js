// Library folders (B150): flat folders for the media library, outside of
// trails. An item can be in a trail and in any number of folders. Folders are
// a list ({ id, name, createdAt }); an item's folders are ids in its
// `collections` list (its `folder` is the kind of file: screenshots, media…).
// No Electron or DOM imports; the desktop and the phone both use this.

const NAME_MAX = 60;
const FOLDERS_MAX = 200;
const cleanName = (name) => String(name || "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

function newId(now = Date.now()) {
  return `f${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// Returns { folders, folder } or { folders, error }. Names are unique
// (ignoring case).
function createFolder(folders, name, { now = Date.now(), id } = {}) {
  const n = cleanName(name);
  if (!n) return { folders, error: "A folder needs a name." };
  if (folders.length >= FOLDERS_MAX) return { folders, error: `At most ${FOLDERS_MAX} folders.` };
  const same = folders.find((f) => f.name.toLowerCase() === n.toLowerCase());
  if (same) return { folders, error: `There is already a folder called “${same.name}”.` };
  const folder = { id: id || newId(now), name: n, createdAt: now };
  return { folders: [...folders, folder], folder };
}
function renameFolder(folders, id, name) {
  const n = cleanName(name);
  if (!n) return { folders, error: "A folder needs a name." };
  const same = folders.find((f) => f.id !== id && f.name.toLowerCase() === n.toLowerCase());
  if (same) return { folders, error: `There is already a folder called “${same.name}”.` };
  if (!folders.some((f) => f.id === id)) return { folders, error: "That folder is gone." };
  return { folders: folders.map((f) => (f.id === id ? { ...f, name: n } : f)) };
}
// Deleting a folder keeps its items (they stay in the Library and their trails).
function deleteFolder(folders, items, id) {
  return { folders: folders.filter((f) => f.id !== id), items: items.map((it) => (it.collections?.includes(id) ? { ...it, collections: it.collections.filter((c) => c !== id) } : it)) };
}
// In or out of a folder.
function setInFolder(items, itemId, folderId, on) {
  return items.map((it) => {
    if (String(it.id) !== String(itemId)) return it;
    const have = new Set(it.collections || []);
    if (on) have.add(folderId);
    else have.delete(folderId);
    return { ...it, collections: [...have] };
  });
}
// The folders an item is in, by name, in folder order.
function foldersOf(folders, item) {
  const ids = new Set(item?.collections || []);
  return folders.filter((f) => ids.has(f.id));
}
// Folder names sorted for menus (A to Z), with how many items each holds.
function listed(folders, items) {
  return [...folders]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    .map((f) => ({ ...f, count: items.filter((it) => it.collections?.includes(f.id)).length }));
}
// The trails items were saved in: [{ id, name, count }], most items first.
function trailsOf(items) {
  const by = new Map();
  for (const it of items) {
    const t = it.session || (it.trail ? { id: it.trail, name: it.trailName } : null);
    if (!t?.id) continue;
    const row = by.get(t.id) || { id: t.id, name: t.name || "Trail", count: 0 };
    row.count++;
    by.set(t.id, row);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
// What the Library shows: kind ("all" or a file folder), folder id or "",
// trail id or "".
function filter(items, { kind = "all", folder = "", trail = "" } = {}) {
  return items.filter((it) => (kind === "all" || it.folder === kind) && (!folder || it.collections?.includes(folder)) && (!trail || (it.session?.id || it.trail) === trail));
}

module.exports = { NAME_MAX, FOLDERS_MAX, cleanName, createFolder, renameFolder, deleteFolder, setInFolder, foldersOf, listed, trailsOf, filter };
