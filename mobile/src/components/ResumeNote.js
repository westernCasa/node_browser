// Resume note on the phone (B155): where you left off on a trail.
// ResumeNoteCard sits in the trail's header, with Back to source; tapping it
// edits. ResumeNoteSheet is the editor: prompts to tap (none required), one
// text box, and an optional source from the trail's cards.
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { colors, ui, TAP } from "../theme";
import Button from "./Button";
import Sheet from "./Sheet";

const M = require("../trailModel");
const RN = M.ResumeNote;

export function ResumeNoteCard({ note, onEdit, onOpenSource, compact = false }) {
  if (!note) return null;
  // On the canvas: one line, so the canvas keeps its height (2026-12-24).
  if (compact)
    return (
      <Pressable onPress={onEdit} accessibilityRole="button" accessibilityLabel={`Where you left off, ${note.ago}: ${note.text}`} accessibilityHint="Edits the note" style={{ marginHorizontal: 14, marginBottom: 8, paddingHorizontal: 10, minHeight: TAP - 8, justifyContent: "center", borderWidth: 1, borderLeftWidth: 2, borderColor: colors.line, borderLeftColor: colors.accent, borderRadius: 4 }}>
        <Text style={{ color: colors.text, fontSize: 13 }} numberOfLines={1}>
          <Text style={{ color: colors.accent, fontSize: 11, fontWeight: "600", letterSpacing: 1 }}>LEFT OFF </Text>
          {M.ResumeNote.firstLine(note.text)}
        </Text>
      </Pressable>
    );
  return (
    <View style={{ marginHorizontal: 14, marginBottom: 8, padding: 10, borderWidth: 1, borderLeftWidth: 2, borderColor: colors.line, borderLeftColor: colors.accent, borderRadius: 4, backgroundColor: colors.bg }}>
      <Pressable onPress={onEdit} accessibilityRole="button" accessibilityLabel={`Where you left off, ${note.ago}: ${note.text}`} accessibilityHint="Edits the note">
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
          <Text style={[ui.kicker, { marginTop: 0, marginBottom: 4 }]}>Where you left off</Text>
          <Text style={ui.help}>{note.ago}</Text>
        </View>
        <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }} numberOfLines={4}>
          {note.text}
        </Text>
      </Pressable>
      {note.url ? (
        <Pressable onPress={() => onOpenSource(note.url)} accessibilityRole="link" accessibilityLabel={`Back to source: ${note.title || note.url}`} style={{ marginTop: 8, minHeight: TAP, justifyContent: "center", paddingHorizontal: 8, borderWidth: 1, borderColor: colors.line, borderRadius: 4 }}>
          <Text style={[ui.kicker, { marginTop: 0, marginBottom: 2, color: colors.mute }]}>Back to source</Text>
          <Text style={{ color: colors.text, fontSize: 13 }} numberOfLines={1}>
            {note.title || note.url}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function ResumeNoteSheet({ visible, snap, onSave, onClose }) {
  const cur = M.resumeOf(snap);
  const sources = M.resumeSources(snap);
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [sel, setSel] = useState(undefined);
  const input = useRef(null);
  useEffect(() => {
    if (!visible) return;
    setText(cur?.text || "");
    setSource(cur?.card && sources.some((s) => s.card === cur.card) ? cur.card : "");
    setSel(undefined);
  }, [visible]);
  if (!visible) return null;
  const addPrompt = (p) => {
    const r = RN.addPrompt(text, p.id);
    setText(r.text);
    setSel({ start: r.caret, end: r.caret });
    input.current?.focus();
  };
  const save = () => onSave(text, source);
  return (
    <Sheet visible onClose={onClose} title="Where you left off" kicker="Resume note">
      <Text style={ui.help}>Optional. One sentence is enough. It shows when you come back to this trail.</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 10 }}>
        {RN.PROMPTS.map((p) => (
          <Pressable key={p.id} style={ui.chip} hitSlop={4} onPress={() => addPrompt(p)} accessibilityRole="button" accessibilityLabel={`Start a line: ${p.start.trim()}`}>
            <Text style={ui.chipText}>{p.label}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        ref={input}
        style={[ui.input, { minHeight: 110, paddingTop: 10, textAlignVertical: "top" }]}
        value={text}
        onChangeText={(t) => {
          setText(t);
          setSel(undefined);
        }}
        selection={sel}
        multiline
        maxLength={RN.MAX}
        placeholder={RN.PLACEHOLDER}
        placeholderTextColor={colors.mute}
        accessibilityLabel="Resume note"
        autoFocus
      />
      {sources.length ? (
        <>
          <Text style={ui.kicker} accessibilityRole="header">
            Source (optional)
          </Text>
          {[{ card: "", title: "None", url: "" }, ...sources.slice(0, 12)].map((s) => (
            <Pressable key={s.card || "none"} onPress={() => setSource(s.card)} accessibilityRole="radio" accessibilityState={{ checked: source === s.card }} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: TAP, borderTopWidth: 1, borderColor: colors.line }}>
              <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: source === s.card ? colors.accent : colors.line, alignItems: "center", justifyContent: "center" }}>
                {source === s.card ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent }} /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 14 }} numberOfLines={1}>
                  {s.title}
                </Text>
                {s.url ? (
                  <Text style={ui.help} numberOfLines={1}>
                    {M.hostOf(s.url)}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
        </>
      ) : null}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
        {cur ? <Button label="Clear" small onPress={() => onSave("", "")} a11yHint="Takes the note off this trail. Older notes stay in the timeline" /> : null}
        <View style={{ flex: 1 }} />
        <Button label="Cancel" small onPress={onClose} />
        <Button label="Save" small active onPress={save} disabled={!text.trim() && !cur} />
      </View>
    </Sheet>
  );
}
