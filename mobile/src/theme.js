// Colours and shared styles (same palette as the desktop app).
import { Platform, StyleSheet } from "react-native";

// B127: the NODE design system's dark theme (surface, surface-raised, line,
// ink, ink-muted, signal, alert, live), so the phone matches the desktop.
export const colors = {
  bg: "#000000", // surface
  bg2: "#0e0e0f", // surface-raised
  bg3: "#0e0e0f", // surface-raised (fields, cards)
  line: "#2a2a2d", // line
  text: "#ffffff", // ink
  mute: "#a1a1a6", // ink-muted
  accent: "#b18cff", // signal: active now only
  bad: "#ff6b5a", // alert
  ok: "#5ee38b", // live
};

// B127: the glass bar over the page (dark, see-through, blurred behind).
export const GLASS = {
  tint: "rgba(0,0,0,0.55)",
  edge: "rgba(255,255,255,0.10)",
  field: "rgba(255,255,255,0.08)",
  fieldLine: "rgba(255,255,255,0.12)",
};
// Numbers and addresses (the design system's telemetry face; the system
// monospace until JetBrains Mono is bundled).
export const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });

// Smallest tap area, in points (Apple HIG 44 pt; Android 48 dp is close).
export const TAP = 44;

export const ui = StyleSheet.create({
  // Chips are 36 pt and get hitSlop 4 where they are tappable (44 pt).
  chip: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg3, borderRadius: 999, paddingHorizontal: 12, minHeight: 36, justifyContent: "center", marginRight: 8, marginBottom: 8 },
  chipText: { color: colors.text, fontSize: 13 },
  button: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg3, borderRadius: 8, paddingHorizontal: 12, minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" },
  buttonSmall: { paddingHorizontal: 10, minHeight: 36, minWidth: 36 },
  buttonText: { color: colors.text, fontSize: 13 },
  input: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg, color: colors.text, borderRadius: 8, paddingHorizontal: 12, minHeight: 44, fontSize: 15 },
  kicker: { color: colors.accent, fontSize: 10, letterSpacing: 1.2, textTransform: "uppercase", marginTop: 14, marginBottom: 6 },
  help: { color: colors.mute, fontSize: 12, lineHeight: 17 },
  title: { color: colors.text, fontSize: 17, fontWeight: "600" },
});
