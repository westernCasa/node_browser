// A note's Markdown on the phone (B153): headings, lists, bold and italic, in
// the note's font. Sans is the system font, serif is Source Serif 4 (loaded
// in App.js), mono is the system monospace.
import { Text, View } from "react-native";
import { colors, MONO } from "../theme";
const NoteText = require("../../../core/note-text");

const SERIF = { regular: "SourceSerif4", italic: "SourceSerif4-Italic", bold: "SourceSerif4-Bold", boldItalic: "SourceSerif4-BoldItalic" };
export function fontStyle(font, { bold = false, italic = false } = {}) {
  if (font === "serif") return { fontFamily: bold && italic ? SERIF.boldItalic : bold ? SERIF.bold : italic ? SERIF.italic : SERIF.regular };
  const base = font === "mono" ? { fontFamily: MONO } : {};
  return { ...base, ...(bold ? { fontWeight: "700" } : {}), ...(italic ? { fontStyle: "italic" } : {}) };
}

function Parts({ parts, font, style }) {
  return (
    <Text style={[{ color: colors.text }, fontStyle(font), style]}>
      {parts.map((p, i) => (
        <Text key={i} style={fontStyle(font, p)}>
          {p.text}
        </Text>
      ))}
    </Text>
  );
}

// compact: smaller text for canvas cards.
export default function NoteView({ text, font = "sans", compact = false, maxBlocks }) {
  const size = compact ? 14 : 16;
  const blocks = NoteText.blocks(text);
  const shown = maxBlocks ? blocks.slice(0, maxBlocks) : blocks;
  return (
    <View>
      {shown.map((b, i) => {
        if (b.type === "gap") return <View key={i} style={{ height: 8 }} />;
        if (b.type === "h1") return <Parts key={i} parts={b.parts} font={font} style={[{ fontSize: size + 6, lineHeight: size + 12, marginBottom: 4 }, fontStyle(font, { bold: true })]} />;
        if (b.type === "h2") return <Parts key={i} parts={b.parts} font={font} style={[{ fontSize: size + 2, lineHeight: size + 8, marginBottom: 2 }, fontStyle(font, { bold: true })]} />;
        if (b.type === "p") return <Parts key={i} parts={b.parts} font={font} style={{ fontSize: size, lineHeight: size + 6 }} />;
        return (
          <View key={i}>
            {b.items.map((it, j) => (
              <View key={j} style={{ flexDirection: "row" }}>
                <Text style={[{ color: colors.mute, width: 22, fontSize: size, lineHeight: size + 6 }, fontStyle(font)]}>{b.type === "ol" ? `${(it.n ?? j + 1)}.` : "•"}</Text>
                <View style={{ flex: 1 }}>
                  <Parts parts={it.parts} font={font} style={{ fontSize: size, lineHeight: size + 6 }} />
                </View>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}
