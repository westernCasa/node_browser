// B129: the Gallery, the second tap on Tabs: the trail's tabs as cards, two
// across. Tap a card to choose it, ✕ to close the tab, "+ New tab". With two
// or more chosen: View in Mosaic or Close them. Pinch out on a card (or
// double-tap it) to open that tab full screen. The trail can be switched or
// renamed at the top (TrailSwitch).
import { useRef, useState } from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, MONO } from "../theme";
import { pinchOut } from "../pinch";

const hostOf = (url) => (/^https?:\/\/([^/?#:]+)/i.exec(String(url || "")) || [])[1]?.replace(/^www\./, "") || "";

export default function GalleryView({ tabs, activeId, thumbs = {}, header, onOpen, onCloseTab, onNewTab, onMosaic, bottomSpace = 0 }) {
  const [chosen, setChosen] = useState([]);
  const toggle = (id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const live = chosen.filter((id) => tabs.some((t) => t.id === id));
  const lastTap = useRef({}).current;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: bottomSpace + 76 }}>
        {header}
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 8 }}>
          <Text style={{ color: colors.text, fontSize: 13, fontWeight: "600", letterSpacing: 2 }}>GALLERY</Text>
          <Text style={{ color: live.length ? colors.accent : colors.mute, fontSize: 12, fontFamily: MONO }}>{live.length ? `${live.length} CHOSEN` : `${tabs.length} ${tabs.length === 1 ? "TAB" : "TABS"}`}</Text>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {tabs.map((t) => {
            const on = live.includes(t.id);
            return (
              <View key={t.id} style={{ width: "48.5%" }} {...pinchOut(() => onOpen(t.id))}>
                <Pressable
                  onPress={() => {
                    // A double tap opens the tab; a single tap chooses it.
                    const now = Date.now();
                    if (now - (lastTap[t.id] || 0) < 300) return onOpen(t.id);
                    lastTap[t.id] = now;
                    toggle(t.id);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.title || "New tab"}${t.id === activeId ? ", current tab" : ""}${on ? ", chosen" : ""}`}
                  accessibilityHint="Tap to choose; double-tap or pinch out to open"
                  accessibilityActions={[{ name: "activate" }, { name: "open", label: "Open tab" }, { name: "close", label: "Close tab" }]}
                  onAccessibilityAction={(e) => (e.nativeEvent.actionName === "close" ? onCloseTab(t.id) : e.nativeEvent.actionName === "open" ? onOpen(t.id) : toggle(t.id))}
                  style={{ height: 200, padding: 10, backgroundColor: colors.bg2, borderWidth: on ? 2 : 1, borderColor: on ? colors.accent : t.id === activeId ? colors.text : colors.line }}
                >
                  <Text style={{ color: colors.mute, fontSize: 10, fontFamily: MONO, paddingRight: 28 }} numberOfLines={1}>
                    {hostOf(t.url).toUpperCase() || "NEW TAB"}
                  </Text>
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: "600", marginTop: 4 }} numberOfLines={2}>
                    {t.title || "New tab"}
                  </Text>
                  {thumbs[t.id] ? <Image source={{ uri: thumbs[t.id] }} resizeMode="cover" style={{ flex: 1, marginTop: 8 }} /> : <View style={{ flex: 1 }} />}
                  <View style={{ position: "absolute", left: 8, bottom: 8, width: 22, height: 22, borderWidth: 1.5, borderColor: on ? colors.accent : colors.mute, backgroundColor: on ? colors.accent : "transparent", alignItems: "center", justifyContent: "center" }}>
                    {on ? <Ionicons name="checkmark" size={14} color={colors.bg} /> : null}
                  </View>
                </Pressable>
                <Pressable onPress={() => onCloseTab(t.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Close ${t.title || "tab"}`} style={{ position: "absolute", top: 2, right: 2, width: 32, height: 32, alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ color: colors.mute, fontSize: 16 }}>✕</Text>
                </Pressable>
              </View>
            );
          })}
          <Pressable onPress={onNewTab} accessibilityRole="button" accessibilityLabel="New tab" style={{ width: "100%", height: 96, borderWidth: 1, borderStyle: "dashed", borderColor: colors.line, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: "600", letterSpacing: 1.4 }}>+ NEW TAB</Text>
          </Pressable>
        </View>
      </ScrollView>
      {live.length ? (
        <View style={{ position: "absolute", left: 12, right: 12, bottom: bottomSpace + 12, flexDirection: "row", gap: 8 }}>
          {live.length > 1 ? (
            <Pressable onPress={() => (onMosaic(live), setChosen([]))} accessibilityRole="button" style={{ flex: 1, height: 44, backgroundColor: colors.text, borderRadius: 2, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: colors.bg, fontSize: 12, fontWeight: "600", letterSpacing: 1.4 }}>VIEW {live.length} IN MOSAIC</Text>
            </Pressable>
          ) : (
            <Pressable onPress={() => (onOpen(live[0]), setChosen([]))} accessibilityRole="button" style={{ flex: 1, height: 44, backgroundColor: colors.text, borderRadius: 2, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: colors.bg, fontSize: 12, fontWeight: "600", letterSpacing: 1.4 }}>OPEN</Text>
            </Pressable>
          )}
          <Pressable
            onPress={() => {
              live.forEach(onCloseTab);
              setChosen([]);
            }}
            accessibilityRole="button"
            style={{ height: 44, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.text, borderRadius: 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg }}
          >
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: "600", letterSpacing: 1.4 }}>CLOSE {live.length}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
