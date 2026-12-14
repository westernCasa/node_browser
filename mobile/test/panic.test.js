// The phone's lock button (B149): src/panic.js. Run: node mobile/test/panic.test.js
const assert = require("assert");
const { PANIC_PAUSE, unlock } = require("../src/panic");
let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
};
const fakeLA = (level, result) => {
  const calls = [];
  return {
    calls,
    getEnrolledLevelAsync: async () => level,
    authenticateAsync: async (opts) => {
      calls.push(opts);
      if (result instanceof Error) throw result;
      return result;
    },
  };
};

(async () => {
  await test("the pause script pauses and mutes media, and ends with true", () => {
    assert.ok(/\.pause\(\)/.test(PANIC_PAUSE) && /__scoutMute = true/.test(PANIC_PAUSE) && /true;$/.test(PANIC_PAUSE.trim()));
  });
  await test("lock off: back at once, no prompt", async () => {
    const LA = fakeLA(3, { success: false });
    assert.deepStrictEqual(await unlock(LA, { lock: false }), { ok: true });
    assert.strictEqual(LA.calls.length, 0);
  });
  await test("no passcode on the phone: back at once, says so", async () => {
    const LA = fakeLA(0, { success: false });
    assert.deepStrictEqual(await unlock(LA), { ok: true, noLock: true });
    assert.strictEqual(LA.calls.length, 0);
  });
  await test("Face ID or the passcode: the device's own prompt, with the passcode allowed", async () => {
    const LA = fakeLA(3, { success: true });
    assert.deepStrictEqual(await unlock(LA), { ok: true });
    assert.strictEqual(LA.calls[0].disableDeviceFallback, false);
  });
  await test("cancelled: stays covered, no error text", async () => {
    assert.deepStrictEqual(await unlock(fakeLA(1, { success: false, error: "user_cancel" })), { ok: false, error: "" });
  });
  await test("failed or broken: stays covered, asks to try again", async () => {
    assert.strictEqual((await unlock(fakeLA(2, { success: false, error: "lockout" }))).ok, false);
    assert.ok(/Try again/.test((await unlock(fakeLA(2, new Error("x")))).error));
  });
  console.log(`\n${passed} passed`);
})();
