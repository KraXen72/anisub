import { hasKanji, toHiragana } from '../japanese.ts';
import { alignReading, type Segment } from './align.ts';

/** A morpheme from the analyzer; `reading` is katakana, missing for unknown words. */
export type Token = { surface: string; reading?: string };
export type Tokenize = (text: string) => Token[];

// ｜漢字《かんじ》 (explicit base) or 漢字（かんじ） / 漢字(かんじ) / 漢字《かんじ》 written right after the kanji
const EMBEDDED_READING =
	/[｜|]([^｜|《\n]+)《([\u3041-\u3096\u30fc]+)》|([\u3400-\u4dbf\u4e00-\u9fff々〆ヶ]+)[（(《]([\u3041-\u3096\u30fc]+)[）)》]/g;

/**
 * Split a subtitle line into segments with furigana readings over kanji.
 * Readings already written into the subtitle file win over the analyzer and are never shown twice.
 * Without a tokenizer, only the file's own readings are used.
 */
export function annotate(text: string, tokenize: Tokenize | null): Segment[] {
	const segments: Segment[] = [];
	let plainStart = 0;
	for (const match of text.matchAll(EMBEDDED_READING)) {
		segments.push(...annotatePlain(text.slice(plainStart, match.index), tokenize));
		const base = match[1] ?? match[3];
		const reading = match[2] ?? match[4];
		segments.push(...annotateEmbedded(base, reading, tokenize));
		plainStart = match.index + match[0].length;
	}
	segments.push(...annotatePlain(text.slice(plainStart), tokenize));
	return mergePlainSegments(segments);
}

/**
 * Files often write the reading after a longer kanji run than it covers: 近接猟兵（りょうへい）.
 * Attach the reading to the trailing words whose analyzer readings spell it, and annotate the rest normally.
 */
function annotateEmbedded(base: string, reading: string, tokenize: Tokenize | null): Segment[] {
	if (!tokenize || [...base].length < 3) return alignReading(base, reading);

	const tokens = tokenize(base);
	let trailingReading = '';
	let trailingSurface = '';
	for (let i = tokens.length - 1; i > 0; i--) {
		trailingReading = toHiragana(tokens[i].reading ?? '') + trailingReading;
		trailingSurface = tokens[i].surface + trailingSurface;
		if (trailingReading !== reading) continue;

		const prefix = base.slice(0, base.length - trailingSurface.length);
		return [...annotatePlain(prefix, tokenize), ...alignReading(trailingSurface, reading)];
	}
	return alignReading(base, reading);
}

function annotatePlain(text: string, tokenize: Tokenize | null): Segment[] {
	if (!text) return [];
	if (!tokenize || !hasKanji(text)) return [{ text }];

	return tokenize(text).flatMap((token) => {
		const reading = token.reading && token.reading !== '*' ? token.reading : '';
		return reading ? alignReading(token.surface, reading) : [{ text: token.surface }];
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
