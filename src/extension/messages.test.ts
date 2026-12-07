import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeBinary, encodeBinary } from './messages.ts';

const setTarget = (target: string) => Object.assign(globalThis, { __ANISUB_BROWSER__: target });

test('the Chromium build sends binary bodies as base64 and gets the same bytes back', () => {
	setTarget('chromium');
	// larger than one conversion slice, with every byte value
	const bytes = Uint8Array.from({ length: 70_000 }, (_, index) => index % 256);
	const encoded = encodeBinary(bytes.buffer);
	assert.equal(typeof (encoded as { base64: string }).base64, 'string');
	assert.deepEqual(new Uint8Array(decodeBinary(encoded) as ArrayBuffer), bytes);
});

test('the Firefox build passes binary bodies through unchanged', () => {
	setTarget('firefox');
	const buffer = new Uint8Array([1, 2, 3]).buffer;
	assert.equal(encodeBinary(buffer), buffer);
	assert.equal(decodeBinary(buffer), buffer);
});

test('JSON bodies are not mistaken for binary ones', () => {
	assert.deepEqual(decodeBinary({ data: [1] }), { data: [1] });
	assert.equal(decodeBinary(null), null);
});
