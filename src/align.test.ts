import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignToJapanese } from './align.ts';

const cue = (start: number, end: number, text: string) => ({ start, end, text });

test('English lines take the Japanese line times, so both change together', () => {
	const japanese = [cue(1000, 4000, 'じゃあ 手分けして 旅の物資を補充しようか'), cue(4000, 7000, '手分けって 必需品 ほぼ私ですよね')];
	// the English splits the same two sentences at different moments
	const english = [cue(900, 2500, "Then let's split up"), cue(2500, 5200, 'and restock our supplies. Split up? The essentials'), cue(5200, 7100, 'are basically all mine.')];

	const aligned = alignToJapanese(english, japanese);
	assert.deepEqual(aligned, [
		cue(1000, 4000, "Then let's split up and restock our supplies."),
		cue(4000, 7000, 'Split up? The essentials are basically all mine.'),
	]);
});

test('no words are lost or reordered', () => {
	const japanese = [cue(0, 3000, 'あ'), cue(3000, 6000, 'い'), cue(6000, 9000, 'う')];
	const english = [cue(0, 4500, 'one two three four five'), cue(4500, 9000, 'six seven eight nine ten')];
	const words = alignToJapanese(english, japanese).flatMap((line) => line.text.split(' '));
	assert.deepEqual(words, 'one two three four five six seven eight nine ten'.split(' '));
});

test('lines far from any Japanese line keep their own timing', () => {
	const japanese = [cue(10_000, 12_000, 'こんにちは')];
	const english = [cue(1000, 3000, '[music]'), cue(10_000, 12_000, 'Hello.')];
	assert.deepEqual(alignToJapanese(english, japanese), [cue(1000, 3000, '[music]'), cue(10_000, 12_000, 'Hello.')]);
});

test('a cut moves to nearby punctuation, so a sentence ends in the right line', () => {
	const japanese = [cue(0, 2000, 'あ'), cue(2000, 4000, 'い')];
	// by time alone the cut would fall one word before the full stop
	const english = [cue(0, 4000, 'Anton Shastun and Sergey Matvienko. Good evening')];
	const aligned = alignToJapanese(english, japanese);
	assert.equal(aligned[0].text, 'Anton Shastun and Sergey Matvienko.');
	assert.equal(aligned[1].text, 'Good evening');
});
