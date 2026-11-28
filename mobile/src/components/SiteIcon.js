// A site's icon, as a browser's tab shows it, or its first letter when the
// site has none (2026-11-27). The icon is the one the site's pages named
// while you read them here, else the site's /favicon.ico. The image cache
// keeps it; no cookies are sent.
import { useState } from "react";
import { Image, Text, View } from "react-native";
import { colors } from "../theme";

const SiteIconStore = require("../siteIconStore");
const { iconLetter } = require("../../../core/site-icons");

export default function SiteIcon({ url, size = 16, style }) {
  const want = SiteIconStore.iconFor(url);
  const [failed, setFailed] = useState("");
  const box = { width: size, height: size, borderRadius: Math.round(size / 4), overflow: "hidden", alignItems: "center", justifyContent: "center" };
  if (!want) return <View style={[box, style]} />;
  if (failed === want.url) {
    return (
      <View style={[box, { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg2 }, style]} accessible={false}>
        <Text style={{ color: colors.mute, fontSize: Math.round(size * 0.58), fontWeight: "600" }} allowFontScaling={false}>
          {iconLetter(url)}
        </Text>
      </View>
    );
  }
  return <Image source={{ uri: want.url }} onError={() => setFailed(want.url)} style={[box, style]} resizeMode="contain" accessible={false} />;
}
