// Where a download goes on the phone (B152): a Library folder (or a new
// one), on the current trail as a card, and a copy in Files if wanted. Only
// to Files skips NODE; Open Here plays it in the tab instead.
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Switch, Text, TextInput, View } from "react-native";
import * as Sharing from "expo-sharing";
import { Directory, File, Paths } from "expo-file-system";
import Sheet from "./Sheet";
import Button from "./Button";
import { colors, ui } from "../theme";
const D = require("../downloads");
const LF = require("../libraryFolders");

async function fetchTo(dirName, url) {
  const dir = new Directory(Paths.document, ...dirName.split("/"));
  if (!dir.exists) dir.create({ intermediates: true });
  const name = D.fileName(url);
  let dest = new File(dir, name);
  for (let i = 2; dest.exists; i++) dest = new File(dir, name.replace(/(\.[^.]+)?$/, ` ${i}$1`));
  await File.downloadFileAsync(url, dest);
  return dest;
}

export default function DownloadSheet({ url, page, services, trailName, onAdd, onOpenHere, onClose, onSaid }) {
  const storage = services.storage;
  const [state, setState] = useState(() => LF.load(storage));
  const [folder, setFolder] = useState("");
  const [naming, setNaming] = useState(null);
  const [files, setFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!url) return;
    setState(LF.load(storage));
    setFolder("");
    setNaming(null);
    setFiles(false);
    setMsg("");
  }, [url]);
  if (!url) return null;
  const name = D.fileName(url);
  const kind = D.kindOf(url);
  const folders = LF.listed(state.folders, []);

  const save = async (onlyFiles) => {
    setBusy(true);
    setMsg("");
    try {
      if (onlyFiles) {
        const f = await fetchTo("cache-downloads", url);
        await Sharing.shareAsync(f.uri, { dialogTitle: name });
        onSaid?.(`${name}: shared.`);
        return onClose();
      }
      let st = state;
      let fid = folder;
      if (naming !== null) {
        const r = LF.create(storage, st, naming);
        if (r.error) {
          setBusy(false);
          return setMsg(r.error);
        }
        st = r.state;
        fid = r.folder.id;
      }
      const f = await fetchTo("library/downloads", url);
      const card = onAdd({ media: kind, localFile: f.uri, title: name, url: page });
      if (card && fid) st = LF.setIn(storage, st, card, fid, true).state;
      setState(st);
      if (files) await Sharing.shareAsync(f.uri, { dialogTitle: name });
      const fn = st.folders.find((x) => x.id === fid)?.name;
      onSaid?.(`${name}: in ${trailName}${fn ? ` and ${fn}` : ""}.`);
      onClose();
    } catch (err) {
      setMsg(`Couldn't download it: ${String(err?.message || err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible onClose={busy ? () => {} : onClose} title={name} kicker={`Download ${kind}`}>
      <Text style={ui.help}>Where should it go? It goes on the trail “{trailName}” and into the Library.</Text>
      <Text style={ui.kicker} accessibilityRole="header">
        Library folder
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {[{ id: "", name: "No folder" }, ...folders].map((f) => (
          <Pressable key={f.id || "none"} onPress={() => (setFolder(f.id), setNaming(null))} accessibilityRole="radio" accessibilityState={{ selected: naming === null && folder === f.id }} style={[ui.chip, naming === null && folder === f.id && { borderColor: colors.accent }]}>
            <Text style={[ui.chipText, naming === null && folder === f.id && { color: colors.accent }]}>{f.name}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setNaming("")} accessibilityRole="radio" accessibilityState={{ selected: naming !== null }} style={[ui.chip, naming !== null && { borderColor: colors.accent }]}>
          <Text style={[ui.chipText, naming !== null && { color: colors.accent }]}>New folder…</Text>
        </Pressable>
      </View>
      {naming !== null ? <TextInput style={ui.input} value={naming} onChangeText={setNaming} placeholder="Folder name" placeholderTextColor={colors.mute} maxLength={60} autoFocus accessibilityLabel="New folder name" /> : null}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
        <Text style={{ color: colors.text, flex: 1 }}>Also save a copy to Files</Text>
        <Switch value={files} onValueChange={setFiles} />
      </View>
      {msg ? <Text style={[ui.help, { color: colors.text, marginTop: 8 }]} accessibilityLiveRegion="polite">{msg}</Text> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
        {busy ? <ActivityIndicator color={colors.mute} /> : null}
        <Button label="Save to NODE" active disabled={busy} onPress={() => save(false)} />
        <Button label="Only to Files" disabled={busy} onPress={() => save(true)} />
        <Button label="Open Here" disabled={busy} onPress={() => onOpenHere(url)} />
      </View>
    </Sheet>
  );
}
