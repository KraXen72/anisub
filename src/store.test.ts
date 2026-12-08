import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageKey, Store, type KeyValue } from './store.ts';

function memory(): KeyValue {
	const values = new Map<string, unknown>();
	return {
		get: <T>(key: string, fallback: T) => (values.has(key) ? (values.get(key) as T) : fallback),
		set: (key, value) => values.set(key, structuredClone(value)),
		remove: (key) => values.delete(key),
		keys: () => [...values.keys()],
	};
}

test('the series choice is shared across sites; the offset is per site', () => {
	const store = new Store(memory());
	store.setSeries('sousou no frieren', { entryId: 729, entryName: 'Sousou no Frieren' });
	store.setOffset('sousou no frieren', 'site-x.example', 1200);

	assert.equal(store.series('sousou no frieren')?.entryId, 729);
	assert.equal(store.offset('sousou no frieren', 'site-x.example'), 1200);
	assert.equal(store.offset('sousou no frieren', 'site-y.example'), undefined);
});

test('settings fall back to defaults for missing fields', () => {
	const store = new Store(memory());
	store.updateSettings({ position: 'bottom' });
	const settings = store.settings();
	assert.equal(settings.position, 'bottom');
	assert.equal(settings.readings, 'furigana');
});

test('cached responses expire after 7 days', () => {
	let now = 0;
	const store = new Store(memory(), () => now);
	const cache = store.responseCache();
	cache.set('https://jimaku.cc/api/x', [1]);
	now = 6 * 24 * 3600 * 1000;
	assert.deepEqual(cache.get('https://jimaku.cc/api/x'), [1]);
	now = 8 * 24 * 3600 * 1000;
	assert.equal(cache.get('https://jimaku.cc/api/x'), undefined);
});

test('a read can ask for a shorter maximum age', () => {
	let now = 0;
	const store = new Store(memory(), () => now);
	const cache = store.responseCache();
	cache.set('files', [1]);
	now = 2 * 3600 * 1000;
	assert.equal(cache.get('files', 3600 * 1000), undefined);
	assert.deepEqual(cache.get('files'), [1]);
});

test('the cache keeps only the newest 40 responses', () => {
	let now = 0;
	const store = new Store(memory(), () => now);
	const cache = store.responseCache();
	for (let i = 0; i < 45; i++) {
		now = i;
		cache.set(`url-${i}`, i);
	}
	assert.equal(cache.get('url-0'), undefined);
	assert.equal(cache.get('url-44'), 44);
});

test('page keys drop the episode part of the URL', () => {
	assert.equal(pageKey('https://reanime.cz/watch/frieren-x1?ep=3'), 'reanime.cz/watch/frieren-x1');
	assert.equal(pageKey('https://mkissa.to/anime/3Y5YdwDQrGBsYdKNp/p-12-sub'), 'mkissa.to/anime/3Y5YdwDQrGBsYdKNp');
	assert.equal(pageKey('https://www.example.cc/anime/frieren/episode-7'), 'example.cc/anime/frieren');
	assert.equal(pageKey('https://example.cc/watch/frieren-episode-7'), 'example.cc/watch/frieren');
	assert.equal(pageKey('https://example.cc/watch/solo-leveling-s2/4'), 'example.cc/watch/solo-leveling-s2');
});

test('page keys keep a series id that comes before the episode part', () => {
	assert.equal(pageKey('https://site.tv/anime/21/episode-5'), 'site.tv/anime/21');
	assert.equal(pageKey('https://site.tv/anime/1535/episode-2'), 'site.tv/anime/1535');
	assert.equal(pageKey('https://site.tv/anime/12345?ep=3'), 'site.tv/anime/12345');
});
