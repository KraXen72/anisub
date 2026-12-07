// kuromoji's own loader needs Node's `path` and XHR; AniSub builds the dictionary from these internals instead.
declare module 'kuromoji/src/dict/DynamicDictionaries.js' {
	export default class DynamicDictionaries {
		loadTrie(base: Int32Array, check: Int32Array): this;
		loadTokenInfoDictionaries(tokenInfo: Uint8Array, pos: Uint8Array, targetMap: Uint8Array): this;
		loadConnectionCosts(costs: Int16Array): this;
		loadUnknownDictionaries(
			unk: Uint8Array,
			unkPos: Uint8Array,
			unkMap: Uint8Array,
			catMap: Uint8Array,
			compatCatMap: Uint32Array,
			invokeDef: Uint8Array,
		): this;
	}
}

declare module 'kuromoji/src/Tokenizer.js' {
	import type DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries.js';
	import type { IpadicFeatures } from 'kuromoji';

	export default class Tokenizer {
		constructor(dictionaries: DynamicDictionaries);
		tokenize(text: string): IpadicFeatures[];
	}
}
