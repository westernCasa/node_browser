// Site icons on cards and timeline rows: core/site-icons.js.
// Run: node test/site-icons-demo.js
const assert = require("assert");
const { SiteIcons, iconHost, iconLetter, sniffImage, ICON_MAX } = require("../core/site-icons");
const { memoryStorage } = require("../core/storage");
const { checkMessage } = require("../mobile/src/pageMessages");

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);
let clock = 1000;
const now = () => clock;

{
  assert.strictEqual(iconHost("https://www.Example.com/a?b"), "example.com");
  assert.strictEqual(iconHost("http://news.example.co.uk/x"), "news.example.co.uk");
  for (const u of ["file:///etc/passwd", "about:blank", "scoutlib://item/1", "http://localhost/", "", "https://accounts.google.com/signin"]) assert.strictEqual(iconHost(u), "", u);
  assert.strictEqual(iconLetter("https://www.wikipedia.org/"), "W");
  assert.strictEqual(iconLetter("https://9gag.com"), "9");
  ok("iconHost keeps http(s) sites only, without www., never sign-in pages");
}

{
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  assert.strictEqual(sniffImage(png), "image/png");
  assert.strictEqual(sniffImage([0, 0, 1, 0, 1, 0]), "image/x-icon");
  assert.strictEqual(sniffImage(Buffer.from("GIF89a")), "image/gif");
  assert.strictEqual(sniffImage([0xff, 0xd8, 0xff]), "image/jpeg");
  assert.strictEqual(sniffImage(Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>')), "image/svg+xml");
  assert.strictEqual(sniffImage(Buffer.from("<!doctype html><html>Not found</html>")), "", "an error page is not an icon");
  assert.strictEqual(sniffImage(Buffer.alloc(ICON_MAX + 1)), "", "too big");
  ok("sniffImage knows PNG, ICO, GIF, JPEG, SVG and turns down pages and large files");
}

{
  const files = memoryStorage();
  const icons = new SiteIcons(files, { now });
  assert.deepStrictEqual(icons.iconFor("https://www.example.com/page"), { host: "example.com", url: "https://www.example.com/favicon.ico", named: false });
  assert.strictEqual(icons.iconFor("https://accounts.google.com/x"), null);
  assert.strictEqual(icons.remember("https://www.example.com/page", ["data:image/png;base64,xx", "https://cdn.example.com/icon-180.png", "https://example.com/favicon.ico"]), "https://cdn.example.com/icon-180.png");
  assert.strictEqual(icons.remember("https://example.com/other", ["https://cdn.example.com/icon-180.png"]), "", "the same icon again changes nothing");
  assert.deepStrictEqual(icons.iconFor("http://example.com/z"), { host: "example.com", url: "https://cdn.example.com/icon-180.png", named: true });
  assert.strictEqual(new SiteIcons(files).iconFor("https://example.com/").url, "https://cdn.example.com/icon-180.png", "kept across starts");
  const phone = new SiteIcons(memoryStorage(), { svg: false });
  assert.strictEqual(phone.remember("https://a.org/", ["https://a.org/logo.svg", "https://a.org/apple-touch-icon.png"]), "https://a.org/apple-touch-icon.png", "the phone skips SVG");
  assert.strictEqual(phone.remember("https://bank.example.com/login", ["https://bank.example.com/i.png"]), "", "sign-in pages name no icon");
  ok("SiteIcons keeps the icon a site's pages name, else /favicon.ico; the phone skips SVG");
}

{
  const icons = new SiteIcons(memoryStorage(), { now });
  for (let i = 0; i < 2005; i++) {
    clock++;
    icons.remember(`https://s${i}.example.org/`, [`https://s${i}.example.org/i.png`]);
  }
  assert.strictEqual(Object.keys(icons.hosts).length, 2000);
  assert.ok(!icons.hosts["s0.example.org"] && icons.hosts["s2004.example.org"], "the oldest go first");
  ok("at most 2,000 sites are kept");
}

{
  const m = checkMessage(JSON.stringify({ type: "capinfo", id: "ft:t1", url: "https://example.com/", icons: ["https://example.com/a.png", "javascript:alert(1)", 5, "x".repeat(5000)] }), { tabId: "t1" });
  assert.deepStrictEqual(m.icons, ["https://example.com/a.png"]);
  ok("the phone accepts only http(s) icon addresses from a page");
}

console.log(`\n${n} passed`);
