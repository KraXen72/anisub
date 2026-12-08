import { hasJapanese, hasKanji, KANJI_CHARACTERS, toHiragana } from '../japanese.ts';
import { alignReading, type Segment } from './align.ts';
import { toRomaji } from './romaji.ts';

/** A morpheme from the analyzer; `reading` is katakana, missing for unknown words. */
export type Token = { surface: string; reading?: string; particle?: boolean };
export type Tokenize = (text: string) => Token[];

/** `kana`: hiragana over kanji only. `romaji`: romaji over every word, kana included. */
export type ReadingStyle = 'kana' | 'romaji';

// ｜漢字《かんじ》 (explicit base) or 漢字（かんじ） / 漢字(かんじ) / 漢字《かんじ》 written right after the kanji
const EMBEDDED_READING = new RegExp(
	String.raw`[｜|]([^｜|《\n]+)《([\u3041-\u3096\u30fc]+)》|([${KANJI_CHARACTERS}]+)[（(《]([\u3041-\u3096\u30fc]+)[）)》]`,
	'gu',
);

/**
 * Split a subtitle line into segments with readings: hiragana over kanji, or romaji over every word.
 * Readings already written into the subtitle file win over the analyzer and are never shown twice.
 * Without a tokenizer, only the file's own readings are used.
 */
export function annotate(text: string, tokenize: Tokenize | null, style: ReadingStyle = 'kana'): Segment[] {
	const segments: Segment[] = [];
	let plainStart = 0;
	for (const match of text.matchAll(EMBEDDED_READING)) {
		segments.push(...annotatePlain(text.slice(plainStart, match.index), tokenize, style));
		const base = match[1] ?? match[3];
		const reading = match[2] ?? match[4];
		segments.push(...annotateEmbedded(base, reading, tokenize, style));
		plainStart = match.index + match[0].length;
	}
	segments.push(...annotatePlain(text.slice(plainStart), tokenize, style));
	return mergePlainSegments(segments);
}

/** Segments for one word: hiragana aligned over its kanji, or its whole romaji reading. */
function wordSegments(surface: string, reading: string, style: ReadingStyle, particle = false): Segment[] {
	if (style === 'kana') return alignReading(surface, reading);
	return [{ text: surface, reading: toRomaji(reading, particle) }];
}

/**
 * Files often write the reading after a longer kanji run than it covers: 近接猟兵（りょうへい）.
 * Attach the reading to the trailing words whose analyzer readings spell it, and annotate the rest normally.
 */
function annotateEmbedded(base: string, reading: string, tokenize: Tokenize | null, style: ReadingStyle): Segment[] {
	if (!tokenize || [...base].length < 3) return wordSegments(base, reading, style);

	const tokens = tokenize(base);
	let trailingReading = '';
	let trailingSurface = '';
	for (let i = tokens.length - 1; i > 0; i--) {
		trailingReading = toHiragana(tokens[i].reading ?? '') + trailingReading;
		trailingSurface = tokens[i].surface + trailingSurface;
		if (trailingReading !== reading) continue;

		const prefix = base.slice(0, base.length - trailingSurface.length);
		return [...annotatePlain(prefix, tokenize, style), ...wordSegments(trailingSurface, reading, style)];
	}
	return wordSegments(base, reading, style);
}

function annotatePlain(text: string, tokenize: Tokenize | null, style: ReadingStyle): Segment[] {
	if (!text) return [];
	const needsReadings = style === 'romaji' ? hasJapanese(text) : hasKanji(text);
	if (!tokenize || !needsReadings) return [{ text }];

	return tokenize(text).flatMap((token) => {
		if (!hasJapanese(token.surface)) return [{ text: token.surface }];
		const known = token.reading && token.reading !== '*' ? token.reading : '';
		// unknown words written in kana can still be read out; unknown kanji can't
		const reading = known || (style === 'romaji' && !hasKanji(token.surface) ? token.surface : '');
		return reading ? wordSegments(token.surface, reading, style, token.particle) : [{ text: token.surface }];
	});
}

function mergePlainSegments(segments: Segment[]): Segment[] {
	const merged: Segment[] = [];
	for (const segment of segments) {
		const last = merged.at(-1);
		if (last && !last.reading && !segment.reading) last.text += segment.text;
		else merged.push({ ...segment });
	}
	return merged;
}
