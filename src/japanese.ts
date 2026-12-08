/**
 * The characters that count as kanji, for a regex character class with the `u` flag: CJK unified ideographs
 * (with extension A, and extensions B and later such as 𠮟), compatibility ideographs, the iteration mark 々,
 * 〆 and the counter ヶ.
 */
export const KANJI_CHARACTERS = String.raw`\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{3134f}々〆ヶ`;
const KANJI = new RegExp(`[${KANJI_CHARACTERS}]`, 'u');
const KANA = /[\u3041-\u3096\u30a1-\u30fa\u30fc]/;
const HIRAGANA_ONLY = /^[\u3041-\u3096\u30fc]+$/;

export const isKanji = (char: string) => KANJI.test(char);
export const hasKanji = (text: string) => KANJI.test(text);
export const hasKana = (text: string) => KANA.test(text);
export const isHiraganaOnly = (text: string) => HIRAGANA_ONLY.test(text);
export const hasJapanese = (text: string) => KANA.test(text) || KANJI.test(text);

const KANJI_DIGITS: Record<string, number> = {
	〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
}; // fmt: skip

/** Parse 12, １２ or 十二 into a number. */
export function parseNumber(text: string): number | undefined {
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

/** Convert katakana to hiragana; other characters pass through. */
export function toHiragana(text: string): string {
	return text.replace(/[\u30a1-\u30f6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
}
