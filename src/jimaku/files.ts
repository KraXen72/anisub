import { unzipSync } from 'fflate';

export type FileKind = 'srt' | 'ass' | 'vtt' | 'zip' | 'unsupported-archive' | 'other';

export function fileKind(name: string): FileKind {
	const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
	if (extension === 'srt') return 'srt';
	if (extension === 'ass' || extension === 'ssa') return 'ass';
	if (extension === 'vtt') return 'vtt';
	if (extension === 'zip') return 'zip';
	if (extension === 'rar' || extension === '7z') return 'unsupported-archive';
	return 'other';
}

/** Episode numbers a file name covers: one for a single episode, several for a batch like `01-04`. */
export function episodesInName(name: string): number[] {
	const base = name
		.replace(/\.[a-z0-9]+$/i, '')
		// air dates and times, such as 2010-04-08 or [04-08_18-00-00]; they would read as episode ranges
		.replace(/\b(?:19|20)\d{2}[-./]\d{1,2}[-./]\d{1,2}\b/g, ' ')
		.replace(/\b\d{1,2}-\d{1,2}[_ ]\d{1,2}[-:]\d{2}(?:[-:]\d{2})?\b/g, ' ')
		.replace(/\b(?:1080|720|480|2160|1440|360)p?\b|\bx26[45]\b|\b(?:10|8)-?bits?\b|\bh\.?26[45]\b/gi, ' ')
		.replace(/\[[0-9A-F]{8}\]/g, ' ')
		.replace(/\b(?:19|20)\d{2}\b/g, ' ');

	const seasonEpisode = /S\d{1,2}E(\d{1,4})/i.exec(base);
	if (seasonEpisode) return [Number(seasonEpisode[1])];

	const kanjiEpisode = /第\s*(\d{1,4})\s*話/.exec(base);
	if (kanjiEpisode) return [Number(kanjiEpisode[1])];

	const range = /(?:^|[\s_[(#-])(\d{1,4})\s*(?:-|~|～)\s*(\d{1,4})(?=$|[\s_\])(.])/.exec(base);
	if (range) {
		const from = Number(range[1]);
		const to = Number(range[2]);
		if (to > from && to - from < 200) return Array.from({ length: to - from + 1 }, (_, i) => from + i);
	}

	const patterns = [
		/\s-\s(\d{1,4})(?:v\d)?(?=$|[\s[(.])/,
		/\[(\d{1,4})(?:v\d)?\]/,
		/\bE(?:p|pisode)?\.?\s?(\d{1,4})\b/i,
		/#(\d{1,4})\b/,
		/(?:^|[\s_.])(\d{1,4})(?=$|[\s_.])/,
	];
	for (const pattern of patterns) {
		const match = pattern.exec(base);
		if (match) return [Number(match[1])];
	}
	return [];
}

const SOURCE_WORDS = [
	'netflix', 'amazon', 'prime', 'crunchyroll', 'cr', 'hidive', 'abema', 'unext', 'u-next', 'dmm', 'disney',
	'web', 'webrip', 'web-dl', 'bd', 'bdrip', 'bluray', 'dvd', 'tv', 'at-x', 'atx', 'ntv', 'tbs', 'mbs', 'tokyo mx', 'bs11',
]; // fmt: skip

/**
 * A short fingerprint of where a file comes from: release group, source words and format.
 * Files with the same signature across episodes usually share timing.
 * Example: `[SubsPlease] Frieren - 03 (1080p)_ja.srt` → `subsplease|srt`.
 */
export function sourceSignature(name: string): string {
	const lower = name.toLowerCase();
	const group = /^\s*\[([^\]]+)\]/.exec(lower)?.[1]?.trim();
	const words = SOURCE_WORDS.filter((word) => new RegExp(`(?:^|[^a-z])${word}(?:[^a-z]|$)`).test(lower));
	return [group, ...words, fileKind(name)].filter(Boolean).join('|');
}

function signatureOverlap(a: string, b: string): number {
	const left = new Set(a.split('|'));
	return b.split('|').filter((part) => left.has(part)).length;
}

// Names that mark Chinese/English+Japanese bilingual files.
const BILINGUAL = /\b(?:chs|cht|sc|tc|jpsc|jptc|chs_jp|jpn?_chs|ja-en|en-ja|eng|en)\b|[简繁]|中日|日中|双语/i;
const STREAMING_SOURCE = /\b(?:web|webrip|web-dl|netflix|amazon|crunchyroll|cr|hidive|subsplease|erai|abema|bilibili|b-global)\b/i;

export type RankedFile<F> = { file: F; score: number; reason?: string };

/**
 * Score files for one episode: right episode first, then format (.srt > .ass > .vtt), plain over zip,
 * the remembered source signature, and streaming-web sources (closest to what these sites show).
 * Files that can't be used get a negative score and a reason.
 */
export function rankFiles<F extends { name: string }>(files: F[], episode: number | undefined, signature?: string): RankedFile<F>[] {
	return files
		.map((file) => scoreFile(file, episode, signature))
		.sort((a, b) => b.score - a.score);
}

function scoreFile<F extends { name: string }>(file: F, episode: number | undefined, signature?: string): RankedFile<F> {
	const kind = fileKind(file.name);
	if (kind === 'unsupported-archive') return { file, score: -1, reason: '.rar/.7z archives are not supported' };
	if (kind === 'other') return { file, score: -1, reason: 'not a text subtitle file' };

	const episodes = episodesInName(file.name);
	let score = { srt: 30, ass: 20, vtt: 10, zip: 0 }[kind];

	if (episode !== undefined) {
		const single = episodes.length === 1;
		if (single && episodes[0] === episode) score += 100;
		else if (episodes.length > 1 && episodes.includes(episode)) {
			// a zip of single episodes is fine; one text file spanning several episodes has the wrong timing
			if (kind !== 'zip') return { file, score: -1, reason: 'covers several episodes in one file' };
			score += 70;
		} else if (episodes.length > 0) return { file, score: -1, reason: 'different episode' };
	}

	if (BILINGUAL.test(file.name)) score -= 25;
	if (STREAMING_SOURCE.test(file.name)) score += 5;
	if (signature) score += 15 * signatureOverlap(signature, sourceSignature(file.name));
	return { file, score };
}

const SUBTITLE_IN_ZIP = /\.(?:srt|ass|ssa|vtt)$/i;

/** Unpack a zip in memory and return the subtitle file for the episode, or undefined if none fits. */
export function subtitleFromZip(
	zip: Uint8Array,
	episode: number | undefined,
	signature?: string,
): { name: string; bytes: Uint8Array } | undefined {
	const entries = unzipSync(zip, { filter: (entry) => SUBTITLE_IN_ZIP.test(entry.name) });
	const files = Object.entries(entries).map(([name, bytes]) => ({ name, bytes }));
	const [best] = rankFiles(files, episode, signature);
	if (!best || best.score < 0) return undefined;
	return { name: best.file.name, bytes: best.file.bytes };
}
