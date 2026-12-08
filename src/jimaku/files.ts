import { unzipSync } from 'fflate';
import { parseNumber } from '../japanese.ts';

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
	const base = baseName(name)
		// full-width digits and signs (０３, ＃) become ASCII
		.normalize('NFKC')
		.replace(/\.[a-z0-9]+$/i, '')
		// air dates and times, such as 2010-04-08 or [04-08_18-00-00]; they would read as episode ranges
		.replace(/\b(?:19|20)\d{2}[-./]\d{1,2}[-./]\d{1,2}\b/g, ' ')
		.replace(/\b\d{1,2}-\d{1,2}[_ ]\d{1,2}[-:]\d{2}(?:[-:]\d{2})?\b/g, ' ')
		.replace(/\b(?:1080|720|480|2160|1440|360)p?\b|\bx26[45]\b|\b(?:10|8)-?bits?\b|\bh\.?26[45]\b/gi, ' ')
		.replace(/\[[0-9A-F]{8}\]/g, ' ')
		.replace(/\b(?:19|20)\d{2}\b/g, ' ');

	const seasonEpisode = /S\d{1,2}E(\d{1,4})/i.exec(base);
	if (seasonEpisode) return [Number(seasonEpisode[1])];

	const kanjiEpisode = /第\s*(\d{1,4}|[〇一二三四五六七八九十]+)\s*話/.exec(base);
	const kanjiNumber = kanjiEpisode ? parseNumber(kanjiEpisode[1]) : undefined;
	if (kanjiNumber !== undefined) return [kanjiNumber];

	const range = episodeRange(base);
	if (range) return range;

	for (const pattern of SINGLE_EPISODE_PATTERNS) {
		const match = pattern.exec(base);
		if (!match?.indices?.[1]) continue;
		// `03.5` is a recap between episodes 3 and 4, which matches neither
		const isDecimal = /^\.\d(?!\d)/.test(base.slice(match.indices[1][1]));
		return isDecimal ? [] : [Number(match[1])];
	}
	return [];
}

const RANGE_END = String.raw`(?=$|[\s_\])(.])`;
const RANGE_PATTERNS = [
	// `01-04`, `01~04`, `01 ～ 04`
	new RegExp(String.raw`(?:^|[\s_[(#-])(\d{1,4})(?:-|\s*[~～]\s*)(\d{1,4})${RANGE_END}`),
	// `01 - 04` only at the start, after a bracket or after a ` - ` separator: in `Kaiju No. 8 - 09` the dash separates title and episode
	new RegExp(String.raw`(?:^|[[(]\s*|\s-\s)(\d{1,4})\s+-\s+(\d{1,4})${RANGE_END}`),
];

/** The episodes of a batch name such as `Show - 01-04`, or undefined if the name has no range. */
function episodeRange(base: string): number[] | undefined {
	for (const pattern of RANGE_PATTERNS) {
		const match = pattern.exec(base);
		if (!match) continue;
		const from = Number(match[1]);
		const to = Number(match[2]);
		if (to > from && to - from < 200) return Array.from({ length: to - from + 1 }, (_, i) => from + i);
	}
	return undefined;
}

// the `d` flag records where the episode number ends, to spot decimals such as `03.5`
const SINGLE_EPISODE_PATTERNS = [
	/\s-\s(\d{1,4})(?:v\d)?(?=$|[\s[(.])/d,
	/\[(\d{1,4})(?:v\d)?\]/d,
	/(?:^|[^a-z])E(?:p|pisode)?\.?\s?(\d{1,4})(?!\d)/di,
	/#(\d{1,4})\b/d,
	/(?:^|[\s_.])(\d{1,4})(?=$|[\s_.])/d,
];

const baseName = (path: string) => path.split('/').at(-1) ?? path;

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

/**
 * A file with its score for one episode. Files that don't fit have a negative score and a `reason`;
 * `unsupported` files (archives AniSub can't open, other file types) can't be chosen by hand either.
 */
export type RankedFile<F> = { file: F; score: number; reason?: string; unsupported?: boolean };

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
	if (kind === 'unsupported-archive') return { file, score: -1, reason: '.rar/.7z archives are not supported', unsupported: true };
	if (kind === 'other') return { file, score: -1, reason: 'not a text subtitle file', unsupported: true };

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

/** Subtitle files in a zip, without the resource-fork copies (`__MACOSX/`, `._name`) that macOS adds. */
function isSubtitleEntry(name: string): boolean {
	const isMacMetadata = name.startsWith('__MACOSX/') || baseName(name).startsWith('._');
	return SUBTITLE_IN_ZIP.test(name) && !isMacMetadata;
}

/**
 * Unpack a zip in memory and return the subtitle file for the episode, or undefined if none fits.
 * With several files, one must name the episode: otherwise the first file would be a guess.
 */
export function subtitleFromZip(
	zip: Uint8Array,
	episode: number | undefined,
	signature?: string,
): { name: string; bytes: Uint8Array } | undefined {
	const entries = unzipSync(zip, { filter: (entry) => isSubtitleEntry(entry.name) });
	const files = Object.entries(entries).map(([name, bytes]) => ({ name: decodeEntryName(name), bytes }));
	const [best] = rankFiles(files, episode, signature);
	if (!best || best.score < 0) return undefined;

	const namesEpisode = episode === undefined || episodesInName(best.file.name).includes(episode);
	if (files.length > 1 && !namesEpisode) return undefined;
	return { name: best.file.name, bytes: best.file.bytes };
}

/**
 * fflate reads names without the zip's UTF-8 flag as Latin-1, but Japanese zips made on Windows store
 * them in Shift-JIS (CP932), and some tools write UTF-8 without setting the flag. Re-decode such names,
 * keeping them when neither encoding fits.
 */
function decodeEntryName(name: string): string {
	if (!/[\x80-\xff]/.test(name) || /[^\x00-\xff]/.test(name)) return name;
	const bytes = Uint8Array.from(name, (char) => char.charCodeAt(0));
	for (const encoding of ['utf-8', 'shift_jis']) {
		try {
			return new TextDecoder(encoding, { fatal: true }).decode(bytes);
		} catch {
			// try the next encoding
		}
	}
	return name;
}
