// A trail as one compressed file with its media (B135): core/zip.js,
// core/trail-package.js and the trail file's File and Picture lines.
// Run: node test/trail-package-demo.js
const assert = require("assert");
const zlib = require("zlib");
const { writeZip, readZip, crc32, safeName } = require("../core/zip");
const P = require("../core/trail-package");
const T = require("../core/trail-file");
const { TrailStore } = require("../core/trail");
const { itemsOf } = require("../core/sync");
const { memoryStorage } = require("../core/storage");

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);

{
  assert.strictEqual(crc32(Buffer.from("123456789")), 0xcbf43926);
  const text = "A trail file. ".repeat(500);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3000, 7)]);
  const zip = writeZip([{ name: "a.trail.md", data: text }, { name: "media/c1-file.jpg", data: jpg }, { name: "tiny.txt", data: "x" }]);
  const back = readZip(zip);
  assert.deepStrictEqual(back.map((e) => e.name), ["a.trail.md", "media/c1-file.jpg", "tiny.txt"]);
  assert.strictEqual(back[0].data.toString(), text);
  assert.ok(back[1].data.equals(jpg));
  assert.ok(zip.length < text.length, "text is compressed");
  // Other tools can read it: zlib inflates the first entry from its local header.
  const nameLen = zip.readUInt16LE(26);
  assert.strictEqual(zip.readUInt16LE(8), 8, "deflate");
  assert.strictEqual(zlib.inflateRawSync(zip.subarray(30 + nameLen, 30 + nameLen + zip.readUInt32LE(18))).toString(), text);
  ok("writeZip and readZip round trip; text is deflated, JPEGs are stored");
}

{
  for (const bad of ["../x", "/abs", "a/../b", "c:\\x", "a\\b", "", "a//b"]) assert.ok(!safeName(bad), bad);
  assert.throws(() => writeZip([{ name: "../evil", data: "x" }]), /Bad name/);
  // A package that names a file outside its folder is turned down.
  const z = writeZip([{ name: "aa/evil.txt", data: "x" }]);
  const evil = Buffer.from(z.toString("latin1").split("aa/evil.txt").join("../evil.txt"), "latin1");
  assert.throws(() => readZip(evil), /may not/);
  // A damaged file is turned down.
  const good = writeZip([{ name: "a.md", data: "hello hello hello hello hello hello hello hello hello hello hello hello" }]);
  const broken = Buffer.from(good);
  broken[40] ^= 0xff;
  assert.throws(() => readZip(broken));
  assert.throws(() => readZip(Buffer.from("not a zip at all, just text")), /not a ZIP/);
  assert.throws(() => readZip(writeZip([{ name: "big.md", data: "x".repeat(5000) }]), { maxEntry: 1000 }), /too large/);
  assert.throws(() => readZip(writeZip([{ name: "a", data: "1" }, { name: "b", data: "2" }]), { maxEntries: 1 }), /too many/);
  ok("readZip turns down names outside the folder, damaged files, and too many or too large files");
}

{
  assert.strictEqual(P.mediaPath("c-12ab", "file", "/x/Shot 2026.png"), "media/c-12ab-file.png");
  assert.strictEqual(P.mediaPath("c1", "picture", "shot-1.jpg"), "media/c1-picture.jpg");
  assert.strictEqual(P.mediaPath("c1", "file", "notes.exe"), "", "only pictures, video and audio");
  assert.strictEqual(P.packageName('Sourdough: starters / "notes"'), "Sourdough starters notes .trail.zip".replace("notes .", "notes."));
  const buf = P.packTrail({ name: "Levain", text: "---\nnode-trail: 2\n---\n# Levain", media: [{ path: "media/c1-file.jpg", data: Buffer.from([0xff, 0xd8, 1, 2]) }, { path: "../x.jpg", data: Buffer.from("no") }], copies: [{ sha256: "a".repeat(64), data: Buffer.from("MIME") }] });
  const u = P.unpackTrail(buf);
  assert.strictEqual(u.name, "Levain.trail.md");
  assert.ok(u.text.startsWith("---\nnode-trail: 2"));
  assert.deepStrictEqual([...u.media.keys()], ["media/c1-file.jpg"]);
  assert.strictEqual(u.copies.get("a".repeat(64)).toString(), "MIME");
  assert.throws(() => P.unpackTrail(writeZip([{ name: "a.jpg", data: "x" }])), /no trail file/);
  assert.throws(() => P.unpackTrail(writeZip([{ name: "a.md", data: "x" }, { name: "b.md", data: "y" }])), /more than one/);
  ok("packTrail and unpackTrail: one trail file, media/ and copies/, nothing else");
}

{
  const store = new TrailStore(memoryStorage(), { now: () => Date.parse("2026-12-02T14:00:00Z") });
  const id = store.current().trail.id;
  const url = "https://example.com/levain";
  const page = store.placePage(id, url, { title: "Levain" });
  const shot = store.mediaCard(id, { lib: "lib-1", media: "screenshot", url, title: "Shot", spot: { pct: 40 } });
  const rec = store.mediaCard(id, { lib: "lib-2", media: "audio", title: "Interview" });
  const packed = { [shot.id]: { file: `media/${shot.id}-file.jpg` }, [rec.id]: { file: `media/${rec.id}-file.m4a` }, [page.id]: { picture: `media/${page.id}-picture.jpg` } };
  const text = T.toTrailMd(store.get(id), { by: "Ada", at: "2026-12-02T14:00:00Z", packed });
  assert.ok(text.includes(`File: [screenshot](media/${shot.id}-file.jpg)`), text);
  assert.ok(text.includes(`File: [audio](media/${rec.id}-file.m4a)`));
  assert.ok(text.includes(`Picture: [page picture](media/${page.id}-picture.jpg)`));
  assert.ok(!/Interview[\s\S]{0,200}stayed on the sender/.test(text), "a packed file did not stay behind");
  const back = T.parseTrailMd(text);
  assert.strictEqual(back.cards.find((c) => c.id === shot.id).packFile, `media/${shot.id}-file.jpg`);
  assert.strictEqual(back.cards.find((c) => c.id === rec.id).packFile, `media/${rec.id}-file.m4a`);
  const bp = back.cards.find((c) => c.id === page.id);
  assert.strictEqual(bp.packPicture, `media/${page.id}-picture.jpg`);
  assert.ok(!/Picture/.test(bp.excerpt || ""), "the Picture line is not part of the excerpt");
  // Without a package the file says the file stayed behind, as before.
  const plain = T.toTrailMd(store.get(id), { by: "Ada" });
  assert.ok(!/^File: |^Picture: /m.test(plain) && /stayed on the sender/.test(plain));
  // A File line pointing anywhere but media/ is ignored.
  const sneaky = text.replace(`media/${shot.id}-file.jpg`, "../../etc/passwd");
  assert.ok(!T.parseTrailMd(sneaky).cards.find((c) => c.id === shot.id).packFile);
  ok("trail files name packed files (File, Picture) and read them back; plain files are unchanged");

  // packed (the file on this device) never travels.
  store.get(id).cards.find((c) => c.id === shot.id).packed = "pack-x.jpg";
  assert.ok(!("packed" in itemsOf(store.get(id))[`c:${shot.id}`]));
  assert.ok(!T.toTrailMd(store.get(id), {}).includes("pack-x.jpg"));
  ok("a packaged file's local name stays on the device (sync and trail files)");
}

console.log(`\n${n} passed`);
