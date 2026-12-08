import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JimakuClient, JimakuError, type HttpGet, type ResponseCache } from './api.ts';

function mapCache(): ResponseCache & { values: Map<string, unknown> } {
	const values = new Map<string, unknown>();
	return { values, get: (key) => values.get(key), set: (key, value) => void values.set(key, value) };
}

test('an empty file list is not cached, so files uploaded later show up', async () => {
	let uploaded = false;
	const http: HttpGet = async () => ({ status: 200, headers: {}, body: uploaded ? [{ name: 'Show - 04.srt', url: 'u' }] : [] });
	const client = new JimakuClient(http, () => 'key', mapCache(), 0);

	assert.deepEqual(await client.files(1, 4), []);
	uploaded = true;
	assert.equal((await client.files(1, 4))[0]?.name, 'Show - 04.srt');
});

test('a non-empty list is cached', async () => {
	let requests = 0;
	const http: HttpGet = async () => {
		requests++;
		return { status: 200, headers: {}, body: [{ id: 1, name: 'Show' }] };
	};
	const client = new JimakuClient(http, () => 'key', mapCache(), 0);

	await client.search('Show');
	await client.search('Show');
	assert.equal(requests, 1);
});

test('file lists are read from the cache with a shorter maximum age than searches', async () => {
	const maxAges: (number | undefined)[] = [];
	const cache: ResponseCache = { get: (_key, maxAgeMs) => void maxAges.push(maxAgeMs), set: () => {} };
	const http: HttpGet = async () => ({ status: 200, headers: {}, body: [] });
	const client = new JimakuClient(http, () => 'key', cache, 0);

	await client.search('Show');
	await client.files(1);
	assert.equal(maxAges[0], undefined);
	assert.equal(maxAges[1], 3600 * 1000);
});

test('a response that is not a list throws and is not cached', async () => {
	const cache = mapCache();
	const http: HttpGet = async () => ({ status: 200, headers: {}, body: null });
	const client = new JimakuClient(http, () => 'key', cache, 0);

	await assert.rejects(client.search('Show'), (error) => error instanceof JimakuError && error.kind === 'http');
	assert.equal(cache.values.size, 0);
});
