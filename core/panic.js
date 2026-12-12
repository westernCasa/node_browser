// Panic key (B149): one key covers everything with a plain NODE page, mutes
// every tab, and coming back needs Touch ID / Face ID, the device passcode,
// or a NODE passcode where the device has neither.
// No Electron or DOM imports; the desktop and the phone both use this.

// The keys a person can pick in Settings (Electron accelerators).
const KEYS = ["CmdOrCtrl+Shift+H", "CmdOrCtrl+Shift+X", "CmdOrCtrl+Shift+9", "F9"];
const DEFAULT_KEY = KEYS[0];
const isKey = (k) => KEYS.includes(k);

// "⌘⇧H" on a Mac, "Ctrl+Shift+H" elsewhere.
function keyLabel(key, platform = "darwin") {
  const k = isKey(key) ? key : DEFAULT_KEY;
  if (platform !== "darwin") return k.replace("CmdOrCtrl", "Ctrl");
  return k.replace("CmdOrCtrl+", "⌘").replace("Shift+", "⇧");
}

// A NODE passcode: 4 to 12 digits.
const validCode = (code) => /^\d{4,12}$/.test(String(code ?? ""));

// The passcode is kept only as a salted scrypt hash. crypto: Node's crypto
// module (passed in, so this file has no Node imports).
function hashCode(code, crypto) {
  if (!validCode(code)) throw new Error("A passcode is 4 to 12 digits.");
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(code), salt, 32).toString("hex");
  return { salt, hash };
}
function checkCode(code, saved, crypto) {
  if (!saved?.salt || !saved?.hash || !validCode(code)) return false;
  const a = Buffer.from(crypto.scryptSync(String(code), saved.salt, 32).toString("hex"));
  const b = Buffer.from(String(saved.hash));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// How coming back is checked, in order: the device's own unlock (Touch ID on
// a Mac; Face ID, Touch ID or the device passcode on a phone), then a NODE
// passcode, then nothing (the page still covers and mutes; it says how to
// add a lock).
function lockMethod({ lock = true, device = false, code = false } = {}) {
  if (!lock) return "none";
  if (device) return "device";
  if (code) return "code";
  return "none";
}

// Wrong passcodes: after 5 in a row, wait 30 seconds before the next try.
function attempts() {
  let wrong = 0;
  let until = 0;
  return {
    wait(now = Date.now()) {
      return Math.max(0, until - now);
    },
    fail(now = Date.now()) {
      wrong++;
      if (wrong >= 5) {
        until = now + 30000;
        wrong = 0;
      }
    },
    ok() {
      wrong = 0;
      until = 0;
    },
  };
}

module.exports = { KEYS, DEFAULT_KEY, isKey, keyLabel, validCode, hashCode, checkCode, lockMethod, attempts };
