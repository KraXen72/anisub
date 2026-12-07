import { expect, test, type Page } from '@playwright/test';
import { seriesKey } from '../../src/jimaku/match.ts';
import { installAniSub, localDictionary } from '../harness/anisub.ts';
import { clipCue, FRIEREN_ID, jimakuMock } from '../harness/jimaku-mock.ts';

// The Firefox-extension build (dist/extension/content.js) on the fixture sites, with a stand-in `browser` API.

const SITE = 'http://127.0.0.1:8701';
const FRIEREN_KEY = seriesKey('Sousou no Frieren');

async function playUntilLine(page: Page, seconds: number) {
	const embed = () => page.frames().find((candidate) => candidate.url().includes('/embed'));
	await expect.poll(() => Boolean(embed())).toBe(true);
	const frame = embed()!;
	await frame.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 1);
	await frame.evaluate((time) => {
		const video = document.querySelector('video')!;
		video.pause();
		video.currentTime = time;
	}, seconds);
}

test('extension build: loads the episode subs with furigana and saves the series choice', async ({ page, context }) => {
	const harness = await installAniSub(context, {
		builds: ['extension'],
		values: { apiKey: 'test-key' },
		mocks: [jimakuMock(), localDictionary],
	});
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	await playUntilLine(page, 6);
	const scope = page.frameLocator('#embed');

	await expect(scope.locator('.anisub-line')).toHaveCount(1);
	await expect(scope.locator('.anisub-line rt').first()).toHaveText(/\p{Script=Hiragana}+/u, { timeout: 30_000 });
	await expect.poll(() => harness.values.get(`series:${FRIEREN_KEY}`)).toMatchObject({ entryId: FRIEREN_ID });

	// a setting changed in the sheet is saved to extension storage
	const ui = scope.locator('.anisub-root > div:last-child');
	await ui.locator('.button').click();
	await ui.locator('.sheet').getByRole('button', { name: 'Move up' }).click();
	await expect.poll(() => harness.values.get('settings')).toMatchObject({ raise: 2 });
});

test('with both the extension and the userscript installed, only the extension shows subtitles', async ({ page, context }) => {
	await installAniSub(context, {
		builds: ['userscript', 'extension'],
		values: { apiKey: 'test-key' },
		mocks: [jimakuMock(), localDictionary],
	});
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	await playUntilLine(page, 6);
	const scope = page.frameLocator('#embed');

	await expect(scope.locator('.anisub-line')).toHaveCount(1);
	expect(await scope.locator('.anisub-line').first().textContent()).toContain(clipCue(3, 0).text.slice(0, 2));
	await expect(scope.locator('.anisub-root')).toHaveCount(1);
	await expect(scope.locator('.anisub-lines')).toHaveCount(1);
});

test('the setup link saves the key, shows one banner and removes the key from the address, with both builds installed', async ({ page, context }) => {
	const harness = await installAniSub(context, { builds: ['userscript', 'extension'] });
	await context.route('https://jimaku.cc/**', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Jimaku</title><p>jimaku</p>' }),
	);
	const key = 'abcdefghijklmnopqrstuvwxyz0123456789';
	await page.goto(`https://jimaku.cc/#anisub-key=${key}`);

	await expect.poll(() => harness.values.get('apiKey')).toBe(key);
	await expect(page.locator('#anisub-key-saved')).toHaveText(/key saved/);
	await expect(page.locator('#anisub-key-saved')).toHaveCount(1);
	await expect.poll(() => page.url()).toBe('https://jimaku.cc/');
});
test('the extension options page saves the key and the setup toggles, and forgets per-series data', async ({ page }) => {
	await page.addInitScript(() => {
		const stored: Record<string, unknown> = { settings: { dropSigns: true, autoSync: true }, 'series:frieren': { entryId: 1 }, apiKey: 'old-key' };
		Object.assign(window, {
			stored,
			browser: {
				storage: {
					local: {
						get: async () => structuredClone(stored),
						set: async (items: Record<string, unknown>) => Object.assign(stored, structuredClone(items)),
						remove: async (key: string) => delete stored[key],
					},
					onChanged: { addListener: () => {} },
				},
			},
		});
	});
	page.on('dialog', (dialog) => dialog.accept());
	await page.goto(new URL('../../dist/extension/options.html', import.meta.url).href);
	const stored = () => page.evaluate(() => (window as unknown as { stored: Record<string, unknown> }).stored);

	await expect(page.locator('#key')).toHaveValue('old-key');
	await page.locator('#key').fill('  new-key-1234567890  ');
	await page.getByRole('button', { name: 'Save key' }).click();
	await expect.poll(async () => (await stored()).apiKey).toBe('new-key-1234567890');

	await page.getByLabel(/auto-sync/i).uncheck();
	await expect.poll(async () => (await stored()).settings).toMatchObject({ autoSync: false, dropSigns: true });

	await page.getByRole('button', { name: /Forget saved series/ }).click();
	await expect.poll(async () => 'series:frieren' in (await stored())).toBe(false);
	expect((await stored()).apiKey).toBe('new-key-1234567890');
});