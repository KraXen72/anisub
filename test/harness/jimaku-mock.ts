/**
 * Stand-in for the Jimaku API in end-to-end tests. Search answers come from real recorded responses;
 * entry 729 (Sousou no Frieren) gets made-up files whose lines line up with the test clip.
 */
import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';
import type { Mock } from './anisub.ts';

const recorded: Record<string, unknown> = JSON.parse(
	readFileSync(new URL('../fixtures/jimaku-responses.json', import.meta.url), 'utf8'),
);

export const FRIEREN_ID = 729;

const LINES = ['魔法使いは旅を続ける', '食べ物を買いに行こう', '昔の仲間を思い出した', '人を殺す魔法だよ', '静かな村に着いた'];

/** Cue i of episode N starts at 5 s + 6 s × i and lasts 4 s; its text names the episode and the cue. */
export function clipCue(episode: number, index: number) {
	return { start: 5000 + index * 6000, end: 9000 + index * 6000, text: `第${episode}話 ${index}番 ${LINES[index % LINES.length]}` };
}

const CUE_COUNT = 28;

function timestamp(ms: number, separator: ',' | '.') {
	const pad = (value: number, length = 2) => String(value).padStart(length, '0');
	const hours = Math.floor(ms / 3_600_000);
	const minutes = Math.floor(ms / 60_000) % 60;
	const seconds = Math.floor(ms / 1000) % 60;
	return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${separator}${pad(ms % 1000, 3)}`;
}

export function clipSrt(episode: number): string {
	return Array.from({ length: CUE_COUNT }, (_, i) => {
		const cue = clipCue(episode, i);
		return `${i + 1}\n${timestamp(cue.start, ',')} --> ${timestamp(cue.end, ',')}\n${cue.text}\n`;
	}).join('\n');
}

/** English track for the clip whose lines start `shiftMs` earlier than the Japanese file's. */
export function clipEnglishVtt(shiftMs: number): string {
	const cues = Array.from({ length: CUE_COUNT }, (_, i) => {
		const cue = clipCue(3, i);
		return `${timestamp(cue.start - shiftMs, '.')} --> ${timestamp(cue.end - shiftMs, '.')}\nEnglish line ${i}\n`;
	});
	return `WEBVTT\n\n${cues.join('\n')}`;
}

type FileSpec = { name: string; body: () => Uint8Array };
const encode = (text: string) => new TextEncoder().encode(text);

/** Made-up file lists per episode; episode 5 only has a zip, episode 6 only a .7z, episode 7 nothing. */
const FILES: Record<number, FileSpec[]> = {
	3: [
		{ name: '[Beatrice-Raws] Sousou no Frieren 03 [BDRip].sup.7z', body: () => new Uint8Array([0x37, 0x7a]) },
		{ name: '[SubsPlease] Sousou no Frieren - 03 (1080p)_ja.srt', body: () => encode(clipSrt(3)) },
		{ name: '[Moozzi2] Sousou no Frieren - 03 (BD).ass', body: () => encode(assFor(3)) },
	],
	4: [
		{ name: '[Moozzi2] Sousou no Frieren - 04 (BD).ass', body: () => encode(assFor(4)) },
		{ name: '[SubsPlease] Sousou no Frieren - 04 (1080p)_ja.srt', body: () => encode(clipSrt(4)) },
	],
	5: [
		{
			name: 'Sousou no Frieren 05-06.zip',
			body: () => zipSync({ 'Frieren - 05.srt': encode(clipSrt(5)), 'Frieren - 06.srt': encode(clipSrt(6)) }),
		},
	],
	6: [{ name: 'Sousou no Frieren 06.rar', body: () => new Uint8Array([0x52, 0x61]) }],
	7: [],
};

function assFor(episode: number): string {
	const events = Array.from({ length: CUE_COUNT }, (_, i) => {
		const cue = clipCue(episode, i);
		const time = (ms: number) => timestamp(ms, '.').slice(1, -1);
		return `Dialogue: 0,${time(cue.start)},${time(cue.end)},Default,,0,0,0,,ASS ${cue.text}`;
	});
	return `[Script Info]\nScriptType: v4.00+\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${events.join('\n')}\n`;
}

const downloadUrl = (name: string) => `https://jimaku.cc/entry/${FRIEREN_ID}/download/${encodeURIComponent(name)}`;

export type JimakuMockOptions = { apiKey?: string };

/** Answers Jimaku API and download URLs; requests with a different API key get 401 like the real API. */
export function jimakuMock({ apiKey = 'test-key' }: JimakuMockOptions = {}): Mock & { calls: string[] } {
	const calls: string[] = [];
	const json = (body: unknown) => ({ status: 200, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

	const mock = (url: string, headers?: Record<string, string>) => {
		if (!url.startsWith('https://jimaku.cc/')) return undefined;
		calls.push(url);

		const download = /\/entry\/\d+\/download\/(.+)$/.exec(url);
		if (download) {
			const name = decodeURIComponent(download[1]);
			const spec = Object.values(FILES).flat().find((file) => file.name === name);
			return spec ? { status: 200, body: spec.body() } : { status: 404, body: '' };
		}

		if (headers && headers.Authorization !== apiKey) return { status: 401, body: '{"error":"Unauthorized"}' };
		if (url in recorded) return json(recorded[url]);

		const files = /\/api\/entries\/(\d+)\/files(?:\?episode=(\d+))?$/.exec(url);
		if (files && Number(files[1]) === FRIEREN_ID) {
			const episodes = files[2] ? [Number(files[2])] : Object.keys(FILES).map(Number);
			const list = episodes.flatMap((episode) => FILES[episode] ?? []);
			return json(list.map((file) => ({ name: file.name, url: downloadUrl(file.name), size: 1000 })));
		}
		if (url.includes('/api/entries/search')) return json([]);
		return { status: 404, body: '{}' };
	};
	return Object.assign(mock, { calls });
}
