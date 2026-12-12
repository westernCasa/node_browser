// The media library on the phone (B151): screenshots, photos and scans from
// every trail, newest first. Tap one to see it large and open its trail.
// B150: flat folders outside of trails (an item can be in any number), and
// a trail filter.
import { useMemo, useState } from "react";
import { Image, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Sheet from "./Sheet";
import Button from "./Button";
import { colors, ui } from "../theme";
const M = require("../trailModel");
const LF = require("../libraryFolders");

// B152: downloaded video and audio show as a tile with an icon.
function Thumb({ m, size, style }) {
  if (m.kind === "image" || m.kind === "screenshot") return <Image source={{ uri: m.uri }} style={[{ width: size, height: size, borderRadius: 2, backgroundColor: colors.bg3 }, style]} />;
  return (
    <View style={[{ width: size, height: size, borderRadius: 2, backgroundColor: colors.bg3, alignItems: "center", justifyContent: "center" }, style]}>
      <Ionicons name={m.kind === "video" ? "videocam-outline" : "musical-notes-outline"} size={28} color={colors.mute} />
    </View>
  );
}

function Chip({ label, on, onPress, a11y }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={a11y || label} style={[ui.chip, on && { borderColor: colors.accent }]}>
      <Text style={[ui.chipText, on && { color: colors.accent }]}>{label}</Text>
    </Pressable>
  );
}

export default function MediaLibrary({ visible, services, onClose, onOpenTrail, version }) {
  const { width } = useWindowDimensions();
  const storage = services.storage;
  const [state, setState] = useState(() => LF.load(storage));
  const media = useMemo(() => (visible ? M.allMedia(services.trails) : []), [visible, services, version]);
  const items = LF.withFolders(state, media);
  const [folder, setFolder] = useState("");
  const [trail, setTrail] = useState("");
  const [big, setBig] = useState(null);
  const [naming, setNaming] = useState(null); // { id?, value }
  const [msg, setMsg] = useState("");
  const folders = LF.listed(state.folders, items);
  const trails = [...new Map(items.map((m) => [m.trail, m.trailName])).entries()];
  const shown = LF.filter(items, { folder: folders.some((f) => f.id === folder) ? folder : "", trail });
  const cols = width > 700 ? 4 : 3;
  const size = Math.floor((Math.min(width, 900) - 32 - (cols - 1) * 4) / cols);
  const current = folders.find((f) => f.id === folder);
  const bigItem = big ? items.find((m) => m.id === big.id) || big : null;

  const saveName = () => {
    const r = naming.id ? LF.rename(storage, state, naming.id, naming.value) : LF.create(storage, state, naming.value);
    if (r.error) return setMsg(r.error);
    setState(r.state);
    if (r.folder) {
      setFolder(r.folder.id);
      if (naming.forItem) setState(LF.setIn(storage, r.state, naming.forItem, r.folder.id, true).state);
    }
    setNaming(null);
    setMsg("");
  };

  return (
    <Sheet visible={visible} onClose={() => (big ? setBig(null) : onClose())} title={bigItem ? bigItem.title : current ? current.name : "Library"} kicker={bigItem ? bigItem.trailName : `${shown.length} ${shown.length === 1 ? "item" : "items"}`}>
      {bigItem ? (
        <View>
          {bigItem.kind === "image" || bigItem.kind === "screenshot" ? (
            <Image source={{ uri: bigItem.uri }} style={{ width: "100%", aspectRatio: 1, resizeMode: "contain", backgroundColor: colors.bg3 }} accessibilityLabel={bigItem.title} />
          ) : (
            <Thumb m={bigItem} size={160} style={{ alignSelf: "center" }} />
          )}
          <Text style={ui.kicker} accessibilityRole="header">
            Folders
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {folders.map((f) => {
              const on = bigItem.collections.includes(f.id);
              return <Chip key={f.id} label={`${on ? "✓ " : ""}${f.name}`} on={on} a11y={`${f.name}, ${on ? "in this folder" : "not in this folder"}`} onPress={() => setState(LF.setIn(storage, state, bigItem, f.id, !on).state)} />;
            })}
            <Chip label="New Folder…" onPress={() => setNaming({ value: "", forItem: bigItem })} />
          </View>
          {naming ? <NameField naming={naming} setNaming={setNaming} onSave={saveName} msg={msg} /> : null}
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
            <Button label="Open Its Trail" active onPress={() => onOpenTrail(bigItem.trail)} />
            <Button label="Back" onPress={() => setBig(null)} />
          </View>
        </View>
      ) : (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 2 }}>
            <Chip label="All folders" on={!current} onPress={() => setFolder("")} />
            {folders.map((f) => (
              <Chip key={f.id} label={`${f.name} · ${f.count}`} on={folder === f.id} onPress={() => setFolder(f.id)} />
            ))}
            <Chip label="New Folder…" onPress={() => setNaming({ value: "" })} />
          </ScrollView>
          {trails.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <Chip label="All trails" on={!trail} onPress={() => setTrail("")} />
              {trails.map(([id, name]) => (
                <Chip key={id} label={name} on={trail === id} onPress={() => setTrail(id)} />
              ))}
            </ScrollView>
          ) : null}
          {naming ? <NameField naming={naming} setNaming={setNaming} onSave={saveName} msg={msg} /> : null}
          {current && !naming ? (
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
              <Button label="Rename" small onPress={() => setNaming({ id: current.id, value: current.name })} />
              <Button
                label="Delete Folder"
                small
                a11yHint="Its items stay in the Library and their trails"
                onPress={() => {
                  setState(LF.remove(storage, state, current.id).state);
                  setFolder("");
                }}
              />
            </View>
          ) : null}
          {shown.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
              {shown.map((m) => (
                <Pressable key={m.id} onPress={() => setBig(m)} accessibilityRole="imagebutton" accessibilityLabel={`${m.title}, in ${m.trailName}`} style={{ width: size }}>
                  <Thumb m={m} size={size} />
                  <Text style={[ui.help, { marginTop: 2 }]} numberOfLines={1}>
                    {m.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Text style={ui.help}>{current ? "Nothing in this folder yet. Open an item and choose its folders." : "Nothing here yet. Use Capture for a screenshot of a page, or Add item on a trail for a photo or scan."}</Text>
          )}
        </>
      )}
    </Sheet>
  );
}

function NameField({ naming, setNaming, onSave, msg }) {
  return (
    <View style={{ marginVertical: 8 }}>
      <TextInput
        style={ui.input}
        value={naming.value}
        onChangeText={(v) => setNaming({ ...naming, value: v })}
        placeholder="Folder name"
        placeholderTextColor={colors.mute}
        maxLength={60}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={onSave}
        accessibilityLabel={naming.id ? "Rename folder" : "New folder"}
      />
      {msg ? <Text style={[ui.help, { color: colors.text, marginTop: 4 }]}>{msg}</Text> : null}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
        <Button label="Save" active small onPress={onSave} />
        <Button label="Cancel" small onPress={() => setNaming(null)} />
      </View>
    </View>
  );
}
