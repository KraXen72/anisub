import { episodeFromText, type PageFacts } from './title.ts';

/** Read the facts title detection needs from the current document. */
export function collectPageFacts(doc: Document = document, url = location.href): PageFacts {
	const meta = (property: string) =>
		doc.querySelector<HTMLMetaElement>(`meta[property="${property}"], meta[name="${property}"]`)?.content?.trim();

	const headings = [...doc.querySelectorAll('h1')]
		.map((heading) => heading.textContent?.trim() ?? '')
		.filter((text) => text && text.length < 200)
		.slice(0, 3);

	return {
		url,
		documentTitle: doc.title,
		ogTitle: meta('og:title'),
		siteName: meta('og:site_name'),
		headings,
		activeEpisodeText: activeEpisodeText(doc),
		anilistId: linkedAnilistId(doc),
	};
}

const ACTIVE_SELECTOR = [
	'[aria-current="page"]',
	'[aria-current="true"]',
	'[aria-current="step"]',
	'[aria-selected="true"]',
	'.active',
	'[class*="active"]',
	'[class*="current"]',
	'[class*="playing"]',
	'[class*="selected"]',
].join(',');

/**
 * Text of the highlighted item in an episode list, e.g. "01 Episode 1 Now playing".
 * A highlighted bare number counts when its siblings are numbers too (an episode grid).
 */
function activeEpisodeText(doc: Document): string | undefined {
	for (const element of doc.querySelectorAll<HTMLElement>(ACTIVE_SELECTOR)) {
		const text = element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
		if (!text || text.length > 120) continue;
		if (episodeFromText(text) !== undefined) return text;
		if (/^\d{1,4}$/.test(text) && isInNumberList(element)) return `Episode ${text}`;
	}
	return undefined;
}

function isInNumberList(element: HTMLElement): boolean {
	const siblings = [...(element.parentElement?.children ?? [])];
	const numbered = siblings.filter((sibling) => /^\s*\d{1,4}\s*$/.test(sibling.textContent ?? ''));
	return numbered.length >= 3;
}

/** The AniList id when the page links exactly one AniList anime (sites often link the show's page). */
function linkedAnilistId(doc: Document): number | undefined {
	const ids = new Set<number>();
	for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[href*="anilist.co/anime/"]')) {
		const match = /anilist\.co\/anime\/(\d+)/.exec(link.href);
		if (match) ids.add(Number(match[1]));
	}
	return ids.size === 1 ? [...ids][0] : undefined;
}
