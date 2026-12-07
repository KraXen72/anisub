import { expect, test, type Page } from '@playwright/test';
import { installAniSub, localDictionary } from '../harness/anisub.ts';
import { jimakuMock } from '../harness/jimaku-mock.ts';

const SITE = 'http://127.0.0.1:8701';

// Screens the sheet must fit: phone sizes from a Galaxy A55 (411 × 891 CSS px), tablet from an 11" Android tablet.
const SCREENS = [
	{ name: 'phone portrait, inline player', width: 411, height: 891, fullscreen: false, fitsWithoutScrolling: false },
	{ name: 'phone landscape, fullscreen', width: 891, height: 411, fullscreen: true, fitsWithoutScrolling: true },
	{ name: 'tablet landscape, fullscreen', width: 1280, height: 800, fullscreen: true, fitsWithoutScrolling: true },
	{ name: 'tablet portrait, inline player', width: 800, height: 1280, fullscreen: false, fitsWithoutScrolling: true },
];

/** Make the player fill the window, as the site's fullscreen button would. */
async function fillWindow(page: Page) {
	await page.addStyleTag({
		content: '.player { position: fixed !important; inset: 0; z-index: 10; aspect-ratio: auto !important; }',
	});
}

for (const screen of SCREENS) {
	test(`sheet layout: ${screen.name}`, async ({ browser }, testInfo) => {
		const context = await browser.newContext({
			viewport: { width: screen.width, height: screen.height },
			hasTouch: true,
			isMobile: true,
		});
		await installAniSub(context, { values: { apiKey: 'test-key' }, mocks: [jimakuMock(), localDictionary] });
		const page = await context.newPage();
		await page.goto(`${SITE}/site/bare?ep=3`);
		if (screen.fullscreen) await fillWindow(page);

		const ui = page.locator('.anisub-root > div:last-child');
		await expect(ui.locator('.button')).toBeAttached();
		await page.waitForFunction(() => (document.querySelector('video')?.duration ?? 0) > 60);
		await page.evaluate(() => document.querySelector('video')!.pause());
		await ui.locator('.button').click();
		const sheet = ui.locator('.sheet');
		await expect(sheet).toContainText('loaded');

		// kept in test-results/ for a look at the layout
		const screenshot = await page.screenshot({ path: testInfo.outputPath('sheet.png') });
		await testInfo.attach(screen.name, { body: screenshot, contentType: 'image/png' });

		const layout = await sheet.evaluate((element) => {
			const box = element.getBoundingClientRect();
			const video = document.querySelector('video')!.getBoundingClientRect();
			const buttons = [...element.querySelectorAll('button')].map((button) => button.getBoundingClientRect());
			return {
				inside: box.left >= video.left - 1 && box.right <= video.right + 1 && box.bottom <= video.bottom + 1,
				horizontalOverflow: element.scrollWidth > element.clientWidth,
				verticalOverflow: element.scrollHeight > element.clientHeight,
				smallestButton: Math.min(...buttons.map((button) => button.height)),
				buttonsOutside: buttons.filter((button) => button.right > box.right + 1).length,
			};
		});
		expect(layout.inside).toBe(true);
		expect(layout.horizontalOverflow).toBe(false);
		expect(layout.buttonsOutside).toBe(0);
		expect(layout.smallestButton).toBeGreaterThanOrEqual(36);
		if (screen.fitsWithoutScrolling) expect(layout.verticalOverflow).toBe(false);
		await context.close();
	});
}
