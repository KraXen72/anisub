# Setting up AniSub

AniSub adds Japanese subtitles with furigana to anime sites in Firefox for Android. Part 1 is for whoever sets up the tablet, once. Part 2 is the one page for the viewer. Part 3 is a five-minute check on the real tablet.

## Part 1: one-time setup (about 15 minutes)

You need the tablet and a Jimaku API key: sign in at [jimaku.cc](https://jimaku.cc), open **Account**, and create a key.

### 1. Firefox and the ad blocker

1. Install **Firefox** from the Play Store and open it.
2. In Firefox, open **⋮ → Add-ons → Add-ons manager**. Find **uBlock Origin** and tap **+**, then **Add**.

Anime sites are full of pop-up ads, so don't skip uBlock Origin.

### 2. AniSub

AniSub comes in two forms. Pick one.

**A. Userscript (tested on a phone):**

1. In the same Add-ons manager list, add **Violentmonkey**.

   ![Firefox asking to add Violentmonkey](docs/setup/1-violentmonkey-add.jpg)

2. Open the `anisub.user.js` link from the [latest release](https://github.com/KraXen72/anisub/releases/latest) in Firefox. Violentmonkey shows the script; tap **Install**.

   ![Violentmonkey's install page for AniSub](docs/setup/2-anisub-install.jpg)

Violentmonkey checks that link for new versions by itself.

**B. Firefox extension (one install, no Violentmonkey):** this needs AniSub to be listed on addons.mozilla.org first. Then find **AniSub** in the same Add-ons manager list and taps **+**, like the others. Opening the `.xpi` file from the release page doesn't work on Android: Firefox only downloads it. The extension has the same features. Its settings are under **Add-ons manager → AniSub → Settings**, where Violentmonkey has a menu.

If both are installed, AniSub runs once: the extension takes over and the userscript stays out of the way.

### 3. The Jimaku key

Typing a 60-character key on a tablet is slow, so send it as a link instead:

1. On your own device, make this link with your key at the end, and send it to the tablet (in a message or email):

   `https://jimaku.cc/#anisub-key=YOUR_KEY`

2. Open the link on the tablet in Firefox. A green bar says the key is saved, and you can close the tab.

   ![The green "key saved" bar on jimaku.cc](docs/setup/3-key-saved.jpg)

The key can also be typed in later: in the 字 sheet, or in Violentmonkey's menu (**AniSub: set Jimaku API key**), or on the extension's settings page.

### 4. Word look-up (optional)

**Yomitan** shows a word's meaning when the viewer taps it. Add it from the Add-ons manager like the others. Yomitan then opens its welcome page: tap **Get recommended dictionaries…** and **Download** next to **Jitendex**, a Japanese–English dictionary. The import takes about a minute. AniSub's subtitles are ordinary text, so Yomitan can read them, and it looks up the word, not the furigana over it.

### 5. Try it

Open any episode on the viewer's usual site and start playing. The first time, the furigana dictionary downloads (about 17 MB), so readings appear after about 20 seconds; later episodes are quicker.

- If the right series loads, a short message says so, for example "Japanese subs: Frieren ep 3 ✓".
- If AniSub isn't sure which series it is, it opens the 字 sheet with a search box. Pick the series once; AniSub remembers it for every later episode, also on other sites.

## Part 2: for the viewer

**Open the episode and press play.** Japanese subtitles appear at the bottom, with the readings above the kanji and the English line above them.

![Subtitles over a playing episode](docs/setup/4-subtitles.jpg)

**If something is wrong, tap 字** (top left of the video, shown together with the player's buttons):

![The 字 sheet](docs/setup/5-sheet.jpg)

- **Subtitles come too early or too late:** tap **Sync to a spoken line**, then tap the line the moment you hear it. Or use **−1s / +1s**. The next episodes keep this timing.
- **Wrong anime or wrong episode:** tap **Series** to search for the right one, or **−** / **+** next to Episode.
- **Subtitles cover something:** use **˄ / ˅** to move them, **Top / Bottom** to move them to the other end, **A− / A+** for size.

**To look up a word** (with Yomitan), tap its first character. Yomitan reads from the tapped character on, so tapping 元 in 地元 looks up only 元.

## Part 3: check on the real tablet (about 5 minutes)

Tick each line on the tablet, on the site the viewer actually uses:

1. ☐ An episode of a series never opened before shows Japanese subtitles within 30 seconds, with readings over kanji.
2. ☐ The subtitles are within half a second of the voices, or one tap on **Sync to a spoken line** fixes it.
3. ☐ Fullscreen: the subtitles stay visible, also after turning the tablet.
4. ☐ The 字 button appears when the player's controls appear, and the sheet fits on screen without cutting off buttons.
5. ☐ The next episode loads the right subtitles with no taps, and with the timing from step 2.
6. ☐ Tapping a subtitle word doesn't pause the video. With Yomitan, a tap on a word shows its meaning.
7. ☐ Turning **Subs** off in the 字 sheet brings back the site's own English subtitles.
