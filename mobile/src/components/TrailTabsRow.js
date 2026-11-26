// B129: on the trail screen, the trail's open tabs as small chips: tap one to
// open it, ✕ to close it, "+n" for the tab drawer, + for a new tab.
import { Pressable, ScrollView, Text } from "react-native";
import { colors } from "../theme";

const SHOW = 4;

export default function TrailTabsRow({ tabs, activeId, onOpen, onClose, onDrawer, onNew }) {
  // flexGrow 0: a ScrollView grows by default, and in the trail screen's column
  // this row took all the free height, leaving the canvas a strip.
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 14, paddingBottom: 10 }}>
      {tabs.slice(0, SHOW).map((t) => (
        <Pressable
          key={t.id}
          onPress={() => onOpen(t.id)}
          onLongPress={() => onClose(t.id)}
          accessibilityRole="button"
          accessibilityLabel={`Tab: ${t.title || "New tab"}`}
          accessibilityHint="Opens the tab. Press and hold to close it"
          accessibilityActions={[{ name: "activate" }, { name: "close", label: "Close tab" }]}
          onAccessibilityAction={(e) => (e.nativeEvent.actionName === "close" ? onClose(t.id) : onOpen(t.id))}
          style={{ height: 32, maxWidth: 170, flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 10, borderWidth: 1, borderColor: t.id === activeId ? colors.text : colors.line, borderRadius: 4 }}
        >
          {t.playing ? <Text style={{ color: colors.ok, fontSize: 10 }}>▶</Text> : null}
          <Text style={{ color: colors.text, fontSize: 12, flexShrink: 1 }} numberOfLines={1}>
            {t.title || "New tab"}
          </Text>
          <Pressable onPress={() => onClose(t.id)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Close ${t.title || "tab"}`} style={{ width: 28, height: 30, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: colors.mute, fontSize: 12 }}>✕</Text>
          </Pressable>
        </Pressable>
      ))}
      {tabs.length > SHOW ? (
        <Pressable onPress={onDrawer} accessibilityRole="button" accessibilityLabel={`All ${tabs.length} tabs`} style={{ height: 32, paddingHorizontal: 10, justifyContent: "center", borderWidth: 1, borderColor: colors.line, borderRadius: 4 }}>
          <Text style={{ color: colors.text, fontSize: 12 }}>+{tabs.length - SHOW}</Text>
        </Pressable>
      ) : null}
      <Pressable onPress={onNew} accessibilityRole="button" accessibilityLabel="New tab" style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center", borderWidth: 1, borderStyle: "dashed", borderColor: colors.mute, borderRadius: 4 }}>
        <Text style={{ color: colors.text, fontSize: 14 }}>+</Text>
      </Pressable>
    </ScrollView>
  );
}
