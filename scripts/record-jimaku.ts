/**
 * Record real Jimaku search responses for the title test table, for offline matching tests and the mock server.
 * Usage: JIMAKU_API_KEY=… node --experimental-strip-types scripts/record-jimaku.ts
 * Writes test/fixtures/jimaku-responses.json (URL → JSON body) and prints what each title resolves to.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { detect } from '../src/detect/title.ts';
import { TITLE_CASES } from '../test/fixtures/title-cases.ts';
import { JimakuClient, type HttpGet } from '../src/jimaku/api.ts';
import { resolveEntry } from '../src/jimaku/resolve.ts';

const outputPath = new URL('../test/fixtures/jimaku-responses.json', import.meta.url);
const recorded: Record<string, unknown> = existsSync(outputPath) ? JSON.parse(readFileSync(outputPath, 'utf8')) : {};

const apiKey = process.env.JIMAKU_API_KEY ?? '';
if (!apiKey) throw new Error('Set JIMAKU_API_KEY');

const http: HttpGet = async (url, { headers }) => {
	if (url in recorded) return { status: 200, body: recorded[url], headers: {} };
	const response = await fetch(url, { headers: { ...headers, 'User-Agent': 'AniSub test recorder' } });
	const body = await response.json();
	if (response.ok) recorded[url] = body;
	return { status: response.status, body, headers: Object.fromEntries(response.headers) };
};

const client = new JimakuClient(http, () => apiKey, { get: () => undefined, set: () => {} }, 1200);
for (const { facts } of TITLE_CASES) {
	const detection = detect(facts);
	const { entry, candidates } = await resolveEntry(client, detection.title, detection.anilistId);
	const top = candidates.slice(0, 2).map((c) => `${c.entry.id}:${c.entry.name} (${c.score.toFixed(2)})`);
	console.log(`${detection.title} → ${entry ? `${entry.id} ${entry.name}` : 'ASK'} | ${top.join(' ; ')}`);
}

writeFileSync(outputPath, `${JSON.stringify(recorded, null, '\t')}\n`);
