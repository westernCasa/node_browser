// The trail screen's actions (Sven, 2026-11-27): a line icon over a small
// label, 44 pt tall, in one row at the bottom: the canvas tools (Select, Link,
// Group, Note, Question) and Browse, Open file, Trails.
import { Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors } from "../theme";

export default function ActionButton({ icon, label, onPress, active, disabled, a11yLabel, a11yHint, role = "button" }) {
  const ink = active ? colors.accent : colors.text;
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole={role}
      accessibilityState={{ selected: Boolean(active), disabled: Boolean(disabled) }}
      accessibilityLabel={a11yLabel || label}
      accessibilityHint={a11yHint}
      hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => ({ flex: 1, minWidth: 40, height: 44, alignItems: "center", justifyContent: "center", gap: 2, borderRadius: 2, borderWidth: active ? 1 : 0, borderColor: colors.accent, opacity: disabled ? 0.35 : pressed ? 0.6 : 1 })}
    >
      <Ionicons name={icon} size={18} color={ink} />
      <Text style={{ color: ink, fontSize: 9, fontWeight: "600", letterSpacing: 0.6, textTransform: "uppercase" }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

// The row: items, with a thin divider between groups.
export function ActionRow({ children }) {
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 6, paddingVertical: 4, borderTopWidth: 1, borderColor: colors.line }}>{children}</View>;
}

export function ActionDivider() {
  return <View style={{ width: 1, height: 28, backgroundColor: colors.line, marginHorizontal: 2 }} />;
}
