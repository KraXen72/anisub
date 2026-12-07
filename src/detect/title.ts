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

const KANJI_DIGITS: Record<string, number> = {
	〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
}; // fmt: skip

/** Parse 12, １２ or 十二 into a number. */
function parseNumber(text: string): number | undefined {
	const ascii = text.normalize('NFKC');
	if (/^\d+$/.test(ascii)) return Number(ascii);

	// kanji numerals up to 99: 十, 十二, 二十, 二十三
	const match = /^([一二三四五六七八九])?(十)?([〇一二三四五六七八九])?$/.exec(text);
	if (!match || (!match[2] && !match[3] && !match[1])) return undefined;
	if (!match[2]) return KANJI_DIGITS[match[1] ?? match[3]];
	const tens = match[1] ? KANJI_DIGITS[match[1]] : 1;
	const ones = match[3] ? KANJI_DIGITS[match[3]] : 0;
	return tens * 10 + ones;
}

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

// Episode markers in URLs, most specific first.
const URL_EPISODE_PATTERNS = [
	/[?&#]ep(?:isode)?=e?(\d+)(?:\b|_|\.)/i,
	/[/_-]episode[-_]?(\d+)(?:\b|_)/i,
	/[/_-]ep[-_]?(\d+)(?:\b|_)/i,
	/\/(?:e|p)-?(\d+)(?:-(?:sub|dub|raw))?\/?$/i,
	/\/[a-z0-9]+-[a-z0-9-]+\/(\d{1,4})\/?$/i,
];

/**
 * Find an episode number in a URL: `episode-12`, `ep-12`, `?ep=12`, `/p-12-sub`, or `/series-slug/12`.
 * Numbers above 2000 are site-internal ids (`?ep=107257`), not episodes.
 */
export function episodeFromUrl(url: string): number | undefined {
	for (const pattern of URL_EPISODE_PATTERNS) {
		const match = pattern.exec(url);
		if (match && Number(match[1]) <= 2000) return Number(match[1]);
	}
	return undefined;
}

// Words streaming sites wrap around the series title.
const TITLE_FLUFF = [
	/\b(?:watch|stream(?:ing)?)\b(?:\s+(?:now|online))?/gi,
	/\b(?:english|eng)\s+(?:sub(?:bed)?|dub(?:bed)?)(?:\s*(?:&|and|\/)\s*(?:dub(?:bed)?|sub(?:bed)?))?/gi,
	/\b(?:sub(?:bed)?|dub(?:bed)?)\s*(?:&|and|\/)\s*(?:dub(?:bed)?|sub(?:bed)?)\b/gi,
	/\(?\b(?:sub|dub|raw)\)?\s*$/gi,
	/\bonline\b/gi,
	/\bfor\s+free\b|\bfree\b/gi,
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
const SEPARATORS = /\s+[|｜·•–—-]\s+|\s*[|｜·•]\s*|\s*::\s*/;

/** Split a page title into parts and keep the one that names the series. */
function titleFromPageTitle(raw: string, siteNames: string[]): string {
	const parts = raw
		.split(SEPARATORS)
		.map((part) => ({ raw: part, clean: cleanTitle(part) }))
		.filter((part) => part.clean && !GENERIC_TITLES.test(part.clean) && !isSiteName(part.clean, siteNames));
	if (parts.length === 0) return '';

	// a part that carried the episode marker is the series title itself, e.g. "Frieren Episode 3"
	const withEpisode = parts.find((part) => episodeFromText(part.raw) !== undefined && part.clean);
	return (withEpisode ?? parts[0]).clean;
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
		.map((segment) => decodeURIComponent(segment))
		.filter((segment) => /^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(segment) && !/^(?:episode|ep|e|p)-?\d+/i.test(segment))
		.at(-1);
	if (!slug) return '';

	const words = slug
		.replace(/-(?:episode|ep)-\d+.*$/i, '')
		.split('-')
		.filter((word) => !/^(?:watch|anime|sub|dub|online|free)$/i.test(word));

	// drop trailing site ids such as `33x8zs` or `1103-abbskt`
	while (words.length > 1 && isIdWord(words.at(-1)!)) words.pop();
	return words.join(' ');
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
	const hasSeason = /season\s*\d|\d+(?:st|nd|rd|th)\s+season|\bs\d{1,2}\b|第\s*\d+\s*期|\bpart\s*\d/i.test(title);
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
