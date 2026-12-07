import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TITLE_CASES } from '../../test/fixtures/title-cases.ts';
import { detect, episodeFromText } from './title.ts';


for (const { facts, title, episode, confident } of TITLE_CASES) {
	test(`detects "${facts.documentTitle}"`, () => {
		const detection = detect(facts);
		assert.equal(detection.title, title);
		assert.equal(detection.episode, episode);
		assert.equal(detection.confident, confident ?? true);
	});
}

test('reads episode markers in English and Japanese', () => {
	assert.equal(episodeFromText('Ep. 12'), 12);
	assert.equal(episodeFromText('EP 7'), 7);
	assert.equal(episodeFromText('第１２話'), 12);
	assert.equal(episodeFromText('第二十三話'), 23);
	assert.equal(episodeFromText('Kaiju No. 8'), undefined);
});
