import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import { episodesInName, rankFiles, sourceSignature, subtitleFromZip } from './files.ts';

// File names of Jimaku entry 729 (Sousou no Frieren), episode 3, as returned by the API.
const FRIEREN_EP3 = [
	'Sousou no Frieren - 03 「魂の眠る地」 (AT-X 1280x720 x264 AAC).srt',
	'[Beatrice-Raws] Sousou no Frieren 03 [BDRip 1920x1080 HEVC TrueHD].sup.7z',
	'[KitaujiSub] Sousou no Frieren - 01-04 TVSP [CHS, JPN].ass',
	'[Moozzi2] Sousou no Frieren - 03 (BD 1920x1080 x265-10Bit Flac).ass',
	'[NanakoRaws] Sousou no Frieren - 01-04 (1080p).ass',
	'[NanakoRaws] Sousou no Frieren - 01-04 (1080p).srt',
	'[Nekomoe kissaten] Sousou no Frieren [03][Web].JPSC.ass',
	'[SubsPlease] Sousou no Frieren - 03 (1080p) [7EF3F175]_ja-en.ass',
	'[SubsPlease] Sousou no Frieren - 03 (1080p) [7EF3F175]_ja.srt',
	'[erai-raws-timed]-sousou-no-frieren-S1E03.srt',
	'葬送のフリーレン.S01E03.人を殺す魔法.WEBRip.Amazon.ja-jp[sdh].srt',
	'葬送のフリーレン.S01E03.人を殺す魔法.WEBRip.Netflix.ja[cc].srt',
].map((name) => ({ name }));

test('reads episode numbers from common release names', () => {
	assert.deepEqual(episodesInName(FRIEREN_EP3[0].name), [3]);
	assert.deepEqual(episodesInName(FRIEREN_EP3[2].name), [1, 2, 3, 4]);
	assert.deepEqual(episodesInName(FRIEREN_EP3[3].name), [3]);
	assert.deepEqual(episodesInName(FRIEREN_EP3[6].name), [3]);
	assert.deepEqual(episodesInName(FRIEREN_EP3[8].name), [3]);
	assert.deepEqual(episodesInName(FRIEREN_EP3[9].name), [3]);
	assert.deepEqual(episodesInName('ワンピース 第1100話.srt'), [1100]);
	assert.deepEqual(episodesInName('Show.E12.WEB.vtt'), [12]);
});

test('reads the episode number past air dates and times, which look like ranges', () => {
	// Jimaku entry 1076 (Heroman): the TV recording's air date and time follow the episode number
	assert.deepEqual(episodesInName('[Elitist_Fags]_Heroman_-_02_[04-08_18-00-00]_(TV_TOKYO_1440x1080_MPEG2_TS).ass'), [2]);
	assert.deepEqual(episodesInName('Show - 05 (2010-04-08).srt'), [5]);
	assert.deepEqual(episodesInName('Show 2010.04.08 #07.srt'), [7]);
});

test('prefers a single-episode .srt from a streaming source and never picks archives or multi-episode files', () => {
	const ranked = rankFiles(FRIEREN_EP3, 3);
	const usable = ranked.filter((choice) => choice.score >= 0).map((choice) => choice.file.name);

	assert.equal(usable.length, 8);
	assert.match(usable[0], /\.srt$/);
	assert.match(usable[0], /WEB|SubsPlease|erai/i);
	assert.ok(!usable.some((name) => /7z$|01-04/.test(name)));

	const sevenZip = ranked.find((choice) => choice.file.name.endsWith('.7z'));
	assert.equal(sevenZip?.reason, '.rar/.7z archives are not supported');
});

test('bilingual files rank below Japanese-only files of the same format', () => {
	const ranked = rankFiles(FRIEREN_EP3, 3).map((choice) => choice.file.name);
	assert.ok(ranked.indexOf('[SubsPlease] Sousou no Frieren - 03 (1080p) [7EF3F175]_ja-en.ass') > ranked.indexOf('[Moozzi2] Sousou no Frieren - 03 (BD 1920x1080 x265-10Bit Flac).ass'));
});

test('the remembered source signature wins for later episodes', () => {
	const signature = sourceSignature('葬送のフリーレン.S01E02.WEBRip.Netflix.ja[cc].srt');
	const [best] = rankFiles(FRIEREN_EP3, 3, signature);
	assert.equal(best.file.name, '葬送のフリーレン.S01E03.人を殺す魔法.WEBRip.Netflix.ja[cc].srt');

	const moozziSignature = sourceSignature('[Moozzi2] Sousou no Frieren - 02 (BD 1920x1080 x265-10Bit Flac).ass');
	assert.equal(rankFiles(FRIEREN_EP3, 3, moozziSignature)[0].file.name, '[Moozzi2] Sousou no Frieren - 03 (BD 1920x1080 x265-10Bit Flac).ass');
});

test('signatures capture release group, source and format', () => {
	assert.equal(sourceSignature('[SubsPlease] Sousou no Frieren - 03 (1080p) [7EF3F175]_ja.srt'), 'subsplease|srt');
	assert.equal(sourceSignature('葬送のフリーレン.S01E03.WEBRip.Netflix.ja[cc].srt'), 'netflix|webrip|srt');
});

test('unpacks the right episode from a zip in memory', () => {
	const encoder = new TextEncoder();
	const zip = zipSync({
		'Show S1/Show - 01.srt': encoder.encode('1\n00:00:01,000 --> 00:00:02,000\n一話\n'),
		'Show S1/Show - 02.srt': encoder.encode('1\n00:00:01,000 --> 00:00:02,000\n二話\n'),
		'Show S1/readme.txt': encoder.encode('hello'),
	});
	const inner = subtitleFromZip(zip, 2);
	assert.equal(inner?.name, 'Show S1/Show - 02.srt');
	assert.match(new TextDecoder().decode(inner?.bytes), /二話/);
	assert.equal(subtitleFromZip(zip, 7), undefined);
});
