import { toRomaji as kanaToRomaji } from 'wanakana';

// The particles は, へ and を are written with the kana for ha, he and wo but pronounced wa, e and o.
const SPOKEN_PARTICLES: Record<string, string> = { は: 'wa', ハ: 'wa', へ: 'e', ヘ: 'e', を: 'o', ヲ: 'o' };

/** Romaji for a word's kana reading (Hepburn, via WanaKana): きょう → kyou; particles as pronounced. */
export function toRomaji(kana: string, particle = false): string {
	if (particle && kana in SPOKEN_PARTICLES) return SPOKEN_PARTICLES[kana];
	return kanaToRomaji(kana);
}
