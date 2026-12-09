// Draws other devices' screenshots again from their pages (B134 on the
// phone). One page at a time, in a WebView out of sight (logged out, muted),
// at the phone's width: it goes to the screenshot's spot (the quote, or the
// same share of the page), waits a moment, and takes a picture. Maps, feeds,
// search results and sign-in pages are never loaded (core/spot drawLive).
import { useEffect, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { WebView } from "react-native-webview";
import { captureRef } from "react-native-view-shot";
import { drawLive, needsLive, keep } from "../liveShots";

const { goToSpotScript } = require("../../../core/spot");
const { isSensitiveUrl } = require("../../../core/urls");

const LIMIT_MS = 20000;
const SETTLE_MS = 1500;

// store: the TrailStore; trailId: the trail on screen; version: bumps when it
// changes; onDrawn(): after each card is drawn or given up on.
export default function LiveDrawer({ store, trailId, version, onDrawn }) {
  const { width, height } = useWindowDimensions();
  const [job, setJob] = useState(null);
  const tried = useRef(new Set());
  const view = useRef(null);
  const timer = useRef(null);
  const done = useRef(false);

  // The next card to draw.
  useEffect(() => {
    if (job || !trailId) return;
    const d = store.get(trailId);
    for (const c of d?.cards || []) {
      const key = `${trailId}/${c.id}`;
      if (tried.current.has(key) || !needsLive(c)) continue;
      tried.current.add(key);
      if (!drawLive(c.url)) {
        store.setLive(trailId, c.id, { state: "skipped" });
        onDrawn?.();
        continue;
      }
      done.current = false;
      setJob({ trail: trailId, card: c.id, url: c.url, spot: c.spot });
      return;
    }
  }, [job, trailId, version]);

  const finish = (live) => {
    if (done.current || !job) return;
    done.current = true;
    clearTimeout(timer.current);
    store.setLive(job.trail, job.card, { at: Date.now(), ...live });
    onDrawn?.();
    setJob(null);
  };

  useEffect(() => {
    if (!job) return undefined;
    timer.current = setTimeout(() => finish({ state: "gone" }), LIMIT_MS);
    return () => clearTimeout(timer.current);
  }, [job]);

  if (!job) return null;
  const vh = Math.min(height, Math.max(400, job.spot?.vh || height));
  const run = `(function(){var r="none";try{r=${goToSpotScript(job.spot)};}catch(e){}setTimeout(function(){window.ReactNativeWebView.postMessage(JSON.stringify({type:"nodeLive",state:r}));},${SETTLE_MS});})();true;`;
  return (
    // Out of sight: left of the screen, never touchable, hidden from screen readers.
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ position: "absolute", left: -width * 2, top: 0, width, height: vh }}>
      <View ref={view} collapsable={false} style={{ width, height: vh }}>
        <WebView
          key={`${job.trail}/${job.card}`}
          source={{ uri: job.url }}
          incognito
          mediaPlaybackRequiresUserAction
          allowsInlineMediaPlayback={false}
          setSupportMultipleWindows={false}
          style={{ width, height: vh }}
          onHttpError={(e) => e.nativeEvent.statusCode >= 400 && finish({ state: "gone" })}
          onError={() => finish({ state: "gone" })}
          onNavigationStateChange={(nav) => isSensitiveUrl(nav.url || "") && finish({ state: "signin" })}
          injectedJavaScript={run}
          onMessage={async (e) => {
            let m = null;
            try {
              m = JSON.parse(e.nativeEvent.data);
            } catch (_) {}
            if (m?.type !== "nodeLive" || done.current) return;
            try {
              const tmp = await captureRef(view, { format: "jpg", quality: 0.7, width: Math.min(720, Math.round(width * 2)), result: "tmpfile" });
              const file = keep(tmp, job.card);
              finish({ state: m.state === "moved" ? "changed" : "live", file, w: width, h: vh });
            } catch (_) {
              finish({ state: "gone" });
            }
          }}
        />
      </View>
    </View>
  );
}
