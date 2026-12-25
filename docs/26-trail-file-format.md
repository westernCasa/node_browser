# 26 · Trail file format (node-trail v2)

Status: draft, Nov 5 2026 (media cards added the same day, B114). Replaces the v1 format in doc 19 for canvas trails. Sharing starts as a file; a link comes later.

## Goals

- One file holds the whole trail: cards, groups, links, timeline.
- Reads cleanly as plain Markdown in any editor, on GitHub, or in an AI assistant.
- Opens in NODE as the same canvas, in the same layout.
- Layout data stays out of the reader's way (HTML comments).

## File

- Name: `<trail-slug>.trail.md`, for example `sourdough-starters.trail.md`.
- Encoding: UTF-8, Markdown with YAML front matter.

## Structure, in order

1. **Front matter**
   - `node-trail: 2`
   - `id`, `name`, `exported-by`, `exported-at` (ISO 8601)
   - `start-here`: card id (optional)
2. **`# Trail name`**, then the sender's note, then a "Start here" link (optional).
3. **One `##` section per group**, in canvas order. The comment under the heading holds the layout:
   `<!-- group:f1 at:0,0 size:820x620 -->`. A resolved group adds `resolved`.
4. **Cards as `###` headings** inside their group. The comment under each heading holds the layout:
   `<!-- id:p1 type:page at:520,60 size:260x250 -->`
5. **`## Not in a group`**: cards on the canvas outside any group.
6. **`## Links`**: one list item per line between cards, with its kind in a comment.
7. **`## Timeline`** (optional): one line per session, oldest items last. Pages that never went on the canvas say "(timeline only)".
8. **`## Open tabs`** (optional).

## Cards

| Type | Heading | Body |
| --- | --- | --- |
| page | `### [Title](url)` | excerpt, then `Keywords:` |
| video | `### [Title](url) · video` | `Saved at 4:12 of 12:04` |
| capture | `### > quoted line` | `Captured from <source> · <device time>` |
| report | `### Report: title` | summary, then `AI-assisted · N sources` |
| question | `### ? Question` | `Status: open · N replies`, ending `· sourced` or `· verified` when it has those (B93), then the latest reply |
| note | `### Note` | text, then `— author · date` |
| voice | `### Voice note · 0:22` | transcript |
| media, image from the web | `### ![Title](image address)` | `From [site](page address)` |
| media, video or audio from the web | `### [Title](media address) · video clip` (or `· audio`) | `From [site](page address)` |
| media, screenshot or a file from the computer | `### Screenshot: Title` (or `Image:`, `Video:`, `Audio:`) | `From [site](page address)` if any, then `Spot: …` for a screenshot (B134), then `The file stayed on the sender's computer.` (a screenshot with a spot adds `NODE draws it again from the page.`) |
| moment | `### [Title](page address) · moment 41:12–42:30` | `> captions shown during the moment`, if the site had captions |
| tab | `### [Title](url) · tab` (`### Tab: New tab` before its first page) | `Closed` if the tab was closed, then one line per page it showed, newest first: `- [Title](url)` (200 at most) |

Tab cards (B156, added 2026-12-25) keep `node-trail: 2`: the layout comment says `type:tab`. Sign-in, account and payment pages are never in a tab's list. Readers that don't know tab cards see a page card with a list of links.

Offline items (B96, added 2026-12-03) keep `node-trail: 2`: a media card (a photo, scan or recording) can have the line `Archive: <archive or library> · Box <box> · Folder <folder> · Page <page>`, each part only when known, the archive's name first and unlabelled. The phone's own copy of the file never goes in the trail file.

Saved copies (B87, added 2026-11-08) keep `node-trail: 2`: a page card can end with one line per copy, oldest first: `Copy: 8 Nov 2026 10:05 · SHA-256 <64 hex digits>`. When the sender ticks "Saved copies" in the share sheet, the copies go as `<sha256>.mhtml` files in a folder `<file name> copies` beside the trail file, and each line adds ` · [saved copy](<folder>/<sha256>.mhtml)`. Without that choice the lines only say a copy exists. When the file is opened, each copy in the folder whose SHA-256 matches its line is kept on the reader's computer; one that doesn't match is marked changed and never opened.

Trail packages (B135, added 2026-12-02) keep `node-trail: 2`. When the sender ticks "Screenshots, images, recordings and page pictures" or "Saved copies" in the share sheet, NODE saves one ZIP file, `<name>.trail.zip`, instead of the trail file alone. It holds the trail file at its top level (exactly one `.md`), `media/<card id>-file.<ext>` and `media/<card id>-picture.jpg`, and `copies/<sha256>.mhtml` (the `Copy:` lines link `copies/<sha256>.mhtml`). In the trail file a media or capture card's file is the line `File: [screenshot](media/…)` (or `image`, `video`, `audio`) in place of "The file stayed on the sender's computer.", and a page card's picture is `Picture: [page picture](media/…)`. Files may be pictures (jpg, png, webp, gif), video (mp4, m4v, mov, webm) or audio (m4a, mp3, aac, ogg, opus, wav); anything else in the package is ignored. Opening a package puts the files in the new trail's own folder on the reader's computer; copies come in when their SHA-256 matches, as before. A trail file opened on its own ignores `File:` and `Picture:` lines. Saved copies in a folder beside a trail file (older NODE) still open.

Citation details (B91, added 2026-11-15) keep `node-trail: 2`: a page card can have one line `Cite: <type> · by <Family, Given; …> · <date> · in <journal or site> · volume <v> · issue <n> · pages <a-b> · published by <publisher> · DOI <doi>`. Only the type is always there; the other parts appear when known, in any order. The title is the card's heading. `<type>` is a CSL type (`article-journal`, `article-newspaper`, `paper-conference`, `post-weblog`, `webpage`, `report`, `thesis`, `book`, `motion_picture`, `song`). A part NODE doesn't recognize is ignored. Example: `Cite: article-journal · by Smith, Jane; Pérez, Ana María · 2024-03-01 · in Journal of Cereal Science · volume 12 · issue 3 · pages 45-67 · DOI 10.1016/j.jcs.2024.01.002`.

Moment cards (B88, added 2026-11-07) keep `node-trail: 2`: a section of a video or audio page, start and end in the heading (`m:ss` or `h:mm:ss`), the captions as one quoted line (at most 1,200 characters). A "moment from" line joins the page's card to the moment. An "ID at 41:12?" request is an ordinary question card with a "raises" line from the moment.

Screenshot spots (B134, added 2026-11-27) keep `node-trail: 2`: a screenshot card (media or capture) with a page address can have one line `Spot: <share>% · <width>×<height> · <time> · “<quote>”`: how far down the page (0 to 100), the screen's size in CSS pixels, a video's time (`m:ss` or `h:mm:ss`) or a loop (`40:42–41:12`), and up to 160 characters of the text at the top of the screen. Each part appears only when known; the quote is always last. Example: `Spot: 38% · 390×844 · 41:12 · “The starter doubles in 6 to 8 hours”`. The reader's NODE loads the page out of sight, finds the quote (or else the share of the page), sets the video's time, and draws the card from the live page; that picture stays on the reader's computer and is never written to a file. Readers that don't know the line see it as text.

Media cards (B114, added 2026-11-05) keep `node-trail: 2`: the layout comment adds `media:image`, `media:screenshot`, `media:video` or `media:audio`. The file never carries the media itself or the sender's Library id. Media saved from the web links to where it came from (`src`), without tracking codes, so the reader's NODE shows a large preview from there (the image, or a video or audio player). A screenshot links only to its page. Readers that don't know media cards see a normal Markdown image or link.

### How a page was reached (B83)

A page card can end with `Reached: <how>`, and a timeline-only item with `(timeline only · <how>)`. Added 2026-11-06; the format stays `node-trail: 2`, and files without it open as before.

| how | Text |
| --- | --- |
| a link on another page | `link from reddit.com` (the site only, never the address) |
| web search results, or a search typed in NODE | `search “levain”` |
| an address typed in the address bar, CommandBar or canvas | `typed address` |
| NODE's suggestions | `suggested by NODE for “rye flour”` (the keyword or search it came from) |
| the research agent | `found by agent` |
| the site went on to the next video or track by itself | `auto-played next on youtube.com` |

` · played by NODE` is added when NODE's autoplay started the page's video or audio. Pages opened another way (bookmarks, history, restored tabs, older trails) have no line.

## Links

`- [From title](#from-id) → [To title](#to-id) · <label> <!-- from:p1 to:c1 kind:auto -->`

| kind | Shown on canvas | Label in the file |
| --- | --- | --- |
| nav | grey line with arrow | opened from |
| auto | grey dotted line | captured from, report on |
| you | white line with end dots | drawn · user's label (supports, contradicts, answers, raises, samples, same source as; B94 added the last two) |

Suggested lines are not saved. They are NODE's guesses, not the sender's work.

## Share sheet choices

- Note: a free-text line under the title.
- Start here: one question card (an open one is preselected).
- Always in the file: cards, groups and links.
- On by default: timeline, with timeline-only pages.
- Off by default: open tabs.
- Never in the file: screenshots and other media files (they stay on the sender's computer; media from the web is linked, see Cards), sign-in and payment pages, private tabs, other trails.

## Opening a file

- Opening a `.trail.md` in NODE opens it read-only as its own tab, with replay in the sidebar (board C4).
- **Save as new trail** copies it into the reader's trails and lands them on C1 with the canvas as sent. The sender's file is not changed.
- A file without layout comments still opens: NODE lays cards out by group, in file order.

## Later

- Share link, built on the same format.
- Returning a reply file to the sender (merge stays parked, B99).

## Sample

See `scout/sourdough-starters.trail.md`, saved from the C1 prototype.
