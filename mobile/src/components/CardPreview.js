// A card's full preview (from the canvas, the timeline or Replay).
import { useState } from "react";
import { Image, Pressable, Text, TextInput, View } from "react-native";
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
// onPoint(op, point, value) (B154): ticks ("done"), removes ("remove") or
// makes a question of ("question") a sub-point, or adds one ("add", text).
// onOpenTab(card, url) (B156): opens a tab card (url: a page from its history, or "" for its last page).
export default function CardPreview({ card, onClose, onOpenUrl, onOpenTab = null, extra = null, onArchive = null, onPoint = null }) {
  const [editing, setEditing] = useState(null);
  const [newPoint, setNewPoint] = useState("");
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
      {/* B154: a question's sub-points. */}
      {card.kind === "question" && (card.points?.length || onPoint) ? (
        <View style={{ marginTop: 10 }}>
          <Text style={ui.kicker} accessibilityRole="header">
            Sub-points{card.points?.length ? ` · ${card.points.filter((p) => p.done).length} of ${card.points.length} done` : ""}
          </Text>
          {(card.points || []).map((p) => (
            <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
              <Pressable
                onPress={() => onPoint?.("done", p, !p.done)}
                disabled={!onPoint}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: Boolean(p.done), disabled: !onPoint }}
                accessibilityLabel={p.text}
                hitSlop={10}
                style={{ width: 22, height: 22, borderWidth: 1, borderRadius: 2, borderColor: p.done ? colors.accent : colors.line, backgroundColor: p.done ? colors.accent : "transparent", alignItems: "center", justifyContent: "center" }}
              >
                {p.done ? <Text style={{ color: colors.bg, fontWeight: "700", fontSize: 14 }}>✓</Text> : null}
              </Pressable>
              <Text style={{ flex: 1, color: p.done ? colors.mute : colors.text, textDecorationLine: p.done ? "line-through" : "none" }}>{p.text}</Text>
              {onPoint && !p.card ? <Button label="Make Question" small a11yLabel={`Make “${p.text}” its own question`} onPress={() => onPoint("question", p)} /> : null}
              {p.card ? <Text style={ui.help}>question</Text> : null}
              {onPoint && !p.card ? <Button label="×" small a11yLabel={`Remove “${p.text}”`} onPress={() => onPoint("remove", p)} /> : null}
            </View>
          ))}
          {onPoint ? (
            <TextInput
              style={[ui.input, { marginTop: 6 }]}
              value={newPoint}
              onChangeText={setNewPoint}
              placeholder="Add a sub-point"
              placeholderTextColor={colors.mute}
              returnKeyType="done"
              blurOnSubmit={false}
              maxLength={300}
              onSubmitEditing={() => {
                if (!newPoint.trim()) return;
                onPoint("add", null, newPoint.trim());
                setNewPoint("");
              }}
              accessibilityLabel="Add a sub-point"
            />
          ) : null}
        </View>
      ) : null}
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
      {/* B156: a tab card: its pages, newest first; tap one to open it in the tab. */}
      {card.kind === "tab" ? (
        <>
          <Text style={[ui.kicker, { marginTop: 8 }]}>{f.tab.count ? `Pages in this tab · ${f.tab.count}` : "Pages in this tab"}</Text>
          {(card.history || []).slice(0, 30).map((p, i) => (
            <Pressable key={`${p.url}:${i}`} accessibilityRole="button" accessibilityLabel={`Open ${p.title}`} onPress={() => (onOpenTab ? onOpenTab(card, i === 0 ? "" : p.url) : onOpenUrl(p.url))} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.line }}>
              <Text style={{ color: i === 0 ? colors.text : colors.mute, fontSize: 15 }} numberOfLines={1}>
                {p.title}
              </Text>
            </Pressable>
          ))}
          {card.url ? (
            <View style={{ flexDirection: "row", marginTop: 10 }}>
              <Button label={card.closed ? "Reopen tab" : "Go to tab"} onPress={() => (onOpenTab ? onOpenTab(card, "") : onOpenUrl(card.url))} />
            </View>
          ) : null}
        </>
      ) : card.url ? (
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
