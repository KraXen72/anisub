import assert from 'node:assert/strict';
import { test } from 'node:test';
import { englishSubtitleUrls } from './site-subtitles.ts';

test('English subtitle files come newest first, so a switched episode reads its own file', () => {
	const urls = ['https://cdn/ep1/eng.vtt', 'https://cdn/ep1/video.m3u8', 'https://cdn/ep2/eng.vtt', 'https://cdn/ep1/eng.vtt'];
	assert.deepEqual(englishSubtitleUrls(urls), ['https://cdn/ep1/eng.vtt', 'https://cdn/ep2/eng.vtt']);
	assert.deepEqual(englishSubtitleUrls(urls.slice(0, 3)), ['https://cdn/ep2/eng.vtt', 'https://cdn/ep1/eng.vtt']);
});

test('only an unlabelled file that is the only one counts', () => {
	assert.deepEqual(englishSubtitleUrls(['https://cdn/subs.vtt', 'https://cdn/thumbs.vtt']), ['https://cdn/subs.vtt']);
	assert.deepEqual(englishSubtitleUrls(['https://cdn/a/subs.vtt', 'https://cdn/b/subs.vtt']), []);
	assert.deepEqual(englishSubtitleUrls(['https://cdn/subs_es.vtt']), []);
});

test('a file name with a stray % is read as is', () => {
	assert.deepEqual(englishSubtitleUrls(['https://cdn/100%_en.vtt']), ['https://cdn/100%_en.vtt']);
});
