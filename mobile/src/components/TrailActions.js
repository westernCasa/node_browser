// The "…" next to the trail in the tab drawer and the Gallery: manage this
// trail, as in the desktop's trail menu (B121). Rename, then Delete trail…
// (asks first; Undo while the sheet is open). Switching trail is the name.
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { colors, ui } from "../theme";
import Button from "./Button";
import Sheet from "./Sheet";

export default function TrailActions({ visible, onClose, services, trailId, onChanged, onDeleted }) {
  const store = services.trails;
  const research = services.research;
  const [name, setName] = useState(null); // what is typed, null: untouched
  const [asking, setAsking] = useState(false);
  const [undo, setUndo] = useState(null); // { id, name } after a delete
  const t = store.get(trailId)?.trail;
  const close = () => {
    setName(null);
    setAsking(false);
    setUndo(null);
    onClose();
  };
  const save = () => {
    const nm = String(name ?? "").trim();
    if (!t || !nm || nm === t.name) return;
    if (trailId === research.current.id) {
      research.rename(nm);
      research.saveNow();
    } else store.rename(trailId, nm);
    setName(null);
    onChanged?.();
  };
  const remove = () => {
    if (!t) return;
    const gone = { id: trailId, name: t.name };
    if (trailId === research.current.id) {
      research.saveNow();
      store.remove(trailId);
      research.switchTo(store.index.current);
    } else store.remove(trailId);
    setAsking(false);
    setUndo(gone);
    onDeleted?.(gone.id);
    onChanged?.();
  };
  const bringBack = () => {
    if (!undo) return;
    store.restore(undo.id);
    research.switchTo(undo.id);
    setUndo(null);
    onChanged?.();
  };
  if (!visible) return null;
  return (
    <Sheet visible onClose={close} title={undo ? "Trail deleted" : t?.name || "Trail"} kicker="Trail">
      {undo ? (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 }}>
          <Text style={{ color: colors.text, flex: 1 }}>Deleted “{undo.name}”.</Text>
          <Button label="Undo" small onPress={bringBack} />
        </View>
      ) : t ? (
        <View>
          <Text style={[ui.kicker, { marginTop: 0 }]}>Name</Text>
          <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
            <TextInput
              style={[ui.input, { flex: 1 }]}
              value={name ?? t.name}
              onChangeText={setName}
              onSubmitEditing={save}
              returnKeyType="done"
              maxLength={120}
              editable={!t.readonly}
              accessibilityLabel="Trail name"
            />
            <Button label="Save" small onPress={save} disabled={t.readonly || name === null || !String(name).trim() || String(name).trim() === t.name} />
          </View>
          {asking ? (
            <View style={{ marginTop: 16, borderTopWidth: 1, borderColor: colors.line, paddingTop: 12 }}>
              <Text style={{ color: colors.text, marginBottom: 10 }}>Delete “{t.name}”? Its tabs close, and it is deleted on your other devices too. You can undo it here.</Text>
              <View style={{ flexDirection: "row", gap: 6 }}>
                <Pressable onPress={remove} accessibilityRole="button" style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: "center", borderWidth: 1, borderColor: colors.bad, borderRadius: 2 }}>
                  <Text style={{ color: colors.bad, fontWeight: "600" }}>Delete</Text>
                </Pressable>
                <Button label="Cancel" small onPress={() => setAsking(false)} />
              </View>
            </View>
          ) : (
            <Pressable onPress={() => setAsking(true)} accessibilityRole="button" style={{ marginTop: 16, minHeight: 48, justifyContent: "center", borderTopWidth: 1, borderColor: colors.line }}>
              <Text style={{ color: colors.bad, fontSize: 15 }}>Delete trail…</Text>
            </Pressable>
          )}
        </View>
      ) : null}
    </Sheet>
  );
}
