import type { Cue } from './subtitles/parse.ts';

/** Subtitle time for a video position: `video.currentTime * 1000 + offsetMs`. */
export const subtitleTime = (videoSeconds: number, offsetMs: number) => videoSeconds * 1000 + offsetMs;

/** Index of the last cue starting at or before `time`, or −1. Cues must be sorted by start. */
export function lastStartedIndex(cues: readonly Cue[], time: number): number {
	let low = 0;
	let high = cues.length - 1;
	let found = -1;
	while (low <= high) {
		const middle = (low + high) >> 1;
		if (cues[middle].start <= time) {
			found = middle;
			low = middle + 1;
		} else {
			high = middle - 1;
		}
	}
	return found;
}

/**
 * Indices of all cues showing at `time` (overlapping lines from different speakers, or a long sign under
 * dialogue), in start order. Cues must be sorted by start and not change afterwards.
 */
export function activeCueIndices(cues: readonly Cue[], time: number): number[] {
	const latestEnds = latestEndsOf(cues);
	const active: number[] = [];
	// walking back, once no earlier cue ends after `time`, none of them can be showing
	for (let i = lastStartedIndex(cues, time); i >= 0 && latestEnds[i] > time; i--) {
		if (cues[i].end > time) active.unshift(i);
	}
	return active;
}

const latestEndsCache = new WeakMap<readonly Cue[], number[]>();

/** For each index, the latest end among the cues up to and including it; computed once per cue list. */
function latestEndsOf(cues: readonly Cue[]): number[] {
	const cached = latestEndsCache.get(cues);
	if (cached?.length === cues.length) return cached;

	const latestEnds: number[] = [];
	let latest = -Infinity;
	for (const cue of cues) {
		latest = Math.max(latest, cue.end);
		latestEnds.push(latest);
	}
	latestEndsCache.set(cues, latestEnds);
	return latestEnds;
}

// People tap a little after they hear a line start.
export const TAP_REACTION_MS = 250;

/**
 * Offset that makes `cue` start at the moment the viewer tapped it in "Sync to line" mode.
 * The line was spoken slightly before the tap, so the reaction time is subtracted from the tap time.
 */
export function offsetFromTap(cue: Cue, tapVideoSeconds: number): number {
	const spokenAtMs = tapVideoSeconds * 1000 - TAP_REACTION_MS;
	return Math.round(cue.start - spokenAtMs);
}

export type OffsetEstimate = { offsetMs: number; confidence: number };

/**
 * Estimate the Japanese subtitle offset from the site's English cue start times.
 * Each English start votes for every Japanese start within ±30 s (as a 100 ms bucket of jp − en);
 * the winning bucket is refined with the median of nearby differences.
 * Confidence is the share of English cues that have a Japanese cue starting within 400 ms after shifting.
 */
export function estimateOffset(japaneseStarts: number[], englishStarts: number[]): OffsetEstimate | undefined {
	if (japaneseStarts.length < 10 || englishStarts.length < 10) return undefined;

	const sortedJapanese = [...japaneseStarts].sort((a, b) => a - b);
	const votes = new Map<number, number>();
	for (const english of englishStarts) {
		for (const japanese of startsWithin(sortedJapanese, english - 30_000, english + 30_000)) {
			const bucket = Math.round((japanese - english) / 100);
			votes.set(bucket, (votes.get(bucket) ?? 0) + 1);
		}
	}

	let bestBucket = 0;
	let bestVotes = -1;
	for (const [bucket, count] of votes) {
		// neighbouring buckets count too, so a spread-out peak beats a lucky single bucket
		const smoothed = count + (votes.get(bucket - 1) ?? 0) + (votes.get(bucket + 1) ?? 0);
		if (smoothed > bestVotes) {
			bestVotes = smoothed;
			bestBucket = bucket;
		}
	}

	const roughOffset = bestBucket * 100;
	const nearbyDifferences: number[] = [];
	for (const english of englishStarts) {
		const nearest = nearestStart(sortedJapanese, english + roughOffset);
		if (nearest !== undefined && Math.abs(nearest - english - roughOffset) <= 400) {
			nearbyDifferences.push(nearest - english);
		}
	}
	if (nearbyDifferences.length === 0) return undefined;

	nearbyDifferences.sort((a, b) => a - b);
	const median = nearbyDifferences[nearbyDifferences.length >> 1];
	return { offsetMs: median, confidence: nearbyDifferences.length / englishStarts.length };
}

function startsWithin(sortedStarts: number[], from: number, to: number): number[] {
	const result: number[] = [];
	let index = Math.max(0, lowerBound(sortedStarts, from));
	while (index < sortedStarts.length && sortedStarts[index] <= to) result.push(sortedStarts[index++]);
	return result;
}

function nearestStart(sortedStarts: number[], time: number): number | undefined {
	const index = lowerBound(sortedStarts, time);
	const candidates = [sortedStarts[index - 1], sortedStarts[index]].filter((start) => start !== undefined);
	return candidates.sort((a, b) => Math.abs(a - time) - Math.abs(b - time))[0];
}

/** First index whose value is ≥ `value`. */
function lowerBound(sorted: number[], value: number): number {
	let low = 0;
	let high = sorted.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (sorted[middle] < value) low = middle + 1;
		else high = middle;
	}
	return low;
}
