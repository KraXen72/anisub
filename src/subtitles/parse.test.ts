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

const parseAnyLanguage = (text: string) => parseSubtitle(text, { dropSigns: true, anyLanguage: true });

test('SRT timestamps: dot fractions, short fractions and three-digit hours', () => {
	const srt = [
		'1', '00:12:34.567 --> 00:12:36.000', 'dot fraction', '',
		'2', '00:00:01,5 --> 00:00:02,50', 'short fractions', '',
		'3', '100:00:01,000 --> 100:00:02,000', 'three-digit hours', '',
	].join('\n'); // fmt: skip
	assert.deepEqual(
		parseAnyLanguage(srt).map((cue) => [cue.start, cue.end]),
		[[1500, 2500], [754_567, 756_000], [360_001_000, 360_002_000]],
	);
});

test('WebVTT mm:ss timestamps followed by cue settings', () => {
	const vtt = 'WEBVTT\n\n00:01.000 --> 00:04.000 line:90% align:center\nhello\n\n00:05.000 --> 00:08.000 line:90%\nworld\n';
	assert.deepEqual(parseAnyLanguage(vtt), [
		{ start: 1000, end: 4000, text: 'hello' },
		{ start: 5000, end: 8000, text: 'world' },
	]);
});

test('WebVTT skips the header, NOTE and STYLE blocks, and keeps cues whose ID contains "note"', () => {
	const vtt = [
		'WEBVTT - title', 'Kind: captions', '',
		'STYLE', '::cue { color: red }', '',
		'NOTE a comment', 'over two lines', '',
		'footnote-1', '00:00:01.000 --> 00:00:02.000', '<v Bob>hello</v>', '',
		'00:00:03.000 --> 00:00:04.000', 'world',
	].join('\r\n'); // fmt: skip
	assert.deepEqual(
		parseAnyLanguage(vtt).map((cue) => cue.text),
		['hello', 'world'],
	);
});

test('malformed SRT: a blank line inside a cue, a missing blank line, and a trailing cue number', () => {
	const srt = [
		'1', '00:00:01,000 --> 00:00:02,000', 'first', '', 'stray text', '',
		'2', '00:00:03,000 --> 00:00:04,000', 'second',
		'3', '00:00:05,000 --> 00:00:06,000', 'third', '',
		'4',
	].join('\n'); // fmt: skip
	assert.deepEqual(
		parseAnyLanguage(srt).map((cue) => cue.text),
		['first', 'second', 'third'],
	);
});

test('an HTML error page parses to no cues', () => {
	assert.deepEqual(parseAnyLanguage('<!DOCTYPE html>\n<html><body>404</body></html>\n'), []);
});

test('entities decode once, with &amp; last', () => {
	const srt = '1\n00:00:01,000 --> 00:00:02,000\n&amp;lt;b&amp;gt; &lt;3&nbsp;you&lrm;\n';
	assert.equal(parseAnyLanguage(srt)[0].text, '&lt;b&gt; <3 you');
});

test('decodes EUC-JP instead of reading it as Shift-JIS half-width katakana', () => {
	// こんにちは in EUC-JP
	const eucJp = new Uint8Array([0xa4, 0xb3, 0xa4, 0xf3, 0xa4, 0xcb, 0xa4, 0xc1, 0xa4, 0xcf]);
	assert.equal(decodeSubtitle(eucJp), 'こんにちは');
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
