// B127: a button in the glass bar: a 20 pt line icon over a short uppercase
// label, 52 pt tall (a 44 pt touch target or more). Capture is the primary
// one (white). A count (Ideas) sits top right in the signal colour.
import { Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, MONO } from "../theme";

export default function BarButton({ icon, text, label, onPress, onLongPress, primary, current, count, busy, a11yLabel, a11yHint, delayLongPress, steps, step, disabled, looping, compact }) {
  // Landscape phones (compact): 52 × 44 pt, the label only for screen
  // readers, so the bar is one row.
  // B130: Looping: black with a violet edge and violet ink.
  const ink = looping ? colors.accent : primary ? colors.bg : busy ? colors.accent : colors.text;
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      onLongPress={disabled ? undefined : onLongPress}
      delayLongPress={delayLongPress}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel || label}
      accessibilityHint={a11yHint}
      accessibilityState={{ disabled: Boolean(disabled), ...(current !== undefined ? { selected: Boolean(current) } : {}) }}
      style={({ pressed }) => ({
        flex: compact ? 0 : 1,
        width: compact ? 52 : undefined,
        height: compact ? 44 : 52,
        marginHorizontal: primary || looping ? 4 : current ? 2 : 0,
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        borderRadius: 2,
        backgroundColor: looping ? colors.bg : primary ? colors.text : "transparent",
        borderWidth: current || looping ? 1 : 0,
        borderColor: looping ? colors.accent : colors.text,
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      {text !== undefined ? (
        <View style={{ width: 20, height: 20, borderWidth: 1.5, borderColor: ink, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: ink, fontSize: 11, fontFamily: MONO }}>{text}</Text>
        </View>
      ) : (
        <Ionicons name={icon} size={20} color={ink} />
      )}
      {compact ? null : <Text style={{ color: ink, fontSize: 10, fontWeight: "600", letterSpacing: 1.2, textTransform: "uppercase" }}>{label}</Text>}
      {steps ? (
        // B129: which step of the Tabs ladder is showing (page, Mosaic, Gallery, canvas).
        <View style={{ flexDirection: "row", gap: 3 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: steps }, (_, i) => (
            <View key={i} style={{ width: 5, height: 5, backgroundColor: i === step ? ink : "rgba(255,255,255,0.3)" }} />
          ))}
        </View>
      ) : null}
      {count ? (
        <Text style={{ position: "absolute", top: 4, left: "50%", marginLeft: 8, color: colors.accent, fontSize: 11, fontFamily: MONO }}>{count > 99 ? "99+" : count}</Text>
      ) : null}
    </Pressable>
  );
}
