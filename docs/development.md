# Developing AniSub

The commands are in the [README](../README.md#development). This page covers keys, publishing, phone testing and where the code lives.

## Keys

Keep keys in the gitignored `.env`:
- `JIMAKU_API_KEY` for the live tests and `scripts/record-jimaku.ts`, which re-records the Jimaku search responses used by the matching tests.
- `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET` for `pnpm release`: [API keys from addons.mozilla.org](https://addons.mozilla.org/developers/addon/api/key/).

## Publishing

`pnpm release` submits the Firefox extension to addons.mozilla.org (AMO) as a listed add-on and publishes a GitHub release with the userscript and the Chromium zip. Mozilla reviews each version; Firefox then updates installed copies by itself.
- The first listed version also sends the listing's summary, description, categories and license from `scripts/amo-metadata.json`. The release then tags it `amo-listed`, so later releases skip the metadata.
- Each submission includes the tagged source code (`git archive`), because the extension's scripts are bundled.
- Violentmonkey updates the userscript from the latest GitHub release: `pnpm release` builds it with `ANISUB_UPDATE_URL` pointing there.
- The Chromium build has no automatic updates outside the Chrome Web Store; people load the new folder by hand.

The setup page is `docs/index.html`, served by GitHub Pages from the `docs/` folder. AniSub only accepts a key from a page address on `kraxen72.github.io/anisub/` or `jimaku.cc` (`src/app.ts`).

### Building the Firefox extension from source

For AMO reviewers: with Node.js 22.12 or later and pnpm 12 (the version in `package.json`), run `pnpm install --frozen-lockfile` and then `pnpm build:extension`. The submitted extension is `dist/extension/`. Its scripts are bundled, not minified.

## Testing on a phone

`test/device/firefox-android.mjs` runs JavaScript in any frame of a Firefox tab over Firefox's remote debugging protocol, and taps, installs and takes screenshots through adb. Switch on **Remote debugging via USB** in Firefox's settings first. It only touches the screen while Firefox is in front, and only retires (pauses and blanks) tabs it opened itself. Neither the debugger nor a page can close a tab, so when one of its own tabs is on screen, `open` loads the next URL in that tab.

| Command | What it does |
| --- | --- |
| `node test/device/serve-dist.mjs` | Serve `dist/` to the phone at `http://localhost:8800/` (through `adb reverse`) |
| `… install <url>` | Install or update the userscript in Violentmonkey, e.g. `http://localhost:8800/anisub.user.js?v=2` (change `v` for each new build) |
| `… addon dist/anisub-<version>.xpi` | Load the extension until Firefox restarts |
| `… eval "<js>" [frame]` | Run JavaScript in a tab (`FIREFOX_TAB=<url part>`) or one of its frames |
| `… eval-file <file.js> [frame]` | The same with the script in a file, which avoids shell quoting |
| `node test/device/check-player.mjs <url> <frame> <seconds>` | Play an episode, go fullscreen in landscape, measure the subtitle block and the 字 sheet, save screenshots |
| `node test/device/check-yomitan.mjs <url> <frame> <seconds>` | Tap a kanji word in AniSub's line, inline and in fullscreen, and save screenshots of Yomitan's popup |

`test/device/player.mjs` holds the steps these checks share: open an episode, play from a time, enter fullscreen, pause on a kanji word and tap its first character.

## Trying the extension on real sites in Brave

`scripts/brave/` drives a real Brave with the Chromium build of AniSub loaded, through [playwright-cli](https://github.com/microsoft/playwright-cli) over remote debugging. A real browser profile gets through site checks that the Playwright browser of `pnpm test:live` does not. Save the Jimaku API key once on AniSub's options page in that profile.

| Command | What it does |
| --- | --- |
| `pwsh scripts/brave/launch.ps1 [-Build] [-Url <url>]` | (Re)start Brave muted with `dist/extension-chromium`, and attach the playwright-cli session `brave`. Restart it after each build: Brave doesn't reload an extension loaded from the command line. |
| `pwsh scripts/brave/play.ps1 [-Url <url>] [-Click <selector>] [-Seek <s>] [-Samples <n>]` | Open an episode, click the site's poster, seek, and print AniSub's Japanese and English lines next to the site's own cues every 2 seconds |
| `playwright-cli -s=brave run-code --filename=scripts/brave/state.js` | For each frame: its videos, whether AniSub's overlay is there, and its status, Japanese and English lines |

`ANISUB_BRAVE_PROFILE` sets the profile folder and `WINDOW_POSITION` (`x,y`) where the window opens. Both can also be set in `.env`.

## Code layout

| Path | What it does |
| --- | --- |
| `src/main.ts` | Userscript entry point: fullscreen patch, Violentmonkey menu commands |
| `src/app.ts` | What all builds run in each frame: top-frame page info, finding the video, the key setup link |
| `src/extension/` | The extension builds: the userscript-manager API on WebExtension storage, a background script for downloads, the options page, the Chromium page-world fullscreen patch |
| `src/controller.ts` | In the frame with the video: loads subtitles, timing, furigana; connects overlay and UI |
| `src/detect/` | Series title and episode number from the page title, URL and episode list |
| `src/frames.ts` | Passing the page info from the top page to the (often cross-origin) player frame |
| `src/jimaku/` | Jimaku API client, title matching, choosing and unpacking files |
| `src/subtitles/` | Decoding and parsing SRT, WebVTT and ASS |
| `src/furigana/` | Readings from kuromoji, aligned over kanji only |
| `src/overlay.ts`, `src/ui.ts` | Drawing the lines over the video; the 字 button and bottom sheet |
| `src/player-controls.ts` | Finding the top of the player's visible control bar, so the lines can sit above it |
| `src/fullscreen.ts` | Makes "fullscreen the `<video>`" fullscreen its parent, so the subtitles stay visible |
| `src/store.ts` | What is remembered per series, per series and site, and globally |
| `scripts/` | Extension build, release, AMO listing metadata, test-media and Jimaku recording helpers |
| `docs/` | The setup page, the screenshots and this page |
| `test/` | Fixture sites, a userscript-manager stand-in for Playwright, a Jimaku mock, browser, live-site and phone tests |
