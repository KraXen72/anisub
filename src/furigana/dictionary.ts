import { gmDownload } from '../gm.ts';
import type { Tokenize } from './annotate.ts';
import { createTokenizer, gunzip, type DictionaryFile } from './tokenizer.ts';

// Pinned with the kuromoji version bundled into the script.
const DICTIONARY_URL = 'https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict/';
const DATABASE = 'anisub';
const STORE = 'kuromoji-0.1.2';

let tokenizer: Promise<Tokenize> | undefined;

/**
 * Load the IPADIC dictionary (~17 MB compressed) once per frame and build the tokenizer.
 * Compressed files are cached in this site's IndexedDB; the manager's downloads also hit the HTTP cache.
 */
export function loadTokenizer(): Promise<Tokenize> {
	if (tokenizer) return tokenizer;

	const loading = createTokenizer(loadDictionaryFile);
	tokenizer = loading;
	// after a failed download, the next call tries again
	loading.catch(() => {
		if (tokenizer === loading) tokenizer = undefined;
	});
	return loading;
}

async function loadDictionaryFile(name: DictionaryFile): Promise<ArrayBuffer> {
	const database = await openDatabase().catch(() => undefined);
	const cached = database ? await read(database, name).catch(() => undefined) : undefined;
	if (cached) return gunzip(cached);

	const compressed = await gmDownload(DICTIONARY_URL + name);
	if (database) await write(database, name, compressed).catch(() => undefined);
	return gunzip(compressed);
}

function openDatabase(): Promise<IDBDatabase> {
	const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
	const request = indexedDB.open(DATABASE, 1);
	request.onupgradeneeded = () => request.result.createObjectStore(STORE);
	request.onsuccess = () => resolve(request.result);
	request.onerror = () => reject(request.error);
	return promise;
}

function read(database: IDBDatabase, key: string): Promise<ArrayBuffer | undefined> {
	const { promise, resolve, reject } = Promise.withResolvers<ArrayBuffer | undefined>();
	const request = database.transaction(STORE).objectStore(STORE).get(key);
	request.onsuccess = () => resolve(request.result);
	request.onerror = () => reject(request.error);
	return promise;
}

function write(database: IDBDatabase, key: string, value: ArrayBuffer): Promise<void> {
	const { promise, resolve, reject } = Promise.withResolvers<void>();
	const transaction = database.transaction(STORE, 'readwrite');
	transaction.objectStore(STORE).put(value, key);
	transaction.oncomplete = () => resolve();
	transaction.onerror = () => reject(transaction.error);
	return promise;
}
