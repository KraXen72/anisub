// CJK unified ideographs (+ extension A), the iteration mark 々 and the counter ヶ count as kanji
const KANJI = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff々〆ヶ]/;
const KANA = /[\u3041-\u3096\u30a1-\u30fa\u30fc]/;
const HIRAGANA_ONLY = /^[\u3041-\u3096\u30fc]+$/;

export const isKanji = (char: string) => KANJI.test(char);
export const hasKanji = (text: string) => KANJI.test(text);
export const hasKana = (text: string) => KANA.test(text);
export const isHiraganaOnly = (text: string) => HIRAGANA_ONLY.test(text);
export const hasJapanese = (text: string) => KANA.test(text) || KANJI.test(text);

/** Convert katakana to hiragana; other characters pass through. */
export function toHiragana(text: string): string {
	return text.replace(/[\u30a1-\u30f6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
}
