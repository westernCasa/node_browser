// A Paste row at the top of the address suggestions (Sven, 2026-12-24: paste
// from the system menu did not reach the address field on iPhone). On iOS 16
// and later it is Apple's own paste button (UIPasteControl), which pastes
// without the "Allow paste?" prompt. Elsewhere a plain button reads the
// clipboard. Paste puts the text in the field; Paste and go opens it.
import { Platform, Pressable, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { colors, ui, TAP } from "../theme";

const { pastedText } = require("../pasteText");

export default function PasteRow({ onPaste, onPasteGo }) {
  const apple = Platform.OS === "ios" && Clipboard.isPasteButtonAvailable;
  const fromClipboard = async (go) => {
    try {
      const t = pastedText(await Clipboard.getStringAsync());
      if (t) (go ? onPasteGo : onPaste)(t);
    } catch (_) {}
  };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, minHeight: TAP, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.bg2 }}>
      {apple ? (
        <Clipboard.ClipboardPasteButton
          acceptedContentTypes={["plain-text"]}
          displayMode="iconAndLabel"
          cornerStyle="small"
          backgroundColor={colors.bg}
          foregroundColor={colors.text}
          style={{ width: 104, height: 34 }}
          onPress={(d) => {
            const t = d?.type === "text" ? pastedText(d.text) : "";
            if (t) onPaste(t);
          }}
        />
      ) : (
        <Pressable onPress={() => fromClipboard(false)} accessibilityRole="button" accessibilityLabel="Paste into the address" style={{ ...ui.chip, marginRight: 0, marginBottom: 0 }} hitSlop={6}>
          <Text style={ui.chipText}>Paste</Text>
        </Pressable>
      )}
      {apple ? (
        <Text style={[ui.help, { flex: 1 }]} numberOfLines={1}>
          Puts what you copied in the address
        </Text>
      ) : (
        <Pressable onPress={() => fromClipboard(true)} accessibilityRole="button" accessibilityLabel="Paste and go" style={{ ...ui.chip, marginRight: 0, marginBottom: 0 }} hitSlop={6}>
          <Text style={ui.chipText}>Paste and go</Text>
        </Pressable>
      )}
    </View>
  );
}
