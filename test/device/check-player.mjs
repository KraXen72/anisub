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
import { PAUSE, screenshot, tapElement } from './firefox-android.mjs';
import { enterFullscreen, openEpisode, PLAY, playFrom, rotate, sleep } from './player.mjs';

const [url, framePart, seconds = '0', outDir = '_artifacts/phone'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });

const UI_BUTTON = "js:document.querySelector('.anisub-root > div:last-child').shadowRoot.querySelector('.button')";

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

const episode = await openEpisode(url, framePart, { reuse: Boolean(process.env.REUSE_TAB) });
const { session, player } = episode;
try {
	// in portrait the player is on screen: a real tap shows its controls, and the fullscreen button needs a user gesture
	await playFrom(episode, framePart, seconds);
	console.log('fullscreen:', await enterFullscreen(episode));
	rotate(1);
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
