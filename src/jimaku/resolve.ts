import { decodeSubtitle } from '../subtitles/decode.ts';
import type { JimakuClient, JimakuEntry, JimakuFile } from './api.ts';
import { episodesInName, fileKind, rankFiles, sourceSignature, subtitleFromZip, type RankedFile } from './files.ts';
import { confidentMatch, rankEntries, withoutSeason, type ScoredEntry } from './match.ts';

export type EntryResolution = {
	/** Set when one entry matched clearly; otherwise the user picks from `candidates`. */
	entry?: JimakuEntry;
	candidates: ScoredEntry[];
};

/**
 * Find the Jimaku entry for a detected title: by AniList id when the page links one, otherwise by searching
 * the title in a few spellings (as is, without punctuation, without season, before a colon) until one matches clearly.
 */
export async function resolveEntry(
	client: JimakuClient,
	title: string,
	anilistId?: number,
): Promise<EntryResolution> {
	if (anilistId) {
		const linked = await client.searchByAnilistId(anilistId);
		const ranked = rankEntries(title, linked);
		if (ranked.length === 1 || (ranked.length > 1 && ranked[0].score > ranked[1].score)) {
			return { entry: ranked[0].entry, candidates: ranked };
		}
	}

	const seen = new Map<number, ScoredEntry>();
	for (const query of searchQueries(title)) {
		const ranked = rankEntries(title, await client.search(query));
		const entry = confidentMatch(ranked);
		if (entry) return { entry, candidates: ranked };
		for (const scored of ranked) seen.set(scored.entry.id, scored);
	}
	return { candidates: [...seen.values()].sort((a, b) => b.score - a.score) };
}

/** Jimaku's search is literal about punctuation and season words, so try simpler spellings too. */
export function searchQueries(title: string): string[] {
	const withoutPunctuation = title
		.replace(/[’'`]/g, '')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
	const beforeColon = title.split(/:|\s-\s/)[0].trim();
	const queries = [title, withoutPunctuation, withoutSeason(withoutPunctuation)];
	if (beforeColon.length >= 4) queries.push(beforeColon);
	return [...new Set(queries.filter(Boolean))];
}

export type LoadedFile = { name: string; text: string; signature: string };

export type FileResolution =
	| { status: 'found'; file: LoadedFile; choices: RankedFile<JimakuFile>[] }
	| { status: 'none'; message: string; choices: RankedFile<JimakuFile>[] };

/** Pick, download and decode the best subtitle file of an entry for one episode. */
export async function resolveFile(
	client: JimakuClient,
	entryId: number,
	episode: number | undefined,
	signature?: string,
): Promise<FileResolution> {
	const choices = await episodeFiles(client, entryId, episode, signature);
	const usable = choices.filter((choice) => choice.score >= 0);
	if (usable.length === 0) {
		const archiveOnly = choices.length > 0 && choices.every((choice) => fileKind(choice.file.name) === 'unsupported-archive');
		const message = archiveOnly
			? `Only .rar/.7z files for ep ${episode}: not supported, pick another file or load one`
			: `No Japanese subs for ep ${episode ?? '?'} on Jimaku`;
		return { status: 'none', message, choices };
	}

	const file = await downloadFile(client, usable[0].file, episode, signature);
	if (!file) return { status: 'none', message: `The zip has no subtitle for ep ${episode}`, choices };
	return { status: 'found', file, choices };
}

/**
 * An entry's files for one episode, best first. Jimaku's episode filter misses files whose names it can't read, such
 * as `Heroman_-_02_[04-08_18-00-00]`, so when it returns no usable file AniSub ranks the entry's full list itself.
 */
export async function episodeFiles(
	client: JimakuClient,
	entryId: number,
	episode: number | undefined,
	signature?: string,
): Promise<RankedFile<JimakuFile>[]> {
	const filtered = rankFiles(await client.files(entryId, episode), episode, signature);
	if (episode === undefined || filtered.some((choice) => choice.score >= 0)) return filtered;

	// the full list holds every episode; keep only files whose names name this one
	const all = rankFiles(await client.files(entryId), episode, signature);
	const usable = all.filter((choice) => choice.score >= 0 && episodesInName(choice.file.name).includes(episode));
	return usable.length > 0 ? usable : filtered;
}

/** Download one file, unpacking zips in memory. */
export async function downloadFile(
	client: JimakuClient,
	file: JimakuFile,
	episode: number | undefined,
	signature?: string,
): Promise<LoadedFile | undefined> {
	const bytes = await client.download(file.url);
	if (fileKind(file.name) !== 'zip') {
		return { name: file.name, text: decodeSubtitle(bytes), signature: sourceSignature(file.name) };
	}

	const inner = subtitleFromZip(bytes, episode, signature);
	if (!inner) return undefined;
	return { name: inner.name, text: decodeSubtitle(inner.bytes), signature: sourceSignature(inner.name) };
}
