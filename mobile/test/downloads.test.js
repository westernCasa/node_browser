// Downloads on the phone (B152): src/downloads.js. Run: node mobile/test/downloads.test.js
const assert = require("assert");
const D = require("../src/downloads");
let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
};
test("links straight to images, video and audio count; pages don't", () => {
  for (const u of ["https://a.org/x.jpg", "https://a.org/clip.MP4?x=1", "http://a.org/talk.m4a", "https://a.org/p/photo.webp#top"]) assert.ok(D.isDownloadUrl(u), u);
  for (const u of ["https://a.org/", "https://a.org/page.html", "https://a.org/doc.pdf", "file:///x.jpg", "blob:https://a.org/1", "not a url"]) assert.ok(!D.isDownloadUrl(u), u);
});
test("the kind and the name", () => {
  assert.strictEqual(D.kindOf("https://a.org/x.jpeg"), "image");
  assert.strictEqual(D.kindOf("https://a.org/x.mov"), "video");
  assert.strictEqual(D.kindOf("https://a.org/x.opus"), "audio");
  assert.strictEqual(D.fileName("https://a.org/my%20clip.webm"), "my clip.webm");
  assert.strictEqual(D.fileName("https://a.org/a:b*c?.png"), "a b c");
  assert.strictEqual(D.fileName("https://a.org/"), "download");
});
console.log(`\n${passed} passed`);
