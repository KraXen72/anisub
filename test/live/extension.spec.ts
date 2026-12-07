/**
 * The real Chromium extension build (dist/extension-chromium) loaded into the desktop browser, on a real site
 * with the real Jimaku API: sets the key on the options page, then plays an episode until a Japanese line shows.
 *
 * Needs JIMAKU_API_KEY (environment or .env) and `pnpm build:extension` first.
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Frame, type Page } from '@playwright/test';

const EXTENSION_DIR = fileURLToPath(new URL('../../dist/extension-chromium', import.meta.url));
const BRAVE = 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const EPISODE = 'https://anipm.pk/anime/jujutsu-kaisen-2nd-season-6542-vizctt?ep=e1.k3ILst5QD4RCs7ZAdbUvxWRVivb9VFXskb0E0xROyI2QjA';

function apiKey(): string | undefined {
	if (process.env.JIMAKU_API_KEY) return process.env.JIMAKU_API_KEY;
	const envFile = new URL('../../.env', import.meta.url);
	if (!existsSync(envFile)) return undefined;
	return /^JIMAKU_API_KEY=(.+)$/m.exec(readFileSync(envFile, 'utf8'))?.[1]?.trim();
}

const key = apiKey();
test.skip(!key, 'set JIMAKU_API_KEY to run the live-site tests');
test.skip(!existsSync(join(EXTENSION_DIR, 'manifest.json')), 'run pnpm build:extension first');
test.setTimeout(180_000);

/** A fresh browser profile with only AniSub's extension loaded. Extensions need a headed browser. */
async function launchWithExtension(): Promise<BrowserContext> {
	return chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'anisub-extension-')), {
		executablePath: process.env.BROWSER_PATH ?? (existsSync(BRAVE) ? BRAVE : undefined),
		headless: false,
		viewport: { width: 1280, height: 800 },
		args: [
			`--disable-extensions-except=${EXTENSION_DIR}`,
			`--load-extension=${EXTENSION_DIR}`,
			'--mute-audio',
			'--autoplay-policy=no-user-gesture-required',
			...(process.env.WINDOW_POSITION ? [`--window-position=${process.env.WINDOW_POSITION}`] : []),
		],
	});
}

/** The extension's id, from its background service worker's address. */
async function extensionId(context: BrowserContext): Promise<string> {
	const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
	return new URL(worker.url()).host;
}

async function saveKeyOnOptionsPage(page: Page, id: string) {
	await page.goto(`chrome-extension://${id}/options.html`);
	await page.locator('#key').fill(key!);
	await page.locator('#save-key').click();
	await expect(page.locator('#key-status')).toHaveText('Saved');
}

async function videoFrame(page: Page): Promise<Frame> {
	await expect
		.poll(async () => {
			for (const frame of page.frames()) {
				const playable = await frame.evaluate(() => [...document.querySelectorAll('video')].some((video) => video.duration > 60)).catch(() => false);
				if (playable) return frame.url();
			}
			return '';
		}, { timeout: 60_000, message: 'an episode video on the page' })
		.not.toBe('');
	const frames = page.frames();
	for (const frame of frames) {
		if (await frame.evaluate(() => [...document.querySelectorAll('video')].some((video) => video.duration > 60)).catch(() => false)) return frame;
	}
	throw new Error('the video frame went away');
}

test('Chromium extension: key on the options page, then Japanese lines with furigana on a real site', async () => {
	const context = await launchWithExtension();
	try {
		const page = context.pages()[0] ?? (await context.newPage());
		context.on('page', (popup) => {
			if (popup !== page) void popup.close().catch(() => {});
		});
		await saveKeyOnOptionsPage(page, await extensionId(context));

		await page.goto(EPISODE, { waitUntil: 'domcontentloaded', timeout: 60_000 });
		await page.locator('.player-resume__go').click({ timeout: 10_000 }).catch(() => {});
		const frame = await videoFrame(page);
		await frame.evaluate(() => {
			const video = [...document.querySelectorAll('video')].find((candidate) => candidate.duration > 60)!;
			video.muted = true;
			video.currentTime = 150;
			void video.play().catch(() => {});
		});

		// the furigana dictionary comes through the background script as base64 in Chromium
		const furigana = () => frame.evaluate(() => document.querySelector('.anisub-line rt')?.textContent ?? '');
		await expect.poll(furigana, { timeout: 90_000, message: 'a reading over a Japanese line' }).not.toBe('');
		const line = await frame.evaluate(() => document.querySelector('.anisub-line')?.textContent ?? '');
		expect(line).toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/);
		expect(await frame.evaluate(() => document.querySelector('.anisub-status')?.textContent ?? '')).toBe('');

		// Playwright evaluates in the page's world, where the fullscreen patch has to be
		const patched = await frame.evaluate(() => Boolean((HTMLVideoElement.prototype as unknown as Record<string, unknown>).__anisubFullscreenPatched));
		expect(patched, 'fullscreen patch installed in the page world').toBe(true);
	} finally {
		await context.close();
	}
});
