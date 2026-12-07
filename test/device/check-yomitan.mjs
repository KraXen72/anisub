/**
 * Checks Yomitan look-ups on AniSub's subtitles on the phone: pauses on a line with a kanji word and taps the
 * word's first character, first inline in portrait, then fullscreen in landscape. Yomitan draws its popup in
 * a closed shadow root that page scripts can't read, so the screenshots are the result. The page reloads at
 * the end, which closes the popup.
 *
 *   node test/device/check-yomitan.mjs <episode URL> <player frame URL part> <seconds> [out dir]
 *
 * Needs Yomitan installed in Firefox with a dictionary. REUSE_TAB=1 uses the tab already showing the URL.
 */
import { mkdirSync } from 'node:fs';
import { PAUSE, screenshot } from './firefox-android.mjs';
import { enterFullscreen, openEpisode, PLAY, playFrom, pauseOnKanjiWord, rotate, sleep, tapWordStart } from './player.mjs';

const [url, framePart, seconds = '0', outDir = '_artifacts/phone'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });

/** Pause on a kanji word, tap it and save a screenshot of whatever Yomitan shows. */
async function lookUpWord(player, name) {
	const word = await pauseOnKanjiWord(player);
	if (!word) throw new Error('no Japanese line with a kanji word showed within 30 s');
	// let the player's controls fade, so the tap reaches the subtitle line
	await sleep(3500);
	await tapWordStart(player, word);
	await sleep(2500);
	console.log(`${name}: tapped ${word}`, screenshot(`${outDir}/yomitan-${name}.png`));
}

const episode = await openEpisode(url, framePart, { reuse: Boolean(process.env.REUSE_TAB) });
const { session, player } = episode;
try {
	await playFrom(episode, framePart, seconds);
	await lookUpWord(player, 'inline');

	await player.evaluate(PLAY);
	console.log('fullscreen:', await enterFullscreen(episode));
	rotate(1);
	await sleep(4000);
	await player.evaluate(PLAY);
	await lookUpWord(player, 'fullscreen');
} finally {
	await Promise.race([player.evaluate(PAUSE).catch(() => {}), sleep(5000)]);
	// Yomitan's popup stays open, ignores Escape and turns into an empty white box after rotating:
	// reloading the page is the dependable way to remove it
	await session.frame().evaluate('setTimeout(() => location.reload(), 0);').catch(() => {});
	rotate(0);
	session.close();
}
process.exit(0);
