// The phone's start screen (CM1-CM5). The trail switcher and Share sit at the
// top; Timeline and Canvas are two tabs. An opened .trail.md shows Replay and
// Canvas instead. "Browse" goes back to the open tabs.
//
// Two trails matter here: the one shown, and the one pages are recorded
// into (research.current). Switching to one of your trails makes it both.
// An opened file is only shown: reading pages never writes into it.
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Keyboard, PanResponder, Pressable, Text, TextInput, useWindowDimensions, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, ui } from "../theme";
import Button from "./Button";
import Sheet from "./Sheet";
import TrailTimeline from "./TrailTimeline";
import TrailCanvas from "./TrailCanvas";
import CanvasEditor from "./CanvasEditor";
import ReplayPanel from "./ReplayPanel";
import CardPreview from "./CardPreview";
import LiveDrawer from "./LiveDrawer";
import OfflineItemSheet from "./OfflineItemSheet";
import ShareTrailSheet, { shareTrailFile } from "./ShareTrailSheet";
import { ResumeNoteCard, ResumeNoteSheet } from "./ResumeNote";

const M = require("../trailModel");
const { createEditor } = require("../trailEdit");


export default function TrailHome({ services, controller, onBrowse, onOpenUrl, onOpenTab, onSearch, onHome, tabCount, version, bump, tabsRow }) {
  const store = services.trails;
  const research = services.research;
  const [shownId, setShownId] = useState(() => research.current.id);
  const [tab, setTab] = useState("timeline"); // "timeline" | "canvas" | "replay"
  const [card, setCard] = useState(null);
  const [menu, setMenu] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [offline, setOffline] = useState(false); // B96
  const [resumeEdit, setResumeEdit] = useState(false); // B155
  const [step, setStep] = useState(0);
  const [query, setQuery] = useState("");
  const [displayName, setDisplayName] = useState(() => readProfile(services.storage).displayName || "");
  const nameRef = useRef(displayName);
  nameRef.current = displayName;
  // Canvas tools for your own trails (opened files stay read only).
  const editor = useMemo(() => createEditor({ store, research, by: () => nameRef.current }), [store, research]);
  const [note, setNote] = useState("");

  // The shown trail can be deleted or replaced elsewhere: fall back to the current one.
  const id = store.has(shownId) ? shownId : research.current.id;
  // Pages read since the last save go in before the trail is drawn.
  const snap = useMemo(() => {
    try {
      research.saveNow();
    } catch (_) {}
    return store.snapshot(id);
  }, [id, version]);
  const readonly = Boolean(snap?.trail.readonly);
  const replay = useMemo(() => (readonly ? M.replayFor(store, id) : null), [id, readonly, version]);
  const shown = replay?.shownAt(step) || null;
  const list = store.list();
  const index = Math.max(0, list.findIndex((t) => t.id === id));

  useEffect(() => {
    setStep(0);
    setTab(readonly ? "replay" : "timeline");
  }, [id]);

  const show = (tid) => {
    const t = store.get(tid);
    if (!t) return;
    // One of your trails: record into it from now on.
    if (!t.trail.readonly && research.current.id !== tid) {
      research.switchTo(tid);
      controller.adoptSession();
    }
    setShownId(tid);
    bump();
  };
  const showRef = useRef(show);
  showRef.current = show;
  const listRef = useRef({ list, index });
  listRef.current = { list, index };

  // Swipe on the switcher: the next or previous trail.
  const swipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 20 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderRelease: (_e, g) => {
        if (Math.abs(g.dx) < 50) return;
        const { list: l, index: i } = listRef.current;
        const next = l[i + (g.dx < 0 ? 1 : -1)];
        if (next) showRef.current(next.id);
      },
    })
  ).current;

  const openFile = async () => {
    setMenu(false);
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
      if (r.canceled || !r.assets?.[0]) return;
      const a = r.assets[0];
      if (a.size > M.FILE_MAX) return Alert.alert("Can't open this file", "The file is too large for a trail (over 5 MB).");
      const text = await new File(a.uri).text();
      const res = M.openTrailText(store, text, { file: a.name || "", size: a.size });
      if (res.error) return Alert.alert(`Can't open ${a.name || "this file"}`, res.error);
      setShownId(res.id);
      bump();
    } catch (err) {
      Alert.alert("Can't open this file", String(err?.message || err));
    }
  };

  const saveAsNew = () => {
    const copy = M.saveAsNew(store, id);
    if (!copy) return;
    show(copy); // lands on its timeline
  };

  const openOnDesktop = async () => {
    try {
      await shareTrailFile(snap.trail.name, M.shareText(store, id, {}));
    } catch (err) {
      Alert.alert("Can't share this file", String(err?.message || err));
    }
  };

  const keywords = !readonly && id === research.current.id ? research.threads() : [];
  const { width: screenW } = useWindowDimensions();
  const narrow = screenW < 400;
  const tabs = readonly ? [["replay", "Replay"], ["canvas", "Canvas"]] : [["timeline", "Timeline"], ["canvas", "Canvas"]];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg2 }}>
      {/* Trail switcher: initials, name, last visit; Share next to it. Swipe it
          sideways for the next or previous trail (no dots, Sven 2026-11-26). */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6 }} {...swipe.panHandlers}>
        {/* B151: Home: start a search, pick up a trail, or the library. */}
        {onHome ? (
          <Pressable onPress={onHome} accessibilityRole="button" accessibilityLabel="Home" accessibilityHint="Start a search, pick up a trail or open the media library" hitSlop={6} style={{ width: 36, height: 44, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="home-outline" size={20} color={colors.mute} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => setMenu(true)}
          style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}
          accessibilityRole="button"
          accessibilityLabel={`Trail: ${snap?.trail.name || "Trail"}${readonly ? `, from ${snap.trail.from || "someone"}, read only` : ""}`}
          accessibilityHint="Opens the list of trails"
          accessibilityActions={[
            { name: "next", label: "Next trail" },
            { name: "previous", label: "Previous trail" },
          ]}
          onAccessibilityAction={(e) => {
            const next = list[index + (e.nativeEvent.actionName === "next" ? 1 : -1)];
            if (next) show(next.id);
          }}
        >
          <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: readonly ? "#2a3a2a" : "#2a3350", alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 13 }}>{snap?.trail.mono || "?"}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={ui.title} numberOfLines={1}>
              {snap?.trail.name || "Trail"}
            </Text>
            <Text style={ui.help} numberOfLines={1}>
              {readonly ? `From ${snap.trail.from || "someone"} · ` : ""}
              {M.ago(snap?.trail.lastAt) || "new"}
            </Text>
          </View>
        </Pressable>
        {/* B96: a photo, scan or recording from an archive or library. */}
        {/* B155: the resume note, where you left off. */}
        {/* On narrow phones (under 400 points, e.g. many Android phones at
            360) the three buttons are icons, so the trail name has room
            (2026-12-24: it showed as "B…"). */}
        {narrow ? (
          <>
            {!readonly ? <HeadIcon icon="create-outline" label="Resume note: where you left off" active={Boolean(snap?.trail.resume?.text)} onPress={() => setResumeEdit(true)} /> : null}
            {!readonly ? <HeadIcon icon="add" label="Add a photo, scan or recording to this trail" onPress={() => setOffline(true)} /> : null}
            <HeadIcon icon="share-outline" label={readonly ? "Share this file" : "Share this trail as a file"} onPress={() => (readonly ? openOnDesktop() : setSharing(true))} />
          </>
        ) : (
          <>
            {!readonly ? <Button label="Note" a11yLabel="Resume note: where you left off" small active={Boolean(snap?.trail.resume?.text)} onPress={() => setResumeEdit(true)} /> : null}
            {!readonly ? <Button label="Add item" a11yLabel="Add a photo, scan or recording to this trail" small onPress={() => setOffline(true)} /> : null}
            <Button label="Share" a11yLabel={readonly ? "Share this file" : "Share this trail as a file"} small onPress={() => (readonly ? openOnDesktop() : setSharing(true))} />
          </>
        )}
      </View>

      {/* B155: where you left off, with Back to source. */}
      <ResumeNoteCard note={M.resumeOf(snap)} compact={tab === "canvas"} onEdit={() => setResumeEdit(true)} onOpenSource={(url) => onOpenUrl(url)} />

      {/* B129: the trail's open tabs, to switch to or close (from App). */}
      {tabsRow}

      {/* Search or address (opens in a tab), with Timeline / Canvas on the same
          row, small, so the canvas gets the height (Sven, 2026-11-27). */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingBottom: 8 }}>
        <TextInput
          style={[ui.input, { flex: 1, minWidth: 0 }]}
          value={query}
          onChangeText={setQuery}
          placeholder={narrow ? "Search or address" : "Search or enter address"}
          placeholderTextColor={colors.mute}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={() => {
            if (!query.trim()) return;
            Keyboard.dismiss();
            onSearch(query);
            setQuery("");
          }}
        />
        <View accessibilityRole="tablist" style={{ flexDirection: "row", borderWidth: 1, borderColor: colors.line, borderRadius: 2, overflow: "hidden" }}>
          {tabs.map(([k, label]) => (
            <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} accessibilityLabel={label} style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: "center", alignItems: "center", backgroundColor: tab === k ? colors.bg3 : "transparent" }}>
              <Text style={{ color: tab === k ? colors.accent : colors.mute, fontSize: 11, fontWeight: "600", letterSpacing: 0.6, textTransform: "uppercase" }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={{ flex: 1 }}>
        {!snap ? null : tab === "canvas" ? (
          readonly ? (
            <TrailCanvas snap={snap} onCard={setCard} shown={shown?.cards ? shown : null} focus={replay?.steps[step]?.card || null} />
          ) : (
            <CanvasEditor snap={snap} editor={editor} onChanged={bump} onOpenUrl={onOpenUrl} />
          )
        ) : tab === "replay" && readonly ? (
          <ReplayPanel
            snap={snap}
            steps={replay.steps}
            step={step}
            onStep={setStep}
            onStartHere={setCard}
            onSaveAsNew={saveAsNew}
            onOpenOnDesktop={openOnDesktop}
          />
        ) : (
          <TrailTimeline
            snap={snap}
            onItem={(it) => (it.card ? setCard(it.card) : it.url ? onOpenUrl(it.url) : null)}
            onPutOnCanvas={(it) => {
              const out = editor.place(it.url, { title: it.title });
              setNote(out ? `“${it.title}” is on the canvas now.` : "Couldn't put this page on the canvas.");
              bump();
            }}
            header={
              keywords.length ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 4 }}>
                  {keywords.map((t) => (
                    <Pressable key={t.term} style={ui.chip} hitSlop={4} onPress={() => controller.togglePin(t.term)}>
                      <Text style={ui.chipText}>
                        {t.term} · {t.pages}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null
            }
          />
        )}
      </View>

      {note ? (
        <Pressable onPress={() => setNote("")} accessibilityLiveRegion="polite" style={{ padding: 8, borderTopWidth: 1, borderColor: colors.line }}>
          <Text style={ui.help}>{note}</Text>
        </Pressable>
      ) : null}
      {/* No Browse / Open file / Trails row (Sven, 2026-11-27): the Tabs
          button browses, the trail's name opens the trail list, and Open file
          is in that list. */}

      {/* B134: screenshots from other devices, drawn again from their pages. */}
      {snap ? <LiveDrawer store={store} trailId={id} version={version} onDrawn={bump} /> : null}
      <ResumeNoteSheet
        visible={resumeEdit}
        snap={snap}
        onClose={() => setResumeEdit(false)}
        onSave={(text, source) => {
          setResumeEdit(false);
          const out = editor.resumeNote(text, source);
          if (out) setNote(out.text);
          bump();
        }}
      />
      <OfflineItemSheet
        visible={offline}
        onClose={() => setOffline(false)}
        onSave={(item) => {
          const out = editor.addOffline(item);
          setNote(out ? `“${item.title}” is in the trail.` : "Couldn't add this item.");
          bump();
          return Boolean(out);
        }}
      />
      <CardPreview
        card={card}
        onArchive={
          readonly
            ? null
            : (c, fields) => {
                editor.setArchive(c.id, fields);
                bump();
                setCard({ ...c, archive: fields });
              }
        }
        onClose={() => setCard(null)}
        onOpenUrl={(url, spot) => {
          setCard(null);
          onOpenUrl(url, spot);
        }}
        onOpenTab={
          onOpenTab
            ? (c, url) => {
                setCard(null);
                onOpenTab(c, url);
              }
            : null
        }
      />
      <TrailsMenu
        visible={menu}
        onClose={() => setMenu(false)}
        list={list}
        shownId={id}
        current={research.current}
        onPick={(tid) => {
          setMenu(false);
          show(tid);
        }}
        onNew={() => {
          setMenu(false);
          research.create();
          controller.adoptSession();
          setShownId(research.current.id);
          bump();
        }}
        onRename={(name) => {
          if (readonly) return;
          research.rename(name);
          research.saveNow();
          bump();
        }}
        readonly={readonly}
        onOpenFile={openFile}
      />
      <ShareTrailSheet
        visible={sharing}
        onClose={() => setSharing(false)}
        store={store}
        trailId={id}
        displayName={displayName}
        onDisplayName={(n) => {
          setDisplayName(n);
          writeProfile(services.storage, { displayName: n });
        }}
      />
    </View>
  );
}

export function TrailsMenu({ visible, onClose, list, shownId, current, onPick, onNew, onRename, readonly, onOpenFile }) {
  if (!visible) return null;
  const shown = list.find((t) => t.id === shownId);
  return (
    <Sheet visible onClose={onClose} title="Trails">
      {!readonly && shown ? (
        <TextInput key={shown.id + shown.name} style={ui.input} defaultValue={shown.name} onEndEditing={(e) => onRename(e.nativeEvent.text)} accessibilityLabel="Trail name" />
      ) : null}
      <View style={{ flexDirection: "row", gap: 6, marginTop: 8 }}>
        <Button label="New trail" small onPress={onNew} />
        <Button label="Open file" small onPress={onOpenFile} />
      </View>
      <Text style={ui.kicker}>Most recent first</Text>
      {list.map((t) => (
        <Pressable key={t.id} onPress={() => onPick(t.id)} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderTopWidth: 1, borderColor: colors.line }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: t.readonly ? "#2a3a2a" : "#2a3350", alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: colors.text, fontSize: 11, fontWeight: "700" }}>{t.mono}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.id === shownId ? colors.accent : colors.text, fontWeight: "600" }} numberOfLines={1}>
              {t.name}
            </Text>
            <Text style={ui.help} numberOfLines={1}>
              {t.readonly ? `From ${t.from || "someone"} · read only · ` : ""}
              {t.cards} {t.cards === 1 ? "card" : "cards"} · {t.pages} {t.pages === 1 ? "page" : "pages"} · {M.ago(t.lastAt)}
              {t.id === current.id ? " · recording" : ""}
            </Text>
          </View>
        </Pressable>
      ))}
    </Sheet>
  );
}

function readProfile(storage) {
  try {
    return JSON.parse(storage.read("profile.json") || "{}");
  } catch {
    return {};
  }
}
function writeProfile(storage, patch) {
  storage.write("profile.json", JSON.stringify({ ...readProfile(storage), ...patch }));
}

// A header button as an icon, for narrow phones.
function HeadIcon({ icon, label, onPress, active }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={{ width: 38, height: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: active ? colors.accent : colors.line, borderRadius: 2 }}>
      <Ionicons name={icon} size={18} color={active ? colors.accent : colors.text} />
    </Pressable>
  );
}
