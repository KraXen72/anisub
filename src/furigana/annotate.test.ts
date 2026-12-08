import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import type { Segment } from './align.ts';
import { alignReading } from './align.ts';
import { annotate, type Tokenize } from './annotate.ts';
import { createTokenizer, gunzip } from './tokenizer.ts';

/** Render segments as 食(た)べ物(もの) for readable assertions. */
const show = (segments: Segment[]) =>
	segments.map((segment) => (segment.reading ? `${segment.text}(${segment.reading})` : segment.text)).join('');

let tokenize: Tokenize;
before(async () => {
	const dictionary = new URL('../../node_modules/kuromoji/dict/', import.meta.url);
	tokenize = await createTokenizer(async (name) => gunzip(new Uint8Array(readFileSync(new URL(name, dictionary))).slice().buffer));
});

test('readings sit only over kanji, never over kana', () => {
	assert.equal(show(alignReading('食べ物', 'タベモノ')), '食(た)べ物(もの)');
	assert.equal(show(alignReading('取り扱い', 'トリアツカイ')), '取(と)り扱(あつか)い');
	assert.equal(show(alignReading('ひらがな', 'ヒラガナ')), 'ひらがな');
});

test('kanji outside the basic plane, such as 𠮟, count as kanji', () => {
	assert.equal(show(alignReading('𠮟る', 'シカル')), '𠮟(しか)る');
	assert.equal(show(annotate('𠮟（しか）る', null)), '𠮟(しか)る');
});

test('a word whose kana do not line up gets one reading over the whole word', () => {
	assert.equal(show(alignReading('今日', 'キョウ')), '今日(きょう)');
});

test('annotates real subtitle lines with the analyzer', () => {
	assert.equal(show(annotate('じゃあ　手分けして旅の物資を補充しようか', tokenize)), 'じゃあ　手分(てわ)けして旅(たび)の物資(ぶっし)を補充(ほじゅう)しようか');
	assert.equal(show(annotate('（フリーレン）薬草とかだよ', tokenize)), '（フリーレン）薬草(やくそう)とかだよ');
	assert.equal(show(annotate('食べ物を食べる。', tokenize)), '食(た)べ物(もの)を食(た)べる。');
});

test('keeps line breaks', () => {
	assert.equal(show(annotate('魔法\n使い', tokenize)), '魔法(まほう)\n使(つか)い');
});

test('uses readings already in the file instead of adding a second one', () => {
	assert.equal(show(annotate('温厚（おんこう）な人', tokenize)), '温厚(おんこう)な人(ひと)');
	assert.equal(show(annotate('｜魔法《まほう》だ', tokenize)), '魔法(まほう)だ');
	assert.equal(show(annotate('使徒《しと》', null)), '使徒(しと)');
});

test('puts an embedded reading over the word it belongs to, not the whole kanji run', () => {
	assert.equal(show(annotate('近接猟兵（りょうへい）', tokenize)), '近接(きんせつ)猟兵(りょうへい)');
});

test('katakana in parentheses (speaker names) is not treated as a reading', () => {
	assert.equal(show(annotate('（フェルン）あっ…', tokenize)), '（フェルン）あっ…');
});

test('without the analyzer, lines show as plain text', () => {
	assert.equal(show(annotate('食べ物', null)), '食べ物');
});

test('romaji mode puts a romaji reading over every word, particles as pronounced', () => {
	assert.equal(show(annotate('今日は東京へ行きます', tokenize, 'romaji')), '今日(kyou)は(wa)東京(toukyou)へ(e)行き(iki)ます(masu)');
	// unknown names are split by the analyzer, but every piece still gets romaji
	assert.equal(show(annotate('（フリーレン）薬草とかだよ', tokenize, 'romaji')), '（フリー(furii)レン(ren)）薬草(yakusou)とか(toka)だ(da)よ(yo)');
});

test('romaji mode uses readings already in the file', () => {
	assert.equal(show(annotate('使徒《しと》', null, 'romaji')), '使徒(shito)');
});
