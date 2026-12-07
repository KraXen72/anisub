import { parse as parseSrtOrVtt } from '@plussub/srt-vtt-parser';
import { parse as parseAss } from 'ass-compiler';
import { hasJapanese, hasKana } from '../japanese.ts';

/** One subtitle line; times in milliseconds of subtitle time. */
export type Cue = { start: number; end: number; text: string };

export type ParseOptions = {
	/** Drop ASS signs, songs and typesetting so only dialogue remains. */
	dropSigns: boolean;
	/** Keep every dialogue line instead of only Japanese ones (for reading the site's English subtitles). */
	anyLanguage?: boolean;
};

/** Parse SRT, WebVTT or ASS/SSA text into time-sorted dialogue cues; Japanese lines only unless `anyLanguage`. */
export function parseSubtitle(text: string, options: ParseOptions): Cue[] {
	const content = text.replace(/^\uFEFF/, '');
	const isAss = /^\s*\[Script Info\]/i.test(content) || /^\[Events\]/im.test(content);
	const cues = isAss ? parseAssCues(content, options) : parseTextCues(content);
	const keepLines = options.anyLanguage ? (cue: Cue) => cue : (cue: Cue) => ({ ...cue, text: japaneseLines(cue.text) });
	return mergeDuplicates(cues.map(keepLines).filter((cue) => cue.text && cue.end > cue.start));
}

function parseTextCues(text: string): Cue[] {
	// the parser expects LF line endings and a WEBVTT header to switch to VTT
	const normalized = text.replace(/\r\n?/g, '\n').trim();
	const { entries } = parseSrtOrVtt(normalized);
	return entries.map((entry) => ({
		start: entry.from,
		end: entry.to,
		text: stripMarkup(entry.text),
	}));
}

// Style-name words that mark songs, signs and credits in fansub/TV ASS files.
const NON_DIALOGUE_STYLE_WORDS = new Set([
	'sign', 'signs', 'song', 'songs', 'op', 'ed', 'opening', 'ending', 'insert', 'karaoke', 'kara',
	'kfx', 'fx', 'lyrics', 'staff', 'credit', 'credits', 'title', 'logo', 'note', 'notes', 'ttl',
]); // fmt: skip

function isNonDialogueStyle(style: string): boolean {
	const words = style.toLowerCase().split(/[^a-z]+/);
	return words.some((word) => NON_DIALOGUE_STYLE_WORDS.has(word));
}

type AssLine = { start: number; end: number; style: string; raw: string; text: string };

function parseAssCues(text: string, options: ParseOptions): Cue[] {
	const parsed = parseAss(text);
	const lines: AssLine[] = parsed.events.dialogue.map((event) => ({
		start: Math.round(event.Start * 1000),
		end: Math.round(event.End * 1000),
		style: event.Style,
		raw: event.Text.raw,
		text: stripMarkup(event.Text.raw),
	}));

	const japaneseStyles = options.anyLanguage ? undefined : stylesWithJapaneseDialogue(lines);
	const dialogueLines = japaneseStyles ? lines.filter((line) => japaneseStyles.has(line.style)) : lines;
	const keptLines = options.dropSigns ? dropTypesetting(dialogueLines) : dialogueLines;
	return keptLines.map((line) => ({ start: line.start, end: line.end, text: line.text }));
}

// Simplified-Chinese characters that Japanese writes differently (对/対, 为/為, 过/過, …) or never uses.
const CHINESE_ONLY = /[们这说么吧呢吗没个为对还让给过吃话请问]/;

/**
 * Bilingual files (JP + Chinese) put each language in its own styles.
 * A style is Chinese when its lines lack kana and many use simplified-only characters.
 * Kanji-only signs (魔法店) have no kana either, so a lack of kana alone doesn't drop a style.
 * English lines are removed line by line later.
 */
function stylesWithJapaneseDialogue(lines: AssLine[]): Set<string> {
	const counts = new Map<string, { total: number; withKana: number; chinese: number }>();
	for (const line of lines) {
		const count = counts.get(line.style) ?? { total: 0, withKana: 0, chinese: 0 };
		count.total++;
		if (hasKana(line.text)) count.withKana++;
		if (CHINESE_ONLY.test(line.text)) count.chinese++;
		counts.set(line.style, count);
	}

	const isChinese = ({ total, withKana, chinese }: { total: number; withKana: number; chinese: number }) =>
		withKana / total < 0.15 && chinese / total >= 0.3;
	return new Set([...counts].filter(([, count]) => !isChinese(count)).map(([style]) => style));
}

/**
 * Remove signs, songs and drawings. Some TV-caption files position every dialogue line with \pos,
 * so \pos/\move only count as typesetting when a minority of lines use them.
 */
function dropTypesetting(lines: AssLine[]): AssLine[] {
	const positioned = (line: AssLine) => /\\(pos|move)\s*\(/.test(line.raw);
	const positionedShare = lines.filter(positioned).length / Math.max(1, lines.length);
	const positionMarksSigns = positionedShare < 0.4;

	return lines.filter((line) => {
		if (isNonDialogueStyle(line.style)) return false;
		if (/\\p[1-9]/.test(line.raw)) return false;
		if (positionMarksSigns && positioned(line)) return false;
		return true;
	});
}

/** Remove ASS override blocks and HTML/VTT tags; turn ASS line breaks into newlines. */
export function stripMarkup(text: string): string {
	return text
		.replace(/\{[^}]*\}/g, '')
		.replace(/<[^>]+>/g, '')
		.replace(/\\[Nn]/g, '\n')
		.replace(/\\h/g, ' ')
		// TV closed captions mark a sentence that continues in the next cue with an arrow
		.replace(/[➨➡→]\s*$/gm, '')
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean)
		.join('\n');
}

/** Keep only the lines of a cue that contain Japanese, so English halves of bilingual cues disappear. */
function japaneseLines(text: string): string {
	return text
		.split('\n')
		.filter((line) => hasJapanese(line))
		.join('\n');
}

/** Sort cues and merge identical text that repeats in overlapping or touching lines. */
function mergeDuplicates(cues: Cue[]): Cue[] {
	const sorted = [...cues].sort((a, b) => a.start - b.start || a.end - b.end);
	const merged: Cue[] = [];
	const lastByText = new Map<string, Cue>();
	for (const cue of sorted) {
		const previous = lastByText.get(cue.text);
		if (previous && cue.start <= previous.end + 50) {
			previous.end = Math.max(previous.end, cue.end);
			continue;
		}

		const copy = { ...cue };
		merged.push(copy);
		lastByText.set(cue.text, copy);
	}
	return merged;
}
