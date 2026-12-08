import type { Cue } from './subtitles/parse.ts';

// Ported from submerge (src/submerge/align.py), which does the same for merged subtitle files.

// words further than this from every Japanese line keep their own timing (music, sounds)
const MAX_DISTANCE_MS = 1500;
// a cut may move this many words so that it lands after punctuation
const PUNCTUATION_REACH = 2;
// consecutive lines often overlap by a few frames; only longer overlaps mean two lines shown together
const MIN_OVERLAP_MS = 500;
const ENDS_CLAUSE = /[.,!?;:…\-—)\]»"]$/;

type TimedWord = { text: string; start: number; end: number; source: Cue };

/**
 * Re-split the English lines so they change together with the Japanese ones.
 * Each English word gets a time inside its cue (by its share of the cue's letters) and joins the Japanese line
 * playing at that time. Cuts then move to nearby punctuation, so a sentence isn't split one word early or late.
 * The text is only re-split, never rewritten. Both tracks must be in the same (video) time.
 *
 * English lines that overlap another English line (a sign during dialogue, two speakers at once) stay as they
 * are: re-splitting both would mix their words into one line.
 */
export function alignToJapanese(english: Cue[], japanese: Cue[]): Cue[] {
	const spans = japanese.map((cue) => [cue.start, cue.end] as const).sort((a, b) => a[0] - b[0]);
	if (spans.length === 0 || english.length === 0) return english;

	const sorted = [...english].sort((a, b) => a.start - b.start);
	const simultaneous = overlappingCues(sorted);
	const single = sorted.filter((cue) => !simultaneous.has(cue));

	const groups = new Map<number, TimedWord[]>();
	// runs of consecutive words from one cue that are far from every Japanese line
	const unplacedRuns: TimedWord[][] = [];
	let previousPlaced = true;
	for (const word of timedWords(single)) {
		const index = nearestSpan(spans, (word.start + word.end) / 2);
		if (index !== undefined) {
			groups.set(index, [...(groups.get(index) ?? []), word]);
			previousPlaced = true;
			continue;
		}

		const run = unplacedRuns.at(-1);
		if (!previousPlaced && run?.[0].source === word.source) run.push(word);
		else unplacedRuns.push([word]);
		previousPlaced = false;
	}
	moveCutsToPunctuation(groups, spans);

	const aligned: Cue[] = [];
	for (const [index, words] of groups) {
		if (words.length > 0) aligned.push({ start: spans[index][0], end: spans[index][1], text: joinWords(words) });
	}
	// words far from any Japanese line keep the time their share of the English cue had
	for (const words of unplacedRuns) {
		aligned.push({ start: words[0].start, end: words.at(-1)!.end, text: joinWords(words) });
	}
	aligned.push(...simultaneous);
	return aligned.sort((a, b) => a.start - b.start);
}

/** The cues that play at the same time as another cue; `cues` must be sorted by start. */
function overlappingCues(cues: Cue[]): Set<Cue> {
	const overlapping = new Set<Cue>();
	let latest: Cue | undefined; // the cue that ends last among those seen so far
	for (const cue of cues) {
		if (latest && latest.end - cue.start > MIN_OVERLAP_MS) {
			overlapping.add(cue);
			overlapping.add(latest);
		}
		if (!latest || cue.end > latest.end) latest = cue;
	}
	return overlapping;
}

const joinWords = (words: TimedWord[]) => words.map((word) => word.text).join(' ');

/** Each word with its share of its cue's time; shares are proportional to word length. */
function timedWords(cues: Cue[]): TimedWord[] {
	const words: TimedWord[] = [];
	for (const cue of cues) {
		const texts = cue.text.split(/\s+/).filter(Boolean);
		const weights = texts.map((text) => text.length + 1);
		const total = weights.reduce((sum, weight) => sum + weight, 0);
		const duration = cue.end - cue.start;
		let elapsed = 0;
		texts.forEach((text, i) => {
			const start = cue.start + Math.round((duration * elapsed) / total);
			elapsed += weights[i];
			words.push({ text, start, end: cue.start + Math.round((duration * elapsed) / total), source: cue });
		});
	}
	return words;
}

/** The span containing `time`, else the closest one within MAX_DISTANCE_MS. */
function nearestSpan(spans: (readonly [number, number])[], time: number): number | undefined {
	let after = 0;
	while (after < spans.length && spans[after][0] <= time) after++;

	let best: number | undefined;
	let bestDistance = MAX_DISTANCE_MS + 1;
	for (const index of [after - 1, after]) {
		if (index < 0 || index >= spans.length) continue;
		const [start, end] = spans[index];
		const distance = start <= time && time <= end ? 0 : Math.min(Math.abs(time - start), Math.abs(time - end));
		if (distance < bestDistance) {
			best = index;
			bestDistance = distance;
		}
	}
	return best;
}

/**
 * Shift words between neighbouring groups so a cut falls after punctuation when one is close.
 * Only between Japanese lines close in time: words never jump across a pause in the dialogue.
 */
function moveCutsToPunctuation(groups: Map<number, TimedWord[]>, spans: (readonly [number, number])[]) {
	const indexes = [...groups.keys()].sort((a, b) => a - b);
	for (let i = 0; i + 1 < indexes.length; i++) {
		const left = groups.get(indexes[i])!;
		const right = groups.get(indexes[i + 1])!;
		if (left.length === 0 || right.length === 0 || ENDS_CLAUSE.test(left.at(-1)!.text)) continue;

		const gap = spans[indexes[i + 1]][0] - spans[indexes[i]][1];
		if (gap > MAX_DISTANCE_MS) continue;

		// prefer moving the cut back (shorter left), then forward (pull words from the right)
		const back = cutWithin(left.length, (count) => ENDS_CLAUSE.test(left[left.length - 1 - count].text));
		if (back !== undefined) {
			groups.set(indexes[i + 1], [...left.slice(-back), ...right]);
			groups.set(indexes[i], left.slice(0, -back));
			continue;
		}
		const forward = cutWithin(right.length, (count) => ENDS_CLAUSE.test(right[count - 1].text));
		if (forward !== undefined) {
			groups.set(indexes[i], [...left, ...right.slice(0, forward)]);
			groups.set(indexes[i + 1], right.slice(forward));
		}
	}
}

/** The fewest words (up to PUNCTUATION_REACH, fewer than `groupLength`) to move so the cut lands after punctuation. */
function cutWithin(groupLength: number, endsClauseAfter: (count: number) => boolean): number | undefined {
	for (let count = 1; count <= PUNCTUATION_REACH && count < groupLength; count++) {
		if (endsClauseAfter(count)) return count;
	}
	return undefined;
}
