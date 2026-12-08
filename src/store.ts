import type { ResponseCache } from './jimaku/api.ts';

/** Synchronous key-value storage; the userscript passes GM_getValue/GM_setValue. */
export type KeyValue = {
	get<T>(key: string, fallback: T): T;
	set(key: string, value: unknown): void;
	remove(key: string): void;
	keys(): string[];
};

export type Settings = {
	enabled: boolean;
	/** What to show over the Japanese: hiragana over kanji, romaji over every word, or nothing. */
	readings: 'furigana' | 'romaji' | 'off';
	/** Where the block sits; at the bottom it joins the site's English subtitles. */
	position: 'top' | 'bottom';
	/** How far the block is moved up from its usual place, in % of the video height; negative moves it down. */
	raise: number;
	/** Multiplier on the default font size (5 % of the video height). */
	fontScale: number;
	background: boolean;
	/** Drop ASS signs/songs/typesetting lines. */
	dropSigns: boolean;
	/** Use the site's English subtitles to estimate timing when no offset is saved. */
	autoSync: boolean;
	/** Show the site's English line inside AniSub's block, above the Japanese, instead of the site's own rendering. */
	english: boolean;
	/** Re-split the English lines so they change together with the Japanese ones. */
	alignEnglish: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
	enabled: true,
	readings: 'furigana',
	position: 'bottom',
	raise: 0,
	fontScale: 1,
	background: true,
	dropSigns: true,
	autoSync: true,
	english: true,
	alignEnglish: true,
};

/** On/off settings for whoever sets AniSub up: in the Violentmonkey menu, or the extension's options page. */
export const SETUP_TOGGLES: { key: keyof Settings; label: string }[] = [
	{ key: 'dropSigns', label: 'hide signs and songs in .ass files' },
	{ key: 'autoSync', label: 'auto-sync from the site’s English subs' },
];

export const FORGET_QUESTION = 'Forget all saved series choices, file choices and timing adjustments?';

/** Which Jimaku entry a series uses; shared across sites. */
export type SeriesChoice = { entryId: number; entryName: string };

const CACHE_TTL_MS = 7 * 24 * 3600 * 1000;
const CACHE_MAX_ENTRIES = 40;

type CacheRecord = Record<string, { at: number; data: unknown }>;

/**
 * Everything AniSub remembers, in userscript storage.
 * Per series (any site): the Jimaku entry. Per Jimaku entry: the preferred file source.
 * Per series + site: timing offset and episode-number shift. Global: display settings and the API key.
 */
export class Store {
	private readonly kv: KeyValue;
	private readonly now: () => number;

	constructor(kv: KeyValue, now = () => Date.now()) {
		this.kv = kv;
		this.now = now;
	}

	settings(): Settings {
		return { ...DEFAULT_SETTINGS, ...this.kv.get<Partial<Settings>>('settings', {}) };
	}

	updateSettings(change: Partial<Settings>): Settings {
		const settings = { ...this.settings(), ...change };
		this.kv.set('settings', settings);
		return settings;
	}

	apiKey(): string {
		return this.kv.get('apiKey', '');
	}

	setApiKey(key: string) {
		this.kv.set('apiKey', key.trim());
	}

	series(seriesKey: string): SeriesChoice | undefined {
		return this.kv.get<SeriesChoice | undefined>(`series:${seriesKey}`, undefined);
	}

	setSeries(seriesKey: string, choice: SeriesChoice) {
		this.kv.set(`series:${seriesKey}`, choice);
	}

	signature(entryId: number): string | undefined {
		return this.kv.get<string | undefined>(`signature:${entryId}`, undefined);
	}

	setSignature(entryId: number, signature: string) {
		this.kv.set(`signature:${entryId}`, signature);
	}

	offset(seriesKey: string, host: string): number | undefined {
		return this.kv.get<number | undefined>(`offset:${seriesKey}@${host}`, undefined);
	}

	setOffset(seriesKey: string, host: string, offsetMs: number) {
		this.kv.set(`offset:${seriesKey}@${host}`, Math.round(offsetMs));
	}

	/** How much to add to the site's episode number to get Jimaku's (e.g. −12 when a site numbers season 2 as 13–24). */
	episodeShift(seriesKey: string, host: string): number {
		return this.kv.get(`episodeShift:${seriesKey}@${host}`, 0);
	}

	setEpisodeShift(seriesKey: string, host: string, shift: number) {
		if (shift === 0) this.kv.remove(`episodeShift:${seriesKey}@${host}`);
		else this.kv.set(`episodeShift:${seriesKey}@${host}`, shift);
	}

	/** Series key chosen by hand for this site's pages of one show. */
	alias(pageKey: string): string | undefined {
		return this.kv.get<string | undefined>(`alias:${pageKey}`, undefined);
	}

	setAlias(pageKey: string, seriesKey: string) {
		this.kv.set(`alias:${pageKey}`, seriesKey);
	}

	/** Whether the "subs loaded" toast was already shown for this series. */
	greeted(seriesKey: string): boolean {
		return this.kv.get(`greeted:${seriesKey}`, false);
	}

	setGreeted(seriesKey: string) {
		this.kv.set(`greeted:${seriesKey}`, true);
	}

	/** Jimaku response cache with a 7-day expiry (or shorter, per read), capped so storage stays small. */
	responseCache(): ResponseCache {
		return {
			get: (key, maxAgeMs = CACHE_TTL_MS) => {
				const record = this.kv.get<CacheRecord>('cache', {})[key];
				if (!record || this.now() - record.at > Math.min(maxAgeMs, CACHE_TTL_MS)) return undefined;
				return record.data;
			},
			set: (key, data) => {
				const records = this.kv.get<CacheRecord>('cache', {});
				records[key] = { at: this.now(), data };
				const newestFirst = Object.entries(records)
					.filter(([, record]) => this.now() - record.at <= CACHE_TTL_MS)
					.sort(([, a], [, b]) => b.at - a.at)
					.slice(0, CACHE_MAX_ENTRIES);
				this.kv.set('cache', Object.fromEntries(newestFirst));
			},
		};
	}

	/** Remove every per-series choice (entries, files, offsets, aliases); settings and the API key stay. */
	forgetSeriesData() {
		const perSeries = /^(?:series|signature|offset|episodeShift|alias|greeted):/;
		for (const key of this.kv.keys()) if (perSeries.test(key)) this.kv.remove(key);
	}
}

/**
 * A key for "this show on this site" that stays the same across its episodes:
 * hostname + path with episode parts removed. `reanime.cz/watch/frieren-x1?ep=3` → `reanime.cz/watch/frieren-x1`.
 */
export function pageKey(url: string): string {
	const { hostname, pathname } = new URL(url);
	const withoutEpisodePart = pathname.replace(/[/-](?:episode|ep|e|p)-?\d+(?:-(?:sub|dub|raw))?\/?$/i, '');
	// `/series-slug/12` ends in a bare episode number, but in `/anime/21/episode-5` the 21 is the series id
	const path = withoutEpisodePart === pathname
		? pathname.replace(/(\/[a-z0-9]+-[a-z0-9-]+)\/\d{1,4}\/?$/i, '$1')
		: withoutEpisodePart;
	return `${hostname.replace(/^www\./, '')}${path.replace(/\/$/, '')}`;
}
