/**
 * Steps the phone checks share: open an episode in portrait, find its player frame, go fullscreen with the
 * player's own button and turn to landscape.
 */
import { adb, attach, openUrl, requireFirefoxInFront, tap, tapElement } from './firefox-android.mjs';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// a tap on many players' video toggles playback; resume afterwards
export const PLAY = `await document.querySelector('video').play();`;

const FULLSCREEN_BUTTONS = [
	'.art-control-fullscreen',
	'.vjs-fullscreen-control',
	'.vjs-mob-fs',
	'vm-fullscreen-control',
	'.media-button--fullscreen',
	'media-fullscreen-button',
	'.shaka-fullscreen-button',
	'.plyr__control[data-plyr=fullscreen]',
	'.jw-icon-fullscreen',
];

/** Turn the phone to portrait (`0`) or landscape (`1`) and keep it there until the script exits. */
export function rotate(rotation) {
	adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
	adb('shell', 'settings', 'put', 'system', 'user_rotation', String(rotation));
}

let restoreRegistered = false;

/**
 * Open the episode in portrait and wait until its player frame exists. With `reuse`, check the tab already
 * showing the URL, e.g. one past a Cloudflare check.
 */
export async function openEpisode(url, framePart, { reuse = false } = {}) {
	rotate(0);
	// back to the phone's normal auto-rotate however the script ends
	if (!restoreRegistered) process.on('exit', () => adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1'));
	restoreRegistered = true;

	if (!reuse) await openUrl(url);
	for (let attempt = 0; attempt < 25; attempt++) {
		await sleep(1500);
		// the new tab can take a moment to come to the front
		if (attempt > 2) requireFirefoxInFront();
		const candidate = await attach(new URL(url).pathname).catch(() => undefined);
		if (!candidate) continue;
		if (candidate.frames.some((target) => target.url.includes(framePart))) {
			return { session: candidate, player: candidate.frame(framePart) };
		}
		candidate.close();
	}
	throw new Error(`no frame with ${framePart} in its URL after opening ${url}`);
}

/** Wait for AniSub's overlay, then play muted from `seconds`, with the player scrolled into view. */
export async function playFrom({ session, player }, framePart, seconds) {
	await player.evaluate(`for (let i = 0; i < 150 && !document.querySelector('.anisub-root'); i++) await new Promise((r) => setTimeout(r, 200));`);
	await player.evaluate(`const video = document.querySelector('video'); video.muted = true; video.currentTime = ${Number(seconds)}; await video.play();`);
	await session.frame().evaluate(`[...document.querySelectorAll('iframe')].find((frame) => frame.src.includes(${JSON.stringify(framePart)}))?.scrollIntoView({ block: 'center' })`);
	await sleep(600);
}

/**
 * Tap the player's fullscreen button until the page is fullscreen. The button only shows with the player's
 * controls, and a tap on the video may hide them instead of showing them, so this alternates both taps.
 */
export async function enterFullscreen({ session, player }) {
	const isFullscreen = () => session.frame().evaluate('return Boolean(document.fullscreenElement)');
	for (let attempt = 0; attempt < 4 && !(await isFullscreen()); attempt++) {
		// players often keep a hidden desktop button next to the mobile one: take the first that is on screen
		const button = await player.evaluate(`return ${JSON.stringify(FULLSCREEN_BUTTONS)}.find((selector) => {
			const element = document.querySelector(selector);
			const box = element?.getBoundingClientRect();
			return box && box.width > 0 && getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).opacity !== '0';
		}) ?? null`);
		if (button) await tapElement(player, button);
		else await tapElement(player, 'video');
		await sleep(1200);
		await player.evaluate(PLAY);
	}
	return isFullscreen();
}

/**
 * Wait until AniSub shows a Japanese line containing a kanji word, then pause so the line stays on screen.
 * Returns the word, or null when none shows within 30 s.
 */
export async function pauseOnKanjiWord(player) {
	return player.evaluate(`
		for (let i = 0; i < 150; i++) {
			const word = [...document.querySelectorAll('.anisub-line ruby')].find((ruby) => /[\\u4e00-\\u9fff]/.test(ruby.firstChild.textContent));
			if (word) {
				document.querySelector('video').pause();
				return word.firstChild.textContent;
			}
			await new Promise((r) => setTimeout(r, 200));
		}
		return null;`);
}

/**
 * Tap the first character of a word in AniSub's line. Yomitan looks up the text from the tapped character on,
 * so a tap on the second character of 地元 would look up 元.
 */
export async function tapWordStart(player, word) {
	const point = await player.evaluate(`
		const ruby = [...document.querySelectorAll('.anisub-line ruby')].find((candidate) => candidate.firstChild.textContent === ${JSON.stringify(word)});
		const range = document.createRange();
		range.setStart(ruby.firstChild, 0);
		range.setEnd(ruby.firstChild, 1);
		const box = range.getBoundingClientRect();
		const scale = window.devicePixelRatio;
		return {
			x: Math.round((window.mozInnerScreenX + box.left + box.width / 2) * scale),
			y: Math.round((window.mozInnerScreenY + box.top + box.height / 2) * scale),
		};`);
	tap(point.x, point.y);
	return point;
}
