// A card's full preview (from the canvas, the timeline or Replay).
import { useState } from "react";
import { Image, Text, TextInput, View } from "react-native";
import { colors, ui } from "../theme";
import Button from "./Button";
import { liveUri } from "../liveShots";
import Sheet from "./Sheet";
import NoteView from "./NoteView";

const M = require("../trailModel");

const ARCHIVE_FIELDS = [
  ["archive", "Archive or library"],
  ["box", "Box"],
  ["folder", "Folder"],
  ["page", "Page"],
];
const archiveText = (a) => (a ? [a.archive, a.box && `Box ${a.box}`, a.folder && `Folder ${a.folder}`, a.page && `Page ${a.page}`].filter(Boolean).join(" · ") : "");

// extra: more content at the end (the canvas actions when editing).
// onArchive(card, fields) (B96): saves an offline item's archive details.
export default function CardPreview({ card, onClose, onOpenUrl, extra = null, onArchive = null }) {
  const [editing, setEditing] = useState(null);
  if (!card) return null;
  const f = M.cardFace(card);
  const replies = [];
  const walk = (l, depth) => (l || []).forEach((r) => (replies.push({ ...r, depth }), walk(r.replies, depth + 1)));
  walk(card.replies, 0);
  return (
    <Sheet visible blur onClose={onClose} title={f.title} kicker={f.kicker}>
      {card.shot && /^file:/.test(card.shot) ? (
        <Image source={{ uri: card.shot }} resizeMode="cover" style={{ width: "100%", aspectRatio: 3 / 4, maxHeight: 360, borderRadius: 8, marginBottom: 10, backgroundColor: colors.bg3 }} accessibilityLabel="Thumbnail of the page when it was captured" />
      ) : liveUri(card) ? (
        <>
          <Image source={{ uri: liveUri(card) }} resizeMode="cover" style={{ width: "100%", aspectRatio: 3 / 4, maxHeight: 360, borderRadius: 8, backgroundColor: colors.bg3 }} accessibilityLabel="The page at this spot, drawn again on this phone" />
          <Text style={[ui.help, { marginTop: 4, marginBottom: 10 }]}>{card.live?.state === "changed" ? "Page changed since capture" : "Drawn from the page"}</Text>
        </>
      ) : card.live?.state && card.live.state !== "live" ? (
        <Text style={[ui.help, { marginBottom: 10 }]}>{{ gone: "Page gone", signin: "The page asks to sign in now", skipped: "This site changes all the time, so NODE doesn't draw it again", changed: "Page changed since capture" }[card.live.state] || ""}</Text>
      ) : null}
      {card.kind === "media" && card.media === "image" && /^file:/.test(card.localFile || "") ? (
        <Image source={{ uri: card.localFile }} resizeMode="contain" style={{ width: "100%", height: 360, borderRadius: 8, marginBottom: 10, backgroundColor: colors.bg3 }} accessibilityLabel={card.title || "Photo or scan"} />
      ) : null}
      {/* B153: a note with its formatting and font. */}
      {card.kind === "note" ? <NoteView text={card.text} font={card.font} /> : f.text ? <Text style={{ color: colors.text, fontSize: 15, lineHeight: 22 }}>{f.text}</Text> : null}
      {/* B96: where an offline item's original is kept. */}
      {card.kind === "media" && !editing ? (
        <>
          {card.archive ? <Text style={[ui.help, { marginTop: 6 }]}>{archiveText(card.archive)}</Text> : null}
          {onArchive ? <Button label="Archive details" small onPress={() => setEditing({ ...(card.archive || {}) })} style={{ marginTop: 8, alignSelf: "flex-start" }} /> : null}
        </>
      ) : null}
      {card.kind === "media" && editing ? (
        <View style={{ marginTop: 6 }}>
          {ARCHIVE_FIELDS.map(([k, label]) => (
            <View key={k}>
              <Text style={ui.kicker}>{label}</Text>
              <TextInput style={ui.input} value={editing[k] || ""} onChangeText={(v) => setEditing((e) => ({ ...e, [k]: v }))} accessibilityLabel={label} maxLength={160} />
            </View>
          ))}
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
            <Button label="Save" onPress={() => (onArchive(card, editing), setEditing(null))} />
            <Button label="Cancel" onPress={() => setEditing(null)} />
          </View>
        </View>
      ) : null}
      {card.kind === "capture" && card.fromText ? <Text style={[ui.help, { marginTop: 6 }]}>{card.fromText}{card.tz ? ` (${card.tz})` : ""}</Text> : null}
      {card.kind === "report" && card.text && card.text !== f.text ? <Text style={{ color: colors.text, marginTop: 8, lineHeight: 21 }}>{card.text}</Text> : null}
      {card.keywords?.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 10 }}>
          {card.keywords.map((k) => (
            <View key={k} style={ui.chip}>
              <Text style={ui.chipText}>{k}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {replies.length ? (
        <>
          <Text style={ui.kicker}>Replies</Text>
          {replies.map((r, i) => (
            <View key={r.id || i} style={{ marginLeft: r.depth * 12, borderLeftWidth: 2, borderColor: colors.line, paddingLeft: 8, marginBottom: 8 }}>
              <Text style={ui.help}>{r.by || "Someone"}</Text>
              <Text style={{ color: colors.text }}>{r.text}</Text>
            </View>
          ))}
        </>
      ) : null}
      {card.url ? (
        <>
          <Text style={[ui.help, { marginTop: 12 }]} numberOfLines={2}>
            {card.url}
          </Text>
          <View style={{ flexDirection: "row", marginTop: 10 }}>
            <Button label={card.spot ? "Open here" : "Open page"} a11yHint={card.spot ? "Opens the page where this was taken" : undefined} onPress={() => onOpenUrl(card.url, card.spot)} />
            {card.doi ? <Button label="Open DOI" onPress={() => onOpenUrl(`https://doi.org/${card.doi}`)} style={{ marginLeft: 6 }} /> : null}
            {card.pmid ? <Button label="PubMed" onPress={() => onOpenUrl(`https://pubmed.ncbi.nlm.nih.gov/${card.pmid}/`)} style={{ marginLeft: 6 }} /> : null}
          </View>
        </>
      ) : null}
      {extra}
    </Sheet>
  );
}
