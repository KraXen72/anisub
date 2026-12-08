# AniSub report

## Decision

Use **approach B**: Firefox for Android, uBlock Origin, and AniSub. AniSub comes as a Violentmonkey userscript or as a Firefox extension, and both run the same code.

On the three sites tested end to end on a phone, a new series needed **0 taps**. AniSub detected the title and episode from the page and matched the Jimaku entry. The next episode, the same series on another site, and fullscreen with rotation also needed no taps. Furigana is on by default, and the site's English line shows above the Japanese in one block.

How B compares with the success criteria in the spec (§1):

| Criterion | Result |
| --- | --- |
| Taps per episode | 0 once a series is set up; 0 for a new series on all three tested sites (the picker opens only when the match is unclear) |
| Works on ≥ 70 % of sites, including fullscreen | 4 of 4 sites on the phone, and anikoto.cz and aniwave.by in desktop Brave; mkissa.to sometimes shows a Cloudflare human check first, see [Sites](#sites) |
| Sync ≤ 300 ms after one adjustment | Auto-sync lines the Japanese file up with the site's English lines. At every time sampled, the Japanese and English lines on screen said the same thing; the error in milliseconds was not measured. Manual steps are ¼ s, and the offset is remembered per series and site |
| Nothing paid, no accounts | Only the Jimaku API key |
| Furigana | On by default, over kanji only; can switch to romaji or off |
| Yomitan | Works on the subtitle text in desktop Brave and in Firefox for Android, inline and in fullscreen; looks up the word, not its reading |

Approach A (asbplayer) was not benchmarked. Loading a Jimaku file by hand through asbplayer takes several taps and a file picker every episode, and B already reached 0 taps.

## Sites

Tested on a Galaxy A55 phone (Firefox Nightly 164, 411 × 891 CSS px) with the extension (reanime, anipm, uniquestream) and the userscript (reanime, anipm, mkissa). Three series were tested on anipm, two on reanime, uniquestream and mkissa. "Fullscreen" means the player's own fullscreen button, then turning the phone to landscape.

| Site | Player | Detected | Taps | Inline / fullscreen / rotated | English | Auto-sync |
| --- | --- | --- | --- | --- | --- | --- |
| reanime.cz | ArtPlayer in a cross-origin iframe; English drawn by libass on a canvas | HOTEL INHUMANS Season 2, ep 1, 2 and 3 (ep 3 reached through the site's own episode link) | 0 / 0 | y / y / y | hidden from the canvas, shown in AniSub's block | −0.06 s (ep 1), +9.89 s (ep 2) |
| anipm.pk | the site's own player (settlar) in a cross-origin iframe; English as text tracks | Jujutsu Kaisen 2nd Season, ep 1 | 0 | y / y / y | in AniSub's block | +0.17 s |
| anipm.pk | (as above) | Kusuriya no Hitorigoto 3rd Season, ep 1 | 0 | y / y / y | – | +0.11 s |
| anipm.pk | (as above) | JUJUTSU KAISEN, ep 1 | 0 | y / y / y | in AniSub's block | +0.20 s |
| anime.uniquestream.net | Shaka player in the page | HOTEL INHUMANS Season 2, ep 10 | 0 | y / y / y | in AniSub's block | +9.89 s |
| reanime.cz | (as above) | So What's Wrong with Getting Reborn as a Goblin?, ep 2 | 0 | y / y / y | in AniSub's block | +1.21 s |
| anime.uniquestream.net | (as above) | the same Goblin series, ep 10 | – | – | – | – (Jimaku has only eps 1–9; AniSub says "No Japanese subs for ep 10 on Jimaku") |
| mkissa.to | Vime player in a cross-origin iframe (filelotion, the default source) | Mezametara Saikyou Soubi to Uchuusen-mochi…, ep 1 and ep 2 (through the site's Ep. 2 button) | 0 / 0 | y / y / y | burned into the picture; AniSub's block sits above it | none (no English text to compare); the screenshot at 03:28 shows matching lines |
| mkissa.to | (as above) | Heroman, ep 2 | 0 | – | burned in | none; the lines are out of step (see notes) |

Notes:
- With the player's controls showing, the subtitle block moves up just enough to clear them (89 px in landscape fullscreen), and moves back when they hide. AniSub reserves 20 % of the video's height for controls, or more when it finds the player's visible control bar reaching higher: mkissa's player stacks its buttons above the seek bar on a phone in portrait.
- The 字 sheet fits a phone in landscape fullscreen without scrolling (380 × 414 px). Inline in portrait it scrolls.
- Tapping a subtitle word during playback (mkissa) kept the video playing, and the player didn't react to the tap.
- Turning **Subs** off (reanime) removed AniSub's lines and showed the site's own English canvas again; turning it on hid the canvas again.
- The first furigana takes about 20 s per site: the 17 MB dictionary is downloaded once, then kept in that site's storage. The Japanese line shows straight away and the readings follow.
- On desktop Brave, reanime (two series), anipm and uniquestream loaded the right entry with no taps, and the English next to the Japanese was dialogue (`pnpm test:live`).
- reanime's player loads a signs-only English file first and the full one when playback starts. AniSub keeps reading for about 40 s and switches to the file with the most dialogue. On the phone, that site's renderer took over a minute on Oshi no Ko's heavily typeset English (11,000 lines) and the video stalled; in desktop Brave it played normally.
- mkissa.to shows Cloudflare's "verify you are human" check before the site. On the phone it was passed by hand, then the episode page worked normally. Automated desktop browsers get the same check, so `pnpm test:live` doesn't cover mkissa.
- Heroman on mkissa first showed "No Japanese subs". Jimaku's episode filter misses its files, whose names carry the air date (`Heroman_-_02_[04-08_18-00-00]`), and AniSub read that date as episodes 4–8. Both are fixed: AniSub ignores dates in file names and, when the filter finds nothing usable, matches the episode in the entry's full file list. Episode 1 has no file on Jimaku.
- Heroman's only Japanese files are TV broadcast recordings. At 06:50 the Japanese line didn't match the burned-in English and the site shows no English text for auto-sync, so these need **Sync to a spoken line**.
- Without English text (mkissa's burned-in English), auto-sync has nothing to compare and leaves the timing as it is; **Sync to a spoken line** still works.

### Desktop Brave

Tested in desktop Brave with the Chromium extension, driven through `scripts/brave/`. "Lines match" means the Japanese and English lines on screen said the same thing at each sampled time.

| Site | Player | Detected | Taps | English | Lines match |
| --- | --- | --- | --- | --- | --- |
| anikoto.cz | JW Player in a cross-origin iframe (megaplay.buzz); loads after a click on the poster | SAKAMOTO DAYS, ep 1, 2 and 3 | 0 | in AniSub's block | y |
| anikoto.cz | (as above) | Solo Leveling Season 2, ep 1 | 0 | in AniSub's block | y |
| anikoto.cz | (as above) | Re:Zero 3rd Season, ep 5 | 0 | in AniSub's block | y |
| aniwave.by | ArtPlayer two iframes deep (anihoshi, the default "HOSHI" server); English in a metadata text track | HOTEL INHUMANS Season 2, ep 10 | 0 | in AniSub's block | y |
| aniwave.by | JW Player (megaplay.su, the "HD" server) | HOTEL INHUMANS Season 2, ep 9 | 0 | burned in | – |
| aniwave.by | (anihoshi, as above) | Overgeared, ep 11 | – | – | – (Jimaku's Tempal: Item no Chikara has only eps 1–10; AniSub says "No Japanese subs for ep 11 on Jimaku") |

Notes:
- aniwave's anihoshi player hands ArtPlayer the English file as a blob URL, and ArtPlayer keeps the cues in a hidden `metadata` text track that it draws itself. AniSub now reads metadata tracks labelled English; before, it showed no English there.
- On aniwave ep 10 at 5:27, a sign ("Social Services Corp.") and dialogue play at the same time. AniSub used to mix their words into one line ("Huh? Social There are quite a Services Corp."). Now English lines that overlap by more than half a second keep their own timing and show as separate rows.
- aniwave's "Fast" server (a Blogger embed) showed a black frame on ep 9; the "HD" server played it.
- anikoto empties the page and goes to its home page when `navigator.webdriver` is set, which Playwright sets. `pnpm test:live` skips it with that reason; the checks above used a normally started Brave.

## What is custom and what is reused

The spec asked to assemble existing tools first (§1.1). The survey found nothing that does the whole job on Android:

| Project | Used? | Why |
| --- | --- | --- |
| asbplayer (Android build) | No | Loads a subtitle file by hand every episode; this is approach A |
| Auto Jimaku Subs | No | Desktop only |
| AnySub | No | Shows only furigana already written in the file, is keyboard-driven, and always asks the user to choose among candidates |
| furifont | No | A 6.4 MB font with a fixed word list; kuromoji gives readings that fit the context |
| dualsubs, submerge (the requester's) | Overlay ideas | Read for the overlay and subtitle-merging approach |

Libraries do the solved parts:
- kuromoji with the IPADIC dictionary, for readings.
- WanaKana, for romaji.
- ass-compiler and @plussub/srt-vtt-parser, for subtitle files.
- fflate, for zip files.

AniSub's own code is the glue:
- title and episode detection
- Jimaku matching and file choice
- passing page info between frames
- the overlay and the fullscreen patch
- auto-sync
- the 字 sheet

## Verified facts

- **Jimaku API:**
  - Search results have `id`, `name`, `english_name`, `japanese_name` and `anilist_id`.
  - Files have `name`, `url`, `size` and `last_modified`.
  - Downloads come from `jimaku.cc/entry/<id>/download/…` and need no key.
  - The rate limit is 25 requests per window.
- **Add-ons on Android:** Violentmonkey, uBlock Origin, asbplayer (Android) and Yomitan are all on addons.mozilla.org for Android. Auto Jimaku Subs is desktop only.
- **Yomitan** scans `<ruby>` text and looks up the base word: 魔法使い, 旅, 続ける (`scripts/check-yomitan.ts`, desktop).
- **Yomitan on the phone** (Yomitan 26.11.25.0 with Jitendex, anipm, Jujutsu Kaisen 2nd Season ep 1): a tap on a word in AniSub's line opened the popup inline in portrait (地元, 歌姫) and in fullscreen landscape (親族). Yomitan looks up the text from the tapped character on, so a tap on 元 in 地元 looks up 元 alone (`test/device/check-yomitan.mjs`).

## Known limits

- **Wrong readings.** The analyzer sometimes reads names and rare words wrongly.
- **Controls detection.** AniSub treats the player's controls as visible while the video is paused or for 3 s after a touch. A player that keeps its controls up longer can overlap the subtitles briefly.
- **Getting the extension onto the tablet.** Opening the `.xpi` from a website in Firefox for Android only offers a download (checked on the phone), so AniSub is published as a public listing on addons.mozilla.org, which Mozilla reviews; `pnpm release` submits each version. The manifest declares that page content (the series title) goes to Jimaku. Until the first version is approved, use the userscript, which Violentmonkey also keeps up to date.
- **Yomitan after fullscreen.** On anipm, a popup opened in fullscreen turns into an empty white box over the video after leaving fullscreen. Tapping the page, the video or the box doesn't remove it; reloading the page does. Inline look-ups are unaffected.
- **Separate storage.** The extension and the userscript don't share saved series and keys. With both installed, the extension runs and the userscript stays idle.

## How it was tested

| Level | What |
| --- | --- |
| Unit tests (`pnpm test`) | Parsing, title cleaning and matching against recorded Jimaku responses, timing, the extension's storage layer |
| Browser tests (`pnpm e2e`) | Fixture sites with native, ArtPlayer and other players in cross-origin iframes, against a Jimaku mock; both builds; phone and tablet screen sizes for the 字 sheet |
| Live sites (`pnpm test:live`) | The real sites in desktop Brave |
| Phone (`test/device/`) | Firefox for Android driven over adb and Firefox's remote debugging protocol: real touches for fullscreen and the 字 button, measurements of the subtitle block and screenshots |

No Android emulator was used (spec level L2). The real phone covered the same ground: touch input, real fullscreen, rotation and Firefox's extension behaviour. A tablet was simulated by the browser tests at 1280 × 800 and 800 × 1280. The checklist in [SETUP-GUIDE.md](./SETUP-GUIDE.md#part-3-check-on-the-real-tablet-about-5-minutes) is for the real tablet.
