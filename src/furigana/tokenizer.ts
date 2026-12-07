import DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries.js';
import Tokenizer from 'kuromoji/src/Tokenizer.js';
import type { Tokenize } from './annotate.ts';

/** The IPADIC files kuromoji needs; each is gzip-compressed. */
export const DICTIONARY_FILES = [
	'base.dat.gz', 'check.dat.gz', 'tid.dat.gz', 'tid_pos.dat.gz', 'tid_map.dat.gz', 'cc.dat.gz',
	'unk.dat.gz', 'unk_pos.dat.gz', 'unk_map.dat.gz', 'unk_char.dat.gz', 'unk_compat.dat.gz', 'unk_invoke.dat.gz',
] as const; // fmt: skip

export type DictionaryFile = (typeof DICTIONARY_FILES)[number];

/** Returns the decompressed bytes of one dictionary file. */
export type LoadDictionaryFile = (name: DictionaryFile) => Promise<ArrayBuffer>;

/** Build a kuromoji tokenizer from the IPADIC files, loaded through `loadFile`. */
export async function createTokenizer(loadFile: LoadDictionaryFile): Promise<Tokenize> {
	const buffers = await Promise.all(DICTIONARY_FILES.map((name) => loadFile(name)));
	const file = (name: DictionaryFile) => buffers[DICTIONARY_FILES.indexOf(name)];

	const dictionaries = new DynamicDictionaries();
	dictionaries.loadTrie(new Int32Array(file('base.dat.gz')), new Int32Array(file('check.dat.gz')));
	dictionaries.loadTokenInfoDictionaries(
		new Uint8Array(file('tid.dat.gz')),
		new Uint8Array(file('tid_pos.dat.gz')),
		new Uint8Array(file('tid_map.dat.gz')),
	);
	dictionaries.loadConnectionCosts(new Int16Array(file('cc.dat.gz')));
	dictionaries.loadUnknownDictionaries(
		new Uint8Array(file('unk.dat.gz')),
		new Uint8Array(file('unk_pos.dat.gz')),
		new Uint8Array(file('unk_map.dat.gz')),
		new Uint8Array(file('unk_char.dat.gz')),
		new Uint32Array(file('unk_compat.dat.gz')),
		new Uint8Array(file('unk_invoke.dat.gz')),
	);

	const tokenizer = new Tokenizer(dictionaries);
	return (text) =>
		tokenizer.tokenize(text).map((token) => ({
			surface: token.surface_form,
			reading: token.reading,
			particle: token.pos === '助詞',
		}));
}

/** Decompress a gzip file with the platform's streaming decompressor. */
export async function gunzip(bytes: ArrayBuffer): Promise<ArrayBuffer> {
	const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
	return new Response(stream).arrayBuffer();
}
