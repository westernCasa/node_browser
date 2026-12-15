// Library folders on the phone (B150): the same flat folders as the desktop
// (core/library-folders.js), kept on this phone in library-folders.json. A
// media item is "<trail>:<card>"; its folders are kept by that key.
const LF = require("../../core/library-folders");

const FILE = "library-folders.json";
const keyOf = (m) => `${m.trail}:${m.card}`;

function load(storage) {
  try {
    const d = JSON.parse(storage.read(FILE) || "{}");
    return { folders: Array.isArray(d.folders) ? d.folders : [], members: d.members && typeof d.members === "object" ? d.members : {} };
  } catch (_) {
    return { folders: [], members: {} };
  }
}
const save = (storage, state) => storage.write(FILE, JSON.stringify(state));

// Media items (trailModel.allMedia) with their folders as `collections`.
const withFolders = (state, media) => media.map((m) => ({ ...m, id: keyOf(m), collections: state.members[keyOf(m)] || [] }));

// Each returns { state, error? } and saves when it changed something.
function create(storage, state, name) {
  const r = LF.createFolder(state.folders, name);
  if (r.error) return { state, error: r.error };
  const next = { ...state, folders: r.folders };
  save(storage, next);
  return { state: next, folder: r.folder };
}
function rename(storage, state, id, name) {
  const r = LF.renameFolder(state.folders, id, name);
  if (r.error) return { state, error: r.error };
  const next = { ...state, folders: r.folders };
  save(storage, next);
  return { state: next };
}
function remove(storage, state, id) {
  const members = {};
  for (const [k, ids] of Object.entries(state.members)) members[k] = ids.filter((x) => x !== id);
  const next = { folders: state.folders.filter((f) => f.id !== id), members };
  save(storage, next);
  return { state: next };
}
function setIn(storage, state, item, folderId, on) {
  const k = keyOf(item);
  const have = new Set(state.members[k] || []);
  if (on) have.add(folderId);
  else have.delete(folderId);
  const next = { ...state, members: { ...state.members, [k]: [...have] } };
  save(storage, next);
  return { state: next };
}

module.exports = { FILE, keyOf, load, save, withFolders, create, rename, remove, setIn, listed: LF.listed, filter: LF.filter };
