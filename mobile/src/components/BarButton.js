// B127: a button in the glass bar: a 20 pt line icon over a short uppercase
// label, 52 pt tall (a 44 pt touch target or more). Capture is the primary
// one (white). A count (Ideas) sits top right in the signal colour.
import { Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, MONO } from "../theme";

export default function BarButton({ icon, text, label, onPress, onLongPress, primary, current, count, busy, a11yLabel, a11yHint, delayLongPress }) {
  const ink = primary ? colors.bg : busy ? colors.accent : colors.text;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={delayLongPress}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel || label}
      accessibilityHint={a11yHint}
      accessibilityState={current !== undefined ? { selected: Boolean(current) } : undefined}
      style={({ pressed }) => ({
        flex: 1,
        height: 52,
        marginHorizontal: primary ? 4 : current ? 2 : 0,
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        borderRadius: 2,
        backgroundColor: primary ? colors.text : "transparent",
        borderWidth: current ? 1 : 0,
        borderColor: colors.text,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      {text !== undefined ? (
        <View style={{ width: 20, height: 20, borderWidth: 1.5, borderColor: ink, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: ink, fontSize: 11, fontFamily: MONO }}>{text}</Text>
        </View>
      ) : (
        <Ionicons name={icon} size={20} color={ink} />
      )}
      <Text style={{ color: ink, fontSize: 10, fontWeight: "600", letterSpacing: 1.2, textTransform: "uppercase" }}>{label}</Text>
      {count ? (
        <Text style={{ position: "absolute", top: 4, left: "50%", marginLeft: 8, color: colors.accent, fontSize: 11, fontFamily: MONO }}>{count > 99 ? "99+" : count}</Text>
      ) : null}
    </Pressable>
  );
}
