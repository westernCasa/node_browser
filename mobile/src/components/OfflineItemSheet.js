// Offline items (B96): a photo or scan of a document, or a recording, added
// to the trail on the phone with where the original is kept (archive or
// library, box, folder, page). The file stays in the app's own folder
// (documents/offline); the card syncs without it.
import { useRef, useState } from "react";
import { Alert, Image, Text, TextInput, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { colors, ui } from "../theme";
import Button from "./Button";
import Sheet from "./Sheet";

const MEDIA_OF = (name, mime) => (/^audio\//.test(mime || "") || /\.(m4a|mp3|aac|wav|ogg|opus)$/i.test(name || "") ? "audio" : "image");
const FIELDS = [
  ["archive", "Archive or library"],
  ["box", "Box"],
  ["folder", "Folder"],
  ["page", "Page"],
];

// onSave({ media, localFile, title, archive }) → true when the card was added.
export default function OfflineItemSheet({ visible, onClose, onSave }) {
  const [step, setStep] = useState("choose"); // choose | camera | details
  const [file, setFile] = useState(null); // { uri, media, name }
  const [title, setTitle] = useState("");
  const [archive, setArchive] = useState({});
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef(null);
  if (!visible) return null;

  const reset = () => {
    setStep("choose");
    setFile(null);
    setTitle("");
    setArchive({});
  };
  const close = () => {
    reset();
    onClose();
  };
  // Copies a picked or taken file into documents/offline, so it stays.
  const keep = (uri, ext) => {
    const dir = new Directory(Paths.document, "offline");
    if (!dir.exists) dir.create();
    const dest = new File(dir, `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`);
    new File(uri).copy(dest);
    return dest.uri;
  };
  const takePhoto = async () => {
    if (!permission?.granted) {
      const p = await requestPermission();
      if (!p.granted) return Alert.alert("Camera", "NODE needs the camera to photograph a document. You can allow it in Settings.");
    }
    setStep("camera");
  };
  const snap = async () => {
    try {
      const pic = await camera.current?.takePictureAsync({ quality: 0.8 });
      if (!pic?.uri) return;
      setFile({ uri: keep(pic.uri, "jpg"), media: "image", name: "Photo" });
      setStep("details");
    } catch (err) {
      Alert.alert("Couldn't take the photo", String(err?.message || err));
    }
  };
  const choose = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: ["image/*", "audio/*"], copyToCacheDirectory: true });
      if (r.canceled || !r.assets?.[0]) return;
      const a = r.assets[0];
      const media = MEDIA_OF(a.name, a.mimeType);
      const ext = (String(a.name || "").match(/\.([a-z0-9]{2,5})$/i) || [])[1]?.toLowerCase() || (media === "audio" ? "m4a" : "jpg");
      setFile({ uri: keep(a.uri, ext), media, name: a.name || "" });
      setTitle(String(a.name || "").replace(/\.[a-z0-9]{2,5}$/i, ""));
      setStep("details");
    } catch (err) {
      Alert.alert("Couldn't add this file", String(err?.message || err));
    }
  };
  const save = () => {
    const ok = onSave({ media: file.media, localFile: file.uri, title: title.trim() || (file.media === "audio" ? "Recording" : "Scan"), archive });
    if (ok) close();
  };

  return (
    <Sheet visible onClose={close} title="Add an offline item" kicker="Photo, scan or recording">
      {step === "choose" ? (
        <>
          <Text style={ui.help}>A document, page or recording from an archive or library. The file stays on this phone; the card and where the original is kept go to your other devices.</Text>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
            <Button label="Take photo" onPress={takePhoto} />
            <Button label="Choose a file" onPress={choose} />
          </View>
        </>
      ) : step === "camera" ? (
        <>
          <View style={{ width: "100%", aspectRatio: 3 / 4, borderRadius: 8, overflow: "hidden", backgroundColor: colors.bg3 }}>
            <CameraView ref={camera} style={{ flex: 1 }} facing="back" />
          </View>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
            <Button label="Take photo" onPress={snap} />
            <Button label="Back" onPress={() => setStep("choose")} />
          </View>
        </>
      ) : (
        <>
          {file?.media === "image" ? <Image source={{ uri: file.uri }} resizeMode="contain" style={{ width: "100%", height: 220, borderRadius: 8, backgroundColor: colors.bg3, marginBottom: 10 }} accessibilityLabel="The photo or scan" /> : <Text style={[ui.help, { marginBottom: 10 }]}>Recording: {file?.name || "audio"}</Text>}
          <Text style={ui.kicker}>Title</Text>
          <TextInput style={ui.input} value={title} onChangeText={setTitle} placeholder="e.g. Letter from the mill, 1921" placeholderTextColor={colors.mute} accessibilityLabel="Title" />
          {FIELDS.map(([k, label]) => (
            <View key={k}>
              <Text style={ui.kicker}>{label}</Text>
              <TextInput style={ui.input} value={archive[k] || ""} onChangeText={(v) => setArchive((a) => ({ ...a, [k]: v }))} placeholderTextColor={colors.mute} accessibilityLabel={label} maxLength={160} />
            </View>
          ))}
          <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
            <Button label="Add to trail" onPress={save} />
            <Button label="Cancel" onPress={close} />
          </View>
        </>
      )}
    </Sheet>
  );
}
