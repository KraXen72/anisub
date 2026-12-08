import { parseNumber } from '../japanese.ts';
import { safeDecodeUri } from '../url.ts';

/** What the top page tells us about the episode being watched. */
export type PageFacts = {
	url: string;
	documentTitle: string;
	ogTitle?: string;
	siteName?: string;
	headings: string[];
	/** Text of the highlighted entry in the page's episode list, if any. */
	activeEpisodeText?: string;
	/** AniList id when the page links exactly one AniList entry. */
	anilistId?: number;
	/** Season number shown as a label on the page ("Season 2"), when the title doesn't say. */
	seasonHint?: number;
};

export type Detection = {
	title: string;
	episode?: number;
	anilistId?: number;
	/** False when the title or episode is a guess; the UI then asks instead of loading silently. */
	confident: boolean;
};

// Episode markers in page text, most specific first.
const TEXT_EPISODE_PATTERNS = [
	/第\s*([0-9０-９]+|[〇一二三四五六七八九十]+)\s*[話回]/,
	/episode\s*[:#.]?\s*(\d+)(?!\d)/i,
	/\beps?\s*[.:#]?\s*(\d+)(?!\d)/i,
	/(?:^|[\s:|·-])E(\d{1,4})\b/,
];

/** Find an episode number such as `Episode 12`, `EP 12`, `Ep. 12`, `E12` or `第12話` in text. */
export function episodeFromText(text: string): number | undefined {
	for (const pattern of TEXT_EPISODE_PATTERNS) {
		const match = pattern.exec(text);
		const episode = match ? parseNumber(match[1]) : undefined;
		if (episode !== undefined && episode < 5000) return episode;
	}
	return undefined;
}

// Episode markers in URLs, most specific first. Patterns anchored with `$` look at the path alone,
// so a query or hash after it doesn't hide them.
const URL_EPISODE_PATTERNS: { pattern: RegExp; pathOnly?: boolean }[] = [
	{ pattern: /[?&#]ep(?:isode)?=e?(\d+)(?:\b|_|\.)/i },
	{ pattern: /[/_-]episode[-_]?(\d+)(?:\b|_)/i },
	{ pattern: /[/_-]ep[-_]?(\d+)(?:\b|_)/i },
	{ pattern: /\/(?:e|p)-?(\d+)(?:-(?:sub|dub|raw))?\/?$/i, pathOnly: true },
	{ pattern: /\/[a-z0-9]+-[a-z0-9-]+\/(\d{1,4})\/?$/i, pathOnly: true },
];

/**
 * Find an episode number in a URL: `episode-12`, `ep-12`, `?ep=12`, `/p-12-sub`, or `/series-slug/12`.
 * Numbers above 2000 are site-internal ids (`?ep=107257`), not episodes.
 */
export function episodeFromUrl(url: string): number | undefined {
	const { pathname } = new URL(url);
	for (const { pattern, pathOnly } of URL_EPISODE_PATTERNS) {
		const match = pattern.exec(pathOnly ? pathname : url);
		if (match && Number(match[1]) <= 2000) return Number(match[1]);
	}
	return undefined;
}

// Words streaming sites wrap around the series title.
const TITLE_FLUFF = [
	/\b(?:watch|stream(?:ing)?)\b(?:\s+(?:now|online|free))*/gi,
	/\b(?:english|eng)\s+(?:sub(?:bed)?|dub(?:bed)?)(?:\s*(?:&|and|\/)\s*(?:dub(?:bed)?|sub(?:bed)?))?/gi,
	/\b(?:sub(?:bed)?|dub(?:bed)?)\s*(?:&|and|\/)\s*(?:dub(?:bed)?|sub(?:bed)?)\b/gi,
	/\(?\b(?:sub|dub|raw)\)?\s*$/gi,
	// "online" and "free" only next to other site wording: "Sword Art Online" and "Free!" are titles
	/\bonline\s+(?:for\s+)?free\b|\bfree\s+online\b|\bfor\s+free\b/gi,
	/\b(?:(?:episode|ep)\.?\s*\d+|sub(?:bed)?|dub(?:bed)?)\s+online\b/gi,
	/\b(?:in\s+)?(?:full\s+)?hd\b|\b(?:1080|720|480)p\b/gi,
	/\b(?:all\s+)?episodes?\s*[:#.]?\s*\d*\b/gi,
	/\beps?\.?\s*\d+\b/gi,
	/(?:^|\s)E\d{1,4}\b.*$/g,
	/第\s*[0-9０-９〇一二三四五六七八九十百]+\s*[話回](?:\s*「[^」]*」)?/g,
	/\b(?:at|on)\s+[\w.-]*(?:\.[a-z]{2,}|anime|kai|ani|kiss|flix|stream)[\w.-]*\s*$/gi,
	/\bseries\b\s*$/gi,
];

/** Remove streaming-site wording and episode markers, keeping season markers. */
export function cleanTitle(raw: string): string {
	let title = raw.normalize('NFKC');
	for (const pattern of TITLE_FLUFF) title = title.replace(pattern, ' ');
	return title
		.replace(/[[(（【「『]\s*[\])）】」』]/g, ' ')
		.replace(/^[『「【]([^』」】]+)[』」】]/, '$1')
		.replace(/\s+/g, ' ')
		.replace(/^[\s:|·•,–—-]+|[\s:|·•,–—-]+$/g, '')
		.trim();
}

// Page titles that name the page type, not the show.
const GENERIC_TITLES = /^(?:player|video|embed|home|watch|stream|loading|untitled|anime|just a moment\.*)$/i;
// `|` and `·` always separate the title from site wording; a spaced dash may also sit inside a title
const SECTION_SEPARATORS = /\s*[|｜·•]\s*|\s*::\s*/;
const DASH_SEPARATORS = /\s+[–—-]\s+/;

type TitlePart = { raw: string; clean: string };

/**
 * Split a page title into parts and keep the ones that name the series.
 * The part that carries the episode marker ends the title, together with the dash parts before it:
 * `Kaguya-sama: Love Is War - Ultra Romantic Episode 5 | Site` → `Kaguya-sama: Love Is War - Ultra Romantic`.
 */
function titleFromPageTitle(raw: string, siteNames: string[]): string {
	const namesSeries = (part: TitlePart) =>
		Boolean(part.clean) && !GENERIC_TITLES.test(part.clean) && !isSiteName(part.clean, siteNames);

	let firstNamed: TitlePart | undefined;
	for (const section of raw.split(SECTION_SEPARATORS)) {
		const parts = section.split(DASH_SEPARATORS).map((part) => ({ raw: part, clean: cleanTitle(part) }));
		firstNamed ??= parts.find(namesSeries);

		const markerIndex = parts.findIndex((part) => episodeFromText(part.raw) !== undefined);
		if (markerIndex < 0) continue;
		const throughMarker = parts.slice(0, markerIndex + 1).filter(namesSeries);
		if (throughMarker.length > 0) return throughMarker.map((part) => part.clean).join(' - ');

		// `Ep 3 - Wind Breaker`: the marker part holds nothing else, so the title follows it
		const afterMarker = parts.slice(markerIndex + 1).find(namesSeries);
		if (afterMarker) return afterMarker.clean;
	}
	return firstNamed?.clean ?? '';
}

function compact(text: string): string {
	return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function isSiteName(text: string, siteNames: string[]): boolean {
	const key = compact(text);
	return siteNames.some((name) => {
		const site = compact(name);
		return site.length >= 3 && (key === site || key === `${site}tv`);
	});
}

/** Names a site may use for itself: og:site_name and the labels of its hostname. */
function siteNamesFor(facts: PageFacts): string[] {
	const host = new URL(facts.url).hostname.replace(/^www\./, '');
	const labels = host.split('.');
	const withoutTld = labels.slice(0, -1);
	return [facts.siteName ?? '', ...withoutTld, withoutTld.join('.'), host, `${withoutTld.join('')}`];
}

/** Turn a URL slug like `/watch/hotel-inhumans-season-2-33x8zs` into a title. */
export function titleFromUrl(url: string): string {
	const segments = new URL(url).pathname.split('/').filter(Boolean);
	const slug = segments
		.map((segment) => safeDecodeUri(segment))
		.filter((segment) => /^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(segment) && !/^(?:episode|ep|e|p)-?\d+/i.test(segment))
		.at(-1);
	if (!slug) return '';

	const slugWords = slug.replace(/-(?:episode|ep)-\d+.*$/i, '').split('-');
	const words = slugWords.filter((word, i) => !isSlugFluff(word, slugWords[i - 1], slugWords[i + 1]));

	// drop trailing site ids such as `33x8zs` or `1103-abbskt`
	while (words.length > 1 && isIdWord(words.at(-1)!)) words.pop();
	return words.join(' ');
}

const SITE_WORD = /^(?:watch|anime|sub|dub|online|free)$/i;

/** Site wording in a slug; "online" and "free" only next to other site wording, as in `sword-art-online`. */
function isSlugFluff(word: string, previous = '', next = ''): boolean {
	if (!SITE_WORD.test(word)) return false;
	if (!/^(?:online|free)$/i.test(word)) return true;
	return SITE_WORD.test(previous) || SITE_WORD.test(next);
}

function isIdWord(word: string): boolean {
	const mixesLettersAndDigits = /\d/.test(word) && /[a-z]/i.test(word);
	const longNumber = /^\d{3,}$/.test(word);
	const randomLetters = word.length >= 5 && !/[aeiou]/i.test(word);
	const looksRandom = word.length === 6 && /^[a-z]{6}$/.test(word) && !looksLikeEnglish(word);
	return mixesLettersAndDigits || longNumber || randomLetters || looksRandom;
}

// Six-letter site ids (`abbskt`, `nxplhe`) rarely have a vowel every other letter or so.
function looksLikeEnglish(word: string): boolean {
	const vowels = word.match(/[aeiouy]/gi)?.length ?? 0;
	return vowels >= 2;
}

/** Work out series title and episode number from the top page, using the most reliable source available. */
export function detect(facts: PageFacts): Detection {
	const siteNames = siteNamesFor(facts);
	const titleSources = [facts.ogTitle, facts.documentTitle, ...facts.headings].filter(
		(text): text is string => Boolean(text?.trim()),
	);

	let title = '';
	for (const source of titleSources) {
		title = titleFromPageTitle(source, siteNames);
		if (title) break;
	}
	const urlTitle = titleFromUrl(facts.url);
	if (!title) title = urlTitle;

	// some sites keep all seasons under one title and show the season only as a label
	const hasSeason =
		/season\s*\d|\d+(?:st|nd|rd|th)\s+season|\bs\d{1,2}\b|第\s*\d+\s*期|\bpart\s*\d/i.test(title) ||
		// a roman numeral at the end, as in `Overlord IV`
		/\s(?:II|III|IV|VI|VII|VIII|IX)$/.test(title);
	if (title && !hasSeason && facts.seasonHint && facts.seasonHint > 1) title = `${title} Season ${facts.seasonHint}`;

	const episodeFromPage = [...titleSources, facts.activeEpisodeText ?? '']
		.map((text) => episodeFromText(text))
		.find((episode) => episode !== undefined);
	const episode = episodeFromUrl(facts.url) ?? episodeFromPage;

	return {
		title,
		episode,
		anilistId: facts.anilistId,
		confident: Boolean(title) && episode !== undefined,
	};
}
