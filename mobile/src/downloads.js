// Downloads on the phone (B152): images, video and audio a page links to go
// into NODE (the trail and a Library folder) instead of only playing in the
// tab. Which addresses count, the file's name and its kind.

const EXT = {
  jpg: "image", jpeg: "image", png: "image", gif: "image", webp: "image", heic: "image",
  mp4: "video", m4v: "video", mov: "video", webm: "video",
  mp3: "audio", m4a: "audio", aac: "audio", wav: "audio", ogg: "audio", opus: "audio",
};
function extOf(url) {
  try {
    const p = new URL(url).pathname;
    return (p.match(/\.([a-z0-9]{2,5})$/i) || [])[1]?.toLowerCase() || "";
  } catch (_) {
    return "";
  }
}
// A link straight to a media file (http or https).
const isDownloadUrl = (url) => /^https?:/i.test(String(url || "")) && Boolean(EXT[extOf(url)]);
const kindOf = (url) => EXT[extOf(url)] || "";
// "clip.webm" from the address; a safe name for this phone's files.
function fileName(url) {
  let base = "download";
  try {
    base = decodeURIComponent(new URL(url).pathname.split("/").pop() || "download");
  } catch (_) {}
  const clean = base.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return clean || "download";
}

module.exports = { isDownloadUrl, kindOf, fileName, extOf };
