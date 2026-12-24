// The address Paste row's text cleaning (2026-12-24).
// Run: node mobile/test/paste.test.js
const assert = require("assert");
const { pastedText } = require("../src/pasteText");
assert.strictEqual(pastedText("  https://a.example/x \n"), "https://a.example/x");
assert.strictEqual(pastedText("line one\r\nline two\tend"), "line one line two end");
assert.strictEqual(pastedText(null), "");
assert.strictEqual(pastedText("x".repeat(3000)).length, 2000);
console.log("ok 1 - one line, trimmed, capped\n# 1 passed");
