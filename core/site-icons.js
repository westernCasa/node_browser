// Site icons on trail cards and timeline rows (Sven, 2026-11-27): the small
// icon a site shows in a browser's tab, so the history is easier to scan.
// NODE keeps the icon address each site's pages name while you read them
// (desktop: Electron's page-favicon-updated; phone: the capture info script).
// For a site you never read here (a card from another device or a shared
// trail file), it asks the site for /favicon.ico, logged out.
// Icons are kept on each device and never go in sync or trail files.
// No Electron or DOM imports.

const { isSensitiveUrl } = require("./urls");

const FILE = "site-icons.json";
const MAX_HOSTS = 2000;
const ICON_MAX = 200 * 1024; // bytes; a site icon is a few KB

// A site's host, as icons are kept: lower case, no "www.". Only http(s)
// pages that are not sign-in, account or payment pages (B66).
function iconHost(url) {
  if (!/^https?:/i.test(url || "") || isSensitiveUrl(url)) return "";
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return /^[a-z0-9.-]+$/.test(h) && h.includes(".") ? h : "";
  } catch (_) {
    return "";
  }
}

// What a site's letter is when it has no icon: its first letter.
function iconLetter(url) {
  const h = iconHost(url) || String(url || "").replace(/^[a-z]+:\/\//i, "");
  return (h.match(/[a-z0-9]/i)?.[0] || "·").toUpperCase();
}

// The kind of image in some bytes, or "" if it isn't one NODE shows.
function sniffImage(bytes) {
  const b = bytes || [];
  if (!b.length || b.length > ICON_MAX) return "";
  const at = (i) => b[i];
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return "image/png";
  if (at(0) === 0 && at(1) === 0 && (at(2) === 1 || at(2) === 2) && at(3) === 0) return "image/x-icon";
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46) return "image/gif";
  if (at(0) === 0xff && at(1) === 0xd8) return "image/jpeg";
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57 && at(9) === 0x45) return "image/webp";
  // SVG: text that starts (after a BOM, spaces or an XML line) with <svg or <?xml.
  let head = "";
  for (let i = 0; i < Math.min(b.length, 300); i++) head += String.fromCharCode(b[i]);
  if (/^﻿?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head.replace(/^\xef\xbb\xbf/, ""))) return "image/svg+xml";
  return "";
}

class SiteIcons {
  // storage: { read(name), write(name, text) }, as core stores use.
  constructor(storage, { now = () => Date.now(), svg = true } = {}) {
    this.storage = storage;
    this.now = now;
    this.svg = svg; // the phone can't draw SVG
    this.hosts = {};
    try {
      const raw = JSON.parse(storage.read(FILE) || "{}");
      if (raw && typeof raw.hosts === "object") this.hosts = raw.hosts;
    } catch (_) {}
  }
  // A page named its icons (best first). Keeps the first usable one for the
  // page's site. Returns the address kept, or "" when nothing changed.
  remember(pageUrl, hrefs) {
    const host = iconHost(pageUrl);
    if (!host) return "";
    const list = (Array.isArray(hrefs) ? hrefs : [hrefs]).filter((x) => typeof x === "string");
    const href = list.map((x) => x.trim()).find((x) => /^https?:\/\//i.test(x) && x.length <= 2000 && !isSensitiveUrl(x) && (this.svg || !/\.svg(\?|#|$)/i.test(x)));
    if (!href) return "";
    const had = this.hosts[host];
    if (had && had.href === href) {
      had.at = this.now();
      return "";
    }
    this.hosts[host] = { href, at: this.now() };
    const keys = Object.keys(this.hosts);
    if (keys.length > MAX_HOSTS) {
      keys.sort((a, b) => this.hosts[a].at - this.hosts[b].at);
      for (const k of keys.slice(0, keys.length - MAX_HOSTS)) delete this.hosts[k];
    }
    this.save();
    return href;
  }
  // Where to load a page's site icon: the one its pages named, else the
  // site's /favicon.ico. null for pages that never get an icon.
  iconFor(pageUrl) {
    const host = iconHost(pageUrl);
    if (!host) return null;
    const kept = this.hosts[host]?.href;
    let origin = `https://${host}`;
    try {
      const u = new URL(pageUrl);
      if (u.hostname.toLowerCase().replace(/^www\./, "") === host) origin = u.origin;
    } catch (_) {}
    return { host, url: kept || `${origin}/favicon.ico`, named: Boolean(kept) };
  }
  save() {
    try {
      this.storage.write(FILE, JSON.stringify({ hosts: this.hosts }));
    } catch (_) {}
  }
}

module.exports = { SiteIcons, iconHost, iconLetter, sniffImage, ICON_MAX };
