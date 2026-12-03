// A trail as one compressed file with its media (B135, Project doc 31):
// "<trail>.trail.zip" holding the trail file (node-trail v2), the media the
// person ticked (screenshots, images, recordings and page pictures, in
// media/) and saved copies of pages (copies/<sha256>.mhtml). The trail file's
// cards name their files ("File: [screenshot](media/…)"), so a package opens
// with its pictures, and the trail file alone still reads as before.
// No Electron or DOM imports.

const { writeZip, readZip } = require("./zip");

const SUFFIX = ".trail.zip";
const TEXT_MAX = 5 * 1024 * 1024; // as a trail file on its own
// Kinds of file a package may carry in media/, by extension.
const MEDIA_EXT = {
  jpg: "image", jpeg: "image", png: "image", webp: "image", gif: "image",
  mp4: "video", m4v: "video", mov: "video", webm: "video",
  m4a: "audio", mp3: "audio", aac: "audio", ogg: "audio", opus: "audio", wav: "audio",
};
const extOf = (name) => (String(name || "").match(/\.([a-z0-9]{2,5})$/i) || [])[1]?.toLowerCase() || "";

// The package's name for a card's file: media/<card>-<what>.<ext>.
function mediaPath(cardId, what, fileName) {
  const ext = extOf(fileName);
  if (!MEDIA_EXT[ext]) return "";
  const id = String(cardId || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 60);
  return id ? `media/${id}-${what}.${ext}` : "";
}

// A file name for the package, from the trail's name.
function packageName(name) {
  return `${String(name || "Trail").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Trail"}${SUFFIX}`;
}
const isPackagePath = (file) => /\.trail\.zip$/i.test(String(file || "")) || /\.zip$/i.test(String(file || ""));

// text: the trail file. media: [{ path: "media/…", data }]. copies:
// [{ sha256, data }]. Returns the package as a Buffer.
function packTrail({ name = "Trail", text, media = [], copies = [], at } = {}) {
  const md = packageName(name).replace(/\.zip$/, ".md");
  const entries = [{ name: md, data: Buffer.from(String(text || ""), "utf8") }];
  for (const m of media) {
    if (!/^media\/[A-Za-z0-9._-]+$/.test(m.path || "") || !MEDIA_EXT[extOf(m.path)]) continue;
    entries.push({ name: m.path, data: m.data });
  }
  for (const c of copies) if (/^[0-9a-f]{64}$/.test(c.sha256 || "")) entries.push({ name: `copies/${c.sha256}.mhtml`, data: c.data });
  return writeZip(entries, at ? { at: new Date(at) } : {});
}

// buf → { text, media: Map("media/…" → Buffer), copies: Map(sha256 → Buffer) }.
// Throws an Error to show as is when the file is not a trail package.
function unpackTrail(buf) {
  const entries = readZip(buf);
  const mds = entries.filter((e) => !e.name.includes("/") && /\.md$/i.test(e.name));
  if (mds.length !== 1) throw new Error(mds.length ? "The package has more than one trail file." : "There is no trail file in this package.");
  if (mds[0].data.length > TEXT_MAX) throw new Error("The trail file is too large (over 5 MB).");
  const media = new Map();
  const copies = new Map();
  for (const e of entries) {
    if (/^media\/[A-Za-z0-9._-]+$/.test(e.name) && MEDIA_EXT[extOf(e.name)]) media.set(e.name, e.data);
    const c = e.name.match(/^copies\/([0-9a-f]{64})\.mhtml$/);
    if (c) copies.set(c[1], e.data);
  }
  return { name: mds[0].name, text: mds[0].data.toString("utf8"), media, copies };
}

module.exports = { SUFFIX, MEDIA_EXT, extOf, mediaPath, packageName, isPackagePath, packTrail, unpackTrail };
