import { expect, test, type BrowserContext, type Frame, type FrameLocator, type Page } from '@playwright/test';
import { seriesKey } from '../../src/jimaku/match.ts';
import { installAniSub, localDictionary, type Mock } from '../harness/anisub.ts';
import { clipCue, FRIEREN_ID, jimakuMock } from '../harness/jimaku-mock.ts';

const SITE = 'http://127.0.0.1:8701';
const OTHER_SITE = 'http://localhost:8701';
const FRIEREN_KEY = seriesKey('Sousou no Frieren');

type Setup = { values?: Record<string, unknown>; mocks?: Mock[]; apiKey?: string | null };

async function setup(context: BrowserContext, { values = {}, mocks, apiKey = 'test-key' }: Setup = {}) {
	const jimaku = jimakuMock();
	const initial = apiKey === null ? values : { apiKey, ...values };
	const harness = await installAniSub(context, { values: initial, mocks: mocks ?? [jimaku, localDictionary] });
	return { harness, jimaku };
}

/** The frame holding the player (the cross-origin embed, or the page itself). */
async function playerFrame(page: Page): Promise<Frame> {
	await expect.poll(() => page.frames().some((frame) => frame.url().includes('/embed') || frame === page.mainFrame())).toBe(true);
	return page.frames().find((frame) => frame.url().includes('/embed')) ?? page.mainFrame();
}

function frameLocator(page: Page, embedded: boolean): FrameLocator | Page {
	return embedded ? page.frameLocator('#embed') : page;
}

/** Jump to a time and pause there, so the expected line stays put while the test checks it. */
async function seek(frame: Frame, seconds: number) {
	await frame.waitForFunction(() => {
		const video = document.querySelector('video');
		return video && video.readyState >= 1 && video.duration > 60;
	});
	await frame.evaluate((time) => {
		const video = document.querySelector('video')!;
		video.pause();
		video.currentTime = time;
	}, seconds);
}

/** Text of the shown Japanese line without furigana readings. */
async function lineText(scope: FrameLocator | Page) {
	return scope.locator('.anisub-line').first().evaluate((line) => {
		const clone = line.cloneNode(true) as HTMLElement;
		for (const reading of clone.querySelectorAll('rt, rp')) reading.remove();
		return clone.textContent;
	});
}

test('cross-origin embed: loads the episode subs with no taps and adds furigana', async ({ page, context }) => {
	const { harness, jimaku } = await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);

	await seek(frame, 6);
	await expect(scope.locator('.anisub-line')).toHaveCount(1);
	expect(await lineText(scope)).toBe(clipCue(3, 0).text);

	// furigana arrives once the dictionary is built
	await expect(scope.locator('.anisub-line rt').first()).toHaveText(/\p{Script=Hiragana}+/u, { timeout: 30_000 });
	const readings = await scope.locator('.anisub-line ruby').allTextContents();
	expect(readings.join(' ')).toContain('魔法使(まほうつか)');

	await expect(scope.locator('.anisub-root')).toBeVisible();
	await expect.poll(() => harness.values.get(`series:${FRIEREN_KEY}`)).toMatchObject({ entryId: FRIEREN_ID });
	expect(jimaku.calls.some((url) => url.includes('/files?episode=3'))).toBe(true);

	// first visit of a series shows one toast
	await expect(ui(scope).locator('.toast')).toHaveText('Japanese subs: Sousou no Frieren ep 3 ✓ (tap 字 to change)');
});

test('the Japanese line follows seeks backwards and forwards', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);

	for (const [seconds, index] of [[42, 6], [12, 1], [97, 15]] as const) {
		await seek(frame, seconds);
		await expect.poll(() => lineText(scope)).toBe(clipCue(3, index).text);
	}
	await seek(frame, 3);
	await expect(scope.locator('.anisub-line')).toHaveCount(0);
});

test('next episode on a different site reuses the series with no search and no prompt', async ({ page, context }) => {
	const { jimaku } = await setup(context, {
		values: { [`series:${FRIEREN_KEY}`]: { entryId: FRIEREN_ID, entryName: 'Sousou no Frieren' }, [`greeted:${FRIEREN_KEY}`]: true },
	});
	await page.goto(`${OTHER_SITE}/site/title?t=${encodeURIComponent('Sousou no Frieren - 第4話 | OtherSite')}`);
	const frame = page.mainFrame();

	await seek(frame, 6);
	await expect.poll(() => lineText(page)).toBe(clipCue(4, 0).text);
	expect(jimaku.calls.filter((url) => url.includes('/search'))).toEqual([]);
	expect(jimaku.calls.some((url) => url.includes('/files?episode=4'))).toBe(true);
});

for (const player of ['videojs', 'plyr', 'artplayer', 'hls'] as const) {
	test(`${player}: overlay sits over the video, inline and in container fullscreen`, async ({ page, context }) => {
		await setup(context);
		await page.goto(`${SITE}/site/iframe?player=${player}&ep=3`);
		const frame = await playerFrame(page);
		const scope = frameLocator(page, true);

		await seek(frame, 6);
		await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);
		await expectOverlayOverVideo(frame);

		// fullscreen the player's container the way the player library itself does
		await frame.evaluate(async (name) => {
			const player = document.querySelector<HTMLElement>('.video-js, .plyr, .art-video-player, #player')!;
			void name;
			await player.requestFullscreen();
		}, player).catch(async () => {
			await scope.locator('.video-js, .plyr, .art-video-player, #player').first().dblclick();
		});
		await expect.poll(() => frame.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
		await expect.poll(() => frame.evaluate(() => document.fullscreenElement?.contains(document.querySelector('.anisub-root')))).toBe(true);
		await expectOverlayOverVideo(frame);
	});
}

/** The overlay covers the visible picture (the video box minus letterbox bars) and the line is inside it. */
async function expectOverlayOverVideo(frame: Frame) {
	await expect
		.poll(() =>
			frame.evaluate(() => {
				const element = document.querySelector('video')!;
				const box = element.getBoundingClientRect();
				const scale = Math.min(box.width / element.videoWidth, box.height / element.videoHeight);
				const picture = {
					left: box.left + (box.width - element.videoWidth * scale) / 2,
					top: box.top + (box.height - element.videoHeight * scale) / 2,
					width: element.videoWidth * scale,
					height: element.videoHeight * scale,
				};
				const overlay = document.querySelector('.anisub-root')!.getBoundingClientRect();
				const line = document.querySelector('.anisub-line')?.getBoundingClientRect();
				const near = (a: number, b: number) => Math.abs(a - b) < 2;
				const aligned =
					near(picture.left, overlay.left) && near(picture.top, overlay.top) && near(picture.width, overlay.width) && near(picture.height, overlay.height);
				const lineInside = Boolean(line) && line!.top >= picture.top && line!.bottom <= picture.top + picture.height;
				return aligned && lineInside;
			}),
		)
		.toBe(true);
}

for (const target of ['container', 'video'] as const) {
	test(`fullscreen on the ${target}: the line stays visible`, async ({ page, context }) => {
		await setup(context);
		await page.goto(`${SITE}/site/iframe?player=native&fs=${target}&ep=3`);
		const frame = await playerFrame(page);
		const scope = frameLocator(page, true);
		await seek(frame, 6);
		await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);

		await scope.locator('#fs').click();
		await expect.poll(() => frame.evaluate(() => document.fullscreenElement?.tagName)).toBe('DIV');
		await expect.poll(() => frame.evaluate(() => document.fullscreenElement!.contains(document.querySelector('.anisub-line')))).toBe(true);
		await expectOverlayOverVideo(frame);

		await frame.evaluate(() => document.exitFullscreen());
		await expect.poll(() => frame.evaluate(() => document.querySelector('.anisub-root')?.parentElement === document.body)).toBe(true);
	});
}

test('same-origin page with the video fullscreened directly', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/bare?fs=video&ep=3`);
	await seek(page.mainFrame(), 6);
	await expect.poll(() => lineText(page)).toBe(clipCue(3, 0).text);
	await page.locator('#fs').click();
	await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('player');
	await expect(page.locator('#player .anisub-line')).toHaveCount(1);
});

test('site English track: shown above the Japanese in one block, timing corrected, native rendering hidden', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&track=1&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);

	// the English track runs 2 s earlier than the Japanese file, so at 4 s the first JP line is due
	await seek(frame, 4);
	await expect.poll(() => lineText(scope), { timeout: 20_000 }).toBe(clipCue(3, 0).text);
	await expect(scope.locator('.anisub-english')).toHaveText('English line 0');
	const order = await frame.evaluate(() => [...document.querySelector('.anisub-lines')!.children].map((row) => row.className));
	expect(order).toEqual(['anisub-english', 'anisub-line']);
	expect(await frame.evaluate(() => document.documentElement.classList.contains('anisub-hide-site-subs'))).toBe(true);

	await openSheet(scope);
	await expect(sheet(scope)).toContainText('+2.00s');

	// turning the English row off gives the site its own subtitles back
	await sheet(scope).getByRole('button', { name: 'English' }).click();
	await expect(scope.locator('.anisub-english')).toHaveCount(0);
	expect(await frame.evaluate(() => document.documentElement.classList.contains('anisub-hide-site-subs'))).toBe(false);
});

test('ArtPlayer with its own subtitle layer: the layer is hidden while AniSub shows the English line', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/iframe?player=artplayer&track=1&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 4);
	await expect(scope.locator('.anisub-english')).toHaveText('English line 0', { timeout: 20_000 });
	await expect(scope.locator('.art-subtitle')).toBeHidden();
});

test('ArtPlayer given its subtitles as a blob: the English line is read from its metadata text track', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/iframe?player=artplayer&blob=1&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 4);
	await expect(scope.locator('.anisub-english')).toHaveText('English line 0', { timeout: 20_000 });
	await expect(scope.locator('.art-subtitle')).toBeHidden();
});

test('a player that loads a signs-only English file before the full one: the full English file replaces it', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&signs=1&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 4);
	await expect(scope.locator('.anisub-english')).toHaveText('English line 0', { timeout: 30_000 });
});

test('a site whose subtitle file needs its session cookie: the English line still loads', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/session?ep=3`);
	await seek(page.mainFrame(), 4);
	await expect(page.locator('.anisub-english')).toHaveText('English line 0', { timeout: 30_000 });
});

test('tapping the video outside the subtitle text still reaches the player', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 6);
	await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);
	await frame.evaluate(() => {
		const video = document.querySelector('video')!;
		video.controls = false;
		video.addEventListener('click', () => (video.paused ? video.play() : video.pause()));
		void video.play();
	});

	// tap the middle of the video, well away from the subtitle block and the 字 button
	const box = (await scope.locator('video').boundingBox())!;
	await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.45);
	await expect.poll(() => frame.evaluate(() => document.querySelector('video')!.paused)).toBe(true);
	await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.45);
	await expect.poll(() => frame.evaluate(() => document.querySelector('video')!.paused)).toBe(false);
});

test('a control bar half the video tall: the line moves above it while the controls show', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/iframe?player=videojs&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 6);
	await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);

	// two rows of controls, as Vime draws them on phones; pausing shows the controls
	await frame.evaluate(() => {
		const bar = document.createElement('div');
		bar.id = 'tall-controls';
		bar.style.cssText = 'position:absolute;left:0;right:0;bottom:0;height:50%;';
		document.querySelector('.video-js')!.append(bar);
		document.querySelector('video')!.pause();
	});

	const gap = () =>
		frame.evaluate(() => {
			const barTop = document.querySelector('#tall-controls')!.getBoundingClientRect().top;
			return barTop - document.querySelector('.anisub-lines')!.getBoundingClientRect().bottom;
		});
	await expect.poll(gap).toBeGreaterThanOrEqual(0);
});

function ui(scope: FrameLocator | Page) {
	return scope.locator('.anisub-root > div:last-child');
}

function sheet(scope: FrameLocator | Page) {
	return ui(scope).locator('.sheet');
}

async function openSheet(scope: FrameLocator | Page) {
	const frameScope = ui(scope);
	await frameScope.locator('.button').click();
	await expect(sheet(scope)).toBeVisible();
}

test('timing buttons shift the line and the offset is remembered for the site', async ({ page, context }) => {
	const { harness } = await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 4.5);
	await expect(scope.locator('.anisub-line')).toHaveCount(0);

	await openSheet(scope);
	await sheet(scope).getByRole('button', { name: '+1s' }).click();
	await expect(sheet(scope)).toContainText('+1.00s');
	await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);
	await expect.poll(() => harness.values.get(`offset:${FRIEREN_KEY}@127.0.0.1`)).toBe(1000);
});

test('sync to line: tapping the line being spoken sets the offset', async ({ page, context }) => {
	const { harness } = await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 20);
	await frame.evaluate(() => document.querySelector('video')!.pause());
	await expect.poll(() => lineText(scope)).toBe(clipCue(3, 2).text);

	await openSheet(scope);
	await sheet(scope).getByRole('button', { name: 'Sync to line' }).click();
	// the viewer hears cue 5 (file time 35 s) at video time 20 s
	await sheet(scope).locator('.sync-lines button', { hasText: clipCue(3, 5).text }).click();

	await expect.poll(() => harness.values.get(`offset:${FRIEREN_KEY}@127.0.0.1`)).toBeDefined();
	const offset = harness.values.get(`offset:${FRIEREN_KEY}@127.0.0.1`) as number;
	expect(offset).toBeGreaterThan(15_000 - 100);
	expect(offset).toBeLessThan(15_000 + 400);
	await expect.poll(() => lineText(scope)).toBe(clipCue(3, 5).text);
});

test('changing the series by hand sticks for the next episode of that site', async ({ page, context }) => {
	const { harness, jimaku } = await setup(context);
	await page.goto(`${SITE}/site/title?t=${encodeURIComponent('Watch The Mage Who Ends Things Episode 3')}`);
	const scope = page;
	await expect(scope.locator('.anisub-status')).toContainText('Which anime');

	await openSheet(scope);
	await sheet(scope).getByRole('button', { name: 'Change series' }).click();
	await sheet(scope).locator('input[type=search]').fill('Sousou no Frieren');
	await sheet(scope).getByRole('button', { name: 'Search', exact: true }).click();
	await sheet(scope).locator('.list button', { hasText: 'Sousou no Frieren' }).first().click();

	await seek(page.mainFrame(), 6);
	await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);
	await expect.poll(() => harness.values.get(`series:${seriesKey('The Mage Who Ends Things')}`)).toMatchObject({ entryId: FRIEREN_ID });
	expect(jimaku.calls.filter((url) => url.includes('/files')).length).toBeGreaterThan(0);
});

test('episode correction: − / + switches the file and is remembered as a shift', async ({ page, context }) => {
	const { harness } = await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 6);
	await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);

	await openSheet(scope);
	await sheet(scope).getByRole('button', { name: 'Next episode' }).click();
	await expect.poll(() => lineText(scope)).toBe(clipCue(4, 0).text);
	await expect.poll(() => harness.values.get(`episodeShift:${FRIEREN_KEY}@127.0.0.1`)).toBe(1);
});

test('changing the episode while the series lookup runs loads the chosen episode', async ({ page, context }) => {
	const slowSearch: Mock = async (url) => {
		if (url.includes('/entries/search')) await new Promise((resolve) => setTimeout(resolve, 3000));
		return undefined;
	};
	const jimaku = jimakuMock();
	await installAniSub(context, { values: { apiKey: 'test-key' }, mocks: [slowSearch, jimaku, localDictionary] });
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);

	await openSheet(scope);
	await expect(sheet(scope).locator('.message')).toContainText('Looking for');
	await sheet(scope).getByRole('button', { name: 'Next episode' }).click();

	await seek(frame, 6);
	await expect.poll(() => lineText(scope), { timeout: 20_000 }).toBe(clipCue(4, 0).text);
	await expect(sheet(scope).locator('.chip')).toHaveText('loaded');
});

test('a search typed in the series panel survives the load finishing meanwhile', async ({ page, context }) => {
	const slowSearch: Mock = async (url) => {
		if (url.includes('/entries/search')) await new Promise((resolve) => setTimeout(resolve, 3000));
		return undefined;
	};
	await installAniSub(context, { values: { apiKey: 'test-key' }, mocks: [slowSearch, jimakuMock(), localDictionary] });
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const scope = frameLocator(page, true);

	await openSheet(scope);
	await sheet(scope).getByRole('button', { name: 'Change series' }).click();
	await sheet(scope).locator('input[type=search]').fill('typed by the viewer');
	await expect(sheet(scope).locator('.chip')).toHaveText('loaded', { timeout: 20_000 });
	await expect(sheet(scope).locator('input[type=search]')).toHaveValue('typed by the viewer');
});

test('turning subs off and on in another tab applies here too', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 6);
	await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);

	const other = await context.newPage();
	await other.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const otherScope = frameLocator(other, true);
	await openSheet(otherScope);
	await sheet(otherScope).getByRole('button', { name: 'Subs on' }).click();
	await expect(scope.locator('.anisub-line')).toHaveCount(0);

	await sheet(otherScope).getByRole('button', { name: 'Subs on' }).click();
	await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);
});

test('display settings: top position, readings off and romaji', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 6);
	await expect(scope.locator('.anisub-line rt').first()).toBeAttached({ timeout: 30_000 });

	await openSheet(scope);
	await sheet(scope).getByRole('button', { name: 'Off', exact: true }).click();
	await expect(scope.locator('.anisub-line rt')).toHaveCount(0);
	await sheet(scope).getByRole('button', { name: 'Top' }).click();
	await expect(scope.locator('.anisub-lines')).toHaveClass(/anisub-top/);

	// each Move up lifts the block by 2 % of the video height
	const top = async () => (await scope.locator('.anisub-lines').boundingBox())!.y;
	const before = await top();
	await sheet(scope).getByRole('button', { name: 'Move up' }).click();
	await sheet(scope).getByRole('button', { name: 'Move up' }).click();
	const videoHeight = (await scope.locator('video').boundingBox())!.height;
	await expect.poll(async () => Math.round(before - (await top()))).toBe(Math.round(videoHeight * 0.04));

	// romaji shows even though readings were just turned off
	await sheet(scope).getByRole('button', { name: 'Romaji' }).click();
	await expect(scope.locator('.anisub-line rt', { hasText: 'mahoutsuka' })).toBeAttached({ timeout: 15_000 });
});

test('tapping a word does not reach the player', async ({ page, context }) => {
	await setup(context);
	await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
	const frame = await playerFrame(page);
	const scope = frameLocator(page, true);
	await seek(frame, 6);
	await frame.evaluate(() => {
		(window as unknown as { playerClicks: number }).playerClicks = 0;
		document.getElementById('player')!.addEventListener('click', () => (window as unknown as { playerClicks: number }).playerClicks++);
	});
	await scope.locator('.anisub-line').first().click();
	expect(await frame.evaluate(() => (window as unknown as { playerClicks: number }).playerClicks)).toBe(0);
});

test.describe('failure modes', () => {
	test('missing API key: clear message and a key field in the sheet', async ({ page, context }) => {
		await setup(context, { apiKey: null });
		await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
		const scope = frameLocator(page, true);
		await expect(scope.locator('.anisub-status')).toContainText('Jimaku API key missing');

		await openSheet(scope);
		await sheet(scope).locator('input[type=text]').fill('test-key');
		await sheet(scope).getByRole('button', { name: 'Save key' }).click();
		const frame = await playerFrame(page);
		await seek(frame, 6);
		await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);
	});

	test('invalid API key: clear message', async ({ page, context }) => {
		await setup(context, { apiKey: 'wrong-key' });
		await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
		await expect(frameLocator(page, true).locator('.anisub-status')).toContainText('Jimaku API key rejected');
	});

	test('offline: clear message', async ({ page, context }) => {
		const offline: Mock = (url) => (url.includes('jimaku.cc') ? Promise.reject(new Error('offline')) : undefined);
		await setup(context, { mocks: [offline, localDictionary] });
		await page.goto(`${SITE}/site/iframe?player=native&ep=3`);
		await expect(frameLocator(page, true).locator('.anisub-status')).toContainText('Can’t reach jimaku.cc');
	});

	test('no Jimaku result for the title: asks which anime', async ({ page, context }) => {
		await setup(context);
		await page.goto(`${SITE}/site/title?t=${encodeURIComponent('Some Unknown Show Episode 2')}`);
		await expect(page.locator('.anisub-status')).toContainText('Which anime is “Some Unknown Show”');
	});

	test('no file for the episode: says so', async ({ page, context }) => {
		await setup(context);
		await page.goto(`${SITE}/site/iframe?player=native&ep=7`);
		await expect(frameLocator(page, true).locator('.anisub-status')).toContainText('No Japanese subs for ep 7');
	});

	test('only a .rar for the episode: says archives are not supported', async ({ page, context }) => {
		await setup(context);
		await page.goto(`${SITE}/site/iframe?player=native&ep=6`);
		await expect(frameLocator(page, true).locator('.anisub-status')).toContainText('.rar/.7z');
	});

	test('zip with several episodes: unpacks the right one', async ({ page, context }) => {
		await setup(context);
		await page.goto(`${SITE}/site/iframe?player=native&ep=5`);
		const frame = await playerFrame(page);
		await seek(frame, 6);
		await expect.poll(() => lineText(frameLocator(page, true))).toBe(clipCue(5, 0).text);
	});

	test('single-page site switches episode without reloading', async ({ page, context }) => {
		await setup(context);
		await page.goto(`${SITE}/site/spa?player=native&ep=3`);
		let frame = await playerFrame(page);
		const scope = frameLocator(page, true);
		await seek(frame, 6);
		await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);

		await page.locator('#next').click();
		await expect.poll(() => page.frames().some((f) => f.url().includes('episode=4'))).toBe(true);
		frame = page.frames().find((f) => f.url().includes('episode=4'))!;
		await seek(frame, 6);
		await expect.poll(() => lineText(scope)).toBe(clipCue(4, 0).text);
	});

	test('preroll ad: subtitles attach to the episode, not the ad', async ({ page, context }) => {
		await setup(context);
		await page.goto(`${SITE}/site/preroll?player=native&ep=3`);
		const frame = await playerFrame(page);
		const scope = frameLocator(page, true);
		await frame.waitForTimeout(1500);
		await expect(scope.locator('.anisub-root')).toHaveCount(0);

		// skip to the end of the ad
		await frame.evaluate(() => {
			const video = document.querySelector('video')!;
			video.currentTime = video.duration - 0.2;
			void video.play();
		});
		await seek(frame, 6);
		await expect.poll(() => lineText(scope)).toBe(clipCue(3, 0).text);
	});

	test('several videos: the main player gets the subtitles, not the preview', async ({ page, context }) => {
		await setup(context);
		await page.goto(`${SITE}/site/multi?player=native&ep=3`);
		const frame = await playerFrame(page);
		await seek(frame, 6);
		await expect.poll(() => lineText(frameLocator(page, true))).toBe(clipCue(3, 0).text);
		await expect(page.locator('.anisub-root')).toHaveCount(0);
	});
});
