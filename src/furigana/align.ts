import { hasKanji, isKanji, toHiragana } from '../japanese.ts';

/** A piece of a subtitle line; `reading` (hiragana) is shown as furigana above `text`. */
export type Segment = { text: string; reading?: string };

/**
 * Split a word into segments so readings sit only over its kanji.
 * Example: 食べ物 + たべもの → 食(た) べ 物(もの).
 * When the kana in the word don't line up with the reading, the whole word gets the whole reading.
 */
export function alignReading(surface: string, reading: string): Segment[] {
	const hiraganaReading = toHiragana(reading);
	if (!hasKanji(surface) || !hiraganaReading || toHiragana(surface) === hiraganaReading) {
		return [{ text: surface }];
	}

	const runs = splitKanjiRuns(surface);
	const pattern = runs.map((run) => (run.kanji ? '(.+?)' : escapeRegExp(toHiragana(run.text)))).join('');
	const match = new RegExp(`^${pattern}$`).exec(hiraganaReading);
	if (!match) return [{ text: surface, reading: hiraganaReading }];

	let group = 1;
	return runs.map((run) => (run.kanji ? { text: run.text, reading: match[group++] } : { text: run.text }));
}

type Run = { text: string; kanji: boolean };

function splitKanjiRuns(text: string): Run[] {
	const runs: Run[] = [];
	for (const char of text) {
		const kanji = isKanji(char);
		const last = runs.at(-1);
		if (last && last.kanji === kanji) last.text += char;
		else runs.push({ text: char, kanji });
	}
	return runs;
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
