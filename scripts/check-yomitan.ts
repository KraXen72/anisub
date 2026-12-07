/**
 * Check that Yomitan looks up words on AniSub's furigana line: the word under the pointer, not its reading.
 *
 * Needs an unpacked Yomitan Chrome build and a JMdict dictionary zip from
 * https://github.com/yomidevs/yomitan/releases and https://github.com/yomidevs/jmdict-yomitan/releases:
 *   YOMITAN_DIR=C:/Sandbox/yomitan/ext YOMITAN_DICTIONARY=C:/Sandbox/yomitan/JMdict_english_without_proper_names.zip \
 *   node scripts/check-yomitan.ts
 * The fixture server must be running (pnpm serve) and the script built (pnpm build).
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { installAniSub, localDictionary } from '../test/harness/anisub.ts';
import { jimakuMock } from '../test/harness/jimaku-mock.ts';

const extension = process.env.YOMITAN_DIR;
const dictionary = process.env.YOMITAN_DICTIONARY;
if (!extension || !dictionary) throw new Error('set YOMITAN_DIR and YOMITAN_DICTIONARY');

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'anisub-yomitan-')), {
	executablePath: process.env.BROWSER_PATH,
	headless: false,
	args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--mute-audio'],
	viewport: { width: 1280, height: 800 },
});

// the extension's id comes from its service worker URL
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
const extensionId = new URL(worker.url()).host;

const settings = await context.newPage();
await settings.goto(`chrome-extension://${extensionId}/settings.html`);
await settings.locator('#dictionary-import-file-input').setInputFiles(dictionary);
console.log('importing dictionary…');
await settings.waitForFunction(() => /JMdict/i.test(document.querySelector('#dictionary-list')?.textContent ?? ''), null, { timeout: 300_000 });
console.log('dictionary imported');

await installAniSub(context, { values: { apiKey: 'test-key' }, mocks: [jimakuMock(), localDictionary] });
const page = await context.newPage();
await page.goto('http://127.0.0.1:8701/site/bare?ep=3');
await page.waitForFunction(() => (document.querySelector('video')?.duration ?? 0) > 60);
await page.evaluate(() => {
	const video = document.querySelector('video')!;
	video.pause();
	video.currentTime = 6;
});
await page.waitForSelector('.anisub-line rt', { timeout: 60_000 });

const results: Record<string, string> = {};
for (const word of ['魔法', '旅', '続']) {
	// hover the middle of the kanji with Shift held, Yomitan's default scan key on desktop
	const box = await page.evaluate((text) => {
		const line = document.querySelector('.anisub-line')!;
		const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const index = node.textContent!.indexOf(text[0]);
			if (index < 0 || node.parentElement!.tagName === 'RT') continue;
			const range = document.createRange();
			range.setStart(node, index);
			range.setEnd(node, index + 1);
			const rect = range.getBoundingClientRect();
			return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
		}
		return null;
	}, word);
	if (!box) throw new Error(`${word} not on the line`);

	await page.mouse.move(box.x - 30, box.y);
	await page.keyboard.down('Shift');
	await page.mouse.move(box.x, box.y, { steps: 4 });
	// the popup is an extension iframe; wait until it shows a new headword
	const previous = Object.values(results).at(-1);
	let headword = '(no popup)';
	for (let attempt = 0; attempt < 20; attempt++) {
		await page.waitForTimeout(500);
		const popup = page.frames().find((frame) => frame.url().includes('popup.html'));
		const text = await popup?.evaluate(() => document.querySelector('.headword-term')?.textContent ?? '').catch(() => '');
		if (text && text !== previous) {
			headword = text;
			break;
		}
	}
	await page.keyboard.up('Shift');
	results[word] = headword;
	await page.mouse.move(5, 5);
	await page.waitForTimeout(500);
}

console.log(JSON.stringify(results, null, 1));
await page.screenshot({ path: '_artifacts/yomitan.png' });
await context.close();
