// CM4: what goes in the file (a note, Start here, the timeline), then CM5:
// "Share file…" hands the .trail.md to the phone's own share sheet (AirDrop,
// Messages, Mail, Save to Files). B148: Format also offers Obsidian or
// Logseq, Zotero, Notion and a spreadsheet, as one .zip.
import { useMemo, useState } from "react";
import { Platform, Pressable, Switch, Text, TextInput, View } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { colors, ui, TAP } from "../theme";
const { storeZip } = require("../../../core/zip-store");
import Button from "./Button";
import Sheet from "./Sheet";

const M = require("../trailModel");

// Writes the text to a file in the cache and opens the system share sheet.
export async function shareTrailFile(name, text) {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing files is not available on this device.");
  const file = new File(Paths.cache, M.safeFileName(name));
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  // iOS reads the type from the .md ending; Android needs the MIME type.
  await Sharing.shareAsync(file.uri, Platform.OS === "android" ? { mimeType: "text/markdown", dialogTitle: "Share trail" } : { dialogTitle: "Share trail" });
}

// B148: an export as one .zip (stored, not compressed) with this phone's
// files when ticked, handed to the system share sheet.
// files: [{ card, what, file }] from M.exportMedia.
export async function shareExportZip(out, files = []) {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing files is not available on this device.");
  const entries = out.files.map((f) => ({ name: f.path, data: f.text }));
  const src = new Map(files.map((f) => [`${f.card}:${f.what}`, f.file]));
  for (const m of out.media) {
    const uri = src.get(`${m.card}:${m.what}`);
    if (uri) entries.push({ name: m.path, data: await new File(uri).bytes() });
  }
  const file = new File(Paths.cache, out.name);
  if (file.exists) file.delete();
  file.create();
  await file.write(storeZip(entries));
  await Sharing.shareAsync(file.uri, { mimeType: "application/zip", UTI: "public.zip-archive", dialogTitle: "Export trail" });
  return file.size || 0;
}

export default function ShareTrailSheet({ visible, onClose, store, trailId, displayName, onDisplayName }) {
  if (!visible) return null;
  return <Body onClose={onClose} store={store} trailId={trailId} displayName={displayName} onDisplayName={onDisplayName} />;
}

function Body({ onClose, store, trailId, displayName, onDisplayName }) {
  const snap = useMemo(() => store.snapshot(trailId), [store, trailId]);
  const sum = useMemo(() => M.shareSummary(snap), [snap]);
  const [note, setNote] = useState(snap?.trail.note || "");
  const [startHere, setStartHere] = useState(snap?.trail.startHere || "");
  const [timeline, setTimeline] = useState(true);
  const [name, setName] = useState(displayName || "");
  const [picking, setPicking] = useState(false);
  const [status, setStatus] = useState("");
  // B148: NODE's own file, or another tool's; this phone's files only when ticked.
  const [format, setFormat] = useState("node");
  const [withFiles, setWithFiles] = useState(false);
  const files = useMemo(() => M.exportMedia(snap), [snap]);
  const other = format !== "node";
  const text = other ? "" : M.shareText(store, trailId, { by: name, note, startHere, timeline }) || "";
  const out = other ? M.exportFiles(store, trailId, format, { by: name, note, startHere, timeline, media: withFiles }) : null;
  const fileName = other ? out?.name || "" : M.safeFileName(snap?.trail.name);
  const start = sum.startChoices.find((c) => c.id === startHere);
  const help = other ? M.EXPORT_FORMATS.find((f) => f.id === format)?.help : "For someone using NODE. Opens as a trail with its canvas, links and timeline.";

  const send = async () => {
    setStatus("");
    if (name !== displayName) onDisplayName(name);
    try {
      if (other) {
        await shareExportZip(out, files);
        setStatus(`Shared ${fileName}.`);
      } else {
        await shareTrailFile(snap.trail.name, text);
        setStatus(`Shared ${fileName}.`);
      }
    } catch (err) {
      setStatus(String(err?.message || err));
    }
  };

  return (
    <Sheet visible onClose={onClose} title={snap?.trail.name || "Trail"} kicker="Share as a file">
      <Text style={ui.kicker}>Format</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }} accessibilityRole="radiogroup">
        {[{ id: "node", label: "NODE trail file" }, ...M.EXPORT_FORMATS].map((f) => (
          <Pressable
            key={f.id}
            onPress={() => setFormat(f.id)}
            hitSlop={(TAP - 36) / 2}
            accessibilityRole="radio"
            accessibilityState={{ selected: format === f.id }}
            style={[ui.chip, format === f.id && { borderColor: colors.accent }]}
          >
            <Text style={[ui.chipText, format === f.id && { color: colors.accent }]}>{f.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={ui.help}>{help}</Text>
      <Text style={ui.kicker}>Note to the reader</Text>
      <TextInput style={[ui.input, { minHeight: 64, textAlignVertical: "top" }]} multiline maxLength={M.NOTE_MAX} placeholder="What should they look at first?" placeholderTextColor={colors.mute} value={note} onChangeText={setNote} />
      <Text style={ui.kicker}>Start here</Text>
      <Pressable onPress={() => setPicking(!picking)} style={[ui.input, { paddingVertical: 10 }]}>
        <Text style={{ color: start ? colors.text : colors.mute }} numberOfLines={1}>
          {start ? start.title : sum.startChoices.length ? "No card chosen" : "No cards to start from"}
        </Text>
      </Pressable>
      {picking ? (
        <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 6, marginTop: 4 }}>
          {[{ id: "", title: "None" }, ...sum.startChoices].map((c) => (
            <Pressable
              key={c.id || "none"}
              onPress={() => {
                setStartHere(c.id);
                setPicking(false);
              }}
              style={{ paddingHorizontal: 10, minHeight: 44, justifyContent: "center", borderTopWidth: c.id ? 1 : 0, borderColor: colors.line }}
            >
              <Text style={{ color: c.id === startHere ? colors.accent : colors.text }} numberOfLines={1}>
                {c.title}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={ui.kicker}>In the file</Text>
      <Text style={ui.help}>
        {sum.cards} {sum.cards === 1 ? "card" : "cards"} · {sum.groups} {sum.groups === 1 ? "group" : "groups"} · {sum.links} {sum.links === 1 ? "link" : "links"}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 }}>
        <Text style={{ color: colors.text, flex: 1 }}>
          Timeline · {sum.timeline} {sum.timeline === 1 ? "page" : "pages"}
          {sum.timelineOnly ? `, ${sum.timelineOnly} timeline only` : ""}
        </Text>
        <Switch value={timeline} onValueChange={setTimeline} />
      </View>
      {other ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 }}>
          <Text style={{ color: files.length ? colors.text : colors.mute, flex: 1 }}>Photos, scans and screenshots ({files.length})</Text>
          <Switch value={withFiles} onValueChange={setWithFiles} disabled={!files.length} />
        </View>
      ) : null}
      <Text style={[ui.help, { marginTop: 4 }]}>Sign-in and payment pages are never put in the file.{other ? " Photos, scans and screenshots only when ticked." : ""}</Text>
      <Text style={ui.kicker}>Your name</Text>
      <TextInput style={ui.input} placeholder="Shown to the reader" placeholderTextColor={colors.mute} value={name} onChangeText={setName} maxLength={60} />
      <Text style={[ui.help, { marginTop: 12 }]}>
        {other ? `${fileName} · ${out?.files.length || 0} ${out?.files.length === 1 ? "file" : "files"}${withFiles && out?.media.length ? ` and ${out.media.length} from this phone` : ""}` : `${fileName} · ${M.sizeText(M.byteLength(text))}`}
      </Text>
      <View style={{ flexDirection: "row", marginTop: 10 }}>
        <Button label={other ? "Export…" : "Share file…"} active onPress={send} />
      </View>
      {status ? <Text style={[ui.help, { marginTop: 8 }]}>{status}</Text> : null}
    </Sheet>
  );
}
