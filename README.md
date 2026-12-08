# AniSub

Japanese subtitles with furigana on top of anime streaming sites, next to the site's own English line. Made for Firefox on an Android tablet; also runs in desktop Firefox, Brave and Chrome.

| Subtitles over a playing episode | The 字 sheet | Looking up a word with Yomitan |
| --- | --- | --- |
| ![Japanese line with furigana under the English line](docs/setup/4-subtitles.jpg) | ![The 字 sheet with series, timing and display settings](docs/setup/5-sheet.jpg) | ![Yomitan's popup for a tapped subtitle word](docs/setup/6-yomitan.jpg) |

## Features

- Finds the series and episode on the page by itself and loads the matching Japanese subtitles from [Jimaku](https://jimaku.cc). The next episode needs no taps, also on other sites.
- Furigana over the kanji, or romaji.
- The site's English line sits right above the Japanese one.
- Lines up the timing with the site's English subtitles automatically. If it's off anyway, tap the line when you hear it.
- Works in fullscreen and after turning the tablet.
- The subtitle text can be selected, so [Yomitan](https://addons.mozilla.org/firefox/addon/yomitan/) can look words up.
- Remembers the series, timing and look per series and site.

## Install

### On an Android tablet or phone

1. Install **Firefox** from the Play Store and open it.
2. In Firefox, open [AniSub on addons.mozilla.org](https://addons.mozilla.org/firefox/addon/anisub/).
3. Tap **Add to Firefox**, then **Add**.
4. Open **⋮ → Add-ons → Add-ons manager → AniSub → Settings**.
5. Enter your Jimaku API key and tap **Save key**. If you don't have one, register at [jimaku.cc](https://jimaku.cc), open **Account** and create one.

Firefox keeps AniSub up to date.

**Tip:** to skip typing the key on the tablet, paste it on the [setup page](https://kraxen72.github.io/anisub/) on another device and send yourself the link it makes. Opening that link on the tablet walks through steps 2–5 and saves the key with one tap.

### On a computer

| Browser | How |
| --- | --- |
| Firefox | Add [AniSub from addons.mozilla.org](https://addons.mozilla.org/firefox/addon/anisub/), then enter your Jimaku API key in **Add-ons → AniSub → Settings**. |
| Brave, Chrome, Edge | Download `anisub-…-chromium.zip` from the [latest release](https://github.com/KraXen72/anisub/releases/latest) and unzip it. Open `brave://extensions` (or `chrome://extensions`), switch on **Developer mode**, click **Load unpacked** and pick the folder. Set the key in the extension's **Details → Extension options**. New versions are installed the same way. |
| Any browser with Violentmonkey | Open [anisub.user.js](https://github.com/KraXen72/anisub/releases/latest/download/anisub.user.js) and click **Install**. Violentmonkey keeps it up to date. Set the key from Violentmonkey's menu: **AniSub: set Jimaku API key**. |

Recommended: [uBlock Origin](https://addons.mozilla.org/firefox/addon/ublock-origin/), because anime sites are full of pop-up ads.

## Use

1. Open an episode on your anime site and press play.
2. Wait a few seconds. Japanese subtitles appear at the bottom of the video, with the English line above them. The very first time, the readings take about 20 seconds, because AniSub downloads its dictionary once.
3. That's it. The next episodes work the same way.

**If something is wrong, tap 字** (top left of the video, shown together with the player's buttons):

- **Subtitles come too early or too late:** tap **Sync to a spoken line**, then tap the line the moment you hear it. Or tap **−1s / +1s**. AniSub remembers this for the next episodes.
- **Wrong anime:** tap **Series** and search for the right one. AniSub remembers your choice.
- **Wrong episode:** tap **−** or **+** next to **Episode**.
- **Subtitles cover something:** tap **˄ / ˅** to move them, or **Top**. **A− / A+** change the size.
- **No subtitles wanted for now:** tap **Subs** to switch them off. The site's own English comes back.

**To look up a word** (with Yomitan installed), tap the word's first character. Yomitan reads from the tapped character on, so tapping 元 in 地元 looks up only 元.

More detail, and a checklist for trying it on a new tablet: [SETUP-GUIDE.md](./SETUP-GUIDE.md). How it was tested and which sites work: [REPORT.md](./REPORT.md).

## Development

| Command | Description |
| --- | --- |
| `pnpm install` | Install dependencies |
| `pnpm dev` | Start Vite and open a dev userscript to install; it loads code from `src/` on each page load |
| `pnpm build` | Type-check and write `dist/anisub.user.js` |
| `pnpm build:extension` | Type-check and write the extensions: `dist/extension/` and `dist/anisub-<version>.xpi` for Firefox, `dist/extension-chromium/` and `dist/anisub-<version>-chromium.zip` for Chromium |
| `pnpm test` | Run the unit tests |
| `pnpm e2e` | Build the userscript and the extensions, then run the browser tests against the local fixture sites (`HEADED=1` to watch) |
| `pnpm test:live` | Build, then run AniSub on the real streaming sites with the real Jimaku API, in a visible browser (needs `JIMAKU_API_KEY`); also loads the Chromium extension into Brave |
| `pnpm serve` | Start the fixture sites alone: <http://127.0.0.1:8701/site/iframe?player=native&ep=3> |
| `pnpm release` | Bump the version, test, build, edit the notes, tag, submit the Firefox extension to addons.mozilla.org and publish a GitHub release (`--help` for flags) |
| `pnpm exec web-ext lint --source-dir dist/extension` | Mozilla's add-on check on the Firefox build |
| `node test/device/firefox-android.mjs <command>` | Drive Firefox for Android on a USB-connected phone ([docs/development.md](./docs/development.md#testing-on-a-phone)) |

The browser tests use Brave if it is installed, otherwise set `BROWSER_PATH` to any Chromium. `WINDOW_POSITION=x,y`, in the environment or in `.env`, opens their visible windows at that screen position, for example on a second monitor. They need `ffmpeg` once, to create the test clips: `node scripts/make-test-media.mjs`.

Keys, publishing, phone testing and the code layout: [docs/development.md](./docs/development.md).

## Credits

- [Jimaku](https://jimaku.cc) hosts the Japanese subtitle files AniSub downloads.
- [kuromoji](https://github.com/takuyaa/kuromoji.js) with the IPADIC dictionary works out the readings.
- [WanaKana](https://github.com/WaniKani/WanaKana) turns readings into romaji.
- [ass-compiler](https://github.com/weizhenye/ass-compiler) and [@plussub/srt-vtt-parser](https://github.com/plussub/srt-vtt-parser) read the subtitle files.
- [fflate](https://github.com/101arrowz/fflate) unpacks zipped subtitle downloads.
- [Yomitan](https://github.com/yomidevs/yomitan) and [Jitendex](https://jitendex.org) are the recommended dictionary pop-up.
- The setup page uses colors from [Flexoki](https://stephango.com/flexoki) by Steph Ango.

## License

[GNU Affero General Public License v3.0 or later](./LICENSE). The bundled kuromoji is Apache-2.0; WanaKana, fflate, ass-compiler and @plussub/srt-vtt-parser are MIT. The IPADIC dictionary that AniSub downloads at runtime has its own license (see kuromoji's NOTICE).
