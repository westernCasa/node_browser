# NODE Browser: Architecture

Last updated: 2026-10-14 (0.9.0). Earlier sections describe the 2026-10-10 shared core; the files added since are listed under "Added since 0.4". Describes the Electron build and the shared `core/`; the mobile app is covered in `06-mobile-plan.md` and `mobile/README.md`.

## Added since 0.4

| File | What it does |
| --- | --- |
| `companion.js` | Google window: finds a Chromium-based browser, starts it with a NODE profile and extension, local link server |
| `agent-server.js` | MCP server (Streamable HTTP, localhost, token) |
| `agents.js` | Agent tools and resources; logged-out reader window; address and sensitive-page checks |
| `log.js` | Error log (`logs/node.log`) |
| `updater.js` | Automatic updates from GitHub Releases |
| `core/markdown.js` | Page main content as Markdown, invisible text left out |
| `core/agent.js` | Research agent: searches, reads, gap round, follow-ups, report |
| `core/talk.js` | Talk: Hacker News and Bluesky discussions of a page |
| `core/google.js` | Which addresses open in the Google window |
| `renderer/error.html`, `google-tab.html` | Failed-load and crashed-tab page, Google window placeholder |
| `renderer/fonts/` | Barlow and JetBrains Mono (OFL) |
| `.github/workflows/` | Tests on push; installers on version tags |

## Files

| File | Lines | Role |
| --- | --- | --- |
| `main.js` | 1,011 | Desktop main process: tabs, layout, sound, popups, permissions, menu, settings and keys, site-rule loading, IPC, library. Uses `core/` for everything platform-neutral |
| `fs-storage.js` | 20 | Desktop storage for `core/` (one file per name in a folder) |
| `preload.js` | 58 | Exposes `window.scout` to the toolbar UI over IPC |
| `view-preload.js` | 39 | Runs in every web page: reports clicks (tab focus, popup permission) and the S shortcut |
| `renderer/index.html`, `app.js`, `styles.css` | | Toolbar, find bar, tabs, sidebar (Suggestions, Trail, Settings), Library and History shelf |
| `core/` | 2,131 | Shared logic, no platform imports (table below and `core/README.md`) |
| `mobile/` | | Mobile app (React Native, Expo) walking skeleton; see `mobile/README.md` |
| `renderer/tauri-bridge.js`, `src-tauri/` | | Old Tauri build. Does not compile; to be removed (M15) |
| `test/*-demo.js` | | Checks without the browser: `npm run test:keywords`, `test:providers`, `test:rules`, `test:ai`, `test:controller` |
| `test/e2e/` | | Desktop end-to-end tests (Playwright driving Electron) with local test pages; see its README |

### core/

| File | Lines | Role |
| --- | --- | --- |
| `keywords.js` | 325 | Keyword ranking, names, query builder, overlap |
| `providers.js` | 274 | Search sources and the fallback registry |
| `net.js` | 96 | Cached, throttled, time-limited GET (`createNet`) |
| `suggest.js` | 142 | Search flow: keyword and AI queries, two passes, merged results (`createSuggest`) |
| `ai.js` | 175 | AI query ideas (local model or Grok) |
| `rules.js` | 155 | Site rules |
| `research.js` | 174 | Research sessions (takes a storage object) |
| `history.js` | 83 | Visit history and suggestions (`HistoryStore`, takes a storage object) |
| `preview.js` | 215 | Result-card previews (`createPreview`) |
| `playback.js` | 58 | `PlaybackLimiter`: which tab to pause when more than 4 play, which to resume |
| `page-scripts.js` | 293 | Scripts injected into pages: extraction, autoplay, autoplay blocking |
| `controller.js` | 194 | Suggestion controller: when to search again, pins, hides, results (used by mobile; desktop sidebar still has its own copy, M13) |
| `storage.js` | 30 | `memoryStorage`, `prefixedStorage` |
| `urls.js` | 22 | `normalizeUrl` (address bar; searches go to Brave Search), `hostOf`, `HOME_URL`, `SEARCH_URL` |
| `compat.js` | 16 | `timeoutSignal` for engines without `AbortSignal.timeout` |
| `index.js` | 19 | Re-exports everything |

## How the pieces connect

1. The toolbar UI (`renderer/`) calls `window.scout.*`, defined in `preload.js`, which sends IPC messages to `main.js`. `main.js` builds the shared services from `core/` at startup: `createNet` (with Electron `fetch`), the source `Registry`, `createSuggest`, `createPreview`, `ResearchStore` and `HistoryStore` (with `fs-storage.js`).
2. `main.js` creates one `WebContentsView` per tab. Each runs `view-preload.js` in a sandbox.
3. `main.js` sends events back to the UI on two channels: `tab:event` (tab list, page loaded, popup blocked) and `ui:command` (focus address bar, toggle Mosaic, screenshot done, error).

## Suggestion pipeline

| Step | Where | What happens |
| --- | --- | --- |
| 1. Trigger | `app.js` `crawlViewport()` | Runs when a page finishes loading, on the Crawl button, and every 5 s. The 5 s check reads the page only if it was scrolled, resized or had text selected since the last read (`view-preload.js` reports this at most once a second as `tab:activity`), or the active tab changed. It then searches only if the page changed, new text was selected (3 s minimum gap), or the top keywords drifted (less than 50% overlap) and 20 s have passed. Auto can be turned off. |
| 2. Extract | `main.js` `extractPage()` running `core/page-scripts.js` `extractionScript()` | Script injected into the page. Returns title, meta description, h1-h3 headings, selected text, visible readable text (up to 6,000 characters; nav, footer, aside, menus and cookie banners skipped), and media alt text and file names. On long pages it measures only the elements near the viewport (binary search on document order), about 15 ms on a 12,000-element article instead of about 60 ms. |
| 3. Rank | `keywords.js` `rankTerms()` | Scores each word by where it appears (selection 6, title 4, headings 3, description 2, names 2, text 1, media 0.6), with diminishing returns for repeats. Removes stop words, web boilerplate and the site's own name. Merges plurals. Lowers very common English words. Multiplies by session rarity (`SessionDF`: words seen on most of the last 60 pages lose weight). Finds multi-word names ("Marie Curie") and lets them replace their single words. Returns the top 12. |
| 4. Pins and hides | `app.js` | Pinned keywords (user-chosen) always go into searches and are never replaced. Hidden keywords are removed and remembered in local storage. |
| 5. Build queries | `keywords.js` `buildQueries()` | Up to 3 queries of at most 4 words: the strongest terms; the top term plus the next tier; the page's own title (dropped when something is pinned). Pins go into every query. |
| 6. Search | `core/suggest.js` `runQueries()` + `core/providers.js` | Two calls. First `part: "reference"`: Wikipedia only, returned at once, while web requests start in the background. Then `part: "all"`: Wikipedia (from cache) plus web results for the first two queries, merged round-robin, duplicates and the current page removed, up to 12 kept. |
| 7. Show | `app.js` `crawl()`, `renderResults()` | Wikipedia results show first; the full list replaces them, keeping cards already on screen. Results hidden in this session are filtered out. Results for a page the user has already left are dropped. Cards show source and query, a "read" badge if opened or read in this session, and a × to hide. |

## AI query ideas

`core/ai.js` calls any OpenAI-compatible chat API (`POST <base>/chat/completions`, `GET <base>/models`):

| Option | Base address | Auth | Default model |
| --- | --- | --- | --- |
| Local model | `http://localhost:11434/v1` (Ollama) or `http://localhost:1234/v1` (LM Studio), editable | None | `llama3.2` |
| Grok | `https://api.x.ai/v1` | `Authorization: Bearer <key>` | `grok-4.3` (Test lists the names the key can use) |

- **Input:** pinned keywords, up to 8 page keywords, the page title. Never page text or addresses. Pages with `suggest: false` are never searched, so never sent.
- **Prompt:** asks for 2-3 queries of 2-6 words on other angles (background, related people or organisations, primary sources, opposing views), JSON only.
- **Parsing:** accepts plain JSON, JSON inside prose or a code block, or a numbered or bulleted list. Drops quotes, `site:` and similar operators, sentences and duplicates. Adds any pinned keyword the model left out.
- **Flow:** the fast "reference" search pass starts the AI call without waiting; the full pass waits for it (timeout 25 s local, 12 s Grok), then searches the first keyword query plus up to 2 AI queries. If the AI is off, fails or times out, the normal keyword queries are used and the status line says why.
- **Caching:** 30 minutes per distinct input; identical calls in flight are shared. Changing AI settings clears the cache.
- **Test button:** saves, lists the server's models, reports a model name that is not on the server, then runs one sample request.

## Search sources

`core/providers.js` defines each source with an id, label, role, settings fields and a `search(query, ctx)` function. The `Registry` class tracks each source's health.

| Source | Role | Setup | Failure handling |
| --- | --- | --- | --- |
| Wikipedia | Reference: runs for every query | Optional language code | Errors return no Wikipedia results for that query |
| Brave Search API | Web, tried first | API key | 401/403: paused 30 min. 429: paused 5 min |
| SearXNG | Web, tried second | Instance URL with JSON output enabled | 403: paused 30 min with instructions to enable JSON |
| DuckDuckGo | Web, fallback | None | 202/403 or challenge page: paused 10 min |

For each query the registry uses the first web source that is enabled, configured, not paused, and returns results. The Test button runs one search and ignores a pause. Changing a source's settings clears its pause. The status line warns only when no web source is available.

## Network layer

All outbound requests go through `getText()` from `core/net.js`:

- Cached for 30 minutes, up to 500 entries. Only successful responses are cached.
- Identical requests that are already running are shared.
- At most 4 requests run at once.
- Minimum gap between requests to the same host: DuckDuckGo 2.5 s, Brave 1.1 s, others 0.4 s.
- Every request times out (10 s by default, 8 s for previews).

## Previews

Result cards that already have an image (often Wikipedia and Brave) show it directly. Other cards fetch a preview only when they scroll into view, at most 3 at a time. A new result list cancels previews still waiting. The preview fetch reads the page's Open Graph image, JSON-LD media, the largest relevant image or a YouTube thumbnail.

## Tabs, sound and popups

- **Layout.** Focus shows the active tab; Mosaic tiles all tabs in a grid. Tabs have a white default background. Tabs not on screen are removed from the window (`removeChildView`) and added back when shown; this is what makes Chromium stop drawing them (`setVisible(false)` and 0x0 bounds did not). Background throttling is on (Electron default), so hidden tabs' timers slow down; media keeps playing.
- **Sound.** Each tab's audio is "auto" (audible only when active), "on" or "off". The speaker button on a tab sets on/off; right-click returns it to auto.
- **Playback limit (`core/playback.js`).** Media may play in up to 4 tabs at once. `main.js` reports `media-started-playing` and `media-paused` per tab to a `PlaybackLimiter`; when a fifth tab starts, the limiter returns the tab that started playing longest ago (never the active tab or the one starting), and `pauseForLimitScript()` pauses its media in every frame (embedded players included) and marks it. The tab shows ⏸ in the tab bar. Activating it runs `resumeScript()`, which plays the marked media again (and may pause the next oldest tab). A tab counts as stopped only when no media in any frame is playing. Mobile uses the same limiter with play and pause reports from the page bridge (main frame only).
- **Sound from all tabs.** `soundAll` in `main.js` (toolbar button, View menu, Cmd/Ctrl+Shift+A, IPC `audio:all`, remembered by the renderer in local storage): every tab with sound "auto" is unmuted, not only the active one. Per-tab speaker overrides and the site rule `sound` still win. Desktop only for now.
- **Center on click (`centerOnClickScript()`).** A capture-phase click listener in the page finds the clicked media: the element in the click path, or (for overlays drawn above a player) the media under the pointer via `elementsFromPoint`. Media is video, audio, img, picture, canvas, embed, object, and iframes that are video or audio players (known hosts, or `allow` autoplay/fullscreen). Elements under 120x80 px (except audio) and media already within 40 px of the middle are left alone; otherwise `scrollIntoView({ behavior: "smooth", block: "center" })`. Clicks inside an iframe never reach the page, so a `blur` listener checks whether focus moved into a player iframe.
- **Closing tabs.** A closed tab's page is first replaced with `about:blank` and then closed; closing a page while a video played crashed Electron 32 (SIGSEGV, seen on Linux, also in versions before this change; kept for Electron 44). Events from a closing tab are ignored.
- **Popups.** A `window.open` opens a new tab only if the user clicked or typed in that page in the last 2 s. Otherwise it is blocked and shown in the sidebar with an "Open in new tab" button.
- **Autoplay.** At DOM ready, after load, and after in-page navigation, `autoplayScript()` plays the page's main media: the largest visible video or YouTube, Vimeo or Dailymotion embed (embeds get `autoplay=1`), or else the first audio element. It runs once per page address, so media the user pauses stays paused. If there is no player yet, a MutationObserver checks again (at most every 250 ms) for 20 s. Sound is on unless the page refuses it, then it plays muted.

## Gestures

- **Trackpad swipe (`view-preload.js`).** A passive capture `wheel` listener adds up horizontal movement (ignored when `ctrlKey` is set, which is a pinch, or when the movement is mostly vertical). If the element under the pointer, or one of its parents, can still scroll sideways in that direction, the swipe is left to the page. An arrow drawn in a closed shadow root at the page edge shows progress. When wheel events stop for 160 ms (fingers lifted and momentum over) and the total passed 220 px, the preload sends `tab:gesture` ("back" when the fingers moved right, negative deltaX). One navigation per swipe.
- **Mouse side buttons.** `mouseup` with button 3 or 4 in the page (macOS and Linux); `app-command` `browser-backward` / `browser-forward` on the window (Windows).
- **Three-finger swipe.** The window's `swipe` event (macOS, when the system setting uses three fingers).
- **Tab bar (`renderer/app.js`).** `auxclick` with the middle button closes a tab; `dblclick` on the empty bar opens one; HTML drag and drop reorders tabs and sends the new order (`tab:order`), which rebuilds the `tabs` map, so Mosaic follows the same order.
- **Mobile (`mobile/App.js`, `SwipeRow.js`).** `PanResponder` on the address bar row (only for clearly sideways moves of 60 pt or more, not while typing) switches tabs; tab rows in the tab list close on a left swipe past 90 pt; long press on the tab count opens a tab; `BackHandler` sends the Android back button to the page. Edge swipes and pull to refresh come from the WebView (`allowsBackForwardNavigationGestures`, `pullToRefreshEnabled`, iOS).

## Bookmarks, picture-in-picture, ad blocking, Ask AI (0.4)

- **Bookmarks (`core/bookmarks.js`).** `BookmarkStore` over the storage adapter (`bookmarks.json`, newest first): add, remove, toggle, has, search. Desktop IPC `bookmarks:search|has|toggle|remove`; the renderer paints ☆/★ when the active tab's address changes and merges up to 4 bookmark matches ahead of history in the address-bar list. Mobile uses the same store.
- **Picture-in-picture.** `pipScript()` picks the playing video, else the largest one, and calls `requestPictureInPicture()` (or exits). `main.js` runs it in every frame with the user-gesture flag (`WebFrameMain.executeJavaScript(code, true)`), so embedded players work; IPC `tab:pip`, menu Cmd/Ctrl+Shift+P.
- **Ad and tracker blocking (`adblock.js`, desktop only).** Ghostery's engine (`@ghostery/adblocker-electron` 2.19) with the prebuilt ads-and-tracking lists, cached in `userData/adblock.bin` and refreshed after 7 days (the old copy is kept as a fallback when offline). NODE installs its own `session.webRequest.onBeforeRequest` listener and asks the engine per request, so the Settings switch and the site rule `adblock: false` apply at once; main-frame navigations are never blocked. Network blocking only (no cosmetic hiding). Counts per tab and in total.
- **Ask AI (`core/chat.js`).** `askPage()` sends a system prompt, the page message (title, address, selection, readable text up to 20,000 characters from `readableTextScript()`: the article or main element without navigation, footers, forms and scripts), up to 8 earlier messages and the question to the configured OpenAI-compatible endpoint (`core/ai.js` `endpoint`). Works when a model is configured, whether or not AI query ideas are switched on. One conversation per page address in the UI. IPC `ai:ask`, `ai:chat-info`. Mobile reads the page text through the WebView bridge (`readCall`).
- **Installer.** electron-builder 26.17 (`build` in `package.json`): mac dmg + zip, Windows NSIS, Linux AppImage; icon `build/icon.png`, rendered with the mobile icons from the logo `build/logo.svg` by `build/icon.html` (screenshot at each size; `?size=&tile=mac|full|round|none&mark=&color=grad|white`). Packaged files: main process, preloads, `core/`, `renderer/`.

## User agent

`main.js` builds the user agent at startup from the computer's system and NODE's real Chromium version, in the reduced form Chrome uses (for example `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36`), and sets it as `app.userAgentFallback`, so tabs and NODE's own requests use it. It leaves out Electron's "Electron/x" and app-name parts. Before 2026-10-13 it was a fixed string claiming Windows and Chrome 128 on every computer, and Google sign-in answered "This browser or app may not be secure". On iPhone and iPad the WebView's `applicationNameForUserAgent` is set to Safari's ending (`Version/N.0 Mobile/15E148 Safari/604.1`), which WKWebView otherwise leaves out. Android keeps the system WebView's default.

## Permissions

| Permission | Behaviour |
| --- | --- |
| Fullscreen, clipboard write, pointer lock | Allowed |
| Camera/microphone, location, notifications, screen capture, clipboard read, MIDI | Asks with a dialog. "Remember for this site" stores the answer in `permissions.json` |
| Anything else | Denied |

File → Reset Site Permissions clears stored answers.

## Site rules

`core/rules.js` holds the defaults and the logic; `main.js` loads `rules.json` at startup, watches it, and reloads 300 ms after a save. A file that does not parse keeps the previous rules and is reported in the sidebar; invalid fields are dropped with a message.

Each tab stores its resolved rule (`tab.rule`), recomputed on every navigation:

| Setting | Applied in |
| --- | --- |
| `autoplay` | `tryAutoplay()` at DOM ready, after load and after in-page navigation ("on", "muted"); for "off" it calls `blockAutoplay()` instead (pauses media until the user has interacted) |
| `sound` | Tab's default audio mode, unless the user set it with the speaker button |
| `popups` | `setWindowOpenHandler` |
| `suggest` | `pageKeywords()` returns `disabled`; the sidebar shows a message and does not search with page words |
| `mosaic` | `applyLayout()` leaves the tab out of the grid unless active |
| `center` | `centerOnClickScript()` injected at DOM ready unless `false` (mobile: after load) |
| `adblock` | `adblock.js` request listener skips blocking for tabs whose rule says `false` |
| `extract.include` / `extract.skip` | Passed into the extraction script; include text is scored with weight 3 (`focus` field), skip selectors are added to the ignored areas. Invalid selectors are dropped |

## Trail store (B100)

`core/trail.js` holds trails for the trail canvas (phase 4.T, engineering handoff). A trail is one line of research and one tab group. `TrailStore` takes a storage object like the other core modules; on desktop it is `userData/trails/`:

| File | Contents |
| --- | --- |
| `trails/index.json` | Trail ids, most recently used first; the current trail; when sessions were migrated |
| `trails/<id>/trail.json` | The trail (`id`, `name`, `mono`, `createdAt`, `lastAt`, `readonly`, `from`, `file`, `note`, `startHere`), its cards, groups and lines, and the data the suggestions sidebar keeps (`research`: pins, opened and hidden results, reports, captures, share history, agent calls) |
| `trails/<id>/events.jsonl` | Append-only event log, one JSON object per line: `id`, `at`, `device`, `actor`, `type`, and `card`, `line`, `group` or `data`. Types: opened, bounced, captured, asked, reported, noted, placed, removed, linked, unlinked, grouped, renamed, resolved, moved. A half-written last line (a crash) is skipped |
| `trails/<id>/view.json` | Where the canvas was left: `x`, `y`, `z` (20%–250%), `selected`, `openTabs`, `mosaic`. Not shared |
| `trails/<id>/files/` | Screenshots and audio. They never leave the computer |

- **Cards:** `id`, `kind` (page, video, capture, report, question, note, voice, search), `x`, `y`, `w`, `h` (world coordinates at 100% zoom), `pinned` (moved by the person; auto-layout never moves it again), and fields by kind. A removed card keeps `removed: true`, its events and its lines; putting it back restores them. Sign-in, account and payment pages never become cards (B66).
- **Groups and lines:** a card belongs to the group its centre sits in (no stored membership). Lines have `kind` nav, auto, you or suggested and a label (supports, contradicts, answers, raises, samples, same source as (B94) or none). Link, group, rename and resolve are recorded as events with their own times; Replay (B110) depends on it.
- **Timeline:** built from the log. Sessions are events grouped by device, with a new session after a 30-minute gap; newest first. A page with no card is "timeline only".
- **Migration:** on the first start, each file in `sessions/` becomes a trail with the same id (the old files stay). Each page read becomes an opened event. Sessions did not record time on page, so a page becomes a card when the recorded signals show engagement: 20 s or more between the first and last time NODE read it (NODE reads a page again only after scrolling, selecting or coming back), read twice or more, a note on it, a thread that links it, or its tab still open in that trail. Other pages stay timeline-only, marked as having no recorded time on page. Threads become question cards, page notes note cards (linked to their page), reports report cards and captures capture cards, laid out in rows of four. NODE opens on the session that was current.
- **research:\* on top:** `sessionStorageOver(store)` is a storage object for `ResearchStore`: `<id>.json` is a session view of a trail, `current.txt` is the current trail. Every research:\* channel (suggestions sidebar, threads, notes, share files, MCP sessions) keeps working, and its writes land in the trail store as events and cards. This stays until the old sidebar is gone.
- **IPC:** `trail:get` (cards, groups, lines, timeline, view of a trail), `trail:list`, `trail:new`, `trail:switch`, `trail:rename`, `trail:view` (save position, zoom, selection), `trail:timeline`.
- **Storage:** `fs-storage.js` makes folders for names with "/", writes through a temporary file and rename, and has `append()` for the event log.

## Trail canvas (B101)

`renderer/canvas.js` draws one trail from `trail:get`. It is the renderer side only: it reads the trail and saves the view; it does not change cards (that comes with B104 and B105).

- **Layers:** the viewport holds a dot grid layer and one world layer. The world layer holds groups, lines (one SVG), line labels and cards, each placed by `transform` in world pixels (100% zoom). The view is `{ x, y, z }`; a world point shows at `x + wx * z`. Pan and zoom change only the two layers' transforms, so they stay on the compositor. The world layer gets `will-change: transform` while it moves and loses it 160 ms after, so text is drawn sharp at the new zoom.
- **Input:** two-finger scroll pans; pinch (ctrl-wheel) and ⌘-wheel zoom at the pointer, 20% to 250%; dragging the background pans; arrow keys pan; ⌘+ ⌘− zoom; ⌘0 fits. Click selects a card, double-click or Enter opens its page (the open tab if there is one).
- **Fit and the zoom buttons** fly to the new view in 320 ms (ease-out, transform only); with reduced motion they jump. Fit never zooms past 100%.
- **Dot grid:** 1.25 px dots in `--canvas-dot`, 24 px apart at 100%; below 50% every other dot is left out. Depth (B113): when the canvas pans, the grid moves 1.25 times as far as the cards (`DOT_DEPTH`), so it reads as a layer in front of them; with reduced motion it moves with the cards. Still transform only.
- **Lines:** opened from (1.5 px grey with an arrow), captured or reported from (1 px dotted grey), drawn (2 px white with end dots), suggested (2 px dashed violet). Each leaves its cards 6 px from the edge. A line key sits bottom left.
- **Minimap:** 180 × 116, bottom right, with groups, cards and the visible area; click or drag to move there.
- **Previews:** `trail:previews` gives `{ url: { thumb, tabId } }` for the current trail's open tabs, using the same pictures as the tab overview (`thumbOf`). Kept in memory only. Those cards show the picture and a Tab mark.
- **Saving:** the position, zoom and selection go to `trail:view` 400 ms after the last change.
- **Start page and new tabs (B102):** the canvas sits in the page area, right of the sidebar. `showCanvas()` in `main.js` sets `canvasOn`, takes pictures of the pages on screen, hides every page view and tells the window (`canvas` command). NODE opens on it (after restoring tabs in the background); ⌘T, the + button and `tab:create` without an address show it with its search bar focused; closing the last page tab comes back to it; switching trails from it shows the other trail's canvas. It is first in the tab list (⌘1; ⌘2 to ⌘8 are the page tabs, ⌘9 the last). ⌘E goes from a page to the canvas with that page's card selected, and from the canvas back to the page. `activateTab` and opening a tab in front leave it. `activeId` keeps the last page tab while the canvas shows. `tab:navigate` to a tab that does not exist opens a new tab. While the canvas shows, the renderer does not read the hidden page (`crawlViewport`), so a tab opened behind the canvas is not recorded in the trail until it is shown.
- **Search bar, survey, empty trail:** an address or search typed in the canvas's search bar (or the address bar while the canvas shows) opens in a new page tab; B106 adds find in trail, search cards and Ask. The beta survey (B98) is a section under the search bar (`survey:card`, `survey:card-answer`). A trail with no cards shows "What are you looking into?" and "Pick up where you left off" with the other trails. There is no custom new tab address and no Most visited; `renderer/start.html` is gone.
- **Tokens:** `--canvas-group`, `--canvas-group-line`, `--canvas-dot` in `renderer/styles.css`, with light values under `:root[data-theme="light"]` for when NODE has a light theme. No other colour values.
- **Tests:** `test/canvas-demo.js` (`npm run test:canvas`) checks the view maths; `test/e2e/42-trail-canvas.js` checks the drawing, pan, zoom, Fit, saving and frame times with 220 cards.

## Pages becoming cards (B104)

- **When:** a page becomes a card when the person engages with it: 20 s on screen (the shown tab or a Mosaic tile, with NODE's window in front, counted once a second in `main.js`), a scroll by hand of more than half a screen (`view-preload.js` sends `tab:engaged`; scrolls within a second of a wheel, touch or key count, the page's own scrolling does not), a capture from it, an Ask about it, or its tab still being open when the person leaves the trail (switches trails or quits; agreed with Sven). Private tabs never count. A visit that ends without any of these is recorded as a `bounced` event with its time on page, and the timeline shows it as timeline-only with that time.
- **Where:** `core/placement.js` `placeNear(view, source, w, h)`. The source is the page it was opened from (the page before it in the tab, or the page that opened the tab). Inside the source's group: the free spot nearest the source (24 px sides and bottom, 48 px top). Group full: the group grows at the bottom, and every group and card that starts below it moves down by the same amount; pinned cards never move. Source not in a group: right of it, below, left, above, then the corners, then the nearest free spot. No source: the free spot nearest the middle of the canvas as last seen. No overlaps. The new card gets an "opened from" line from its source.
- **Store:** `TrailStore.placePage(id, url, opts)` adds the card (or puts a removed one back) and its line; `TrailStore.bounce(id, url, dwell)` records a short visit. Group growth and moved cards are saved with the trail; they are not events.
- **Put on canvas / Remove from canvas:** `trail:place` ({ url } or { card }, with x, y when dropped) and `trail:remove`. In the sidebar a timeline-only row has a + button and can be dragged onto the canvas. On the canvas the selected card shows Open and Remove from canvas. A removed card keeps its events and lines; putting it back brings them back.
- **New cards:** cards placed since the person last saw that trail's canvas have a violet border until selected (the time is kept per trail in the window's storage). `main.js` sends `trail-changed` when a card is placed, and the canvas and timeline draw again.

## Canvas tools (B105)

- **Toolbar** at the bottom of the canvas: Select (V), Hand (H), Group (G), Link (L), Question (Q), Note (N). The keys work on the canvas when no field has the cursor. Every tool goes back to Select after one action; Esc leaves a tool, then clears the selection. Tools are off for read-only trails (opened files).
- **Select:** click a card to select it; drag it to move it (the card is pinned: auto-layout never moves it again); shift-click to select several, which shows "n selected · View in Mosaic" (those pages become the Mosaic tiles, opened in tabs when needed). Drag a group's name to move the group and its cards (they are pinned too); double-click the name to rename it. Drag the background to pan.
- **Several cards (B123):** shift-click adds a card to the selection (`multi`); shift-drag on the background draws a box (`cv-lasso`) that adds the cards whose centre is in it (`cardsIn`); ⌘A selects all (`selectAll`); Esc clears. Dragging one selected card moves them all (`mode: "multi"`), then `trail:move-many` → `TrailStore.moveCards` (a `moved` event per card, one save). A click without a drag selects just that card. A redraw of the same trail keeps the selection.
- **Resize (B124):** each card has a corner grip (`.cv-resize`, not in read-only trails). Dragging it (`mode: "resize"`) sizes the card live within 180 × 110 to 1200 × 1200 (`clampSize`), then `trail:resize` → `TrailStore.resizeCard` (pinned; a `moved` event with `w` and `h`, so no new event type for sync). Media (`.cv-media`) fills the card. At 380 × 300 or more a card is `.big`: the excerpt shows even with a page picture, and page, video, search and report cards add `.cv-card-more` (authors, source, date, DOI, keywords, address from `cite`, `keywords` and `url`).
- **Link:** drag from one card to another to draw a line (kind `you`); the label menu opens on it: Supports, Contradicts, Answers, Raises, No label, Remove link. Clicking a drawn line's label (or the dot where it would be) opens the menu again. Drawing over a grey line keeps the grey line (one line per pair and kind).
- **Group:** drag a box; the group fits the cards whose centre is in it (24 px sides and bottom, 48 px top), or keeps the box when it has none. The name field opens: Enter names it, Esc keeps "New group".
- **Question and Note:** click to place, type; Enter adds (Shift+Enter is a new line in a note), Esc cancels; empty ones are not kept. A question is a thread (it shows in Threads); a note made on the canvas is not tied to a page.
- **Store and IPC:** `trail:move`, `trail:group-move`, `trail:link`, `trail:link-label`, `trail:unlink`, `trail:group`, `trail:group-rename`, `trail:question`, `trail:note`. Each writes to the trail store (new: `moveGroup`, `labelLine`, `freeNote`), records an event with its own time (moved, linked, unlinked, grouped, renamed, asked, noted), then reads the session again (`ResearchStore.reload()`) so the sidebar, threads and later session saves see the change, and returns the new snapshot for the canvas.

## Canvas search bar (B106)

- **Find in trail:** typing in the canvas search bar keeps the cards whose title, text, address, keywords or query contain every word, outlined, and dims the rest; the list under the bar says how many match. Esc clears it.
- **What Enter does,** listed under the bar (↑↓ to choose): an address opens in a new tab; otherwise Search the web (default), Ask about this trail, or Private search.
- **Search the web** (`trail:search`): adds a search card titled "Search: <query>" (kind `search`, with the Brave Search address; its foot says "Open results from Brave"), placed near the middle of the canvas, and opens the results in a tab. Pages opened from the results go next to the search card with "opened from" lines (`TrailStore.searchCardFor` matches the results page by address or query). A search typed in the sidebar's address bar adds a search card too, and shows the results in that tab (or a new one on the canvas).
- **Ask about this trail:** the Ask pane with the "Research session" scope (the trail's pages) and the question sent.
- **Private search:** the results in a private tab; no card.

## Trail files, node-trail v2 (B108)

- `core/trail-file.js` `toTrailMd(snapshot, options)` and `parseTrailMd(text)` write and read the format in `26-trail-file-format.md`: front matter (`node-trail: 2`, id, name, exported-by, exported-at, start-here), the title, the sender's note and Start here, one section per group (layout in `<!-- group:… -->`), cards as `###` headings (layout in `<!-- id:… type:… at:… size:… -->`), Not in a group, Links (kind in a comment; suggested lines left out), Timeline, Open tabs. Search cards are written as `### [Search: …](url) · search`.
- Text NODE cannot rebuild exactly from its data (a question's status and latest reply, a note's signature, a capture's source line, timeline lines) is kept as read, so export → import → export gives the same file for the sample and the prototype's trails (`test/fixtures/`).
- Never in the file: removed cards, suggested groups and lines, sign-in and payment pages, screenshots (only the capture's text and source), private address parts and tracking codes (`cleanUrl`).
- A file without layout comments still opens: groups one under another, their cards in rows of three, in file order. Bad files are refused with a message (no header, no `node-trail` line, a newer format, no name, a header that never ends).
- Format 1 files (doc 19) are still read by `fromMarkdown`, and share links still use format 1.
- **Share sheet:** File > Share Trail… in Menu > Trail. A note, Start here (an open question is chosen), what always goes in (cards, groups, links, with counts), Timeline (on, with how many pages are not on the canvas), Open tabs (off: which cards are open in a tab), a preview of the file, and Save File… ("Saved: name · n cards, n links"). `trail:share-text` gives the preview; `trail:share-save` writes the file. The page ticks and Create Link below are the share link (B82), shown only when the share server answers.

## Opening a trail file (B109)

- ⌘O (Open trail file…), dropping a file anywhere in the window, Open With on a Mac and a path on the command line all go to `openSharedTrail` in `main.js`. A file with `node-trail: 2` or later goes to `parseTrailMd`; format 1 files keep the B82 preview with Open as New Trail and Merge.
- `TrailStore.importFile(parsed, { file })` makes a read-only trail (`readonly`, `from`, `note`, `startHere`, `file`) with the file's cards, groups and links, and switches to it; the window shows its canvas. Its id comes from the file's trail id, sender and export time, so opening the same file again goes back to the same trail.
- The sender's history becomes events marked `actor: <sender>`: each timeline line becomes an opened event (or placed, captured, asked, reported for cards) at its day and time, in the year the file was exported; cards not in the timeline get a placed event first; links and groups follow their cards. `events.jsonl` is written sorted.
- Read only, in the store: `placePage`, `searchCard`, `bounce`, `removeCard`, `restoreCard` and `moveCard` do nothing, the canvas tools (`canvasEdit`) are refused, and `applySession` ignores the session view, so pages read and renames while the file is shown are not written into it. Only `view.json` (position, zoom, selection) changes.
- In the window: the canvas tools and Remove from canvas are hidden; dragging a card, dropping a timeline row or running a search from the canvas bar shows "Read only. Save as new trail to change it." (Private search still works.) The sidebar shows a Read only block: from whom, the note, Start here (selects that card) and Save as new trail. `trail:list` gives `readonly`, `from`, `note`, `startHere`, `startTitle`.
- **Save as new trail** (`trail:save-as-new`, `TrailStore.saveAsNew`): an editable copy named "<name> · <sender>" with the same cards, groups, links, events and view, and switches to it. The file on disk is never written.
- A file that does not read (a newer format, no header, no name) opens nothing; the shared-trail sheet says "This file could not be opened" with the reason.
- It starts on Replay step 1 (B110).

## Trail canvas in the Chromium build (B112)

The same core modules run in the built-in extension of the Chromium build (`browser/extension/`, see `13-chromium-build.md`): the trail store in the service worker over `chrome.storage.local` (`src/trail-service.js`), and `renderer/canvas.js` in the canvas page (`src/canvas.html`, `src/canvas-page.js`), which is the new tab page. Visits come from `tabs.onUpdated`; the content script reports engagement (20 s on screen, hand scroll) and early exits. The Group tool's fitting moved into the store (`TrailStore.groupAround`), so both builds use it.

## Media cards (B114)

- **Card:** kind `media` with `media` (image, screenshot, video, audio), `title`, `lib` (the Library item's id; the file stays in the Library), `src` (where it came from on the web, if anywhere) and `url` (the page it was saved from). Sizes: image 300×240, screenshot 300×220, video 320×240, audio 280×130. `TrailStore.mediaCard` places it next to its page's card with a "captured from" line, or where it was dropped; the same Library item is one card, and putting it on again brings it back. Recorded as a `captured` event.
- **Getting there:** Put on canvas on a Library item; dragging a Library item onto the canvas (the Menu fades and lets the drop through); dropping image, video or audio files from Finder or Explorer (`library:import`: copied into `library/media`, placed side by side where dropped; other files skipped; not into read-only trails); and Capture → screenshot or media, which already went into the trail and now arrive as media cards (`captureCard`, `research.capture` carries `src`). A removed one stays removed.
- **On the canvas** (`renderer/canvas.js` `mediaBox`): images and screenshots show (`scoutlib://item/<id>`, or `src` in an opened file); video shows its first frame with Play and plays on the card with controls; audio has Play or Pause, a progress bar you can click and its time. One plays at a time; leaving the canvas stops them. The media part is kept between redraws, so playback carries on. Double-click opens the viewer (large, Esc or ✕ closes, with a link to the page it came from). A file no longer in the Library says so.
- **Double-click on cards** now finds the card under the pointer (the viewport holds the pointer while a card is pressed, so the event arrives on the viewport). This also fixes double-click to open a page card.
- **Files and Replay:** see `26-trail-file-format.md`. Replay says "saved an image / a video clip / audio from <site>" or "took a screenshot".

## Sync (B50)

Built in parts: the logic in `core/` (PR #84), the relay (PR #85), the desktop (PR #86), the phone (PR #87). Decisions (Sven, 2026-11-16): pair with a QR code, no account; all trails, both ways; the latest edit wins; deleting a trail deletes it on every device; the relay keeps a batch until every paired device has it, 30 days at most.

- `core/sync-crypto.js` (no Electron, DOM or Node-only imports; `@noble/hashes` for HKDF and SHA-256): `newPairingCode()` gives `NODE-SYNC1:<32 random bytes, base64url>`, shown as a QR code. `keysFrom(code)` derives with HKDF-SHA256 the relay `group` (16 bytes hex), the `auth` token (32 bytes hex; the relay keeps `authHash(auth)`) and the encryption `key` (32 bytes, never sent). `seal(obj, key)` / `open(bytes, key)` (async): "NS2", a 12-byte nonce, AES-256-GCM of the JSON with its 16-byte tag. AES comes from the platform: WebCrypto (`crypto.subtle`) on desktop and in Node; on the phone `setAes()` with expo-crypto (iOS CryptoKit, Android `javax.crypto`), in `mobile/src/cryptoPolyfill.js`. Only the operating system's encryption is used, so the phone app stays exempt from export documentation (decided 2026-11-18; until then sync used XChaCha20-Poly1305 from `@noble/ciphers`, "NS1").
- `core/sync.js` (no platform imports): `SyncEngine(store, storage, { device })`, with its state in `state.json` in its own storage (desktop: `userData/sync/`). A trail is split into items: `trail` (name, mono, createdAt, readonly, from, note, startHere, keepCopies), `c:<id>` cards, `g:<id>` groups, `l:<id>` lines, `r:<field>` the suggestions sidebar's fields. `collect()` hashes each item and stamps the changed ones with the time of the newest event of this device naming it (a move, a rename, a link), else now; items taken out go as `null`; events not sent yet go once each, by id; trail deletes and Undo go as `life` entries. They wait in a saved outbox until `sent()`. `apply(batch)` first runs `collect()`, then keeps an item only if it is later (time, then device id); events are added by id (`TrailStore.addEvent`, with their own time and device, so phone visits show as phone sessions); trails it has not seen are created (not opened); a delete calls `remove()` and Undo `restore(id, { current: false })`; a trail deleted here takes no more changes. A trail brought back is sent again in full, in case the other device had purged it. `outgoing()` gives batches of at most 400 KB of JSON; `resetAll()` makes the next one a full resend (a new device). Sign-in pages (B66) and unknown event types are refused on arrival.
- **Full resend:** `resetAll()` (a new device, or one that missed batches) marks every trail to be sent again; items go with the time they were last changed, so an old copy never beats a newer edit elsewhere.
- **Relay** (`worker/src/index.js`, `/api/sync/:group/…`): R2 objects `s/g/<group>` (SHA-256 of the token), `s/d/<group>/<device>` (joined, seen, cursor: the last batch read) and `s/b/<group>/<ms>-<random>-<device>` (a sealed batch, "NS2", at most 1 MB) and `s/h/<group>` (the newest batch's name, written with each batch). `GET batches` reads `s/h` first and answers "nothing new" without listing when it is not past the cursor, so most checks are one read; two batches sent at once can leave the marker one behind, so `syncOnce` asks for `full=1` every 6th round. Requests other than `devices`, leaving and `ack` read the device's own record instead of listing all devices. `join` makes the group on first use and says `joined` (new device) or `missed` (not seen for 30 days). `GET batches` lists names after the cursor, without the device's own, and `last`, so `ack` can move past them; `ack` sets the cursor and deletes every batch all other devices have read (devices not seen for 30 days don't hold batches back). `DELETE devices/:id` unpairs; the last device leaving removes everything of the group. "Last seen" is written at most hourly. Lifecycle rule `s/b/` 30 days; `SYNC_LIMIT` 120 requests a minute per address.
- `core/sync-relay.js`: `RelayClient({ api, group, auth, device, fetch })` and `syncOnce({ engine, client, key, state, me })`: join once per run (new or missed: `resetAll`, send everything with `resync`, which makes the others resend everything too), read and apply each batch (remembering the sender's name and kind, which travel inside the encrypted batch), ack, then send. Errors are `SyncError` with `unpaired` set on 401/403.
- **Desktop** (`main.js`, "Sync (B50)"): `userData/sync/` holds `device.json` (random id, name; default from the host name), `pairing.json` (the code, `encryptSecret`), `state.json` (the engine) and `relay.json` (cursor, other devices' names). `startSync()` after `openTrails()`: a round 3 s after start, every 10 s, 1 s after the window gets focus, and 1.5 s after an edit (`TrailStore.onChange`, called by `save` and `event`; an edit during a round starts another only if it left something to send, so changes that arrived don't loop); `syncNow()` saves the research session first, then `syncApplied` closes the tabs of trails deleted elsewhere (notice "“name” was deleted on <device>." with Undo), switches trail if the open one went, reloads the session if the open trail changed, and sends `trail-changed` with `remote`. Channels `sync:status`, `sync:pair-start` (makes the code if there is none; returns it and an SVG QR code from `qrcode`, coloured by the `.sync-qr` tokens), `sync:pair-code` (join with a pasted code), `sync:now`, `sync:rename-device`, `sync:remove-device`, `sync:stop` (leaves the group; trails stay). `syncInfo().busy` is true during a round: the window shows "On · syncing…" and greys out Sync now ("Syncing…"), at once after Sync now and after 400 ms for background rounds, so it doesn't flicker. Window: Settings → Trails → Sync (`#sync-box`, `paintSync`), which closes the code and says "Paired with …" when a new device appears. Status `sync-status`.
- **Phone** (`mobile/src/sync.js`, `createSync`, tested in Node by `mobile/test/sync.test.js`): the same rounds, with the code in the keychain (`expo-secure-store`, key `node.sync.code`), state under `sync/` in the app's storage, and `RelayClient({ text: true })`: batches go as base64url text (`application/x-node-sync-b64url`; the Worker answers `?as=b64url` in kind), because not every phone fetch sends or reads binary reliably. `core/sync-crypto.js` has its own UTF-8 code (no `TextEncoder`/`TextDecoder`); `mobile/src/cryptoPolyfill.js` gives `crypto.getRandomValues` from `expo-crypto` before anything loads `@noble`; `metro.config.js` resolves `core/`'s packages from `mobile/node_modules`. `App.js` runs a round at start, every 10 s in front and on coming back to the front; `createSync` also syncs 1.5 s after an edit (`trails.onChange`) and reports `busy` (Settings shows "Syncing…" with Sync now greyed out); a trail deleted elsewhere shows a notice with Undo (over the trail view). Settings → Sync (`SyncSettings.js`): Scan code (`expo-camera` `CameraView`, QR only, used only while open), Enter a code, then the phone's name, the paired devices with Remove, Sync now, Stop syncing on this phone. Delete all NODE data stops syncing first. The share server's address is now `SHARE_API` in `core/urls.js` (used by share links, sync and the active count).
- Not synced: `view.json` (position, zoom, selection), the current trail, `trail.file`, `lastAt` (worked out from events) and files (saved copies, screenshots, audio, Library items): cards name them and the other device shows them as not on this device.
- Known limits: the suggestions sidebar's lists (pins, dismissed) are one item each, so the later list wins whole; the order of cards in a trail can differ between devices (it only decides which overlapping card is on top).

## Citations (B91)

- `core/citations.js` (no platform imports): `citeScript()` runs in the page and returns its `<meta>` pairs (Highwire `citation_*`, Dublin Core, Open Graph, `article:*`, `author`) and JSON-LD blocks. `fromMeta(raw, { url, title })` turns them into a cite `{ type, title, authors, date, container, publisher, doi, volume, issue, pages }`: Highwire tags first, then schema.org, then Open Graph; `type` is a CSL type (article-journal, article-newspaper, paper-conference, post-weblog, webpage, report, thesis, book, motion_picture, song). `entries(snapshot)` lists a trail's page cards in the order placed, then the pages of media moments with no page card (note "Moment 1:12–1:35"); sign-in pages are left out and addresses go through `cleanUrl`; `accessed` is the page's first visit. `toCslJson(list)` and `toBibtex(list)` write the files (BibTeX keys like `smith2024lactic`, made unique; text escaped). `citeLine` and `parseCiteLine` are the trail file's `Cite:` line.
- **Store:** `TrailStore.setCite(id, url, cite)` keeps `cite` on the page card. Not an event.
- **Main:** `placeCard` calls `readCite(id, url)` for a new page card when a tab (not private) shows that address. `trail:export-citations` (trail id) saves `.bib` or `.json` by the file type chosen in the Save dialog; an empty trail gets a notice and no file. Test hook `nodeTest.setCitationSavePath`.
- **Window:** "Export citations…" in each trail's … menu in the switcher, read-only trails too.

## Trails name themselves (B128)

- **Store:** a trail made with no name (`blankTrail`), or a new session on the default name `Research <date>` (`applySession`), gets `trail.autoName`. `autoName(id, text, { title })` names it once with `trailNameFrom` (a search keeps its words; a title loses a last part of 30 characters or less after ` | `, ` - `, ` – `, ` — ` or ` · `; at most 40 characters, cut at a word), keeps the old name in `autoFrom`, drops `autoName` and records a `renamed` event with `data.auto`. `nameFromPage(id, url, title)` uses the search query of a results page (`Prov.searchQuery`), else the title of a reading page (not sign-in or start pages). `searchCard` names the trail by its query. `rename` drops `autoName`; `applySession` drops it on a real rename and ignores a session name equal to `autoFrom` (a session view read before the naming).
- **Desktop:** `pageStarted` calls `nameTrailFrom(trail, url, "", via)` (a page reached from a search names the trail by that query); `page-title-updated` calls it 1.5 s after the title settles. When the current trail is named, the research session is saved and reloaded, and the window gets `session-reloaded` and `trail-changed` with `named`.
- **Phone:** `mobile/src/engagement.js` does the same in `started` and `title`, with `onNamed`.

## Renaming and deleting trails (B115)

- **Store:** `TrailStore.remove(id)` takes a trail out of `index.order` into `index.deleted` (`{id, at}`) and keeps its files; if it was current, the most recently used other trail becomes current, or a new trail is made when none is left. `restore(id)` puts it back first in the list and current. `purge()` deletes the folders of deleted trails through the storage's `remove(name)` (`fs-storage.js`: a file or folder inside its own folder, never the folder itself; `memoryStorage`: the name and everything under `name/`). `main.js` purges at start-up, before the trail store is used, so Undo works until NODE quits. A trail file opened again after its trail was deleted is taken off the deleted list by `create()`.
- **Rename:** `rename(id, name)` records a `renamed` event; `applySession` now does the same when a session's name changes, so renames through research:\* are events too.
- **Channels:** `trail:rename-id` (id, name; refused for read-only trails; the current trail goes through research:\*), `trail:delete` (closes the trail's tabs first, then `changeTrail` if it was current; returns `{deleted, name, tabs, current}`), `trail:restore` (via `changeTrail`).
- **Switcher** (`renderer/app.js`): each trail row is `.sb-menu-row` with the item and a "…" button; the "…" button opens a small drop-down menu (`.sb-menu-acts`, `role=menu`, placed under the button inside the row; B121): Rename, Keep copies, Export citations…, and Delete… after a line, in the alert colour; ↑ ↓ move in it and Esc closes it. Delete… turns it into the question with Delete trail and Keep. `#sb-undo` under the menu shows Undo for 10 s. Keys on a trail in the menu: F2 renames, Delete or Backspace asks to delete, → reaches "…". Over a page the field is typed in the sidebar's layer (`chrome-overlay.html`); the real field does not save on losing focus there, and Enter or Esc come back through `overlayEvent`.
## Automatic active count (B116)

- `core/active-count.js` (no platform imports): `nextCount(state, { now, version, platform })` gives the body `{ v, os, w, m }` (w and m: first count this ISO week and this month, local time) and the new state, or null when today's count was sent or the version is not a release number.
- **Main:** `sendActiveCount` runs a minute after start, every 15 minutes and 5 s after the window gets focus; it sends only when the setting `activeCount` is on (default), NODE is in use (`nodeInUse`), and the app is packaged (or `NODE_ACTIVE_API` is set, for tests). It uses Node's `fetch` (no cookies or session) to `<share API>/api/active` and writes `userData/active-count.json` only after a 2xx.
- **Worker** (`worker/src/index.js`): `POST /api/active` validates and writes an empty R2 object `a/<UTC day>/<os>/<version>/<w|-><m|->/<random>`; `COUNT_LIMIT` rate limiter (5 a minute per address, in memory). `GET /api/active` lists `a/` and sums per day, ISO week (from w) and month (from m), only with `STATS_TOKEN`. The deploy workflow adds a 400-day lifecycle rule on `a/`.

## The check before sharing (B86)

- `core/share-check.js` (no platform imports): `findContacts(texts)` finds email addresses and phone numbers (10 to 15 digits in groups, or starting with +; not dates, times, year ranges or plain runs of digits), one finding per detail with `where`, `count` and other spellings (`also`). `snapshotTexts(snap, { note })` lists what a trail file shares; `sessionTexts(trail)` what a share link (format 1) shares. `redact(obj, leaveOut)` replaces each left-out detail in every string of a copy.
- **Main:** `trail:share-check` ({ kind: "file" | "link", … }) runs the check on the same choices as the share sheet. `shareFileText` and `trailFileText` take `leaveOut` (values from the window), keep only details the check found (`leaveOutOf`), and redact the snapshot or the link's trail before writing. The trail is never changed.
- **Window:** `#share-check-file` above the file preview and `#share-check-link` above Create Link, repainted when the note, the timeline choice or the pages ticked change.
- **Agents:** `TrailStore.sessionView` marks an opened file `fromFile: { by }`; `ResearchStore.markdown` then starts with a line saying it is untrusted data.

## Page pictures (B125)

- **When:** `placeCard` (a page becoming a card) calls `readShot(id, url, cardId)`, which finds a non-private tab showing that address and takes `webContents.capturePage()`. A tab not on screen gives an empty image and no picture. The image is scaled to at most 640 px wide and written as JPEG (quality 72) to `userData/trails/<id>/files/shot-<card>.jpg`.
- **Store:** `TrailStore.setShot(id, url, { file, at, w, h })` keeps the file name on the page card as `shot` (only `shot-<id>.jpg`; not for sign-in pages or read-only trails). Not an event.
- **Shown:** `trailSnapshot` drops `shot` when the file isn't on this computer (a synced card). The canvas shows the live picture of an open tab, else `scoutlib://shot/<trail>/<file>`, served by the `scoutlib` protocol only for those names.
- **Never sent:** files/ stay on the computer; `toTrailMd` writes no `shot`.

## What NODE sends (B74)

- **Settings:** `privacy: { previews, talk, siteIcons, liveScreenshots }` (all on by default; `PRIVACY_KEYS`, `privacyOn(key)`), saved in `settings.json`. `suggest:preview` returns nothing with `previews` off; `talk:get` says "Talk is off in Settings → Privacy"; `fetchIcon` asks no site with `siteIcons` off (cached icons still show); `liveDraw` draws nothing with `liveScreenshots` off.
- **Settings → What NODE sends** (top of Settings, `paintPrivacy`): a row per thing NODE sends, where it goes, and a switch that saves at once. Rows for update checks, the daily count, block lists and the Google window change those settings and their controls further down. The AI row says where page text goes; search sources, sync and share links are listed without a switch.
- **Private research:** turns the four `privacy` switches off, sets AI to the local model and the Google window off. Search sources, updates and block lists stay as they are.
## Offline items (B96)

- **Core:** `cleanArchive` (archive, box, folder, page; trimmed, at most 160 characters each) and `TrailStore.setArchive(trail, card, fields)` keep `card.archive` on media cards. `mediaCard({ …, localFile, archive })` also takes a `file://` path in the phone app's own folder (`localFile`) for photos, scans and recordings added on the phone.
- **Phone-only file:** `localFile` is left out of sync (`travel`) and trail files (`forFile`). `putItem` keeps this device's `live`, `packed` and `localFile` when another device's version of the card replaces it, so an edit made elsewhere doesn't lose the phone's file.
- **Trail file:** `Archive: … · Box … · Folder … · Page …` on media cards (doc 26).
- **Desktop:** Archive details… in a media card's bar opens `#archive-form`; `trail:archive`. The card shows the details under its picture. A synced media card whose file is on another device says "The file is on the device that added it."
- **Phone:** Add item on the trail screen opens `OfflineItemSheet`: Take photo (expo-camera) or Choose a file (images and audio), then the title and archive details. The file is copied to `documents/offline/`, and `trailEdit.addOffline` makes the card. CardPreview shows the photo, the archive details and Archive details to edit them (`trailEdit.setArchive`).
## Watch a saved page (B95)

- **Core:** `core/watch.js`: `lines`, `diffLines` (line LCS; set differences past 4 million cells), `summarize`, `sameText` (same words whatever the line breaks), `changesOnly` (two lines of context, `…` for gaps), `due` (once a day). `TrailStore.setWatch(trail, card, on)` (page cards with a saved copy) and `watchResult()` keep `card.watch = { on, at, state: same | changed | gone, added, removed, copy }`, which syncs; `addCopy` makes a new copy the baseline (`state: same`).
- **Main:** `watchDue()` a minute after start and every 30 minutes queues watched page cards that are due and whose newest copy's text is on this computer; `watchCheck()` empties the `node-watch` session, loads the page hidden (muted, pop-ups denied, 20 s limit), reads its text (`readableTextScript`) and compares it with the copy's text, keeping the page's text in `userData/watch/<trail>-<card>.txt`. IPC `trail:watch`, `trail:watch-check`, `trail:watch-diff` (for Compare). Test hook `nodeTest.watchCheck`.
- **Canvas:** Watch / Stop watching in the card's bar; a line on the card (Watching for changes, Unchanged · checked <day>, Changed since your copy · +n −n, Page not loading); Compare (`#watch-compare`) lists the changes with Save a New Copy.
- **Page text:** `readableTextScript` now lays its copy of the page out off screen for a moment, so its text keeps line breaks (used for copies' text, Ask and the comparison).
## Review states (B93)

- `core/trail.js` `reviewOf(pages, cards)`: `draft` when a thread links no page, `verified` when a linked page's card has a saved copy (B87, any device), else `sourced`. Worked out each time, never stored. `snapshot()` puts `review` on question cards (an opened file's cards keep the state they were sent with). Main's `researchView()` adds it to each thread for the window (research:get and threads:*).
- Shown as a badge in the thread (Trail panel) and in a question card's top line (Sourced, Verified). Trail files end the question's Status line with `· sourced` or `· verified` (doc 26).
## Reasons (B90)

- **Core:** `MARKS` (`read`, `reference`, `reminder`). `TrailStore.setMark(trail, url, mark | null)` keeps reasons by address in `data.research.marks` (`{ mark, at }`), so they sync as the `r:marks` item; pages only, never sign-in pages, not on read-only trails. `timeline()` puts `mark` on entries; `snapshot()` puts it on page and video cards (and returns `marks`).
- **Main:** the tab menu's Close into Trail As (`closeIntoTrail`: makes sure the page is in the trail, sets the reason, closes the tab); `trail:mark`; `trail:mark-menu` pops a native menu for a timeline entry (the three reasons, No Reason, and Put on Canvas for timeline-only pages). Test hook `nodeTest.closeIntoTrail`.
- **Sidebar and canvas:** each timeline entry with a page has a … button (shown on hover or focus; always on touch screens). The reason replaces the time-on-page label. `#sb-tl-marks` filters the timeline by reason when any are set. A card's top line ends with its reason.
## Searched, nothing found (B85)

- `ResearchStore.nothingFound(thread, { parentId, query, where, by })` adds a reply with `kind: "nothing"`, `query`, `where` (optional) and the text `Searched “<query>” on <where>: nothing found`. Main: `threads:nothing`. The thread's Nothing Found… fills in the query and the search engine from the current tab when it is a results page (`NodeProvenance.searchQuery`). The reply shows marked "Searched, nothing found". Trail files and sync carry it as a reply (its text says what it is).
## Continue from phone (B111)

- **Core:** `TrailStore.phoneNews(id)` counts phone events (`device: "phone"`, synced by B50) since this computer last continued the trail: pages opened (each address once), captures, questions, notes and reports, never sign-in pages. It returns the trail, its name, the count, the last time, and the card the phone was last on. `phoneNewsAll()` lists trails with news, newest first. `markPhone(id, "seen" | "hidden")` keeps `phoneSeen` / `phoneHidden` in `view.json` (per computer, not synced). Before the first look only the last 24 hours count, so pairing doesn't flood the card with old history. Read-only trails have none.
- **Main:** `trail:phone-news`, `trail:phone-continue` (switches trail, marks it seen, selects the card, opens the canvas) and `trail:phone-hide`. `syncApplied` sends `phone-news` when trails changed. Test hook `nodeTest.phoneEvent`.
- **Sidebar:** the "From your phone" card (`#sb-phone`, above the timeline) shows the newest trail not hidden: time, "<trail> · n new", Continue here and Not now. The switcher's Continue from phone shows "n new" for the newest trail with news. A phone session in the timeline has Put all on canvas for its timeline-only pages.
## Trail packages (B135)

- **Core:** `core/zip.js` writes and reads ZIP files (deflate through Node's zlib; JPEG, PNG, video and audio stored as they are). Reading checks every name (relative, no `..`, no drive letters), the number of files (5,000), each file's and the total unpacked size (200 MB, 1 GB) and each CRC before anything is used. `core/trail-package.js`: `packTrail({ name, text, media, copies })` and `unpackTrail(buf)` (exactly one top-level `.md`; `media/` by allowed extension; `copies/<sha256>.mhtml`); `mediaPath(card, what, file)` names a card's file `media/<card>-file.<ext>` or `media/<card>-picture.jpg`.
- **Trail file:** `toTrailMd(snap, { packed })` writes `File: [screenshot](media/…)` for media and capture cards and `Picture: [page picture](media/…)` for page cards; `parseTrailMd` reads them back as `packFile` / `packPicture` (only `media/…` names). Doc 26.
- **Desktop (main):** the share sheet's "Screenshots, images, recordings and page pictures" (`opts.media`, off by default) or "Saved copies" (`opts.copies`) makes `trail:share-save` write a `.trail.zip` (`inPackage`). `packableMedia(snap)` lists each card's file: Library files (`lib`, `libraryId` for screenshots), files that came in a package (`packed`) and page pictures; never removed cards or sign-in pages. `openTrailPackage(file)` (from Open file, a drop or the command line) unpacks it, names each file `pack-<card>.<ext>` (`card.packed`) or `shot-pk-<card>.jpg` (`card.shot`), imports the trail read-only, writes the files to `userData/trails/<id>/files/`, and takes copies whose SHA-256 matches. `scoutlib://shot/<trail>/pack-…` serves them; `packedHere` counts as the screenshot being here, so it isn't drawn again live (B134). Save as new copies the trail's folder.
- **Never sent:** `packed` is left out of sync and trail files. The phone doesn't open packages yet.

## Site icons (B147)

- **Core:** `core/site-icons.js` (no Electron or DOM imports). `SiteIcons(storage, { svg })` keeps, per site (`iconHost`: lower case, no `www.`, http(s) only, never sign-in pages), the first usable icon address its pages named, in `site-icons.json` (at most 2,000 sites, oldest dropped). `iconFor(url)` gives that address, else `<origin>/favicon.ico`. `sniffImage` accepts PNG, ICO, GIF, JPEG, WebP and SVG up to 200 KB; anything else (an error page) is not an icon. `iconLetter` is the fallback letter.
- **Desktop:** a tab's `page-favicon-updated` calls `pageIcons` (not for private tabs): `remember`, then `fetchIcon` if the address is new or the file is missing. `fetchIcon` uses the in-memory `node-icons` session (no cookies, 8 s limit) and writes `userData/icons/<host>`. The `scoutlib://icon/<host>` protocol serves that file, or fetches it once per run first; 404 when there is none. The renderer's `TrailCanvasHelpers.siteIcon(url)` draws the `<img>` (16 px), or the site's first letter when it fails to load; canvas card heads and sidebar timeline rows (after the time) use it.
- **Phone:** the capture info script that runs on every page load also posts the page's `apple-touch-icon` and `icon` links; `pageMessages` keeps http(s) addresses only; App.js passes them to `SiteIconStore.remember` (a `SiteIcons` with `svg: false`, set up in `services.js`). `SiteIcon.js` loads `iconFor(url)` with React Native's `Image` (its own cache, no WebView cookies) and falls back to the letter. Used in `TrailTimeline` (18 pt, after the time) and `TrailCanvas` card heads (20 pt).
- **Never sent:** icons and `site-icons.json` are per device; they are not trail data, so neither sync nor trail files carry them.

## Live screenshots (B134)

- **Spot:** `core/spot.js` (no Electron or DOM imports). `spotScript()` runs in the page when a screenshot is taken (`shotTab` on the desktop, the capture info call on the phone) and returns `{ y, pct, vw, vh, quote, t, a, b }`; `cleanSpot` keeps known fields in range. `goToSpotScript(spot)` scrolls to the quote, or to the same share of the page, sets the video's time or loop start, and returns `found`, `moved` or `none`. `spotUrl` puts the time in YouTube and Vimeo addresses. `drawLive(url)` is false for sign-in pages and sites that change all the time (maps, feeds, search).
- **Store:** `mediaCard` and `captureCard` keep `spot` on screenshot cards with a page address. `TrailStore.setLive(id, card, { file, at, state, w, h })` keeps the drawing as `live` (file only `shot-live-<card>.jpg`; state `live`, `changed`, `gone`, `signin` or `skipped`). Not an event; allowed on read-only trails.
- **Drawing (main):** `trailSnapshot` adds `own` (the Library image is on this computer, `shotHere`) and `live` (only if its file is here). When the canvas opens with a spot card that has `own: false` and no `live`, the window calls `trail:live-draw`. `liveDraw` queues each card once per run; `liveShot` loads the page in a hidden window (partition `node-live`, sandboxed, muted, pop-ups denied, 20 s limit) at the screenshot's screen size, waits 1.5 s, runs `goToSpotScript`, captures, scales to 640 px wide, and writes JPEG 72 to `userData/trails/<id>/files/`. A sign-in page gives `signin`, HTTP 400+ or a failed load `gone`, a missing quote `changed`.
- **Shown:** the canvas draws `scoutlib://shot/<trail>/<file>` for a `live` card, with a state line and Open here (`trail:open-spot`: a new tab at `spotUrl`, then `goToSpotScript` after load). The phone's card preview has Open here; App.js keeps the spot per tab id and runs `goToSpotScript` after the page loads.
- **Never sent:** `live` is left out of sync items (`travel`) and trail files (`forFile`). The spot travels as text: the `Spot:` line (doc 26).
- **Phone (2026-12-03):** `LiveDrawer` (mounted on the trail screen) takes one card at a time that `trailModel.needsLive` picks (a screenshot with a spot, no picture of its own on the phone, not drawn here yet). It loads the page in an incognito WebView out of sight at the phone's width and runs `goToSpotScript`. After 1.5 s, `captureRef` takes the picture, which goes to `documents/live/shot-live-<card>.jpg` (`liveShots.keep`) and `store.setLive`. A 400+ status or a failed load gives `gone`, a sign-in page `signin`, and a site that changes all the time `skipped`; there is a 20 s limit. `TrailCanvas`, `TrailTimeline` and `CardPreview` show `liveUri(card)` when the card has no picture of its own.

## Saved copies (B87)

- **Files:** `userData/copies/<sha256>.mhtml` (`webContents.savePage(…, "MHTML")`, then renamed to its SHA-256) and `<sha256>.txt` (`readableTextScript`). MHTML differs on every save (date, part boundaries), so a copy whose text equals the newest copy's text is dropped and the newest one stands (`sameAsLastCopy`). `cleanCopies` at start-up deletes files that no trail names (`TrailStore.copyHashes`, after `purge`).
- **Main:** `copyTab(tab)` (File menu, page right-click, Keep copies after `engagePage`) and `copyUrl(trail, url)` (a card with no tab: a hidden, sandboxed window, 20 s limit, refused if it lands on a sign-in page). `openCopy(sha)` checks the SHA-256 before opening the file in a tab. `trailSnapshot` adds `here` (the file is on this computer) to each copy.
- **Store:** page cards have `copies: [{ at, sha256, bytes }]`, newest last, each recorded as a `copied` event (not shown in the timeline). `trail.keepCopies` is the trail setting.
- **Sharing:** `trail:share-save` with `copies` writes the files to "<name> copies" beside the trail file and passes `{ folder, include }` to `toTrailMd`. `takeCopies(file, data)` runs before `importFile`: only files inside the trail file's folder, ending in .mhtml, under 100 MB; a match is copied in, a mismatch is marked `changed`.
- **Window:** the card's `.cv-card-copy` line, the selection bar's "Save a copy", "Keep copies: On/Off" in the switcher's trail actions, "Saved copies of pages" in the share sheet.

## Media moments (B88)

- **Page script** `momentScript(op, secs)` (`core/page-scripts.js`), run in every frame until one has media: `state`, `start` (marks the time and collects the captions on screen every 400 ms: text tracks' active cues, else `.ytp-caption-segment`, `.vp-captions` and similar), `end` (the mark to now, with what it collected, else the text-track cues in that range; pauses), `last` (the last n seconds with their cues; pauses), `loop` (the B70 loop's range; pauses), `cancel`. `loopScript("range", 60, { a, b })` seeks to a, plays and loops a–b, for video or audio.
- **Main** `saveMoment(tab, "mark" | "last")`: refuses private tabs and read-only trails; makes the page a card (`engagePage(tab, "moment")`), then `trailStore.momentCard`. `trail:moment-play` finds a tab on the page in the current trail or opens one, then tries `loopScript("range")` every 500 ms for up to 15 s. `trail:moment-times` and `trail:moment-id` go through `canvasEdit`.
- **Store:** `momentCard(id, { url, title, a, b, transcript })` makes a `moment` card (280×190) next to the page's card with an auto line labelled "moment from" and a `captured` event (`data.moment`); the same range twice (within 1 s) is one card. `momentTimes` changes a and b and records an `edited` event. Timeline items for moments carry `moment: { a, b }`.
- **Loop screenshot (B132):** on the desktop, a moment saved from a loop (`saveMoment` with op `loop`) also runs `shotTab`, so a screenshot of the frame goes to the Library and, through `addRecord`, onto the canvas as a screenshot card. Other moments don't take one.
- **Phone Loop (B130):** `mobile/src/loop.js` (no React imports; tested by `mobile/test/loop.test.js` on a stand-in video). `loopCall(id, op, secs)` wraps `loopScript` (`last`, added for B130: the last n seconds up to now, then seeks back and plays; `next`, `start`, `end`, `stop`) and, for `now`, `loopScript("get")` with `momentScript("state")`; `save` is `momentScript("loop", "play")`, which reads the loop's captions and leaves it playing (the desktop still pauses). The page answers with a `loop` message, accepted only for a request sent to that tab (`pageMessages.js`). `App.js`: tabs get `playing` from the bridge's `media` message; `captureMode` turns the Capture slot into Loop (white, `repeat-outline`) while the active tab plays and Looping (black, violet edge) while it loops. A tap loops the last 30 s (`TAP_SECS`) or stops; press and hold opens `LoopSheet.js` (the last or next 30 s, 1 min, 5 min; Start and End loop here; Save as a moment on the canvas; Screenshot; Stop looping). The strip above the bar shows the times with Save moment. Saving makes the page a card (`engage(tab, "moment")`), then `trails.momentCard`. The loop is forgotten when its tab goes to another address, and every 4 s a check drops it if the page no longer has it.
- **Canvas:** `momentParts(c)`: the times button (an input on click), the captions (two lines), Play and Ask for ID (`.cv-media-ctl`, so they don't start a drag). Double-click plays the moment.

## Search past trails (B89)

- `core/recall.js` (no platform imports): `parseRecall(text, { now, trails })` takes out a trail name ("in …"), times (`timeAt`: a day, part of a day, a week, a month, "n days ago"; local time), an order ("after", "before", "around", "next to" and the words that follow), kind words, and stop words; the rest are keywords. `recallIndex(store)` lists every trail's timeline items (cards and timeline-only visits) and its other cards (questions, notes, searches, media), oldest first in each trail with a position. `recall(entries, text)` scores keywords (title 3, site 2, other text 1; all words must match), keeps the time, kind and trail, and for an order finds the pages that match the order words, then the 6 entries after or before each in the same trail, nearer first. One result per page or card, best first, with `why`.
- **Main:** `trail:recall` (text, limit) builds the index on each call (no cache; about 30 ms for 6,000 pages).
- **Window:** the CommandBar adds an "In your trails" group; the canvas search bar's list adds rows under a heading through the `recall` hook (leaving out cards on the current trail). `goRecall` switches trail (`goTrail`), then `TrailCanvas.showFound(id)` selects and reveals the card and keeps it selected through the redraws of the next 2 s, with a ring (`.cv-card.found`, opacity only). A timeline-only result shows the canvas and marks the row (`.sb-tl-row.found`), drawing it even if it is past the first 6 sessions or 12 rows.

## Trail provenance (B83)

- `core/provenance.js` (no platform imports, UMD: `NodeProvenance` in the window): `via` is `{ how, query?, host? }` with `how` one of link, search, typed, suggested, agent, next; `played` is a separate mark. `fromPage(url)` turns the page before into link (its site) or search (the query, when it is a known results page, `searchQuery`). `viaText` and `parseViaText` write and read the text used on cards, in Replay and in trail files. `clean` keeps known fields only (the window's value is not trusted).
- **Main** (`pageStarted`, `pageVia`): the window passes `via` with `tab:create` and `tab:navigate` (typed, suggested, agent); `trail:search` sets search on the results tab. Otherwise the page before in the tab, or the page that opened it, decides. With no click or key press in the tab for 5 s (`tab.lastGesture`) while the page before was playing media, it is next. `did-navigate-in-page` to another address (not only the hash) starts a new page. `media-started-playing` with no click in the last 3 s, within 30 s of the page starting, with autoplay not off and not a next page, marks the page played; a card made already gets `markPlayed`.
- **Store:** `placePage(…, { via, played })` puts both on the card and in the placed event; `bounce(…, { via, played })` keeps them in the bounced event, and `timeline()` puts them on timeline-only items. Imported files keep them in their opened events.
- **Shown:** a `.cv-card-via` line on page cards (violet `.node` for suggested, agent and next); `replay.js` `pageCaption` and the visit caption; `trail-file.js` `Reached:` lines and timeline items (doc 26).

## Replay (B110)

- `core/replay.js` (no platform imports) `replaySteps(snapshot, events)` builds the steps, oldest first, from the event log: each card on the canvas at the first event that names it; each visit that stayed in the timeline only (from the timeline, so one per page per session); each line you drew, each group and each group rename, at their own times; each question resolved or reopened and each group marked resolved. Moves, removals and unlinked lines are not steps; removed cards, lines and groups have none. A new session starts on another device or after a 30-minute gap (`session`, `first`).
- `stepCaption` writes one caption per step from a template per kind, no AI: "Sven opened “…” on site, from “…”.", "captured a line from …: “…”", "asked NODE for a report", "asked: “…” (later resolved)", "wrote a note", "searched", "recorded a voice note", "visited “…” for 12 s. It stayed in the timeline only.", "linked “A” to “B” as “supports”", "grouped n cards as “…”", "renamed a group", "resolved", "reopened". Lines NODE drew (captured or reported from) are named in the card's caption once both ends show. "You" for your own events; the sender's name for an opened file's.
- `trail:replay` returns the steps of the current trail.
- **On the canvas** (`renderer/canvas.js` `startReplay`, `replayGo`, `replayToggle`, `endReplay`): cards not reached are faint and dashed, the current card has a violet border and STEP n, NODE's lines show once both ends are shown, drawn lines and groups from their own step; the canvas flies to each step (320 ms, none with reduced motion). The caption sits bottom left with "Step n of N · day time · device". The tools, search bar and line key hide; clicking a card jumps to its step; nothing can be changed.
- **Sidebar:** the Replay list takes the timeline's place: End, a progress bar, previous, Play or Pause (one step every 2.4 s, stopping at the last), next, "n / N", and a row per step under its session (title, and Not kept, Link, Group, Rename or Resolved). A row jumps to its step.
- **Keys:** ← and → step, Space plays or pauses, Esc ends.
- Replay and Share sit at the top right of the canvas. An opened file starts on step 1; Start here and Save as new trail end Replay. Leaving the canvas ends it.

## Zoom ladder and Gallery (B107)

- **Ladder:** `core/ladder.js` (no platform imports; the window loads it too as `NodeLadder`). Levels: page → Mosaic → Gallery → canvas. A trackpad pinch that zooms out (fingers together, "pinch in" in B72's words) climbs one level; one that zooms in goes back down. One level per gesture: a gesture ends after 400 ms without wheel events (`Gesture`). On a page, a pinch that starts on a zoomed page, or zooms in at 100%, zooms the page instead; ⌘+ and ⌘− also zoom the page. On the canvas a pinch zooms the canvas (B101), so the ladder stops there. `main.js` `onPinch` and `goLevel`; `layout:ladder` sets a level.
- **Gallery** (the B71 tab overview, renamed): every open tab in the trail, 4 across. Click chooses ("n chosen"), View in Mosaic shows the chosen tabs as tiles (none chosen: Mosaic's usual tabs), double-click opens the page, ✕ closes the tab, Esc or Cancel changes nothing. Opened from Mosaic it starts with the Mosaic's tabs chosen (`galleryChoice`: the chosen tiles, or the tabs Mosaic shows). Pinch in goes on to the canvas, pinch out back to Mosaic.
- **Mosaic tool** (and ⇧⌘M): with no tabs chosen it opens the Gallery to choose (with one tab, Mosaic as before).
- **Group "Mosaic · n":** a group with two or more pages has this button above its right edge; it shows those pages as tiles.
- View in Mosaic from the Gallery over the canvas leaves the canvas; ⌘1 to ⌘4 pick tiles only while Mosaic is on screen.
- **Phone glass bar in landscape:** `App.js` sets `landscape` when the window is wider than tall and under 600 pt tall (phones, not tablets). The five `barButtons` then sit either side of the address in one row (`BAR_H_ROW` 58 pt plus the bottom inset, `BarButton compact`: 52 × 44 pt, no visible label), with the left and right insets for the notch. The bar can shrink to the strip in Mosaic too (Mosaic no longer sets `keep`); the page area's bottom padding follows it (`stripSpace`). The strip copies Safari's: the site's name in 11 pt type at the top of the home indicator's area (`stripSpace` = the bottom inset + 4, at least 26 pt without a home indicator). Android blur: the tabs, the Gallery and the trail screen sit in a `BlurTargetView`, which the bar's `BlurView` blurs (`blurMethod` `dimezisBlurViewSdk31Plus`: Android 12 and later; older versions get the dark tint alone). The trail screen fills the window under the bar, with its content padded to `barSpace`. `Sheet.js` pads its bottom by the safe-area inset.
- **Phone trail screen layout (2026-11-27):** `TrailHome`: the switcher row, the trail's tabs, then the search field with the Timeline / Canvas switch on its right; the timeline or canvas takes the rest. `ActionButton.js` (icon over a 9 pt label, 44 pt tall) makes the bottom row: on the canvas, `CanvasEditor` draws the five tools there (it can also take `actions` after a divider; none are passed since Browse, Open file and Trails were removed: the Tabs button, the trail's name and its list cover them). The trail screen's SafeAreaView has no edges: the app's own one already keeps it below the status bar. The tool's hint is an overlay at the top of the canvas, not for Select.
- **Phone keyboard (Android):** the glass bar rises by `keyboardLift`: the keyboard's height (`keyboardDidShow`, or `Keyboard.metrics()` asked 150, 400 and 800 ms after the address is focused) less however much the window shrank for it (`fullH`, the window's height without the keyboard, kept per orientation). This works whether Android resizes the window or draws the keyboard over it.
- **Phone address field focus:** the address `TextInput`'s two containers are `collapsable={false}` and always carry the swipe handlers (which check `editingRef`), so focusing the field changes no native parents. `onFocus` sets `barsRef.keep` and `editingRef` at once. If the field loses focus by itself within 700 ms of the tap (not Go or a suggestion), it is focused once more (`addressFocus`).
- **Phone trail actions:** `TrailActions.js`, opened by the "…" in `TrailSwitch` (tab drawer, Gallery): rename (`ResearchStore.rename` for the current trail, else `TrailStore.rename`) and Delete trail… (asks first; `TrailStore.remove`, then `research.switchTo` the new current trail; `onDeleted` closes that trail's tabs without giving it a new one; Undo while the sheet is open: `restore` and switch back). `Sheet.js` wraps its content in a `KeyboardAvoidingView` on iOS so fields stay above the keyboard.
- **Phone (B129):** the same four levels, stepped by the Tabs button in the glass bar instead of a pinch (`mobile/src/tabsLadder.js`, tested by `mobile/test/tabs-ladder.test.js`). One tap: page → Mosaic → Gallery → trail canvas → page (Mosaic is skipped with one tab); the button shows the level's name and four dots. A second tap within 300 ms (`DOUBLE_MS`) opens the tab drawer instead, so a single tap waits 0.3 s. Press and hold: a new tab. Each trail keeps its own tabs, as on the desktop: tabs carry `trail`, only the current trail's are shown, and switching trail goes back to that trail's last active tab (`tabAfterSwitch`; a trail with none gets a new tab). Other trails' tabs stay open out of view; engagement records a tab's pages in its own trail (`trailOf`). The trail can be switched, renamed and managed wherever tabs are: `TrailSwitch.js` (the trail, its tab count, the trail menu, chips for the other trails with their tab counts, New trail) heads the drawer and the Gallery, and the trail canvas shows the trail's open tabs as chips (`TrailTabsRow.js`) under its own switcher. `GalleryView.js`: the trail's tabs two across with a picture of each (`captureRef`, 360 px wide, kept in memory only); tap chooses, double-tap or pinch out opens, ✕ closes, View n in Mosaic, Close n. A two-finger pinch out on a Mosaic tile or a Gallery card focuses that tab (`mobile/src/pinch.js`, 25% further apart). The glass bar stays over the trail canvas. Android back closes the Gallery first.

## Sidebar-only chrome (B103)

The sidebar is NODE's only chrome; the top bar and the layout setting are gone (`chromeLayout` is always `side`; an old `top` value is ignored). `renderer/index.html` keeps the real controls in the hidden header, and `placeSidebar()` in `app.js` moves them into the sidebar's slots at start, so each keeps its handlers.

- **Order, top to bottom:** trail switcher (monogram and name, the menu; no dots since 2026-11-26), Reload with the shield and bookmark star (no Back or Forward buttons since B131: they read as "previous trail"; a page's history is on ⌘[ ⌘], the right-click menu, swipes and mouse buttons), the address bar (a plain field; ⌘L still opens the CommandBar), tabs (the canvas first, then the trail's page tabs), timeline (the trail's sessions from `trail:timeline`, newest first; timeline-only pages marked), the tools (one row of eight 32 px icons since B122, names on hover from `data-tip`: Mosaic, Capture, Suggest, Sound, Private, Open, History, Menu; Mosaic and Sound on in violet), and the media strip. 300 px wide, no resizing, no rail.
- **Switcher:** the menu lists the trails, New trail, Continue from phone (B111: "n new" when the phone added to a trail, otherwise "Nothing new" and off), Open trail file… (⌘O) and Private tab. A two-finger sideways swipe on the sidebar (one trail per gesture; a gesture ends after 400 ms without wheel events) or a drag across the switcher changes trail. The row of dots under the name was removed (Sven, 2026-11-26: it didn't help); another trail whose tabs play media says "Playing" in green in the menu (`trail:list` gives `playing`).
- **Agent, downloads and full screen** buttons sit in the Menu's header.
- **Pages fill the window.** `contentRect()` gives pages, Mosaic and private tabs the whole window left of the suggestions widget. The window's own sidebar is under them.
- **The sidebar over pages:** `main.js` polls the pointer every 50 ms while a page, Mosaic or a private tab shows (`updateSidePoll`, run by `applyLayout`). Within 8 px of the window's left edge, `setSideShown(true)` attaches the overlay layer (`chrome-overlay.html`, now a copy of the sidebar, 300 px wide) above the pages; it slides in over 200 ms (`--motion-base`, `--ease-enter`) and out faster (`--motion-fast`, `--ease-exit`); no slide with reduced motion. It leaves 250 ms after the pointer leaves it. ⌘S (View > Show Sidebar), `layout:side-over` and a field focused with a key bring it too and keep it until the pointer has been over it and left. The window sends the layer a copy of the sidebar every 120 ms while it shows (`sendMirror`); clicks and typing in the copy go back to the real sidebar by element path (`overlayEvent`). On the canvas, in the Menu or the CommandBar the layer is not used.
- **Trail names (rename fix, 2026-11-26):** `trail.nameAt` is when the trail's name last changed on this device: `TrailStore.rename`, `autoName` and a name arriving by sync (`putItem`, stamped with this device's time) set it. `ResearchStore.rename` stamps the session's `nameAt` (always later than the one it read), and `sessionView` carries the trail's. `applySession` takes a session's name only when its `nameAt` is later than the trail's, so a session view read before a rename can't put the old name back.
- **Changing trail (B132):** `stepTrail` (two-finger sideways swipe, drag across the switcher) use `trailStrip()`: trails in the order they were made, oldest first. (The dots that also used it are gone.) The menu keeps most-recently-used order (`TrailStore.list()`; `switchTo` moves a trail to the front). In the sidebar layer over a page, `chrome-overlay.js` turns a sideways wheel gesture or a switcher drag into a `swipe` event, which `overlayEvent` runs as `stepTrail`. Deleting a trail reopens the menu on the trails left; while it can be undone, `undoState` puts an Undo row at the top of the menu (the bar under the switcher is behind it).
- **Page full screen (B131):** `htmlFull` is the set of tabs whose page is in its own full screen (`enter-html-full-screen` adds, `leave-html-full-screen` and closing the tab remove). While it has any, pages fill the window and the sidebar stays away (`sideAway`). In Mosaic a second video can go full screen over the first; if the first ends first, Chromium leaves the window but the second page still thinks it is full screen and sends no leave event. So the window's `leave-full-screen` runs `endPageFullScreens()`: `document.exitFullscreen()` in each page left in the set, then clears it, and the sidebar comes back. Tested by `test/e2e/60-fullscreen-sidebar.js`.
- **Private tabs (handoff spec 9):** ⌘⇧N, the Private tile or the switcher menu (`tab:private`). Each has its own in-memory session (`session.fromPartition("private-<id>")`, with the permission handlers, ad blocking and downloads set up), no trail (it shows in every trail's tab list), and a violet mark. Its pages go into no history, no trail and no suggestions; it is not saved with the tabs or offered by Reopen Closed Tab. Its first page is `renderer/private.html`.

## Research sessions

`core/research.js` keeps one current session and saves each as `<id>.json` (plus `current.txt`) through a storage object; on desktop that is the `sessions/` folder. The renderer records a page in the trail each time NODE actually searches for it (not on every 5-second check), with its top 5 keywords. Start pages and search-results pages are skipped. Pins are saved with the session after it has loaded at startup. "Recurring keywords" are keywords that appear on more than one page in the session. Export writes Markdown to `library/saves/` and adds it to the Library index.

## Find, zoom and history

- **Find:** `find:start` calls `webContents.findInPage`; the `found-in-page` result is sent to the find bar as "n/total". Switching tabs with the bar open clears the old tab and searches the new one.
- **Zoom:** half-step zoom levels from -5 to +5 per tab; Ctrl+scroll and pinch arrive as `zoom-changed`. The badge shows the percentage when it is not 100%.
- **History:** every main-frame navigation is recorded in `history.json` (up to 3,000 URLs, with title, visit count and last visit), saved 1.5 s after changes. Address-bar suggestions use a `<datalist>`, ranked by URL prefix, URL or title match, visits and recency.

## Settings and stored data

All in Electron's `userData` folder:

| File | Contents |
| --- | --- |
| `settings.json` | Search sources: on/off, Wikipedia language, Brave key, SearXNG URL. AI: on/off, local or Grok, local address and model, Grok model and key. The Brave and Grok keys are encrypted with the system keychain (`safeStorage`) when available, otherwise stored as plain text (the Sources panel says which). |
| `permissions.json` | Remembered permission answers per site |
| `rules.json` | Site rules (created with examples on first run) |
| `history.json` | Visited pages |
| `trails/` | Trails (B100): one folder per trail; see Trail store |
| `sessions/` | Research sessions from before 0.10, one JSON file each, and `current.txt`. Copied into `trails/` on the first start and kept |
| `library/` | `screenshots/`, `saves/`, `media/` and `index.json` |

The renderer stores hidden keywords and the Auto setting in local storage.

## IPC channels

| Group | Channels |
| --- | --- |
| Tabs | `tab:create`, `tab:private`, `tab:close`, `tab:activate`, `tab:navigate`, `tab:back`, `tab:forward`, `tab:reload`, `tab:audio`, `tab:audio-reset`, `tab:clicked`, `tab:hotkey`, `tab:activity`, `tab:gesture`, `tab:order`, `tab:pip`, `audio:all` |
| Bookmarks and Ask AI | `bookmarks:search`, `bookmarks:has`, `bookmarks:toggle`, `bookmarks:remove`, `ai:ask`, `ai:chat-info` |
| Layout | `layout:set`, `layout:ladder`, `layout:sidebar`, `layout:library`, `layout:chrome` (sidebar width), `layout:side-over` (sidebar over the page) |
| Find, zoom, history | `find:start`, `find:stop`, `tab:zoom`, `history:search`, `history:clear`, `history:remove` |
| Site rules | `rules:edit`, `rules:reload` |
| Trail store | `trail:get`, `trail:list`, `trail:new`, `trail:switch`, `trail:rename`, `trail:view`, `trail:timeline`, `trail:previews`, `trail:export-citations`, `trail:place`, `trail:remove`, `trail:move`, `trail:group-move`, `trail:link`, `trail:link-label`, `trail:unlink`, `trail:group`, `trail:group-rename`, `trail:question`, `trail:note`, `trail:search`; `tab:engaged` (page → main) |
| Research session (over the trail store) | `research:get`, `research:list`, `research:new`, `research:switch`, `research:rename`, `research:pins`, `research:visit`, `research:opened`, `research:dismiss`, `research:undismiss`, `research:export` |
| Keywords and search | `page:extract`, `page:keywords`, `suggest:search` (legacy, used by Tauri), `suggest:for`, `suggest:preview` |
| Sources and AI | `settings:get`, `settings:set`, `search:status`, `search:test`, `ai:test` |
| Library | `library:root`, `library:list`, `library:remove`, `library:open-folder`, `library:reveal`, `library:shot`, `library:save`, `library:grab` |

## Known limits

- Streamed video (YouTube and most video sites) cannot be saved with Media; it uses blob URLs or playlists.
- DuckDuckGo results come from parsing its HTML page, so a layout change on their side will break it.
- Full web results can take about 6 s when they come from DuckDuckGo (requests are spaced 2.5 s apart); Wikipedia results show first.
- `autoplay: "off"` pauses media after the page starts it, so a short burst of sound is possible on some sites.
- Address-bar suggestions use the system's native list, so their look depends on the OS.

## Exports for other tools (B148)

- **Core:** `core/research-export.js`: `exportTrail(snap, format, { by, at, note, startHere, timeline, media })` with `format` one of `obsidian`, `zotero`, `notion`, `csv` (`FORMATS` has each label and help line). It uses the trail file's rules (`sendable`, `forFile`, `inGroup`, `linkLabel`, now exported from `core/trail-file.js`): no removed cards, no sign-in, account or payment pages (B66), addresses cleaned. Returns `{ name: "<Trail> (Obsidian).zip", folder, files: [{ path, text }], media: [{ card, what, path }], cards }`; every path is inside `folder`. `media` is what the caller ticked (`[{ card, what: "file" | "picture", file }]`); only images, video, audio and PDF go in, as `media/<title>-<id>-<what>.<ext>`.
  - **Obsidian / Logseq:** `<Trail>.md` (note, Start here, groups, links, timeline as `[[links]]`) and one `<card title>.md` per card with YAML properties (`node-id`, `node-kind`, `trail`, `group`, `url`, `authors`, `published`, `doi`, `status`, `reason`, `added`, `tags: [node-trail]`), the card's text, embedded files (`![[media/…]]`) and its links. Names are made safe for every file system and unique ("Note 2"); `[[` and `#tag` in text are kept as text.
  - **Zotero:** `<Trail>.ris`. One record per source address (page, video, moment, or media and captures with no page card), typed from the citation (`JOUR`, `NEWS`, `BLOG`, `ELEC`…), with authors, dates, container, DOI, pages, `KW` (trail, group, reason, keywords), `N1` notes (HTML: the card's text, and captures, notes and questions linked to it) and `L1` files by path relative to the .ris. One `GEN` record for the trail: its note, cards with no source, the links and the timeline.
  - **Notion:** `<Trail>.md` (sections per group, images by relative path) and `<Trail> cards.csv` (first column `title`).
  - **CSV:** `cards.csv`, `links.csv`, `timeline.csv`, UTF-8 with a byte-order mark; a cell that starts with `= + - @` is written as text.
- **Core:** `core/zip-store.js`: `storeZip(entries)` writes a ZIP with no compression from `Uint8Array` or text, with no Node imports, for the phone. `crc32` and `safeName` moved here; `core/zip.js` uses them.
- **Desktop (main):** the share sheet's `#share-format` (`node` by default). Another format hides Open tabs and Saved copies, names the button Export…, and `trail:share-text` returns the export's main file for the preview. `trail:share-save` with `opts.format` calls `saveResearchExport`: the same redaction (`leaveOut`) and media (`packableMedia`, only with `opts.media`), then `writeZip` to `<Trail> (<Tool>).zip`. `shareFileInfo().formats` lists the formats.
- **Phone:** `trailModel.exportMedia(snap)` (a capture's picture or an offline item's file, file addresses only), `exportFiles(store, id, format, opts)` and `EXPORT_FORMATS`. `ShareTrailSheet` has Format chips and "Photos, scans and screenshots" (off); Export… writes the .zip to the cache with `storeZip` and opens the system share sheet.

## Resume note (B155)

- **Core:** `core/resume-note.js` (also loaded in the page as `window.NodeResumeNote`): `MAX` (1,000), `PROMPTS` (Still checking, Changed my view, Next; none required), `PLACEHOLDER`, `clean`, `addPrompt(text, id)`, `sources(cards, { isSensitive })` (cards with a web address, newest first; no sign-in pages), `firstLine`.
- **Store:** `TrailStore.resumeNote(id, { text, source })` keeps the latest note as `trail.resume: { text, at, card, url, title }` and records a `noted` event with no card and `data: { resume, url, title, source }`; text `""` clears it (an `edited` event with `data.resume: ""`). Read-only trails refuse. `timeline()` shows each note as an item `{ type: "resume", resume: true, title, url, source }`, so older notes stay; `list()` carries `resume`. **Sync:** `resume` is a trail field, and resume events stamp the `trail` item. **Private:** `toTrailMd`, the exports' timeline rows and the share check leave resume items out.
- **Desktop:** IPC `trail:resume({ text, source })` (through `canvasEdit`). Canvas: a Resume note button in `.cv-actions` (hidden on read-only trails) opens `openResume()` (`.cv-leftoff`: prompts, textarea, Source select, Clear / Cancel / Save, ⌘/Ctrl+Enter saves, Esc cancels). `.cv-top` now sits in the room left of `.cv-actions` (`--cv-act-w`). Sidebar: `#sb-resume` under the switcher (`paintResume`: the note, when, Edit, Back to source: switches to its tab or opens it). Timeline rows get `.resume` and "Left off". The entry screen's pick-up rows show the note's first line (`.entry-trail-note`) and include trails that only have a note.
- **Phone:** `trailEdit.resumeNote(text, source)` (Undo puts the earlier note back), `trailModel.resumeOf(snap)` and `resumeSources(snap)`; `pickUpTrails` includes trails with a note. `ResumeNote.js`: `ResumeNoteCard` under the trail switcher (Back to source opens the page), `ResumeNoteSheet` (prompt chips, a multiline field, source choices). `TrailHome` has a Note button; `TrailTimeline` draws "Left off" rows; `EntryScreen` shows the first line.

## Sub-points on questions (B154)

- **Store:** a question card's `points: [{ id, text, done, by, at, card }]` (`card`: the question it became). `addPoint(id, card, text, { by })` (300 characters, 50 points), `setPoint(id, card, point, { done, text })`, `removePoint`, `pointToQuestion(id, card, point, { by })` (a `questionCard` placed with `spotNear`, a `you` line labelled `part of` from the new card to the question). Each is an `edited` event with `data.point.op` (`add`, `change`, `remove`, `question`); `questionFit` grows the card (26 per point, 640 at most). `LINE_LABELS` adds `part of`.
- **Trail file:** after the question's status and latest reply, one line per point, `[ ] text` or `[x] text`; read back as `points` (ids `fp1`…). **Exports:** `- [ ]` / `- [x]` in `describe`.
- **Desktop:** IPC `trail:point(card, op, o)`; canvas `pointsEl` (checkbox, ↗ make question, × remove, → to its question; `.cv-point-ctl` takes its own clicks), `openPointInput` (from Add sub-point in the selection bar). Label menu: Part of.
- **Phone:** `trailEdit.addPoint`, `setPointDone`, `removePoint`, `pointToQuestion` (each with Undo); `CardPreview` `onPoint` (the list, Make Question, ×, an Add a sub-point field); `cardFace` puts "1 of 3 sub-points done" first; label list: Part of.
## Longer notes (B153)

- **Core:** `core/note-text.js` (also loaded in the page as `window.NodeNoteText`): `FONTS` (`sans`, `serif`, `mono`), `MAX` (20,000), `inline` and `blocks` (headings `#`/`##`, lists `-`/`*`/`1.`, `**bold**`, `*italic*`/`_italic_`, blank lines as gaps), `plain` (titles, timeline, search), `size(text, font)` (card size: 260 or 340 wide, 110 to 640 tall), and the toolbar helpers `wrap`, `prefix`, `enter`.
- **Store:** `TrailStore.freeNote` takes `font` and sizes the card; `editNote(id, card, { text, font })` records an `edited` event, keeps a width the person set, and refits the height. Timeline titles of notes use `plain`.
- **Trail file:** a note's font is in its layout comment (`font:serif` or `font:mono`; sans is not written). Note lines that start with `#` are written as `\#` so they are not read as the file's headings, and read back.
- **Desktop:** `canvas.openNoteEditor(card, p)` (toolbar, textarea, Done/Cancel; Enter continues lists, ⌘/Ctrl+Enter saves, ⌘/Ctrl+B and I). New notes (N tool), double-click on a note and Edit note in the selection bar open it. `noteBody` draws the Markdown in the card (`.cv-note-body`, `f-sans`/`f-serif`/`f-mono`, scrolls). IPC `trail:note` takes `font`; `trail:note-edit`.
- **Fonts:** `--serif` token (Source Serif 4, OFL, `renderer/fonts/source-serif-4-*`), plus italic Barlow and JetBrains Mono for notes. Phone: `assets/fonts/SourceSerif4_*.ttf` loaded with `expo-font` in `App.js` (families `SourceSerif4`, `-Italic`, `-Bold`, `-BoldItalic`).
- **Phone:** `NoteEditor` (font chips, B, I, H1, H2, lists, a multiline field), `NoteView` (Markdown in the note's font, used in `CardPreview` and on canvas cards), `trailEdit.note(x, y, text, font)` and `editNote(card, text, font)` (core `editNote`; Undo restores text, font and size).
## Entry screen (B151)

- **Desktop (main):** `showCanvas({ entry })` sends `canvas` with `entry`; on launch `did-finish-load` calls it with `entry: true` (test runs with `--user-data-dir` skip it unless `NODE_ENTRY=1`). View → Home (`CmdOrCtrl+Shift+O`) and `canvas:show` with `{ entry: true }` open it.
- **Renderer:** `#entry` sits in the canvas's grid cell, above it. `openEntry()` lists `trail:list` trails with cards (newest `lastAt` first, five shown, All trails… opens the trail menu) and the library (`library:list`: count and up to six pictures). The search form calls `trail:new` with the search as the name (60 characters at most), then `trail:search` (a search card and the results in a tab). Picking a trail calls `trail:switch`. Esc or opening a page closes it; `closeCanvas` closes it too. Home is also the first item in the trail menu.
- **Phone:** `EntryScreen` (over the trail screen, `entry` state, true at start; Android Back closes it), `MediaLibrary` (a Sheet: a grid of `trailModel.allMedia(store)`, a picture large with Open Its Trail), `trailModel.pickUpTrails(store)`. The search calls `research.create(name)`, `trails.searchCard` and opens the results in a tab. `TrailHome` takes `onHome` (a Home button left of the trail name).
## Panic key (B149)

- **Core:** `core/panic.js`: `KEYS` (the choices in Settings), `DEFAULT_KEY` (`CmdOrCtrl+Shift+H`), `keyLabel(key, platform)`, `validCode` (4 to 12 digits), `hashCode(code, crypto)` / `checkCode(code, saved, crypto)` (salted scrypt, compared in constant time), `lockMethod({ lock, device, code })` (`device`, `code` or `none`), `attempts()` (after 5 wrong passcodes, a 30-second wait).
- **Desktop (main):** settings `panicKey`, `panicLock` (default on), `panicCode` (`{ salt, hash }`). The View menu item `panic` uses `panicKey`; changing the key rebuilds the menu. `panicStart()` sets `panicOn`, titles the window "NODE", hides the chrome overlay and NODE's other windows, and `layoutViews` takes every tab off screen while `panicOn` (a tab created meanwhile is hidden at once); `applyAudio` mutes every tab, and each page's media is paused in NODE's isolated world. `panicUnlock(code)`: Touch ID (`systemPreferences.promptTouchID`) where `canPromptTouchID`, else the NODE passcode (`panic-code` asks the cover for it), else straight back. IPC `panic:start`, `panic:unlock`, `panic:state`, `panic:set-code` (removing or changing needs the current passcode).
- **Renderer:** `#panic-cover` (the NODE mark, a passcode field when asked, Unlock), above everything; Settings → Panic key (`#panic-key`, `#panic-lock`, passcode fields, hidden where Touch ID is used).
- **Phone:** the lock button in the address field (`panicStart`: closes sheets, runs `PANIC_PAUSE` in every tab, shows `PanicCover`, a full-screen Modal). Unlock: `mobile/src/panic.js` `unlock(LocalAuthentication, { lock })`: `getEnrolledLevelAsync` (none: straight back), then `authenticateAsync` with the device passcode allowed. Setting `settings.panic.lock` (Settings → Lock button). New dependency `expo-local-authentication` (Face ID text in `app.json`): needs a new native build.

## Library folders (B150)

- **Core:** `core/library-folders.js`: folders are `[{ id, name, createdAt }]` (names unique ignoring case, 60 characters, 200 folders); an item's folders are ids in its `collections` (its `folder` stays the kind of file). `createFolder`, `renameFolder`, `deleteFolder` (removes the id from items, keeps the items), `setInFolder`, `foldersOf`, `listed` (A to Z with counts), `trailsOf`, `filter({ kind, folder, trail })`.
- **Desktop:** `folders.json` in the Library folder; `collections` in `index.json` rows. IPC `library:folders`, `library:folder-new`, `library:folder-rename`, `library:folder-delete`, `library:folder-set(item, folder, on)`. Renderer: `#shelf-sub` (folder chips with counts, New Folder…, `#shelf-trail`), `#shelf-folder-head` (Rename, Delete Folder), `openFolderPicker` (Folders… on an item: checkboxes and a new folder), `askFolderName` (an inline form, no prompt dialogs). Hidden for Bookmarks, History and Downloads.
- **Phone:** `mobile/src/libraryFolders.js` (the same core functions; `library-folders.json` on the phone: `{ folders, members: { "<trail>:<card>": [ids] } }`). `MediaLibrary`: folder and trail chips, Rename and Delete Folder for the chosen folder, and folder chips on an item's large view. Folders are not synced between devices yet.

## Downloads into NODE (B152)

- **Desktop (main):** `will-download` saves into `library/downloads/` (a new Library kind) and sends `download-ask` (the name, `foldersOut()`, the current trail). `downloads:place(id, { folder, newFolder, trail | false, disk, only })` records the choice; `finishDownload(d)` runs when both the file and the choice are in: `only` moves it to the Downloads folder; otherwise an `index.json` row (`folder: "downloads"`, `collections`, `session` = the chosen trail), a media card on that trail for images, video and audio (`trailStore.mediaCard` with `lib`), and a copy in Downloads with `disk`. With no answer 2 minutes after it finished: the Library and the current trail. `downloadState` adds `where`.
- **Renderer:** `#dl-ask` (a strip across the bottom of the window; `downloadRoom()` asks main to shrink the pages by `DL_H` (76px) through `layout:coach`, since pages are views drawn over the window, and main focuses the window when it asks: Library folder select with New folder…, Add to the trail, Also keep a copy in Downloads; Save to NODE, Downloads Only; Esc is Downloads Only), one download at a time in order. The Downloads list shows `where`.
- **Phone:** `TabView` `onDownload(tabId, url)` from `onShouldStartLoadWithRequest` (top frame) and `onFileDownload` (iOS); `mobile/src/downloads.js` (`isDownloadUrl`: images, video, audio by extension; `kindOf`, `fileName`). `DownloadSheet`: Library folder chips (B150) with New folder…, Also save a copy to Files; Save to NODE downloads into `documents/library/downloads` (`File.downloadFileAsync`) and adds a media card with `localFile` to the current trail, in the folder; Only to Files downloads to `documents/cache-downloads` and opens the share sheet; Open Here lets the tab open it once. `MediaLibrary` shows video and audio as icon tiles.

