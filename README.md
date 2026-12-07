# AniSub

AniSub shows Japanese subtitles with furigana on top of anime streaming sites. It is a userscript for Violentmonkey, built for Firefox on an Android tablet.

When an episode starts playing, AniSub works out the series and episode from the page, downloads the matching Japanese subtitle file from [Jimaku](https://jimaku.cc), and draws it at the top of the video, so the site's own English subtitles stay visible at the bottom. Readings appear over the kanji, and the text can be selected, so Yomitan can look words up.

Once a series is set up, later episodes load with no taps, also on other sites. A small **字** button on the video opens a sheet to change the series, episode or file, fix the timing, and change how the subtitles look.

- Setup for the person installing it, and a one-page guide for the viewer: [SETUP-GUIDE.md](./SETUP-GUIDE.md)
- How it was tested, what works where, and why it is built this way: [REPORT.md](./REPORT.md)

## Development

| Command | Description |
| --- | --- |
| `pnpm install` | Install dependencies |
| `pnpm dev` | Start Vite and open a dev userscript to install; it loads code from `src/` on each page load |
| `pnpm build` | Type-check and write `dist/anisub.user.js` |
| `pnpm test` | Run the unit tests |
| `pnpm e2e` | Build, then run the browser tests against the local fixture sites (`HEADED=1` to watch) |
| `pnpm serve` | Start the fixture sites alone: <http://127.0.0.1:8701/site/iframe?player=native&ep=3> |
| `pnpm release` | Bump the version, build, tag, and publish a GitLab release with `anisub.user.js` |

The browser tests use Brave if it is installed, otherwise set `BROWSER_PATH` to any Chromium. They need `ffmpeg` once, to create the test clips: `node scripts/make-test-media.mjs`.

`scripts/record-jimaku.ts` re-records the Jimaku search responses used by the matching tests; it needs `JIMAKU_API_KEY` in the environment (keep it in the gitignored `.env`).

Set `ANISUB_UPDATE_URL` when building to the URL the script will be published at, so Violentmonkey can update it automatically.

### Code layout

| Path | What it does |
| --- | --- |
| `src/main.ts` | Entry point: fullscreen patch, top-frame page info, finding the video, menu commands |
| `src/controller.ts` | In the frame with the video: loads subtitles, timing, furigana; connects overlay and UI |
| `src/detect/` | Series title and episode number from the page title, URL and episode list |
| `src/frames.ts` | Passing the page info from the top page to the (often cross-origin) player frame |
| `src/jimaku/` | Jimaku API client, title matching, choosing and unpacking files |
| `src/subtitles/` | Decoding and parsing SRT, WebVTT and ASS |
| `src/furigana/` | Readings from kuromoji, aligned over kanji only |
| `src/overlay.ts`, `src/ui.ts` | Drawing the lines over the video; the 字 button and bottom sheet |
| `src/fullscreen.ts` | Makes "fullscreen the `<video>`" fullscreen its parent, so the subtitles stay visible |
| `src/store.ts` | What is remembered per series, per series and site, and globally |
| `test/` | Fixture sites, a userscript-manager stand-in for Playwright, a Jimaku mock, browser tests |

## License

[GNU Affero General Public License v3.0 or later](./LICENSE). The bundled kuromoji is Apache-2.0, fflate MIT, ass-compiler MIT, @plussub/srt-vtt-parser MIT; the IPADIC dictionary that AniSub downloads at runtime has its own license (see kuromoji's NOTICE).
