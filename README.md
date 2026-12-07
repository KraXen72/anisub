# AniSub

AniSub shows Japanese subtitles with furigana on top of anime streaming sites. It is built for Firefox on an Android tablet, as a Violentmonkey userscript or as a Firefox extension; both run the same code.

When an episode starts playing, AniSub works out the series and episode from the page, downloads the matching Japanese subtitle file from [Jimaku](https://jimaku.cc), and draws it at the bottom of the video. The site's own English line moves into the same block, above the Japanese. Readings appear over the kanji, and the text can be selected, so Yomitan can look words up.

Once a series is set up, later episodes load with no taps, also on other sites. A small **字** button on the video opens a sheet to change the series, episode or file, fix the timing, and change how the subtitles look.

- Setup for the person installing it, and a one-page guide for the viewer: [SETUP-GUIDE.md](./SETUP-GUIDE.md)
- How it was tested, what works where, and why it is built this way: [REPORT.md](./REPORT.md)

## Development

| Command | Description |
| --- | --- |
| `pnpm install` | Install dependencies |
| `pnpm dev` | Start Vite and open a dev userscript to install; it loads code from `src/` on each page load |
| `pnpm build` | Type-check and write `dist/anisub.user.js` |
| `pnpm build:extension` | Type-check and write the Firefox extension: `dist/extension/` and `dist/anisub-<version>.xpi` |
| `pnpm test` | Run the unit tests |
| `pnpm e2e` | Build both variants, then run the browser tests against the local fixture sites (`HEADED=1` to watch) |
| `pnpm test:live` | Build, then run AniSub on the real streaming sites with the real Jimaku API, in a visible browser (needs `JIMAKU_API_KEY`) |
| `pnpm serve` | Start the fixture sites alone: <http://127.0.0.1:8701/site/iframe?player=native&ep=3> |
| `pnpm release` | Bump the version, test, build both variants, edit the notes, tag, and publish a GitHub release (`--help` for flags) |
| `node test/device/firefox-android.mjs <command>` | Drive Firefox for Android on a USB-connected phone (see below) |

The browser tests use Brave if it is installed, otherwise set `BROWSER_PATH` to any Chromium. `WINDOW_POSITION=x,y` opens their visible windows at that screen position, for example on a second monitor. They need `ffmpeg` once, to create the test clips: `node scripts/make-test-media.mjs`.

`scripts/record-jimaku.ts` re-records the Jimaku search responses used by the matching tests; it needs `JIMAKU_API_KEY` in the environment (keep it in the gitignored `.env`).

Set `ANISUB_UPDATE_URL` when building to the URL the script will be published at, so Violentmonkey can update it automatically. `pnpm release` points it at the latest GitHub release.

### Testing on a phone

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

### Code layout

| Path | What it does |
| --- | --- |
| `src/main.ts` | Userscript entry point: fullscreen patch, Violentmonkey menu commands |
| `src/app.ts` | What both builds run in each frame: top-frame page info, finding the video, the key setup link |
| `src/extension/` | The extension build: the userscript-manager API on WebExtension storage and a background script, the options page |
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
| `test/` | Fixture sites, a userscript-manager stand-in for Playwright, a Jimaku mock, browser tests |

## License

[GNU Affero General Public License v3.0 or later](./LICENSE). The bundled kuromoji is Apache-2.0, fflate MIT, ass-compiler MIT, @plussub/srt-vtt-parser MIT; the IPADIC dictionary that AniSub downloads at runtime has its own license (see kuromoji's NOTICE).
