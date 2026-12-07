import type { JimakuEntry } from './api.ts';

const ORDINAL_SEASON = /\b(\d+)(?:st|nd|rd|th)\s+season\b/g;

/**
 * Normalize a title for comparison: lowercase, no punctuation, one spelling for season markers
 * (`2nd Season`, `S2`, `第2期` → `season 2`) and for romaji long vowels (`ō`, `ou`, `oo` → `o`).
 */
export function normalizeTitle(title: string): string {
	return title
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[’'`]/g, '')
		.replace(/第\s*(\d+)\s*期/g, ' season $1 ')
		.replace(ORDINAL_SEASON, ' season $1 ')
		.replace(/\bs(\d{1,2})\b/g, ' season $1 ')
		.replace(/\bseason\s*(\d+)/g, ' season $1 ')
		.replace(/[āâ]/g, 'a')
		.replace(/[īî]/g, 'i')
		.replace(/[ūû]/g, 'u')
		.replace(/[ēê]/g, 'e')
		.replace(/[ōô]/g, 'o')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.replace(/ou|oo/g, 'o')
		.replace(/uu/g, 'u')
		.replace(/\s+/g, ' ')
		.trim();
}

/** The season number in a normalized title; titles without a marker count as season 1. */
export function seasonOf(normalizedTitle: string): number {
	const match = /\bseason (\d+)\b/.exec(normalizedTitle);
	return match ? Number(match[1]) : 1;
}

/** The key AniSub stores per-series choices under; the same show on another site maps to the same key. */
export const seriesKey = (title: string) => normalizeTitle(title);

/** Sørensen–Dice coefficient over character bigrams, ignoring spaces: 1 for identical strings. */
function similarity(a: string, b: string): number {
	const left = a.replace(/ /g, '');
	const right = b.replace(/ /g, '');
	if (left === right) return 1;
	if (left.length < 2 || right.length < 2) return 0;

	const bigrams = new Map<string, number>();
	for (let i = 0; i < left.length - 1; i++) {
		const bigram = left.slice(i, i + 2);
		bigrams.set(bigram, (bigrams.get(bigram) ?? 0) + 1);
	}

	let shared = 0;
	for (let i = 0; i < right.length - 1; i++) {
		const bigram = right.slice(i, i + 2);
		const count = bigrams.get(bigram) ?? 0;
		if (count > 0) {
			bigrams.set(bigram, count - 1);
			shared++;
		}
	}
	return (2 * shared) / (left.length - 1 + right.length - 1);
}

/** How well one entry name matches the title (0–1); a different season costs a lot. */
function nameScore(title: string, name: string): number {
	const normalizedName = normalizeTitle(name);
	if (!normalizedName) return 0;

	const score = similarity(title, normalizedName);
	return seasonOf(title) === seasonOf(normalizedName) ? score : score * 0.6;
}

export type ScoredEntry = { entry: JimakuEntry; score: number };

/** Score each entry by its best-matching name (romaji, English or Japanese), best first. */
export function rankEntries(title: string, entries: JimakuEntry[]): ScoredEntry[] {
	const normalized = normalizeTitle(title);
	return entries
		.map((entry) => {
			const names = [entry.name, entry.english_name, entry.japanese_name].filter((name): name is string => !!name);
			const score = Math.max(0, ...names.map((name) => nameScore(normalized, name)));
			return { entry, score };
		})
		.sort((a, b) => b.score - a.score);
}

/** The best entry if it is a close match and clearly ahead of the runner-up; otherwise the user should choose. */
export function confidentMatch(ranked: ScoredEntry[]): JimakuEntry | undefined {
	const [best, second] = ranked;
	if (!best || best.score < 0.8) return undefined;
	if (second && best.score - second.score < 0.08 && best.score < 1) return undefined;
	if (second && second.score === best.score) return undefined;
	return best.entry;
}

/** Drop season, part and cour markers, for a broader search when the full title finds nothing. */
export function withoutSeason(title: string): string {
	return title
		.replace(/\b\d+(?:st|nd|rd|th)\s+season\b/gi, '')
		.replace(/\b(?:season|part|cour)\s*\d+\b/gi, '')
		.replace(/\bs\d{1,2}\b/gi, '')
		.replace(/第\s*\d+\s*期/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}
