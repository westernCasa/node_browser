// Live screenshots on the phone (B134 follow-up): a screenshot whose image is
// on another device is drawn again here from its page, at its spot, and kept
// in the app's own folder (documents/live). Which cards need it, and where
// their drawing is.
import { Directory, File, Paths } from "expo-file-system";

const { drawLive } = require("../../core/spot");

const M = require("./trailModel");
const isShot = (c) => (c?.kind === "media" && c.media === "screenshot") || c?.kind === "capture";
const fileName = (cardId) => `shot-live-${String(cardId).toLowerCase().replace(/[^a-z0-9-]/g, "")}.jpg`;

function dir() {
  const d = new Directory(Paths.document, "live");
  if (!d.exists) d.create();
  return d;
}

// The drawing of a card on this phone, or "".
function liveUri(c) {
  if (!c?.live?.file || !/^shot-live-[a-z0-9-]+\.jpg$/.test(c.live.file)) return "";
  try {
    const f = new File(dir(), c.live.file);
    return f.exists ? f.uri : "";
  } catch (_) {
    return "";
  }
}

// A screenshot with a spot whose image isn't on this phone and that hasn't
// been drawn here yet.
function needsLive(c) {
  return M.needsLive(c, Boolean(liveUri(c)));
}

// Moves a drawn picture into documents/live; returns its file name.
function keep(tmpUri, cardId) {
  const name = fileName(cardId);
  const dest = new File(dir(), name);
  if (dest.exists) dest.delete();
  new File(tmpUri).move(dest);
  return name;
}

export { drawLive, isShot, liveUri, needsLive, keep, fileName };
