// The media library on the phone (B151): screenshots, photos and scans from
// every trail, newest first. Tap one to see it large and open its trail.
import { useMemo, useState } from "react";
import { Image, Pressable, Text, View, useWindowDimensions } from "react-native";
import Sheet from "./Sheet";
import Button from "./Button";
import { colors, ui } from "../theme";
const M = require("../trailModel");

export default function MediaLibrary({ visible, services, onClose, onOpenTrail, version }) {
  const { width } = useWindowDimensions();
  const items = useMemo(() => (visible ? M.allMedia(services.trails) : []), [visible, services, version]);
  const [big, setBig] = useState(null);
  const cols = width > 700 ? 4 : 3;
  const size = Math.floor((Math.min(width, 900) - 32 - (cols - 1) * 4) / cols);
  return (
    <Sheet visible={visible} onClose={() => (big ? setBig(null) : onClose())} title={big ? big.title : "Library"} kicker={big ? big.trailName : `${items.length} ${items.length === 1 ? "item" : "items"}`}>
      {big ? (
        <View>
          <Image source={{ uri: big.uri }} style={{ width: "100%", aspectRatio: 1, resizeMode: "contain", backgroundColor: colors.bg3 }} accessibilityLabel={big.title} />
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
            <Button label="Open Its Trail" active onPress={() => onOpenTrail(big.trail)} />
            <Button label="Back" onPress={() => setBig(null)} />
          </View>
        </View>
      ) : items.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
          {items.map((m) => (
            <Pressable key={`${m.trail}:${m.card}`} onPress={() => setBig(m)} accessibilityRole="imagebutton" accessibilityLabel={`${m.title}, in ${m.trailName}`} style={{ width: size }}>
              <Image source={{ uri: m.uri }} style={{ width: size, height: size, borderRadius: 2, backgroundColor: colors.bg3 }} />
              <Text style={[ui.help, { marginTop: 2 }]} numberOfLines={1}>
                {m.title}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={ui.help}>Nothing here yet. Use Capture for a screenshot of a page, or Add item on a trail for a photo or scan.</Text>
      )}
    </Sheet>
  );
}
