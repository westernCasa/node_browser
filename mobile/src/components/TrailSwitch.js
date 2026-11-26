// B129: the current trail and its other trails, wherever tabs are managed
// (the tab drawer and the Gallery; the trail screen has its own header).
// Tap the name: the trail list (switch, new trail, open a file). "…": manage
// this trail (rename, delete). Tap another trail: switch to it and its tabs.
// "+ New trail": a new trail with a new tab.
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, MONO } from "../theme";
import { TrailsMenu } from "./TrailHome";
import TrailActions from "./TrailActions";

export default function TrailSwitch({ services, tabCounts = {}, onChanged, onOpenFile, onDeleted }) {
  const [menu, setMenu] = useState(false);
  const [actions, setActions] = useState(false);
  const store = services.trails;
  const research = services.research;
  const list = store.list();
  const cur = list.find((t) => t.id === research.current.id) || { id: research.current.id, name: research.current.name || "Trail", mono: "" };
  const count = tabCounts[cur.id] || 0;
  const others = list.filter((t) => t.id !== cur.id && !t.readonly).slice(0, 6);
  const switchTo = (id) => {
    if (id === research.current.id) return;
    research.switchTo(id);
    onChanged?.();
  };
  const newTrail = () => {
    research.create();
    onChanged?.();
  };
  return (
    <View style={{ marginBottom: 12 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Pressable
          onPress={() => setMenu(true)}
          accessibilityRole="button"
          accessibilityLabel={`Trail: ${cur.name}, ${count} ${count === 1 ? "tab" : "tabs"}`}
          accessibilityHint="Switch trail, rename it or start a new one"
          style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 8, borderWidth: 1, borderColor: colors.text, borderRadius: 2, backgroundColor: colors.bg }}
        >
          <View style={{ width: 26, height: 26, borderWidth: 1, borderColor: colors.line, borderRadius: 2, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: colors.text, fontSize: 10, fontFamily: MONO }}>{cur.mono}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.mute, fontSize: 9, fontWeight: "600", letterSpacing: 1.4 }}>TRAIL · {count} {count === 1 ? "TAB" : "TABS"}</Text>
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: "600", letterSpacing: 0.8, textTransform: "uppercase" }} numberOfLines={1}>
              {cur.name}
            </Text>
          </View>
          <Ionicons name="chevron-down" size={16} color={colors.mute} />
        </Pressable>
        <Pressable
          onPress={() => setActions(true)}
          accessibilityRole="button"
          accessibilityLabel={`Trail actions for ${cur.name}: rename, delete`}
          style={{ width: 44, height: 44, borderWidth: 1, borderColor: colors.line, borderRadius: 2, alignItems: "center", justifyContent: "center" }}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={colors.text} />
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingTop: 8, paddingBottom: 20 }} style={{ flexGrow: 0, borderBottomWidth: 1, borderColor: colors.line, marginBottom: 4 }}>
        {others.map((t) => (
          <Pressable key={t.id} onPress={() => switchTo(t.id)} accessibilityRole="button" accessibilityLabel={`Switch to ${t.name}, ${tabCounts[t.id] || 0} tabs`} style={{ height: 32, paddingHorizontal: 10, justifyContent: "center", borderWidth: 1, borderColor: colors.line, borderRadius: 4 }}>
            <Text style={{ color: colors.text, fontSize: 13 }} numberOfLines={1}>
              {t.name}
              {tabCounts[t.id] ? ` · ${tabCounts[t.id]}` : ""}
            </Text>
          </Pressable>
        ))}
        <Pressable onPress={newTrail} accessibilityRole="button" accessibilityLabel="New trail" style={{ height: 32, paddingHorizontal: 10, justifyContent: "center", borderWidth: 1, borderStyle: "dashed", borderColor: colors.mute, borderRadius: 4 }}>
          <Text style={{ color: colors.text, fontSize: 11, fontWeight: "600", letterSpacing: 1.2 }}>+ NEW TRAIL</Text>
        </Pressable>
      </ScrollView>
      <TrailActions visible={actions} onClose={() => setActions(false)} services={services} trailId={cur.id} onChanged={onChanged} onDeleted={onDeleted} />
      <TrailsMenu
        visible={menu}
        onClose={() => setMenu(false)}
        list={list}
        shownId={cur.id}
        current={research.current}
        onPick={(id) => {
          setMenu(false);
          switchTo(id);
        }}
        onNew={() => {
          setMenu(false);
          newTrail();
        }}
        onRename={(name) => {
          research.rename(name);
          research.saveNow();
          onChanged?.();
        }}
        readonly={false}
        onOpenFile={() => {
          setMenu(false);
          onOpenFile?.();
        }}
      />
    </View>
  );
}
