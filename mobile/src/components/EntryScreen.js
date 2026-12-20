// Where NODE starts on the phone (B151), and Home: a search that starts a
// new trail named after it, the trails to pick up (newest first), and the
// media library.
import { useState } from "react";
import { Image, Keyboard, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { colors, ui, MONO, TAP } from "../theme";
const M = require("../trailModel");

export default function EntryScreen({ services, onStart, onPickUp, onLibrary, onClose }) {
  const [query, setQuery] = useState("");
  const trails = M.pickUpTrails(services.trails);
  const media = M.allMedia(services.trails);
  const start = () => {
    const q = query.trim();
    if (!q) return;
    Keyboard.dismiss();
    setQuery("");
    onStart(q);
  };
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, paddingTop: 32 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: colors.text, fontSize: 26, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase", textAlign: "center", marginBottom: 16 }} accessibilityRole="header">
        What are you looking into?
      </Text>
      <TextInput
        style={[ui.input, { fontSize: 16 }]}
        value={query}
        onChangeText={setQuery}
        placeholder="Search the web"
        placeholderTextColor={colors.mute}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={start}
        accessibilityLabel="Search the web to start a new trail"
      />
      <Pressable onPress={start} disabled={!query.trim()} accessibilityRole="button" accessibilityLabel="Start a trail" style={{ marginTop: 8, minHeight: TAP, borderRadius: 4, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent, opacity: query.trim() ? 1 : 0.5 }}>
        <Text style={{ color: colors.bg, fontWeight: "700" }}>Start a Trail</Text>
      </Pressable>
      <Text style={[ui.help, { marginTop: 8 }]}>Starts a new trail named after your search. The search is its first card.</Text>

      <Text style={ui.kicker} accessibilityRole="header">
        Pick up a trail
      </Text>
      {trails.length ? (
        trails.slice(0, 5).map((t) => (
          <Pressable key={t.id} onPress={() => onPickUp(t.id)} accessibilityRole="button" accessibilityLabel={`${t.name}, ${t.cards} ${t.cards === 1 ? "card" : "cards"}, ${M.ago(t.lastAt)}${t.resume?.text ? `. Where you left off: ${t.resume.text}` : ""}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: TAP, paddingVertical: 4 }}>
            <View style={{ width: 28, height: 28, borderWidth: 1, borderColor: colors.line, borderRadius: 2, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: colors.mute, fontSize: 10, fontFamily: MONO }}>{t.mono}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text }} numberOfLines={1}>
                {t.name}
              </Text>
              {/* B155: where you left off, first line. */}
              {t.resume?.text ? (
                <Text style={[ui.help, { fontSize: 12 }]} numberOfLines={1}>
                  {M.ResumeNote.firstLine(t.resume.text)}
                </Text>
              ) : null}
            </View>
            <Text style={ui.help}>
              {t.cards} {t.cards === 1 ? "card" : "cards"} · {M.ago(t.lastAt)}
            </Text>
          </Pressable>
        ))
      ) : (
        <Text style={ui.help}>No trails yet. Start one with a search.</Text>
      )}
      {trails.length ? (
        <Pressable onPress={onClose} accessibilityRole="button" style={{ minHeight: TAP, justifyContent: "center" }}>
          <Text style={{ color: colors.accent }}>More trails…</Text>
        </Pressable>
      ) : null}

      <Text style={ui.kicker} accessibilityRole="header">
        Media library
      </Text>
      <Text style={ui.help}>{media.length ? `${media.length} ${media.length === 1 ? "item" : "items"}: screenshots, photos and scans from your trails.` : "Screenshots, photos and scans you add to trails go here."}</Text>
      {media.length ? (
        <View style={{ flexDirection: "row", gap: 4, marginTop: 8 }}>
          {media.filter((m) => m.kind === "image").slice(0, 3).map((m) => (
            <Image key={m.card} source={{ uri: m.uri }} style={{ flex: 1, aspectRatio: 4 / 3, borderRadius: 2, backgroundColor: colors.bg3 }} accessibilityIgnoresInvertColors />
          ))}
        </View>
      ) : null}
      <Pressable onPress={onLibrary} accessibilityRole="button" style={{ marginTop: 8, minHeight: TAP, borderWidth: 1, borderColor: colors.line, borderRadius: 4, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: colors.text }}>Open the Library</Text>
      </Pressable>
    </ScrollView>
  );
}
