import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeCueIndices, estimateOffset, offsetFromTap, subtitleTime, TAP_REACTION_MS } from './timing.ts';

const cues = [
	{ start: 1000, end: 3000, text: 'a' },
	{ start: 2500, end: 4000, text: 'b' },
	{ start: 5000, end: 6000, text: 'c' },
	{ start: 10_000, end: 12_000, text: 'd' },
];

test('finds the cues showing at a time, including overlaps', () => {
	assert.deepEqual(activeCueIndices(cues, 0), []);
	assert.deepEqual(activeCueIndices(cues, 1500), [0]);
	assert.deepEqual(activeCueIndices(cues, 2700), [0, 1]);
	assert.deepEqual(activeCueIndices(cues, 4500), []);
	assert.deepEqual(activeCueIndices(cues, 11_999), [3]);
	assert.deepEqual(activeCueIndices(cues, 12_000), []);
});

test('a long sign stays active while many short lines start after it', () => {
	const sign = { start: 0, end: 30_000, text: 'SIGN' };
	const lines = Array.from({ length: 12 }, (_, i) => ({ start: 1000 + i * 2000, end: 2500 + i * 2000, text: `line ${i}` }));
	assert.deepEqual(activeCueIndices([sign, ...lines], 23_500), [0, 12]);
	assert.deepEqual(activeCueIndices([sign, ...lines], 31_000), []);
});

test('lookup works after seeking backwards and forwards', () => {
	const times = [11_000, 1500, 5500, 2700, 0];
	assert.deepEqual(
		times.map((time) => activeCueIndices(cues, time)),
		[[3], [0], [2], [0, 1], []],
	);
});

test('the offset shifts subtitle time against video time', () => {
	assert.equal(subtitleTime(10, 0), 10_000);
	assert.equal(subtitleTime(10, 1500), 11_500);
	assert.equal(subtitleTime(10, -250), 9750);
});

test('sync to line: the tapped line then starts when it was spoken', () => {
	// line starts at 65 s in the file; the viewer hears it at video time 60 s and taps a moment later
	const cue = { start: 65_000, end: 67_000, text: '' };
	const tapAt = 60 + TAP_REACTION_MS / 1000;
	const offset = offsetFromTap(cue, tapAt);
	assert.equal(offset, 5000);
	assert.equal(subtitleTime(60, offset), cue.start);
});

test('estimates the offset from English cue starts, despite missing and extra lines', () => {
	const japanese = Array.from({ length: 200 }, (_, i) => 5000 + i * 7000 + (i % 3) * 400);
	const shift = 2340;
	// the English track has most lines (a few dropped), shifted, with small timing noise, plus some extras
	const english = japanese
		.filter((_, i) => i % 7 !== 0)
		.map((start, i) => start - shift + ((i * 37) % 120) - 60)
		.concat([1234, 99_999, 500_000]);

	const estimate = estimateOffset(japanese, english);
	assert.ok(estimate);
	assert.ok(Math.abs(estimate.offsetMs - shift) <= 100, `estimated ${estimate.offsetMs}`);
	assert.ok(estimate.confidence > 0.8);
});

test('no estimate from too few cues', () => {
	assert.equal(estimateOffset([1, 2, 3], [1, 2, 3]), undefined);
});
