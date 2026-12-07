/**
 * Checks AniSub on the phone: opens an episode in Firefox, plays it from a given time, goes
 * fullscreen in landscape, then measures the subtitle block and the 字 sheet and saves screenshots.
 *
 *   node test/device/check-player.mjs <episode URL> <player frame URL part> <seconds> [out dir]
 *   node test/device/check-player.mjs "https://reanime.cz/watch/hotel-inhumans-season-2-33x8zs?ep=1" flixcloud 388
 *
 * REUSE_TAB=1 uses the tab already showing the URL instead of opening a new one.
 */
import { mkdirSync } from 'node:fs';
import { adb, attach, openUrl, PAUSE, requireFirefoxInFront, screenshot, tapElement } from './firefox-android.mjs';

const [url, framePart, seconds = '0', outDir = '_artifacts/phone'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// a tap on many players' video toggles playback; resume afterwards
const PLAY = `await document.querySelector('video').play();`;

const UI_BUTTON = "js:document.querySelector('.anisub-root > div:last-child').shadowRoot.querySelector('.button')";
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

/** Where the subtitle lines sit and whether each Japanese line stayed on one line. */
const MEASURE_LINES = `
	const block = document.querySelector('.anisub-lines');
	const video = document.querySelector('video');
	if (!block || !video) return null;
	const box = block.getBoundingClientRect();
	// the overlay root covers the picture (without letterbox bars)
	const picture = block.parentElement.getBoundingClientRect();
	const japanese = [...block.querySelectorAll('.anisub-line')].map((line) => {
		const lineBox = line.getBoundingClientRect();
		const fontSize = parseFloat(getComputedStyle(line).fontSize);
		return { text: line.textContent, height: Math.round(lineBox.height), fontSize: Math.round(fontSize), oneLine: lineBox.height < fontSize * 2.4 };
	});
	return {
		time: Math.round(video.currentTime * 10) / 10,
		fullscreen: Boolean(document.fullscreenElement),
		overlays: document.querySelectorAll('.anisub-root').length,
		extensionPresent: document.documentElement.hasAttribute('data-anisub-extension'),
		message: document.querySelector('.anisub-status')?.textContent || undefined,
		classes: block.className,
		blockBottomAbovePicture: Math.round(picture.bottom - box.bottom),
		controlsOverlap: block.parentElement.style.getPropertyValue('--anisub-controls'),
		pictureHeight: Math.round(picture.height),
		blockWidthShare: Math.round((box.width / picture.width) * 100) / 100,
		english: [...block.querySelectorAll('.anisub-english')].map((line) => line.textContent),
		japanese,
	};`;

const MEASURE_SHEET = `
	const host = document.querySelector('.anisub-root > div:last-child');
	const sheet = host.shadowRoot.querySelector('.sheet');
	const box = sheet.getBoundingClientRect();
	const sticking = [...sheet.querySelectorAll('button')]
		.filter((button) => button.getBoundingClientRect().right > box.right + 1)
		.map((button) => button.textContent);
	return {
		open: !sheet.hidden,
		width: Math.round(box.width),
		height: Math.round(box.height),
		scrolls: sheet.scrollHeight > sheet.clientHeight,
		buttonsPastRightEdge: sticking,
	};`;

/** Open the episode in portrait and wait until its player frame exists. */
async function openEpisode() {
	adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
	// back to the phone's normal auto-rotate however this script ends
	process.on('exit', () => adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1'));
	adb('shell', 'settings', 'put', 'system', 'user_rotation', '0');
	// REUSE_TAB=1 checks a tab that is already open, e.g. one past a Cloudflare check
	if (!process.env.REUSE_TAB) await openUrl(url);
	for (let attempt = 0; attempt < 20; attempt++) {
		await sleep(1500);
		// the new tab can take a moment to come to the front
		if (attempt > 2) requireFirefoxInFront();
		const candidate = await attach(new URL(url).pathname).catch(() => undefined);
		if (!candidate) continue;
		if (candidate.frames.some((target) => target.url.includes(framePart))) return candidate;
		candidate.close();
	}
	throw new Error(`no frame with ${framePart} in its URL after opening ${url}`);
}

/**
 * Tap the player's fullscreen button until the page is fullscreen. The button only shows with the player's
 * controls, and a tap on the video may hide them instead of showing them, so this alternates both taps.
 */
async function enterFullscreen() {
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

const session = await openEpisode();
const player = session.frame(framePart);
try {
	// wait for AniSub's overlay, then play from the requested time
	await player.evaluate(`for (let i = 0; i < 100 && !document.querySelector('.anisub-root'); i++) await new Promise((r) => setTimeout(r, 200));`);
	await player.evaluate(`const video = document.querySelector('video'); video.muted = true; video.currentTime = ${Number(seconds)}; await video.play();`);
	await sleep(500);

	// in portrait the player is on screen: a real tap shows its controls, and the fullscreen button needs a user gesture
	await session.frame().evaluate(`[...document.querySelectorAll('iframe')].find((frame) => frame.src.includes(${JSON.stringify(framePart)}))?.scrollIntoView({ block: 'center' })`);
	await sleep(600);
	console.log('fullscreen:', await enterFullscreen());
	adb('shell', 'settings', 'put', 'system', 'user_rotation', '1');
	await sleep(5000);
	await player.evaluate(PLAY);

	await tapElement(player, 'video');
	await player.evaluate(PLAY);
	await sleep(600);
	console.log('controls shown:', JSON.stringify(await player.evaluate(MEASURE_LINES)));
	console.log(screenshot(`${outDir}/check-controls.png`));

	await sleep(4000);
	console.log('controls hidden:', JSON.stringify(await player.evaluate(MEASURE_LINES)));
	console.log(screenshot(`${outDir}/check-playing.png`));

	await tapElement(player, 'video');
	await sleep(300);
	await tapElement(player, UI_BUTTON);
	await sleep(800);
	console.log('sheet:', JSON.stringify(await player.evaluate(MEASURE_SHEET)));
	console.log(screenshot(`${outDir}/check-sheet.png`));
} finally {
	// close the sheet, so later taps on the video reach the player
	await player.evaluate(`document.querySelector('.anisub-root > div:last-child')?.shadowRoot.querySelector('.sheet:not([hidden]) [aria-label=Close]')?.click();`).catch(() => {});
	// leave nothing playing that could pop up as picture-in-picture later
	await Promise.race([player.evaluate(PAUSE).catch(() => {}), sleep(5000)]);
	session.close();
}
// open debugger sockets and timers would keep Node running
process.exit(0);
