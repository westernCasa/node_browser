// Panic key (B149): core/panic.js. Run: node test/panic-demo.js
const assert = require("assert");
const crypto = require("crypto");
const P = require("../core/panic");
let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);

assert.strictEqual(P.DEFAULT_KEY, "CmdOrCtrl+Shift+H");
assert.ok(P.isKey("F9") && !P.isKey("CmdOrCtrl+Q"));
assert.strictEqual(P.keyLabel("CmdOrCtrl+Shift+H", "darwin"), "⌘⇧H");
assert.strictEqual(P.keyLabel("CmdOrCtrl+Shift+H", "win32"), "Ctrl+Shift+H");
assert.strictEqual(P.keyLabel("nonsense", "darwin"), "⌘⇧H");
ok("keys and their labels");

assert.ok(P.validCode("1234") && P.validCode("123456789012"));
assert.ok(!P.validCode("123") && !P.validCode("1234567890123") && !P.validCode("12a4") && !P.validCode(null));
const saved = P.hashCode("2468", crypto);
assert.ok(saved.salt.length === 32 && saved.hash.length === 64 && !JSON.stringify(saved).includes("2468"));
assert.ok(P.checkCode("2468", saved, crypto));
assert.ok(!P.checkCode("2469", saved, crypto) && !P.checkCode("2468", null, crypto) && !P.checkCode("24", saved, crypto));
assert.notDeepStrictEqual(P.hashCode("2468", crypto), saved, "a new salt each time");
assert.throws(() => P.hashCode("12", crypto), /4 to 12/);
ok("a passcode is kept as a salted hash and checked");

assert.strictEqual(P.lockMethod({ lock: true, device: true, code: true }), "device");
assert.strictEqual(P.lockMethod({ lock: true, device: false, code: true }), "code");
assert.strictEqual(P.lockMethod({ lock: true }), "none");
assert.strictEqual(P.lockMethod({ lock: false, device: true }), "none");
ok("the unlock: the device first, then the passcode, else none");

const a = P.attempts();
const t = 1000;
for (let i = 0; i < 4; i++) a.fail(t);
assert.strictEqual(a.wait(t), 0);
a.fail(t);
assert.strictEqual(a.wait(t), 30000);
assert.strictEqual(a.wait(t + 30001), 0);
a.fail(t); a.ok();
assert.strictEqual(a.wait(t), 0);
ok("after 5 wrong passcodes, a 30-second wait");

console.log(`\n${n} passed`);
