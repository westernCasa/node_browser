// NODE mobile. Opens on the trail (CM1: timeline list, CM2: canvas); the
// browser behind it keeps its tabs of WebViews, address bar, and the shared
// suggestion engine from core/.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, AppState, BackHandler, Keyboard, LayoutAnimation, PanResponder, Platform, Pressable, Text, TextInput, View, useWindowDimensions } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurTargetView, BlurView } from "expo-blur";
import BarButton from "./src/components/BarButton";
import GalleryView from "./src/components/GalleryView";
import TrailSwitch from "./src/components/TrailSwitch";
import TrailTabsRow from "./src/components/TrailTabsRow";
import LoopSheet from "./src/components/LoopSheet";
import { pinchOut } from "./src/pinch";
import { DOUBLE_MS, LADDER, nextLevel, tabsOfTrail, tabAfterSwitch, tabCounts as countTabs } from "./src/tabsLadder";

import { createServices } from "./src/services";
const Capture = require("./src/capture");
const Loop = require("./src/loop");
const { spotUrl, goToSpotScript } = require("../core/spot");
const PageMessages = require("./src/pageMessages");
const SiteIconStore = require("./src/siteIconStore");
const { createEngagement } = require("./src/engagement");
const { createTabCards } = require("./src/tabCards");
import { autoplayCall, CENTER_ON_TAP, extractCall, MUTE_ALL, PAUSE_FOR_LIMIT, readCall, RESUME, UNMUTE } from "./src/bridge";
import { colors, ui, GLASS, MONO, TAP } from "./src/theme";
import TabView from "./src/components/TabView";
import Button from "./src/components/Button";
import SuggestionsSheet from "./src/components/SuggestionsSheet";
import TabsSheet from "./src/components/TabsSheet";
import AddressSuggestions from "./src/components/AddressSuggestions";
import PasteRow from "./src/components/PasteRow";
import AskSheet from "./src/components/AskSheet";
import TrailHome from "./src/components/TrailHome";
import FullTextSheet from "./src/components/FullTextSheet";
import { captureRef } from "react-native-view-shot";
import { Directory, File, Paths } from "expo-file-system";
import SettingsSheet from "./src/components/SettingsSheet";
import { useFonts } from "expo-font";
import EntryScreen from "./src/components/EntryScreen";
import MediaLibrary from "./src/components/MediaLibrary";
import DownloadSheet from "./src/components/DownloadSheet";
const Downloads = require("./src/downloads");
import PanicCover from "./src/components/PanicCover";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as LocalAuthentication from "expo-local-authentication";
const { PANIC_PAUSE, unlock: panicUnlockWith } = require("./src/panic");
import Sheet from "./src/components/Sheet";
import MosaicLayoutSheet from "./src/components/MosaicLayoutPicker";
const { layoutRects, isLayout } = require("./src/mosaicLayout");

const { SuggestController } = require("../core/controller");
const { PlaybackLimiter } = require("../core/playback");
const { HOME_URL, SEARCH_URL, normalizeUrl } = require("../core/urls");

const WIDE = 700; // tablets, and large phones in landscape
const PHONE_TILES = 4; // most tiles shown at once on a phone screen
let tabSeq = 1;
let requestSeq = 1;

// trail: the trail the tab belongs to (B129: trails keep their own tabs, as
// on the desktop).
function newTab(url, trail = "") {
  return { id: String(tabSeq++), startUrl: url, url, title: "", canGoBack: false, canGoForward: false, loading: true, trail };
}

// B127: the glass bar: 6 + 52 (buttons) + 8 + 44 (address) + 8, plus the home
// indicator area; shrunk while reading to a 28 pt strip.
const BAR_H = 118;
// The bar while reading, as in Safari on iPhone: the site's name in small
// type just above the home indicator, overlapping its safe area.
const STRIP_H = 16; // above the home indicator area
const STRIP_ALONE = 26; // no home indicator (older iPhones, Android buttons)
const BAR_H_ROW = 58; // landscape phones: one row
// B153: Source Serif 4 for notes set in serif (OFL, assets/fonts). Text
// shows in the system font until it has loaded.
const NOTE_FONTS = {
  SourceSerif4: require("./assets/fonts/SourceSerif4_400Regular.ttf"),
  "SourceSerif4-Italic": require("./assets/fonts/SourceSerif4_400Regular_Italic.ttf"),
  "SourceSerif4-Bold": require("./assets/fonts/SourceSerif4_700Bold.ttf"),
  "SourceSerif4-BoldItalic": require("./assets/fonts/SourceSerif4_700Bold_Italic.ttf"),
};

export default function App() {
  useFonts(NOTE_FONTS);
  return (
    <SafeAreaProvider>
      <NodeApp />
    </SafeAreaProvider>
  );
}

function NodeApp() {
  const [services, setServices] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    createServices().then(setServices, (e) => setError(String(e?.message || e)));
  }, []);
  if (!services) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
        {error ? <Text style={{ color: colors.bad }}>{error}</Text> : <ActivityIndicator color={colors.accent} />}
      </View>
    );
  }
  return <Browser services={services} />;
}

function Browser({ services }) {
  const { width, height: winH } = useWindowDimensions();
  // Landscape phones: the glass bar is one row (buttons either side of the
  // address), so the pages keep most of the short screen.
  const landscape = width > winH && winH < 600;
  const [tabs, setTabs] = useState(() => [newTab(HOME_URL, services.research.current.id)]);
  const [activeId, setActiveId] = useState(() => tabs[0].id);
  const [mosaic, setMosaic] = useState(false);
  // Mosaic layout (Auto, Stack, Side by side, Grid, Focus), kept between launches.
  const [layout, setLayoutState] = useState(() => {
    try {
      const saved = JSON.parse(services.storage.read("mosaic.json") || "{}");
      return isLayout(saved.layout) ? saved.layout : "auto";
    } catch {
      return "auto";
    }
  });
  const setLayout = (id) => {
    setLayoutState(id);
    services.storage.write("mosaic.json", JSON.stringify({ layout: id, hinted: true }));
  };
  // Sound from every playing tab. Android only: iOS (WebKit) lets only one
  // video with sound play at a time and pauses the others.
  const canSoundAll = Platform.OS === "android";
  const [soundAll, setSoundAllState] = useState(false);
  const soundAllRef = useRef(false);
  const setSoundAll = (on) => {
    soundAllRef.current = on;
    setSoundAllState(on);
    for (const [id, view] of refs.current) {
      if (id === activeRef.current) continue;
      view.injectJavaScript(on ? UNMUTE : MUTE_ALL);
    }
  };
  const [sheet, setSheet] = useState(null); // "suggest" | "tabs" | "ask" | "settings"
  // B149: the lock button covers everything, pauses and mutes every tab;
  // coming back asks for Face ID, Touch ID or the passcode.
  const [panic, setPanic] = useState(false);
  const [panicMsg, setPanicMsg] = useState("");
  const panicStart = () => {
    Keyboard.dismiss();
    setSheet(null);
    for (const view of refs.current.values()) view?.injectJavaScript(PANIC_PAUSE);
    setPanicMsg("");
    setPanic(true);
  };
  const panicEnd = async () => {
    const r = await panicUnlockWith(LocalAuthentication, { lock: services.settings.panic?.lock !== false });
    if (!r.ok) return setPanicMsg(r.error || "");
    setPanic(false);
    setPanicMsg("");
    for (const [id, view] of refs.current) if (id === activeRef.current || soundAllRef.current) view?.injectJavaScript(UNMUTE);
  };
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState(false);
  // The bars hide while you read (scrolling down) and come back when you
  // scroll up, reach the top, open a page or tap the address line (Sven,
  // 2026-11-17). They stay put while typing, in Mosaic, with a sheet open, and
  // for screen reader users.
  const [barsHidden, setBarsHidden] = useState(false);
  // B127: the glass bar's size, the iPhone's home indicator area, and the
  // keyboard (the address is at the bottom, so it rises above the keyboard).
  const insets = useSafeAreaInsets();
  const blurTarget = useRef(null); // what the glass bar blurs on Android
  const [keyboardH, setKeyboardH] = useState(0);
  const [addrSel, setAddrSel] = useState(undefined); // the address field's selection, set only just after focus
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", (e) => setKeyboardH(e.endCoordinates?.height || 0));
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setKeyboardH(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  // Android: depending on the version, the system either makes the window
  // shorter for the keyboard or draws the keyboard over it (Sven, 2026-11-27:
  // the address stayed behind the keyboard). Measure both: how much shorter
  // the window got, and the keyboard's height (from its events, or asked for
  // just after the address is tapped). The bar rises by whatever the window
  // didn't already give up.
  const fullH = useRef({ w: 0, h: 0 }); // the window without the keyboard, per orientation
  if (!keyboardH && (width !== fullH.current.w || winH > fullH.current.h)) fullH.current = { w: width, h: winH };
  const shrunk = Platform.OS === "android" && width === fullH.current.w ? Math.max(0, fullH.current.h - winH) : 0;
  // Android reports the keyboard's height without the navigation bar under
  // it (React Native: the keyboard's inset less the system bars'), but the bar
  // sits at the very bottom of the screen, behind that navigation bar (edge to
  // edge). So it rises by both (Sven, 2026-12-20: on a phone with the three
  // navigation buttons the address stayed just under the keyboard).
  const keyboardLift = Math.max(0, keyboardH + (Platform.OS === "android" && keyboardH ? insets.bottom : 0) - shrunk);
  const askKeyboard = () => {
    if (Platform.OS !== "android") return;
    for (const ms of [150, 400, 800]) {
      setTimeout(() => {
        const m = Keyboard.metrics?.();
        if (m?.height) setKeyboardH((h) => h || m.height);
      }, ms);
    }
  };
  // The room for address suggestions: the window above the keyboard, less
  // the status bar, the address field and the bar's padding; at least three
  // rows, at most 320 pt.
  const suggestRoom = Math.max(132, Math.min(320, winH - keyboardLift - insets.top - 44 - 6 - 8 - 8 - 16));
  const barSpace = (landscape ? BAR_H_ROW : BAR_H) + insets.bottom; // the bar's height when shown
  // The strip's height: the type sits in the top of the home indicator's area.
  const stripSpace = insets.bottom ? Math.max(STRIP_ALONE, insets.bottom + STRIP_H - 12) : STRIP_ALONE;
  const barsRef = useRef({ hidden: false, keep: false, still: false, reduce: false });
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then((v) => (barsRef.current.reduce = v)).catch(() => {});
    AccessibilityInfo.isScreenReaderEnabled?.().then((v) => (barsRef.current.still = v)).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.("screenReaderChanged", (v) => {
      barsRef.current.still = v;
      if (v) setBars(false);
    });
    return () => sub?.remove?.();
  }, []);
  function setBars(hidden) {
    const b = barsRef.current;
    if (hidden && (b.keep || b.still)) return;
    if (b.hidden === hidden) return;
    b.hidden = hidden;
    if (!b.reduce) LayoutAnimation.configureNext(LayoutAnimation.create(180, "easeInEaseOut", "opacity"));
    setBarsHidden(hidden);
  }
  const [typed, setTyped] = useState(false); // typed since focusing the address bar
  const [bookmarkVersion, setBookmarkVersion] = useState(0); // re-render after bookmark changes
  const [ctrlState, setCtrlState] = useState(null);
  const [trailVersion, setTrailVersion] = useState(0);
  // The phone opens on the trail (doc 23, entry points: "Phone app → timeline list").
  const [home, setHomeState] = useState(true);
  // B151: NODE starts on the entry screen; Home in the trail screen brings it back.
  const [entry, setEntry] = useState(true);
  const [library, setLibrary] = useState(false);
  // B152: a link straight to an image, video or audio file asks where it goes.
  const [download, setDownload] = useState(null); // { tabId, url, page }
  const openHere = useRef(new Set());
  const onDownload = (tabId, url) => {
    if (!Downloads.isDownloadUrl(url)) return false;
    if (openHere.current.delete(url)) return false;
    const tab = tabsRef.current.find((t) => t.id === tabId);
    setDownload({ tabId, url, page: /^https?:/i.test(tab?.url || "") ? tab.url : "" });
    return true;
  };
  const entryRef = useRef(true);
  entryRef.current = entry;
  const homeRef = useRef(true);
  const setHome = (on) => {
    homeRef.current = on;
    setHomeState(on);
    if (on) setTrailVersion((v) => v + 1); // pages read since are shown
  };

  // B129: the Tabs ladder. One tap steps page → Mosaic → Gallery → trail
  // canvas → page (the desktop's zoom ladder); a double tap opens the tab
  // drawer, so a single tap waits DOUBLE_MS to be sure.
  const [gallery, setGallery] = useState(false);
  const [thumbs, setThumbs] = useState({}); // tab id → a picture for the Gallery
  const tabsTap = useRef({ at: 0, timer: null });
  const galleryRef = useRef(false);
  galleryRef.current = gallery;

  const refs = useRef(new Map()); // tab id -> WebView ref
  const playback = useRef(new PlaybackLimiter()).current; // up to 4 tabs playing at once
  const pending = useRef(new Map()); // extract request id -> { resolve, reject, timer }
  const tileRefs = useRef(new Map()); // tab id -> the View around its WebView (for capture thumbnails)
  const lastSelection = useRef({ tabId: null, url: "", text: "" }); // the last text selected, for Capture
  const [toast, setToast] = useState(null); // { text, saved, trailId }
  // B130: the loop in a tab's video ({ tabId, a, b }), the time now (for the
  // drawer) and which length was picked in the drawer ("last:30").
  const [loop, setLoop] = useState(null);
  const [loopNow, setLoopNow] = useState(null);
  const [loopPick, setLoopPick] = useState("");
  const pendingSpots = useRef(new Map()); // B134: tab id → spot to go to once its page loads
  // Pages becoming cards on the phone (desktop's B104 rule, every trail).
  const engagement = useRef(null);
  if (!engagement.current) {
    engagement.current = createEngagement({
      store: services.trails,
      // B129: a page goes into its own tab's trail (tabs belong to trails).
      trailOf: (tabId) => tabsRef.current.find((t) => t.id === tabId)?.trail || services.research.current.id,
      onCard: () => setTrailVersion((v) => v + 1),
      // B128: a new trail was named from its first search or page.
      onNamed: (id) => {
        if (id === services.research.current.id) {
          services.research.saveNow?.();
          services.research.reload?.();
        }
        setTrailVersion((v) => v + 1);
      },
    });
  }
  // B156: every tab in a trail is a card on its canvas (src/tabCards.js).
  const tabCards = useRef(null);
  if (!tabCards.current) tabCards.current = createTabCards({ store: services.trails, onChange: () => setTrailVersion((v) => v + 1) });
  useEffect(() => {
    tabCards.current.start(); // phone tabs are not kept between runs
  }, []);
  const onScreenRef = useRef([]); // tab ids on screen now, for time on page
  useEffect(() => {
    let front = AppState.currentState === "active";
    const sub = AppState.addEventListener("change", (st) => (front = st === "active"));
    const timer = setInterval(() => {
      if (front) engagement.current.tick(onScreenRef.current);
    }, 1000);
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);
  // Sync (B50): a round at start, every 10 s while NODE is in front, when it
  // comes back to the front, and 1.5 s after an edit (src/sync.js). Trails that arrive refresh the trail view; a
  // trail deleted on another device says so, with Undo.
  useEffect(() => {
    const sync = services.sync;
    let front = AppState.currentState === "active";
    const off = sync.on((e) => {
      if (e.type === "changed") setTrailVersion((v) => v + 1);
      if (e.type === "deleted") {
        const d = e.trails[0];
        showToast({ text: `“${d.name || "A trail"}” was deleted on ${d.byName}.`, undoTrail: d.id, sync: true });
      }
    });
    sync.start().then((i) => i.paired && sync.now());
    const sub = AppState.addEventListener("change", (st) => {
      front = st === "active";
      if (front) sync.now();
    });
    const timer = setInterval(() => front && sync.now(), 10000);
    return () => {
      off();
      sub.remove();
      clearInterval(timer);
    };
  }, []);
  const undoTrailDelete = () => {
    if (!toast?.undoTrail) return;
    services.trails.restore(toast.undoTrail, { current: false });
    setTrailVersion((v) => v + 1);
    services.sync.now(); // Undo reaches the other devices too
    showToast({ text: "Trail brought back." });
  };
  const toastTimer = useRef(null);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  // B129: the current trail's tabs are the ones shown; other trails' tabs stay
  // open (and mounted) out of view until their trail is current again.
  const curTrail = services.research.current.id;
  const shown = tabsOfTrail(tabs, curTrail);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const lastActive = useRef({}); // trail id → its last active tab
  const [mosaicPick, setMosaicPick] = useState([]); // B129: tiles chosen in the Gallery
  // Another trail became current (here, on the trail screen, or by sync):
  // show its last active tab, or a new tab if it has none open.
  useEffect(() => {
    const id = tabAfterSwitch(tabsRef.current, curTrail, activeRef.current, lastActive.current[curTrail]);
    if (id === activeRef.current) return;
    if (id) switchRef.current(id);
    else addTabRef.current(HOME_URL);
    setMosaicPick([]);
  }, [curTrail]);
  const activeRef = useRef(activeId);
  activeRef.current = activeId;

  const tabById = (id) => tabsRef.current.find((t) => t.id === id);
  const withRule = (t) => (t ? { ...t, rule: services.ruleFor(t.url) } : t);

  // The shared suggestion controller asks the page for its text through the WebView.
  const controller = useMemo(
    () =>
      new SuggestController({
        research: services.research,
        suggestFor: services.flow.suggestFor,
        onChange: setCtrlState,
        extract: (tab) =>
          new Promise((resolve, reject) => {
            const view = refs.current.get(tab.id);
            if (!view) return reject(new Error("Tab is not ready"));
            const id = String(requestSeq++);
            const timer = setTimeout(() => {
              pending.current.delete(id);
              reject(new Error("The page did not answer"));
            }, 5000);
            pending.current.set(id, { resolve, reject, timer, tabId: tab.id });
            view.injectJavaScript(extractCall(tab.rule?.extract, id));
          }),
      }),
    [services]
  );
  const state = ctrlState || controller.state;

  // Page text for Ask AI, read through the WebView (same reply channel as extraction).
  const readPage = (tab) =>
    new Promise((resolve, reject) => {
      const view = refs.current.get(tab.id);
      if (!view) return reject(new Error("Tab is not ready"));
      const id = String(requestSeq++);
      const timer = setTimeout(() => {
        pending.current.delete(id);
        reject(new Error("The page did not answer"));
      }, 5000);
      pending.current.set(id, { resolve, reject, timer, tabId: tab.id });
      view.injectJavaScript(readCall(id));
    });

  const updateTab = useCallback((id, patch) => setTabs((list) => list.map((t) => (t.id === id ? { ...t, ...patch } : t))), []);

  const onMessage = useCallback(
    (tabId, raw) => {
      // Pages are untrusted: only known, well-formed messages, and answers
      // only to requests NODE sent to this tab (src/pageMessages.js).
      const msg = PageMessages.checkMessage(raw, { tabId, pendingFor: (id) => pending.current.get(id)?.tabId ?? null });
      if (!msg) return;
      if (msg.type === "capinfo" && String(msg.id).startsWith("ft:")) {
        // M19: the page's DOI or PMID, found on the phone; nothing is sent.
        const ids = Capture.findIds(msg);
        updateTab(tabId, { doi: ids.doi || "", pmid: ids.pmid || "" });
        // The site's icon for cards and the timeline (not for private tabs).
        if (!tabById(tabId)?.private && msg.icons?.length) SiteIconStore.remember(msg.url, msg.icons);
        return;
      }
      if (msg.type === "capinfo") {
        const p = pending.current.get(msg.id);
        if (!p) return;
        clearTimeout(p.timer);
        pending.current.delete(msg.id);
        p.resolve(msg);
        return;
      }
      if (msg.type === "loop") {
        const p = pending.current.get(msg.id);
        if (!p) return;
        clearTimeout(p.timer);
        pending.current.delete(msg.id);
        p.resolve(msg);
        return;
      }
      if (msg.type === "extract") {
        const p = pending.current.get(msg.id);
        if (!p) return;
        clearTimeout(p.timer);
        pending.current.delete(msg.id);
        msg.error || !msg.data ? p.reject(new Error(msg.error || "The page did not answer")) : p.resolve(msg.data);
        return;
      }
      if (msg.type === "media") {
        updateTab(tabId, { playing: msg.playing }); // B130: Capture becomes Loop
        if (msg.playing) {
          for (const id of playback.started(tabId, activeRef.current)) {
            refs.current.get(id)?.injectJavaScript(PAUSE_FOR_LIMIT);
            updateTab(id, { pausedByLimit: true });
          }
          updateTab(tabId, { pausedByLimit: false });
        } else {
          playback.stopped(tabId);
        }
        return;
      }
      if (msg.type === "syspause") {
        // The system paused this tab's video and the page started it again.
        setTabs((list) => list.map((t) => (t.id === tabId ? { ...t, sysPauses: (t.sysPauses || 0) + 1 } : t)));
        return;
      }
      if (tabId !== activeRef.current) return;
      const tab = withRule(tabById(tabId));
      if (msg.type === "selection") {
        lastSelection.current = { tabId, url: tab?.url || "", text: msg.text };
        controller.onPage(tab, "selection", msg.text);
      }
      if (msg.type === "scrolldir") {
        if (tabId === activeRef.current) setBars(msg.dir === "down" && !msg.top);
        return;
      }
      if (msg.type === "scroll") {
        controller.onPage(tab, "scroll");
        // B157: scrolling no longer makes the page a card.
      }
    },
    [controller]
  );

  const onNav = useCallback((tabId, nav) => {
    const before = tabById(tabId);
    updateTab(tabId, { url: nav.url, title: nav.title, canGoBack: nav.canGoBack, canGoForward: nav.canGoForward, loading: nav.loading });
    if (!nav.loading && nav.url) {
      engagement.current.started(tabId, nav.url, { title: nav.title, openedFrom: before?.openedFrom || "" });
      engagement.current.title(tabId, nav.title);
      // B156: the page goes on the tab's card.
      const cid = tabCards.current.page(before, nav.url, nav.title);
      tabCards.current.title(tabId, nav.url, nav.title);
      if (cid && before?.card !== cid) updateTab(tabId, { card: cid });
    }
    // Single-page sites (m.youtube.com and similar) change address without a
    // new load, so onLoadEnd does not run: start the new page's media here.
    if (tabId === activeRef.current && nav.loading && before && nav.url !== before.url) setBars(false); // a new page: show the bars
    if (before && !nav.loading && before.url && nav.url !== before.url) {
      if (lastSelection.current.tabId === tabId) lastSelection.current = { tabId: null, url: "", text: "" };
      setLoop((l) => (l && l.tabId === tabId ? null : l)); // the page's own loop ends with it
      updateTab(tabId, { doi: "", pmid: "" });
      services.history.record(nav.url, nav.title);
      const tab = withRule({ ...before, url: nav.url });
      refs.current.get(tabId)?.injectJavaScript(autoplayCall(tab.rule.autoplay));
    }
  }, []);

  // M18 smart capture: the page's address, title, DOI or PMID, the time with
  // the time zone, the selected text and a thumbnail go into the trail being
  // recorded as a capture card. No screen change; a note with Undo shows.
  const mosaicHinted = () => {
    try {
      return Boolean(JSON.parse(services.storage.read("mosaic.json") || "{}").hinted);
    } catch {
      return false;
    }
  };
  const showToast = (t) => {
    clearTimeout(toastTimer.current);
    AccessibilityInfo.announceForAccessibility?.(t.text); // VoiceOver reads the note; TalkBack uses the live region
    setToast(t);
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  };
  const capture = async () => {
    const id = activeRef.current;
    const tab = tabById(id);
    const view = refs.current.get(id);
    if (!tab || !view) return;
    const reqId = `cap${Date.now()}`;
    const info = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.current.delete(reqId);
        resolve({ error: "timeout" });
      }, 3000);
      pending.current.set(reqId, { resolve, reject: (e) => resolve({ error: String(e) }), timer, tabId: id });
      view.injectJavaScript(Capture.captureInfoCall(reqId));
    });
    const at = Date.now();
    const sel = lastSelection.current;
    const built = Capture.buildCapture(info, { at, selection: sel.tabId === id && sel.url === info.url ? sel.text : "" });
    if (built.error) return showToast({ text: built.error });
    const card = built.card;
    card.id = `c${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    try {
      const tmp = await captureRef(tileRefs.current.get(id), { format: "jpg", quality: 0.7, width: 720, result: "tmpfile" });
      const dir = new Directory(Paths.document, "captures");
      if (!dir.exists) dir.create();
      const dest = new File(dir, `${card.id}.jpg`);
      await new File(tmp).move(dest);
      Object.assign(card, { shot: dest.uri, captureKind: "shot" });
    } catch (_) {
      // No thumbnail (the page may not allow it); the capture still saves.
    }
    engagement.current.engage(id, "capture"); // a page captured from becomes a card (B104)
    services.research.saveNow();
    const trailId = services.research.current.id;
    const saved = Capture.saveCapture(services.trails, trailId, card, { pageTitle: tab.title });
    if (!saved.card) return showToast({ text: "Couldn't save the capture." });
    setTrailVersion((v) => v + 1);
    showToast({ text: Capture.capturedText(card, services.trails.get(trailId)?.trail.name), saved, trailId });
  };
  // B130: Loop. Asks the tab's page; the answer comes back as a "loop" message.
  const askLoop = (op, secs, tabId = activeRef.current) =>
    new Promise((resolve) => {
      const view = refs.current.get(tabId);
      if (!view) return resolve({ none: true });
      const reqId = `loop${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      const timer = setTimeout(() => {
        pending.current.delete(reqId);
        resolve({ none: true });
      }, 3000);
      pending.current.set(reqId, { resolve, reject: () => resolve({ none: true }), timer, tabId });
      view.injectJavaScript(Loop.loopCall(reqId, op, secs));
    });
  const runLoop = async (op, secs) => {
    const tabId = activeRef.current;
    const ans = await askLoop(op, secs, tabId);
    if (op === "stop") {
      setLoop(null);
      setLoopPick("");
      return;
    }
    const l = Loop.loopFrom(ans);
    if (!l) return showToast({ text: "There's no video to loop on this page." });
    setLoop({ tabId, ...l });
    setLoopPick(op === "last" || op === "next" ? `${op}:${secs}` : "");
  };
  const onLoopTap = () => (loopHere ? runLoop("stop") : runLoop("last", Loop.TAP_SECS));
  const openLoopSheet = async () => {
    setSheet("loop");
    const ans = await askLoop("now");
    setLoopNow(ans.none ? null : ans.t);
  };
  const saveMoment = async () => {
    const tabId = activeRef.current;
    const tab = tabById(tabId);
    const ans = await askLoop("save", 0, tabId);
    const l = Loop.loopFrom(ans);
    if (!tab || !l) return showToast({ text: "There's no loop to save." });
    engagement.current.engage(tabId, "moment"); // the page becomes a card too (B104)
    services.research.saveNow();
    const trailId = services.research.current.id;
    const card = services.trails.momentCard(trailId, { url: tab.url, title: tab.title, a: l.a, b: l.b, transcript: ans.transcript });
    if (!card) return showToast({ text: "This page can't be saved to the trail." });
    setTrailVersion((v) => v + 1);
    showToast({ text: `Moment ${Loop.clock(l.a)}–${Loop.clock(l.b)} saved to “${services.trails.get(trailId)?.trail.name || "the trail"}”.` });
  };
  // While a loop runs, check now and then that the page still has it (the
  // person may have changed video in the player).
  useEffect(() => {
    if (!loop) return;
    const t = setInterval(async () => {
      if (activeRef.current !== loop.tabId) return;
      const ans = await askLoop("now", 0, loop.tabId);
      if (ans.none || ans.a == null) setLoop((l) => (l && l.tabId === loop.tabId ? null : l));
    }, 4000);
    return () => clearInterval(t);
  }, [loop?.tabId, loop?.a, loop?.b]);

  const undoCapture = () => {
    if (!toast?.saved) return;
    Capture.undoCapture(services.trails, toast.trailId, toast.saved);
    if (toast.saved.card?.shot) {
      try {
        new File(toast.saved.card.shot).delete();
      } catch (_) {}
    }
    setTrailVersion((v) => v + 1);
    showToast({ text: "Capture removed." });
  };

  const onLoadEnd = useCallback(
    (tabId) => {
      const tab = withRule(tabById(tabId));
      const view = refs.current.get(tabId);
      if (!tab || !view) return;
      services.history.record(tab.url, tab.title);
      playback.navigated(tabId); // media of the previous page will not resume
      view.injectJavaScript(autoplayCall(tab.rule.autoplay));
      if (tab.rule.center !== false) view.injectJavaScript(CENTER_ON_TAP);
      view.injectJavaScript(Capture.captureInfoCall(`ft:${tabId}`)); // DOI for the Full text button
      // B134: opened from a screenshot: go to where it was taken.
      const spotFor = pendingSpots.current.get(tabId);
      if (spotFor) {
        pendingSpots.current.delete(tabId);
        setTimeout(() => refs.current.get(tabId)?.injectJavaScript(`${goToSpotScript(spotFor)};true;`), 900);
      }
      if (tabId !== activeRef.current) {
        if (!soundAllRef.current) view.injectJavaScript(MUTE_ALL); // only the active tab plays sound
        return;
      }
      controller.onPage(tab, "load");
    },
    [controller, services]
  );

  const addTab = (url, activate = true, { fromTrail = false, card = "", fromCard = false } = {}) => {
    // The page this tab was opened from: where its card goes (B104). Opened
    // from the trail screen: no source page.
    const from = fromTrail ? "" : tabById(activeRef.current)?.url || "";
    // B156: the tab's card: one it reopens (card), or a new one near the
    // card of the tab it was opened from.
    const t = { ...newTab(url, services.research.current.id), openedFrom: /^https?:/i.test(from) ? from : "", ...(card ? { card } : {}), ...(!fromTrail && !fromCard && activeRef.current ? { openedFromTab: activeRef.current } : {}) };
    setTabs((list) => [...list, t]);
    if (activate) switchTo(t.id);
    return t.id;
  };

  const switchTo = (id) => {
    const t = tabById(id);
    if (t?.trail) lastActive.current[t.trail] = id;
    const prev = refs.current.get(activeRef.current);
    // Mute the tab being left (it keeps playing), then give sound to the new one.
    if (prev && activeRef.current !== id && !soundAllRef.current) prev.injectJavaScript(MUTE_ALL);
    refs.current.get(id)?.injectJavaScript(UNMUTE);
    setActiveId(id);
    activeRef.current = id;
    setBars(false);
    // A tab paused by the playback limit resumes when it becomes active.
    if (playback.activated(id)) refs.current.get(id)?.injectJavaScript(RESUME);
    const tab = withRule(tabById(id));
    if (tab && !tab.loading) controller.onPage(tab, "tick");
  };

  const addTabRef = useRef(addTab);
  addTabRef.current = addTab;

  // ---- Gestures ----
  // Swipe left or right on the address bar: next or previous tab (as in Safari).
  const switchRef = useRef(switchTo);
  switchRef.current = switchTo;
  const editingRef = useRef(false);
  editingRef.current = editing;
  const addressRef = useRef(null);
  const addressFocus = useRef({ at: 0, retried: false, leaving: false }); // when the address was tapped
  const addressPan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, g) => !editingRef.current && Math.abs(g.dx) > 24 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderRelease: (_e, g) => {
        if (Math.abs(g.dx) < 60) return;
        const list = shownRef.current;
        const i = list.findIndex((t) => t.id === activeRef.current);
        const next = list[i + (g.dx < 0 ? 1 : -1)];
        if (next) switchRef.current(next.id);
      },
    })
  ).current;

  // Android back button: go back in the page; at the first page, back to the
  // trail; on the trail, let the system handle it.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (entryRef.current) {
        setEntry(false);
        return true;
      }
      if (homeRef.current) return false;
      if (galleryRef.current) {
        setGallery(false);
        return true;
      }
      const tab = tabsRef.current.find((t) => t.id === activeRef.current);
      if (tab?.canGoBack) {
        refs.current.get(tab.id)?.goBack();
        return true;
      }
      setHome(true);
      return true;
    });
    return () => sub.remove();
  }, []);

  const closeTab = (id) => {
    engagement.current.closed(id);
    tabCards.current.closed(id); // B156: its card stays, marked Closed
    refs.current.delete(id);
    playback.closed(id);
    setTabs((list) => {
      const gone = list.find((t) => t.id === id);
      const rest = list.filter((t) => t.id !== id);
      const mine = rest.filter((t) => t.trail === gone?.trail);
      // The trail's last tab closed: it gets a new empty tab.
      if (!mine.length) {
        const t = newTab(HOME_URL, gone?.trail || services.research.current.id);
        if (id === activeRef.current) setActiveId(t.id);
        return [...rest, t];
      }
      if (id === activeRef.current) setActiveId(mine[mine.length - 1].id);
      return rest;
    });
  };

  // B157: a search typed in the address bar while a page shows: the page
  // becomes a card and a search card flows from it (or from the tab's card).
  const goAddress = (text) => {
    const url = normalizeUrl(text);
    const tab = tabById(activeRef.current);
    if (url.startsWith(SEARCH_URL) && tab && !tab.private && tab.trail) {
      const q = String(text || "").trim();
      const page = engagement.current.engage(tab.id, "search") || (/^https?:/i.test(tab.url || "") ? services.trails.pageCard(tab.trail, tab.url) : null);
      const from = (page && !page.removed && page.id) || tabCards.current.cardOf(tab.id) || "";
      if (services.trails.searchCard(tab.trail, { query: q, url, from })) setTrailVersion((v) => v + 1);
    }
    navigate(url);
  };

  const navigate = (url) => {
    const view = refs.current.get(activeRef.current);
    if (view) view.injectJavaScript(`window.location.href = ${JSON.stringify(url)}; true;`);
  };

  const openResult = (item, inNewTab) => {
    controller.opened(item);
    setSheet(null);
    inNewTab ? addTab(item.url) : navigate(item.url);
  };

  const onOpenWindow = (openerId) => (url) => {
    const opener = withRule(tabById(openerId));
    if (opener?.rule.popups === "block") return;
    addTab(url);
  };

  const active = shown.find((t) => t.id === activeId) || shown[0] || tabs[0];
  // Mosaic works on every screen. Tablets and landscape phones get a square-ish
  // grid of all tabs. Phones in portrait stack up to 3 tiles in one column, or
  // show 4 in two columns; with more tabs, the active tab and the 3 most
  // recently opened others are shown.
  const canMosaic = true;
  const showMosaic = mosaic && shown.length > 1;
  const wide = width >= WIDE;
  // B129: tabs chosen in the Gallery ("View n in Mosaic") are the tiles.
  const picked = mosaicPick.filter((id) => shown.some((t) => t.id === id));
  const tiled = !showMosaic
    ? []
    : picked.length > 1
      ? shown.filter((t) => picked.includes(t.id))
      : wide
      ? shown
      : [active, ...shown.filter((t) => t.id !== active?.id).slice(-(PHONE_TILES - 1))].sort((a, b) => shown.indexOf(a) - shown.indexOf(b));
  const tiledIds = new Set(tiled.map((t) => t.id));
  // Time on page counts for the tabs on screen, with NODE in front and the trail screen closed.
  onScreenRef.current = home ? [] : showMosaic ? [...tiledIds] : active ? [active.id] : [];
  const rects = layoutRects(layout, tiled.length, { active: Math.max(0, tiled.findIndex((t) => t.id === active?.id)), wide });

  // The bar hides while reading in Mosaic too: scrolling down in the active
  // tile hides it, as with one tab.
  barsRef.current.keep = editing || Boolean(sheet);
  useEffect(() => {
    if (barsRef.current.keep) setBars(false);
  }, [editing, sheet]);

  // B129: where the Tabs ladder is now, and the next step.
  const level = home ? "canvas" : gallery ? "gallery" : showMosaic ? "mosaic" : "page";
  const toLevel = (next) => {
    if (next === "mosaic") {
      setGallery(false);
      setHome(false);
      setMosaic(true);
    } else if (next === "gallery") {
      setHome(false);
      setGallery(true);
      takeThumbs();
    } else if (next === "canvas") {
      setGallery(false);
      setMosaic(false);
      setHome(true);
    } else {
      setGallery(false);
      setMosaic(false);
      setMosaicPick([]);
      setHome(false);
    }
  };
  // A single tap steps; a second tap within DOUBLE_MS opens the drawer instead.
  const onTabsTap = () => {
    const t = tabsTap.current;
    const now = Date.now();
    if (t.timer && now - t.at < DOUBLE_MS) {
      clearTimeout(t.timer);
      t.timer = null;
      setSheet("tabs");
      return;
    }
    t.at = now;
    const from = level;
    t.timer = setTimeout(() => {
      t.timer = null;
      // With one tab, Mosaic has nothing to show: go on to the Gallery.
      const next = nextLevel(from, shown.length);
      toLevel(next);
    }, DOUBLE_MS);
  };
  // Pictures of the trail's tabs for the Gallery (best effort, small).
  const takeThumbs = async () => {
    const out = {};
    for (const t of shownRef.current) {
      const view = tileRefs.current.get(t.id);
      if (!view) continue;
      try {
        out[t.id] = await captureRef(view, { format: "jpg", quality: 0.5, width: 360, result: "tmpfile" });
      } catch (_) {}
    }
    setThumbs(out);
  };
  // Open one tab full screen (Gallery card, Mosaic tile pinch, drawer row).
  const focusTab = (id) => {
    switchTo(id);
    toLevel("page");
  };
  const tabCounts = countTabs(tabs);
  const loopHere = loop && loop.tabId === active?.id ? loop : null;
  const capMode = Loop.captureMode({ playing: Boolean(active?.playing), looping: Boolean(loopHere) });
  // A deleted trail's tabs close, as on the desktop.
  // (Not through closeTab, which gives a trail whose last tab closed a new one.)
  const closeTrailTabs = (tid) => {
    for (const t of tabsRef.current.filter((x) => x.trail === tid)) {
      engagement.current.closed(t.id);
      refs.current.delete(t.id);
      playback.closed(t.id);
    }
    setTabs((list) => list.filter((t) => t.trail !== tid));
  };
  const trailChanged = () => {
    controller.adoptSession();
    setTrailVersion((v) => v + 1);
  };

  // B127 buttons; on landscape phones they sit either side of the address.
  const barButtons = [
    <BarButton key="ideas" compact={landscape}
      icon="sparkles-outline"
      label="Ideas"
      count={state.results.length}
      busy={state.busy}
      a11yLabel={`Ideas${state.results.length ? `, ${state.results.length}` : ""}${state.busy ? ", searching" : ""}`}
      onPress={() => setSheet("suggest")}
    />,
    <BarButton key="trail" compact={landscape} icon="git-network-outline" label="Trail" onPress={() => setHome(true)} />,
    capMode === "capture" ? (
      <BarButton key="capture" compact={landscape} icon="camera-outline" label="Capture" primary disabled={level === "gallery" || level === "canvas"} a11yHint="Takes a screenshot of the page and adds it to the canvas, next to the page. Press and hold: loop options" onPress={capture} onLongPress={openLoopSheet} />
    ) : (
      // B130: while a video plays, Capture becomes Loop.
      <BarButton
        icon={capMode === "looping" ? "repeat" : "repeat-outline"}
        label={capMode === "looping" ? "Looping" : "Loop"}
        primary={capMode === "loop"}
        looping={capMode === "looping"}
        disabled={level === "gallery" || level === "canvas"}
        a11yLabel={capMode === "looping" ? `${Loop.loopText(loopHere)}` : "Loop"}
        a11yHint={capMode === "looping" ? "Tap to stop looping. Press and hold for more" : "Loops the last 30 seconds of the video. Press and hold for more"}
        onPress={onLoopTap}
        onLongPress={openLoopSheet}
      />
    ),
    <BarButton key="tabs" compact={landscape}
      icon={LADDER[level].icon}
      text={level === "page" ? String(shown.length) : undefined}
      label={LADDER[level].label}
      current={level !== "page"}
      steps={4}
      step={LADDER[level].step}
      a11yLabel={`${LADDER[level].spoken}. ${shown.length} ${shown.length === 1 ? "tab" : "tabs"}`}
      a11yHint={`Tap: ${LADDER[LADDER[level].next].spoken}. Double-tap: the tab drawer. Press and hold: a new tab`}
      onPress={onTabsTap}
      onLongPress={() => addTab(HOME_URL)}
    />,
    <BarButton key="more" compact={landscape} icon="ellipsis-horizontal" label="More" a11yHint="Forward, bookmark, Mosaic, settings" onPress={() => setSheet("more")} />,
  ];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={["top"]}>
      <StatusBar style="light" />
      {/* Everything under the glass bar, so Android can blur it (expo-blur
          blurs a BlurTargetView there; iOS blurs whatever is behind). */}
      <BlurTargetView ref={blurTarget} style={{ flex: 1 }}>
      {/* Tabs: every WebView stays mounted at full size. Tabs not on screen sit
          behind the visible ones instead of being shrunk away, because iOS pauses
          videos it considers invisible. */}
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingBottom: Platform.OS === "android" || showMosaic ? (barsHidden && !editing ? stripSpace : barSpace) : 0 }}>
        {tabs.map((t) => {
          const isActive = t.id === active?.id;
          const tile = showMosaic ? tiled.findIndex((x) => x.id === t.id) : -1;
          const onScreen = tile >= 0 || (!showMosaic && isActive);
          const style =
            tile >= 0
              ? {
                  position: "absolute",
                  left: `${rects[tile].left}%`,
                  top: `${rects[tile].top}%`,
                  width: `${rects[tile].width}%`,
                  height: `${rects[tile].height}%`,
                  zIndex: 2,
                  borderWidth: isActive ? 2 : 0,
                  borderColor: colors.accent,
                }
              : { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, zIndex: onScreen ? 2 : 0 };
          return (
            <View key={t.id} ref={(r) => (r ? tileRefs.current.set(t.id, r) : tileRefs.current.delete(t.id))} collapsable={false} style={style} pointerEvents={onScreen ? "auto" : "none"}>
              <TabView
                ref={(r) => (r ? refs.current.set(t.id, r) : null)}
                tab={t}
                bottomInset={Platform.OS === "ios" && !showMosaic ? barSpace : 0}
                style={{ flex: 1, backgroundColor: "#fff" }}
                onMessage={onMessage}
                onNav={onNav}
                onLoadEnd={onLoadEnd}
                onOpenWindow={onOpenWindow(t.id)}
                onDownload={onDownload}
              />
              {showMosaic ? (
                // B129: pinch out on a tile: that tab fills the screen.
                <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }} pointerEvents="box-none" {...pinchOut(() => focusTab(t.id))} />
              ) : null}
              {showMosaic && !isActive ? (
                // Tap an inactive tile to make it the active tab; then it takes touches.
                <Pressable
                  style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}
                  onPress={() => switchTo(t.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Mosaic tile ${tile + 1}: ${t.title || t.url || "new tab"}`}
                  accessibilityHint="Makes this the active tab"
                />
              ) : null}
            </View>
          );
        })}
        {gallery && !home ? (
          <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 5 }}>
            <GalleryView
              tabs={shown}
              activeId={active?.id}
              thumbs={thumbs}
              bottomSpace={Platform.OS === "android" ? 0 : barSpace}
              header={<TrailSwitch services={services} tabCounts={tabCounts} onChanged={trailChanged} onDeleted={closeTrailTabs} />}
              onOpen={focusTab}
              onCloseTab={closeTab}
              onNewTab={() => {
                addTab(HOME_URL);
                toLevel("page");
              }}
              onMosaic={(ids) => {
                setMosaicPick(ids);
                if (!ids.includes(active?.id)) switchTo(ids[0]);
                toLevel("mosaic");
              }}
            />
          </View>
        ) : null}
      </View>

      {/* The trail, over the browser. The WebViews stay mounted underneath so
          tabs keep their pages (and media) while the trail is shown. */}
      {home ? (
        <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 50, elevation: 50, backgroundColor: colors.bg2, paddingBottom: barsHidden ? stripSpace : barSpace }}>
          {/* No top inset here: the app's own SafeAreaView already keeps it
              below the status bar (it was counted twice: a gap on iPhone). */}
          <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg2 }} edges={[]}>
            <TrailHome
              services={services}
              controller={controller}
              version={trailVersion}
              bump={() => setTrailVersion((v) => v + 1)}
              tabCount={shown.length}
              tabsRow={<TrailTabsRow tabs={shown} activeId={active?.id} onOpen={focusTab} onClose={closeTab} onDrawer={() => setSheet("tabs")} onNew={() => addTab(HOME_URL)} />}
              onBrowse={() => setHome(false)}
              onHome={() => setEntry(true)}
              onOpenUrl={(url, spot) => {
                setHome(false);
                // B134: a screenshot's page opens where it was taken.
                const tid = addTab(spot ? spotUrl(url, spot) : url, true, { fromTrail: true });
                if (spot) pendingSpots.current.set(tid, spot);
              }}
              onSearch={(q) => {
                setHome(false);
                addTab(normalizeUrl(q), true, { fromTrail: true });
              }}
              onOpenTab={(card, page) => {
                // B156: a tab card: its tab if open, else the tab opens again
                // (a card still open on another device opens as a new tab).
                const trail = services.research.current.id;
                const open = tabCards.current.tabFor(trail, card.id);
                setHome(false);
                if (open && tabById(open)) {
                  switchTo(open);
                  if (page) refs.current.get(open)?.injectJavaScript(`window.location.href = ${JSON.stringify(page)}; true;`);
                  return;
                }
                const url = page || card.url;
                if (!url) return;
                if (tabCards.current.canReopen(trail, card.id)) addTab(url, true, { card: card.id, fromCard: true });
                else addTab(url, true, { fromTrail: true });
              }}
            />
          </SafeAreaView>
        </View>
      ) : null}
      {/* B151: the entry screen, over the trail screen and the browser. */}
      {entry ? (
        <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 60, elevation: 60, backgroundColor: colors.bg }}>
          <EntryScreen
            services={services}
            onStart={(q) => {
              services.research.create(q.replace(/\s+/g, " ").slice(0, 60));
              const url = SEARCH_URL + encodeURIComponent(q);
              services.trails.searchCard(services.research.current.id, { query: q, url });
              trailChanged();
              setEntry(false);
              setHome(false);
              addTab(url, true, { fromTrail: true });
            }}
            onPickUp={(id) => {
              if (id !== services.research.current.id) services.research.switchTo(id);
              trailChanged();
              setEntry(false);
              setHome(true);
            }}
            onLibrary={() => setLibrary(true)}
            onClose={() => {
              setEntry(false);
              setHome(true);
            }}
          />
        </View>
      ) : null}
      </BlurTargetView>

      {/* B127: the glass bar at the bottom, in thumb reach: Ideas, Trail,
          Capture, Tabs, More, then the address. The page runs on under it.
          Back and Forward are the edge swipes (iOS) and the back gesture
          (Android). While reading it shrinks to a strip with the site's name. */}
      <View
        style={{ position: "absolute", left: 0, right: 0, bottom: editing ? keyboardLift : 0, zIndex: home ? 55 : 30, elevation: home ? 55 : 30, borderTopWidth: 1, borderColor: GLASS.edge, overflow: "hidden" }}
      >
        <BlurView intensity={40} tint="dark" blurTarget={blurTarget} blurMethod="dimezisBlurViewSdk31Plus" blurReductionFactor={4} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }} />
        <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: GLASS.tint }} />
        {barsHidden && !editing ? (
          <Pressable
            onPress={() => setBars(false)}
            hitSlop={{ top: 12 }}
            accessibilityRole="button"
            accessibilityLabel={`${hostOf(active?.url) || "Page"}. Show the address bar and buttons`}
            style={{ height: stripSpace, paddingTop: insets.bottom ? 4 : 0, alignItems: "center", justifyContent: insets.bottom ? "flex-start" : "center" }}
          >
            <Text style={{ color: colors.text, fontSize: 11, lineHeight: 14, fontFamily: MONO, opacity: 0.8 }} numberOfLines={1}>
              {active?.loading ? "Loading… " : ""}
              {hostOf(active?.url) || ""}
            </Text>
          </Pressable>
        ) : (
          <View style={{ paddingLeft: 12 + insets.left, paddingRight: 12 + insets.right, paddingTop: 6, paddingBottom: editing ? 8 : insets.bottom + 8 }}>
            {/* While typing: suggestions from history and Wikipedia, above the address. */}
            {editing ? (
              <View style={{ marginBottom: 8 }}>
                {/* Paste (2026-12-24): NODE's own, as the system menu's Paste
                    did not reach the field on iPhone. */}
                <PasteRow
                  onPaste={(t) => {
                    setAddrSel(undefined);
                    setAddress(t);
                    setTyped(true);
                    if (!addressRef.current?.isFocused?.()) addressRef.current?.focus();
                  }}
                  onPasteGo={(t) => {
                    addressFocus.current.leaving = true;
                    setEditing(false);
                    Keyboard.dismiss();
                    goAddress(t);
                  }}
                />
                <AddressSuggestions
                  maxHeight={Math.max(88, suggestRoom - TAP)}
                  query={typed ? address : ""}
                  history={services.history}
                  bookmarks={services.bookmarks}
                  getText={services.net.getText}
                  lang={services.settings.providers.wikipedia?.lang}
                  onPick={(url) => {
                    addressFocus.current.leaving = true;
                    setEditing(false);
                    Keyboard.dismiss();
                    navigate(url);
                  }}
                />
              </View>
            ) : null}
            {editing || landscape ? null : (
              <View style={{ flexDirection: "row", marginBottom: 8 }}>
                {barButtons}
              </View>
            )}
            {/* The address field's containers keep the same native views while
                you type (collapsable={false}, the swipe handlers always on: they
                check editingRef). On iPhone the keyboard closed again as soon as
                the address was tapped (Sven, 2026-11-28); a field whose native
                parent changes while it is focused loses focus. */}
            <View collapsable={false} style={landscape && !editing ? { flexDirection: "row", alignItems: "center", gap: 2 } : null}>
            {landscape && !editing ? barButtons.slice(0, 2) : null}
            {/* Swipe the address left or right: next or previous tab. */}
            <View collapsable={false} style={landscape && !editing ? { flex: 1, marginHorizontal: 6 } : null} {...addressPan.panHandlers}>
            <TextInput
              ref={addressRef}
              style={[ui.input, { textAlign: editing ? "left" : "center", backgroundColor: GLASS.field, borderColor: GLASS.fieldLine, borderRadius: 2, fontFamily: MONO, fontSize: 14 }]}
              value={editing ? address : hostOf(active?.url) || active?.url || ""}
              selection={addrSel}
              accessibilityLabel="Address"
              onFocus={() => {
                // Keep the bars (a page scrolling under the keyboard must not
                // swap the bar for the strip) before React draws the change.
                barsRef.current.keep = true;
                editingRef.current = true;
                addressFocus.current = { at: Date.now(), retried: addressFocus.current.retried, leaving: false };
                setEditing(true);
                setTyped(false);
                const full = active?.url || "";
                setAddress(full);
                // Select the full address once it is in the field, then hand
                // the selection back to the system. selectTextOnFocus selected
                // the short site name that was there before, which iOS then
                // lost when the text changed, and with it the Copy / Paste
                // menu (Sven, 2026-12-23: paste did not work in the address).
                setTimeout(() => setAddrSel({ start: 0, end: full.length }), 30);
                setTimeout(() => setAddrSel(undefined), 120);
                askKeyboard();
              }}
              onBlur={() => {
                // Closed by itself right after the tap (not by Go, a suggestion,
                // or a tap elsewhere much later): focus once more.
                const f = addressFocus.current;
                if (!f.leaving && !f.retried && Date.now() - f.at < 700) {
                  addressFocus.current = { ...f, retried: true };
                  setTimeout(() => addressRef.current?.focus(), 60);
                  return;
                }
                addressFocus.current = { at: 0, retried: false, leaving: false };
                setEditing(false);
              }}
              onChangeText={(v) => {
                setAddrSel(undefined);
                setAddress(v);
                setTyped(true);
              }}
              onSubmitEditing={() => {
                addressFocus.current.leaving = true;
                setEditing(false);
                goAddress(address);
              }}
              placeholder="Search or enter address"
              placeholderTextColor={colors.mute}
              autoCapitalize="none"
              autoCorrect={false}
              // iOS's "url" keyboard has no space bar, so searches with
              // several words were hard to type (Sven, 2026-12-24).
              // "web-search" keeps the space bar and the Go key.
              keyboardType={Platform.OS === "ios" ? "web-search" : "url"}
              returnKeyType="go"
            />
              {active?.loading && !editing ? <ActivityIndicator size="small" color={colors.mute} style={{ position: "absolute", right: 12, top: 12 }} /> : null}
              {/* B149: the lock button, inside the address field on the left. */}
              {editing ? null : (
                <Pressable onPress={panicStart} accessibilityRole="button" accessibilityLabel="Lock" accessibilityHint="Hides and mutes everything. Coming back asks for Face ID or your passcode" hitSlop={8} style={{ position: "absolute", left: 4, top: 0, bottom: 0, width: 36, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="lock-closed-outline" size={16} color={colors.mute} />
                </Pressable>
              )}
            </View>
            {landscape && !editing ? barButtons.slice(2) : null}
            </View>
          </View>
        )}
      </View>

      {sheet === "more" ? (
        <Sheet visible onClose={() => setSheet(null)} title={active?.title || hostOf(active?.url) || "This page"} kicker={hostOf(active?.url) || "More"}>
          <View style={{ gap: 8 }}>
            <Button
              label={active && services.bookmarks.has(active.url) ? "★ Remove bookmark" : "☆ Add bookmark"}
              onPress={() => {
                if (active && /^https?:/i.test(active.url || "")) {
                  services.bookmarks.toggle(active.url, active.title);
                  setBookmarkVersion((v) => v + 1);
                }
                setSheet(null);
              }}
            />
            <Button
              label="Forward"
              disabled={!active?.canGoForward}
              onPress={() => {
                refs.current.get(activeId)?.goForward();
                setSheet(null);
              }}
            />
            <Button
              label={mosaic ? "Mosaic: on" : "Mosaic: off"}
              active={mosaic}
              onPress={() => {
                setMosaic(!mosaic);
                setSheet(null);
              }}
            />
            <Button label="Mosaic layout…" onPress={() => setSheet("layout")} />
            <Button label="Settings" onPress={() => setSheet("settings")} />
          </View>
        </Sheet>
      ) : null}

      <SuggestionsSheet visible={sheet === "suggest"} onClose={() => setSheet(null)} state={state} controller={controller} onOpen={openResult} onAsk={() => setSheet("ask")} />
      <AskSheet
        visible={sheet === "ask"}
        onClose={() => setSheet(null)}
        tab={active}
        services={services}
        readPage={(...a) => {
          if (active) engagement.current.engage(active.id, "ask"); // a page asked about becomes a card (B104)
          return readPage(...a);
        }}
      />
      <TabsSheet
        visible={sheet === "tabs"}
        onClose={() => setSheet(null)}
        header={<TrailSwitch services={services} tabCounts={tabCounts} onChanged={trailChanged} onDeleted={closeTrailTabs} />}
        tabs={shown}
        activeId={activeId}
        onActivate={(id) => {
          setSheet(null);
          focusTab(id);
        }}
        onCloseTab={closeTab}
        bookmarks={services.bookmarks}
        bookmarkVersion={bookmarkVersion}
        onOpenBookmark={(url) => {
          setSheet(null);
          addTab(url);
        }}
        onRemoveBookmark={(url) => {
          services.bookmarks.remove(url);
          setBookmarkVersion((v) => v + 1);
        }}
        onNewTab={() => {
          addTab(HOME_URL);
          setSheet(null);
        }}
        mosaic={mosaic}
        onToggleMosaic={() => setMosaic(!mosaic)}
        canSoundAll={canSoundAll}
        soundAll={soundAll}
        onToggleSoundAll={() => setSoundAll(!soundAll)}
        canMosaic={canMosaic}
      />
      <DownloadSheet
        url={download?.url || ""}
        page={download?.page || ""}
        services={services}
        trailName={services.research.current.name || "Trail"}
        onAdd={({ media, localFile, title, url }) => {
          const tid = services.research.current.id;
          const c = services.trails.mediaCard(tid, { media, localFile, title, url });
          trailChanged();
          return c ? { trail: tid, card: c.id } : null;
        }}
        onOpenHere={(url) => {
          openHere.current.add(url);
          const tabId = download?.tabId;
          setDownload(null);
          const view = refs.current.get(tabId);
          if (view) view.injectJavaScript(`window.location.href = ${JSON.stringify(url)}; true;`);
        }}
        onClose={() => setDownload(null)}
        onSaid={(text) => AccessibilityInfo.announceForAccessibility?.(text)}
      />
      <MediaLibrary
        visible={library}
        services={services}
        version={trailVersion}
        onClose={() => setLibrary(false)}
        onOpenTrail={(id) => {
          if (id !== services.research.current.id) services.research.switchTo(id);
          trailChanged();
          setLibrary(false);
          setEntry(false);
          setHome(true);
        }}
      />
      <PanicCover visible={panic} message={panicMsg} onUnlock={panicEnd} />
      <SettingsSheet visible={sheet === "settings"} onClose={() => setSheet(null)} services={services} mosaicLayout={layout} onMosaicLayout={setLayout} wide={wide} />
      <MosaicLayoutSheet visible={sheet === "layout"} onClose={() => setSheet(null)} value={layout} onChange={setLayout} wide={wide} />

      {(active?.doi || active?.pmid) && !home && !sheet ? (
        <View style={{ position: "absolute", right: 12, bottom: (barsHidden ? stripSpace : barSpace) + (toast ? 70 : 12), zIndex: 39, elevation: 39 }}>
          <Button label="Full text" active a11yHint="Finds a free copy of this paper" onPress={() => setSheet("fulltext")} />
        </View>
      ) : null}
      <FullTextSheet
        visible={sheet === "fulltext"}
        onClose={() => setSheet(null)}
        doi={active?.doi}
        pmid={active?.pmid}
        services={services}
        onOpenUrl={(url) => addTab(url)}
        onOpenSettings={() => setSheet("settings")}
      />

      {loopHere && !home && !gallery && !toast ? (
        // B130: what is looping, with Save moment.
        <View accessibilityRole="summary" accessibilityLiveRegion="polite" style={{ position: "absolute", left: 12, right: 12, bottom: (barsHidden ? stripSpace : barSpace) + 12, zIndex: 40, elevation: 40, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: colors.bg2, borderWidth: 1, borderColor: colors.accent, borderRadius: 2 }}>
          <Text style={{ flex: 1, color: colors.accent, fontSize: 13, fontFamily: MONO, textTransform: "uppercase" }}>{Loop.loopText(loopHere)}</Text>
          <Pressable onPress={saveMoment} accessibilityRole="button" accessibilityLabel="Save this loop as a moment on the canvas" style={{ height: 36, paddingHorizontal: 10, justifyContent: "center", borderWidth: 1, borderColor: colors.text, borderRadius: 2 }}>
            <Text style={{ color: colors.text, fontSize: 11, fontWeight: "600", letterSpacing: 1.2 }}>SAVE MOMENT</Text>
          </Pressable>
        </View>
      ) : null}
      <LoopSheet
        visible={sheet === "loop"}
        onClose={() => setSheet(null)}
        now={loopNow}
        loop={loopHere}
        picked={loopPick}
        canSave={Boolean(active?.url)}
        onLength={(op, secs) => runLoop(op, secs)}
        onStart={() => runLoop("start")}
        onEnd={() => runLoop("end")}
        onSave={() => (setSheet(null), saveMoment())}
        onShot={() => (setSheet(null), capture())}
        onStop={() => (setSheet(null), runLoop("stop"))}
      />
      {toast && (!home || toast.sync) ? (
        <View accessibilityLiveRegion="polite" style={{ position: "absolute", left: 12, right: 12, bottom: (barsHidden ? stripSpace : barSpace) + 12, zIndex: toast.sync ? 60 : 40, elevation: toast.sync ? 60 : 40, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.bg3, borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 10 }}>
          <Text style={{ color: colors.text, flex: 1 }} numberOfLines={2}>
            {toast.text}
          </Text>
          {toast.saved?.card?.shot ? <Button label="View" small onPress={() => (setToast(null), setHome(true))} /> : null}
          {toast.saved ? <Button label="Undo" small onPress={undoCapture} /> : null}
          {toast.undoTrail ? <Button label="Undo" small onPress={undoTrailDelete} /> : null}
        </View>
      ) : null}

    </SafeAreaView>
  );
}

// "en.wikipedia.org" from an address, for the compact address bar.
function hostOf(url) {
  const m = /^https?:\/\/([^/?#:]+)/i.exec(String(url || ""));
  return m ? m[1].replace(/^www\./, "") : "";
}
