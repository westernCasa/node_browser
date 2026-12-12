// Panic key on the phone (B149): the lock button covers NODE with a plain
// page and pauses and mutes every tab. Coming back asks for Face ID, Touch ID
// or the device passcode (expo-local-authentication), when the setting is on
// and the phone has one of them.

// Pauses and mutes all media in a tab (like MUTE_ALL, plus pause).
const PANIC_PAUSE = `window.__scoutMute = true;
document.querySelectorAll("video, audio").forEach(function (el) { try { el.pause(); } catch (e) {} if (!el.muted) { el.muted = true; el.__scoutMuted = true; } });
true;`;

// LA: the expo-local-authentication module (passed in, so tests can fake it).
// Returns { ok, noLock, error }.
async function unlock(LA, { lock = true } = {}) {
  if (!lock) return { ok: true };
  let level = 0;
  try {
    level = await LA.getEnrolledLevelAsync();
  } catch (_) {
    level = 0;
  }
  // SecurityLevel.NONE: no passcode on the phone, so nothing to ask for.
  if (!level) return { ok: true, noLock: true };
  try {
    const r = await LA.authenticateAsync({ promptMessage: "Show your tabs again", cancelLabel: "Cancel", disableDeviceFallback: false });
    if (r.success) return { ok: true };
    return { ok: false, error: r.error === "user_cancel" || r.error === "system_cancel" || r.error === "app_cancel" ? "" : "Not unlocked. Try again." };
  } catch (err) {
    return { ok: false, error: "Not unlocked. Try again." };
  }
}

module.exports = { PANIC_PAUSE, unlock };
