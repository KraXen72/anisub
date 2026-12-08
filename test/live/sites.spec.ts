/**
 * AniSub on real streaming sites, with the real Jimaku API.
 *
 * Sites die and change often. When a site no longer serves the page or no longer has a playable video,
 * its test is skipped with the reason, so a skip means "pick a new site to test", not "AniSub broke".
 * Once the page and its video are there, everything AniSub is responsible for is asserted normally.
 *
 * Needs JIMAKU_API_KEY in the environment or in .env. Run with `pnpm test:live` (`HEADED=1` to watch).
 */
import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Frame, type Page } from '@playwright/test';
import { installAniSub, localDictionary } from '../harness/anisub.ts';

function apiKey(): string | undefined {
	if (process.env.JIMAKU_API_KEY) return process.env.JIMAKU_API_KEY;
	const envFile = new URL('../../.env', import.meta.url);
	if (!existsSync(envFile)) return undefined;
	return /^JIMAKU_API_KEY=(.+)$/m.exec(readFileSync(envFile, 'utf8'))?.[1]?.trim();
}

const key = apiKey();
test.skip(!key, 'set JIMAKU_API_KEY to run the live-site tests');
test.setTimeout(150_000);

type Site = {
	name: string;
	url: string;
	/** What AniSub should detect and load. */
	jimakuEntry: string;
	episode: number;
	/** The site has its own English subtitles, which AniSub shows above the Japanese. */
	english?: boolean;
	/** The site's poster or play button, for players that load only after a click. */
	start?: string;
};

// Recorded December 2026; replace entries whose tests start skipping.
const SITES: Site[] = [
	{
		name: 'reanime.cz (ArtPlayer in a cross-origin iframe, libass English subs on a canvas)',
		url: 'https://reanime.cz/watch/hotel-inhumans-season-2-33x8zs?ep=1',
		jimakuEntry: 'Hotel Inhumans 2nd Season',
		episode: 1,
		english: true,
	},
	{
		name: 'reanime.cz, a second series (the player loads a signs-only English file next to the full one)',
		url: 'https://reanime.cz/watch/oshi-no-ko-season-2-xpr32w?ep=1',
		jimakuEntry: '[Oshi no Ko] 2nd Season',
		episode: 1,
		english: true,
	},
	{
		name: 'anipm.pk (media-chrome player in a cross-origin iframe, English text tracks)',
		url: 'https://anipm.pk/anime/jujutsu-kaisen-2nd-season-6542-vizctt?ep=e1.k3ILst5QD4RCs7ZAdbUvxWRVivb9VFXskb0E0xROyI2QjA',
		jimakuEntry: 'Jujutsu Kaisen 2nd Season',
		episode: 1,
		english: true,
	},
	{
		name: 'anime.uniquestream.net (Shaka player in the page, season shown only as a label)',
		url: 'https://anime.uniquestream.net/watch/cWhGKg06/HOTEL-INHUMANS',
		jimakuEntry: 'Hotel Inhumans 2nd Season',
		episode: 10,
	},
	{
		name: 'anikoto.cz (JW Player in a cross-origin iframe, loads after a click on the poster)',
		url: 'https://anikoto.cz/watch/sakamoto-days-sfdxz/ep-2',
		jimakuEntry: 'SAKAMOTO DAYS',
		episode: 2,
		english: true,
		start: '#player .play',
	},
	{
		name: 'aniwave.by (ArtPlayer two iframes deep, English subtitles in a metadata text track)',
		url: 'https://aniwave.by/hotel-inhumans-season-2-episode-10-english-subbed/',
		jimakuEntry: 'Hotel Inhumans 2nd Season',
		episode: 10,
		english: true,
	},
	{
		name: 'mkissa.to (Cloudflare check, several embed sources)',
		url: 'https://mkissa.to/anime/3Y5YdwDQrGBsYdKNp/p-1-sub',
		jimakuEntry: 'Mezametara Saikyou Soubi to Uchuusen-mochi datta node, Ikkodate Mezashite Youhei to shite Jiyuu ni Ikitai',
		episode: 1,
	},
];

/** Open the page, or skip the test when the site is gone, blocked or behind a check AniSub can't pass. */
async function openOrSkip(page: Page, url: string) {
	const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => null);
	test.skip(!response, `site unreachable: ${url}`);

	// Cloudflare's "Just a moment…" page (served with 403/503) usually lets a real browser through after a few seconds
	const challenge = /just a moment|attention required/i;
	if (challenge.test(await page.title())) {
		await page.waitForFunction((pattern) => !new RegExp(pattern, 'i').test(document.title), challenge.source, { timeout: 25_000 }).catch(() => {});
		test.skip(challenge.test(await page.title()), 'site blocks automated browsers (Cloudflare check)');
		return;
	}
	test.skip(response!.status() >= 400, `site answered ${response!.status()}: ${url}`);
}

/** The frame with an episode-length video, or skip when the site no longer plays one. */
async function videoFrameOrSkip(page: Page, url: string): Promise<Frame> {
	const deadline = Date.now() + 45_000;
	while (Date.now() < deadline) {
		// anikoto.cz, for one, empties the page and goes to its home page when navigator.webdriver is set
		const sentHome = new URL(page.url()).pathname === '/' && new URL(url).pathname !== '/';
		test.skip(sentHome, 'site sends automated browsers to its home page; check it by hand with scripts/brave');

		for (const frame of page.frames()) {
			const playable = await frame
				.evaluate(() => [...document.querySelectorAll('video')].some((video) => video.duration > 60))
				.catch(() => false);
			if (playable) return frame;
		}
		await page.waitForTimeout(1000);
	}
	test.skip(true, 'no episode video found: the site or its player changed');
	throw new Error('unreachable');
}

/** Seek through the episode until a Japanese line shows; returns its text. */
async function findShownLine(frame: Frame): Promise<string> {
	for (const seconds of [120, 240, 360, 480, 600]) {
		await frame.evaluate((time) => {
			const video = [...document.querySelectorAll('video')].find((candidate) => candidate.duration > 60)!;
			video.muted = true;
			video.currentTime = time;
		}, seconds);
		const line = await frame
			.waitForFunction(() => document.querySelector('.anisub-line')?.textContent, null, { timeout: 8000 })
			.then((handle) => handle.jsonValue())
			.catch(() => '');
		if (line) return String(line);
	}
	return '';
}

for (const site of SITES) {
	test(site.name, async ({ page, context }) => {
		const harness = await installAniSub(context, { values: { apiKey: key }, mocks: [localDictionary] });
		context.on('page', (popup) => {
			if (popup !== page) void popup.close().catch(() => {});
		});

		await openOrSkip(page, site.url);
		// without the button the player never loads, and videoFrameOrSkip skips the test
		if (site.start) await page.locator(site.start).first().click({ timeout: 15_000 }).catch(() => {});
		const frame = await videoFrameOrSkip(page, site.url);

		// from here on, everything is AniSub's job
		const loadedSeries = () =>
			[...harness.values]
				.filter(([name]) => name.startsWith('series:'))
				.map(([, choice]) => (choice as { entryName: string }).entryName);
		await expect.poll(loadedSeries, { timeout: 45_000 }).toContain(site.jimakuEntry);
		await expect.poll(() => harness.requests.some((url) => url.includes(`/files?episode=${site.episode}`))).toBe(true);
		const status = await frame.evaluate(() => document.querySelector('.anisub-status')?.textContent ?? '');
		expect(status, 'no error or question shown').toBe('');

		const line = await findShownLine(frame);
		expect(line, 'a Japanese line appears somewhere in the episode').toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/);
		if (site.english) {
			// dialogue, not a sign such as "(16)" from a signs-only file
			// play() stays pending while the video buffers, so don't wait for it
			await frame.evaluate(() => void [...document.querySelectorAll('video')].find((video) => video.duration > 60)!.play().catch(() => {}));
			const english = () => frame.evaluate(() => document.querySelector('.anisub-english')?.textContent ?? '');
			await expect.poll(english, { message: 'site English lines of at least three words', timeout: 40_000 }).toMatch(/\S+\s+\S+\s+\S+/);
		}

		// the overlay sits over the video
		const aligned = await frame.evaluate(() => {
			const video = [...document.querySelectorAll('video')].find((candidate) => candidate.duration > 60)!.getBoundingClientRect();
			const overlay = document.querySelector('.anisub-root')!.getBoundingClientRect();
			return Math.abs(video.left - overlay.left) < 2 && Math.abs(video.width - overlay.width) < 2;
		});
		expect(aligned).toBe(true);
	});
}
