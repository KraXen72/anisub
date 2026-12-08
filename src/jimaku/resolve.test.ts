import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { TITLE_CASES } from '../../test/fixtures/title-cases.ts';
import { detect } from '../detect/title.ts';
import { JimakuClient, JimakuError, type HttpGet } from './api.ts';
import { rankEntries, confidentMatch, normalizeTitle } from './match.ts';
import { episodeFiles, resolveEntry } from './resolve.ts';

// Real search responses, recorded with scripts/record-jimaku.ts.
const recorded: Record<string, unknown> = JSON.parse(
	readFileSync(new URL('../../test/fixtures/jimaku-responses.json', import.meta.url), 'utf8'),
);

const replay: HttpGet = async (url) => {
	if (!(url in recorded)) throw new Error(`not recorded: ${url}`);
	return { status: 200, body: recorded[url], headers: {} };
};

const noCache = { get: () => undefined, set: () => {} };
const client = new JimakuClient(replay, () => 'test-key', noCache, 0);

// Jimaku entry each detected title should resolve to, checked by hand against jimaku.cc.
const EXPECTED_ENTRY: Record<string, number> = {
	'HOTEL INHUMANS Season 2': 12662,
	"So What's Wrong with Getting Reborn as a Goblin?": 12694,
	'Kaiju No. 8': 2866,
	'Jujutsu Kaisen 2nd Season': 1893,
	'Kusuriya no Hitorigoto 3rd Season': 12643,
	'JUJUTSU KAISEN': 712,
	'Mezametara Saikyou Soubi to Uchuusen-mochi datta node, Ikkodate Mezashite Youhei to shite Jiyuu ni Ikitai': 12695,
	'Sousou no Frieren 2nd Season': 11446,
	'Sousou no Frieren': 729,
	"Frieren: Beyond Journey's End": 729,
	'葬送のフリーレン': 729,
	'One Piece': 1563,
	'Dandadan 2nd Season': 9816,
	'Re:ZERO -Starting Life in Another World- Season 3': 7615,
	'Ore dake Level Up na Ken Season 2: Arise from the Shadow': 8455,
	'Spy x Family Part 2': 282,
	'Bocchi the Rock!': 1648,
	'sousou no frieren': 729,
	'Kimetsu no Yaiba: Hashira Geiko-hen': 4038,
	'Dr. Stone: Science Future': 8473,
	'Mob Psycho 100 III': 307,
	'86 EIGHTY-SIX': 940,
	'Kaiju No. 8 Season 2': 9876,
	'推しの子 3rd Season': 11429,
	'Attack on Titan': 1435,
	'Sword Art Online': 2193,
	'sword art online': 2193,
	'Free!': 314,
	Dandadan: 7618,
	'Kaguya-sama: Love Is War - Ultra Romantic': 3557,
	'Wind Breaker': 2459,
	'Overlord IV': 1743,
};

for (const { facts } of TITLE_CASES) {
	const detection = detect(facts);
	test(`"${detection.title}" resolves to the right Jimaku entry without asking`, async () => {
		const { entry } = await resolveEntry(client, detection.title, detection.anilistId);
		assert.equal(entry?.id, EXPECTED_ENTRY[detection.title]);
	});
}

test('normalizes season markers and romaji long vowels to one spelling', () => {
	assert.equal(normalizeTitle('Sousou no Frieren 2nd Season'), normalizeTitle('Sōsō no Frieren Season 2'));
	assert.equal(normalizeTitle('Kaijuu 8-gou S2'), normalizeTitle('Kaiju 8 gou season 2'));
	assert.equal(normalizeTitle('葬送のフリーレン 第2期'), '葬送のフリーレン season 2');
});

test('asks when two entries match equally well', () => {
	const entries = [
		{ id: 1, name: 'Example Show' },
		{ id: 2, name: 'Example Show' },
	];
	assert.equal(confidentMatch(rankEntries('Example Show', entries)), undefined);
});

test('asks when nothing matches closely', () => {
	const entries = [{ id: 1, name: 'Completely Different Anime' }];
	assert.equal(confidentMatch(rankEntries('Sousou no Frieren', entries)), undefined);
});

test('a rejected API key gives a clear error', async () => {
	const rejecting: HttpGet = async () => ({ status: 401, body: {}, headers: {} });
	const rejectingClient = new JimakuClient(rejecting, () => 'wrong', noCache, 0);
	await assert.rejects(rejectingClient.search('Frieren'), (error: JimakuError) => error.kind === 'bad-key');
});

test('a missing API key fails before any request', async () => {
	let requests = 0;
	const counting: HttpGet = async () => {
		requests++;
		return { status: 200, body: [], headers: {} };
	};
	const keylessClient = new JimakuClient(counting, () => '', noCache, 0);
	await assert.rejects(keylessClient.search('Frieren'), (error: JimakuError) => error.kind === 'no-key');
	assert.equal(requests, 0);
});

// Jimaku entry 1076 (Heroman): its episode filter returns nothing for these names with air dates
const HEROMAN_FILES = ['01', '02', '03'].map((episode) => ({
	name: `[Elitist_Fags]_Heroman_-_${episode}_[04-08_18-00-00]_(TV_TOKYO_1440x1080_MPEG2_TS).ass`,
	url: `https://jimaku.cc/entry/1076/download/${episode}.ass`,
}));

function heromanClient(requests: string[]) {
	const http: HttpGet = async (url) => {
		requests.push(url);
		const body = url.endsWith('?episode=2') ? [] : HEROMAN_FILES;
		return { status: 200, body, headers: {} };
	};
	return new JimakuClient(http, () => 'key', noCache, 0);
}

test("finds the episode in the entry's full file list when Jimaku's episode filter misses it", async () => {
	const requests: string[] = [];
	const choices = await episodeFiles(heromanClient(requests), 1076, 2);
	assert.deepEqual(
		choices.map((choice) => choice.file.name),
		[HEROMAN_FILES[1].name],
	);
	assert.deepEqual(requests, ['https://jimaku.cc/api/entries/1076/files?episode=2', 'https://jimaku.cc/api/entries/1076/files']);
});

test("uses Jimaku's episode filter alone when it returns files", async () => {
	const requests: string[] = [];
	const choices = await episodeFiles(heromanClient(requests), 1076, 3);
	assert.equal(choices[0].file.name, HEROMAN_FILES[2].name);
	assert.equal(requests.length, 1);
});

test('being offline gives a clear error', async () => {
	const offline: HttpGet = async () => {
		throw new Error('network down');
	};
	const offlineClient = new JimakuClient(offline, () => 'key', noCache, 0);
	await assert.rejects(offlineClient.search('Frieren'), (error: JimakuError) => error.kind === 'offline');
});
