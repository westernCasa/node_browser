// The note editor on the phone (B153): font (Sans, Serif, Mono), Bold,
// Italic, two headings and lists over a text field. Return is a new line;
// Save keeps the note.
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import Sheet from "./Sheet";
import Button from "./Button";
import { fontStyle } from "./NoteView";
import { colors, ui, TAP } from "../theme";
const NoteText = require("../../../core/note-text");

export default function NoteEditor({ visible, title = "Note", initial = "", initialFont = "sans", onSave, onClose }) {
  const [text, setText] = useState(initial);
  const [font, setFont] = useState(initialFont);
  const sel = useRef({ start: initial.length, end: initial.length });
  const [selection, setSelection] = useState(undefined);
  useEffect(() => {
    if (!visible) return;
    setText(initial);
    setFont(NoteText.isFont(initialFont) ? initialFont : "sans");
    sel.current = { start: initial.length, end: initial.length };
  }, [visible, initial, initialFont]);
  const apply = (r) => {
    setText(r.text);
    const s = { start: r.start ?? r.caret, end: r.end ?? r.caret };
    sel.current = s;
    setSelection(s);
    setTimeout(() => setSelection(undefined), 50); // let the person move the caret again
  };
  const tools = [
    ["B", "Bold", () => apply(NoteText.wrap(text, sel.current.start, sel.current.end, "**")), { fontWeight: "700" }],
    ["I", "Italic", () => apply(NoteText.wrap(text, sel.current.start, sel.current.end, "*")), { fontStyle: "italic" }],
    ["H1", "Heading", () => apply(NoteText.prefix(text, sel.current.start, sel.current.end, "h1"))],
    ["H2", "Small heading", () => apply(NoteText.prefix(text, sel.current.start, sel.current.end, "h2"))],
    ["•", "Bulleted list", () => apply(NoteText.prefix(text, sel.current.start, sel.current.end, "ul"))],
    ["1.", "Numbered list", () => apply(NoteText.prefix(text, sel.current.start, sel.current.end, "ol"))],
  ];
  const save = () => {
    if (!text.trim()) return;
    onSave(text.trim(), font);
    onClose();
  };
  if (!visible) return null;
  return (
    <Sheet visible onClose={onClose} title={title}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, marginBottom: 8 }} accessibilityRole="toolbar">
        <View style={{ flexDirection: "row", borderWidth: 1, borderColor: colors.line, borderRadius: 2, marginRight: 4 }} accessibilityRole="radiogroup" accessibilityLabel="Font">
          {NoteText.FONTS.map((f) => (
            <Pressable key={f} onPress={() => setFont(f)} accessibilityRole="radio" accessibilityState={{ selected: font === f }} style={{ minHeight: TAP, paddingHorizontal: 10, justifyContent: "center", backgroundColor: font === f ? colors.accent : "transparent" }}>
              <Text style={[{ color: font === f ? colors.bg : colors.mute }, fontStyle(f)]}>{NoteText.FONT_LABEL[f]}</Text>
            </Pressable>
          ))}
        </View>
        {tools.map(([label, a11y, fn, st]) => (
          <Pressable key={a11y} onPress={fn} accessibilityRole="button" accessibilityLabel={a11y} style={{ minWidth: TAP, minHeight: TAP, alignItems: "center", justifyContent: "center" }}>
            <Text style={[{ color: colors.text, fontSize: 15 }, st]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        style={[ui.input, { minHeight: 160, maxHeight: 360, textAlignVertical: "top", fontSize: 16, lineHeight: 22 }, fontStyle(font)]}
        value={text}
        onChangeText={setText}
        selection={selection}
        onSelectionChange={(e) => (sel.current = e.nativeEvent.selection)}
        placeholder="Write a note. # makes a heading, - a list."
        placeholderTextColor={colors.mute}
        multiline
        autoFocus
        maxLength={NoteText.MAX}
        scrollEnabled
        accessibilityLabel={title}
      />
      <View style={{ flexDirection: "row", gap: 6, marginTop: 10 }}>
        <Button label="Save" active onPress={save} disabled={!text.trim()} />
        <Button label="Cancel" onPress={onClose} />
      </View>
    </Sheet>
  );
}
