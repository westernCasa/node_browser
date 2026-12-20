// CM1: the trail as a list, sessions newest first, with card previews.
import { FlatList, Image, Pressable, Text, View } from "react-native";
import { colors, ui } from "../theme";
import SiteIcon from "./SiteIcon";
import { liveUri } from "../liveShots";

const M = require("../trailModel");

export default function TrailTimeline({ snap, header, onItem, onPutOnCanvas }) {
  const rows = M.timelineRows(snap);
  // One flat list: a session label, then its items.
  const data = rows.flatMap((s) => [{ key: `h:${s.id}`, head: s.label }, ...s.items.map((it) => ({ ...it, key: `${s.id}:${it.key}` }))]);
  return (
    <FlatList
      data={data}
      keyExtractor={(x) => x.key}
      ListHeaderComponent={header}
      contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 24 }}
      ListEmptyComponent={
        <View style={{ paddingVertical: 40 }}>
          <Text style={[ui.title, { textAlign: "center" }]}>What are you looking into?</Text>
          <Text style={[ui.help, { textAlign: "center", marginTop: 6 }]}>Search above. Pages you read land here, newest first.</Text>
        </View>
      }
      renderItem={({ item }) => {
        if (item.head) return <Text style={ui.kicker} accessibilityRole="header">{item.head}</Text>;
        const face = item.card ? M.cardFace(item.card) : null;
        // B155: a resume note: "Left off", the note, and its source's site.
        if (item.resume)
          return (
            <Pressable
              onPress={() => onItem(item)}
              disabled={!item.url}
              accessibilityRole={item.url ? "button" : "text"}
              accessibilityLabel={`${item.time}. Where you left off: ${item.title}`}
              accessibilityHint={item.url ? "Opens the source" : undefined}
              style={({ pressed }) => ({ flexDirection: "row", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line, opacity: pressed ? 0.6 : 1 })}
            >
              <Text style={[ui.help, { width: 46, fontSize: 13, lineHeight: 18 }]}>{item.time}</Text>
              <SiteIcon url={item.url} size={18} style={{ marginTop: 1 }} />
              <View style={{ flex: 1, borderLeftWidth: 2, borderColor: colors.accent, paddingLeft: 8 }}>
                <Text style={[ui.kicker, { marginTop: 0, marginBottom: 2 }]}>Left off</Text>
                <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontStyle: "italic" }} numberOfLines={3}>
                  {item.title}
                </Text>
                {item.url ? <Text style={[ui.help, { fontSize: 13, lineHeight: 18 }]} numberOfLines={1}>{M.hostOf(item.url)}</Text> : null}
              </View>
            </Pressable>
          );
        return (
          <Pressable
            onPress={() => onItem(item)}
            onLongPress={item.timelineOnly && onPutOnCanvas ? () => onPutOnCanvas(item) : undefined}
            accessibilityActions={item.timelineOnly && onPutOnCanvas ? [{ name: "put", label: "Put on canvas" }] : undefined}
            onAccessibilityAction={(e) => e.nativeEvent.actionName === "put" && onPutOnCanvas?.(item)}
            accessibilityRole="button"
            accessibilityLabel={[item.time, face ? `${face.kicker}: ${face.title}` : item.title, face?.text || item.sub].filter(Boolean).join(". ")}
            accessibilityHint={item.card ? "Opens the card's preview" : item.timelineOnly && onPutOnCanvas ? "Opens the page. Press and hold to put it on the canvas" : "Opens the page"}
            style={({ pressed }) => ({ flexDirection: "row", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line, opacity: pressed ? 0.6 : 1 })}
          >
            <Text style={[ui.help, { width: 46, fontSize: 13, lineHeight: 18 }]}>{item.time}</Text>
            {/* The site's icon, so pages are easy to pick out (2026-11-27). */}
            <SiteIcon url={item.url} size={18} style={{ marginTop: face ? 11 : 1 }} />
            <View style={{ flex: 1 }}>
              {face ? (
                // A card preview: the same face as on the canvas.
                <View style={{ flexDirection: "row", gap: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg3, borderRadius: 8, padding: 10 }}>
                  {item.card.shot && /^file:/.test(item.card.shot) ? <Image source={{ uri: item.card.shot }} style={{ width: 48, height: 64, borderRadius: 4 }} /> : liveUri(item.card) ? <Image source={{ uri: liveUri(item.card) }} style={{ width: 48, height: 64, borderRadius: 4 }} /> : null}
                  <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.accent, fontSize: 11, letterSpacing: 1, textTransform: "uppercase" }} numberOfLines={1}>
                    {face.kicker}
                  </Text>
                  <Text style={{ color: colors.text, fontSize: 16, lineHeight: 21, fontWeight: "600", marginTop: 3 }} numberOfLines={2}>
                    {face.title}
                  </Text>
                  {face.text ? (
                    <Text style={[ui.help, { fontSize: 13, lineHeight: 18, marginTop: 3 }]} numberOfLines={2}>
                      {face.text}
                    </Text>
                  ) : null}
                  </View>
                </View>
              ) : (
                <>
                  <Text style={{ color: colors.text, fontSize: 16, lineHeight: 21 }} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <Text style={[ui.help, { fontSize: 13, lineHeight: 18 }]} numberOfLines={1}>
                    {item.sub}
                  </Text>
                </>
              )}
            </View>
          </Pressable>
        );
      }}
    />
  );
}
