import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeSubtitle } from './decode.ts';
import { parseSubtitle } from './parse.ts';

const fixture = (name: string) => readFileSync(new URL(`../../test/fixtures/subs/${name}`, import.meta.url));
const parseFixture = (name: string, dropSigns = true) => parseSubtitle(decodeSubtitle(fixture(name)), { dropSigns });

test('ASS keeps Japanese dialogue and drops Chinese styles, signs, songs, drawings and comments', () => {
	const cues = parseFixture('dialogue.ass');
	assert.deepEqual(
		cues.map((cue) => cue.text),
		['じゃあ　手分けして\n旅の物資を補充しようか', '手分けって　必需品　ほぼ私ですよね', '食料　水　日用品'],
	);
	assert.deepEqual([cues[0].start, cues[0].end], [108_750, 112_010]);
});

test('ASS merges an identical line repeated back to back', () => {
	const repeated = parseFixture('dialogue.ass').find((cue) => cue.text === '食料　水　日用品');
	assert.deepEqual([repeated?.start, repeated?.end], [116_750, 119_080]);
});

test('ASS keeps signs and songs when filtering is off', () => {
	const texts = parseFixture('dialogue.ass', false).map((cue) => cue.text);
	assert.ok(texts.includes('魔法店'));
	assert.ok(texts.includes('看板の文字'));
	assert.ok(texts.includes('きみのこえが'));
});

test('SRT with CRLF strips tags and English lines, and drops English-only cues', () => {
	const cues = parseFixture('bilingual.srt');
	assert.deepEqual(cues, [
		{ start: 1000, end: 2500, text: '（フリーレン）じゃあ' },
		{ start: 3000, end: 4000, text: '食べ物' },
	]);
});

test('WebVTT strips cue settings and voice/class tags', () => {
	assert.deepEqual(parseFixture('sample.vtt'), [
		{ start: 1000, end: 2000, text: '魔法だよ' },
		{ start: 60_500, end: 62_000, text: '薬草とかだよ' },
	]);
});

test('decodes UTF-8 with BOM, UTF-16 with and without BOM, and Shift-JIS', () => {
	const text = '1\n00:00:01,000 --> 00:00:02,000\nこんにちは\n';
	const utf8 = new TextEncoder().encode(text);
	const utf16le = new Uint8Array(new Uint16Array([...text].map((char) => char.charCodeAt(0))).buffer);

	assert.equal(decodeSubtitle(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8])), text);
	assert.equal(decodeSubtitle(new Uint8Array([0xff, 0xfe, ...utf16le])), text);
	assert.equal(decodeSubtitle(utf16le), text);

	// こんにちは in Shift-JIS
	const shiftJis = new Uint8Array([0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd]);
	assert.equal(decodeSubtitle(shiftJis), 'こんにちは');
});

test('parses a file that starts with a BOM', () => {
	const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...fixture('sample.vtt')]);
	assert.equal(parseSubtitle(decodeSubtitle(bom), { dropSigns: true }).length, 2);
});
