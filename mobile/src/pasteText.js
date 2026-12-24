// Cleans pasted text for the address field: one line, trimmed, at most 2,000
// characters (a URL or a search). Returns "" for nothing usable.
function pastedText(s) {
  return String(s ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 2000);
}
module.exports = { pastedText };
