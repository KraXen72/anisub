import { addStyle } from './root-element.ts';
import type { HttpGet } from './jimaku/api.ts';
import { decodeSubtitle } from './subtitles/decode.ts';
import { parseSubtitle, stripMarkup, type Cue } from './subtitles/parse.ts';
import { safeDecodeUri } from './url.ts';

const SUBTITLE_FILE = /\.(?:vtt|srt|ass|ssa)(?:[?#]|$)/i;
const NOT_SUBTITLES = /thumb|sprite|preview|storyboard/i;
const ENGLISH = /(?:^|[^a-z])(?:en|eng|english)(?:[^a-z]|$)/i;
// the most site subtitle files to download when looking for the full English one
const MAX_SUBTITLE_FILES = 3;
const OTHER_LANGUAGE = /(?:^|[^a-z])(?:ara|ar|spa|es|por|pt|fre|fra|fr|ger|deu|de|ita|it|rus|ru|ind|id|tha|th|vie|vi|chi|zho|zh|kor|ko|jpn|ja|tur|tr|pol|pl|may|ms)(?:[^a-z]|$)/i;

/**
 * The site's own (usually English) subtitles, in video time.
 * Read from the player's text tracks, or else by re-downloading the subtitle file the player fetched
 * (players that draw subtitles on a canvas, such as libass-based ones, expose no text otherwise).
 * `subtitleUrls` are the English files the frame loaded for the current episode, newest first.
 */
export async function loadSiteSubtitles(video: HTMLVideoElement, http: HttpGet, subtitleUrls: string[]): Promise<Cue[]> {
	const fromTracks = textTrackCues(video);
	if (fromTracks.length > 0) return fromTracks;

	// some players load a signs-only file next to the full one; keep the file with the most dialogue
	let best: Cue[] = [];
	for (const url of subtitleUrls.slice(0, MAX_SUBTITLE_FILES)) {
		const bytes = await downloadLikeThePlayer(url, http);
		if (!bytes) continue;
		const cues = parseOrSkip(bytes);
		if (cues.length > best.length) best = cues;
	}
	return best;
}

/** A broken file (or an error page served under a subtitle URL) shouldn't stop the other files from loading. */
function parseOrSkip(bytes: Uint8Array): Cue[] {
	try {
		return parseSubtitle(decodeSubtitle(bytes), { dropSigns: true, anyLanguage: true });
	} catch {
		return [];
	}
}

/**
 * Subtitle and caption tracks, and metadata tracks labelled English: ArtPlayer loads its subtitles into a
 * hidden metadata track and draws the cues itself.
 */
function isSubtitleTrack(track: TextTrack): boolean {
	if (track.kind === 'subtitles' || track.kind === 'captions') return true;
	return track.kind === 'metadata' && ENGLISH.test(`${track.label} ${track.language}`);
}

function textTrackCues(video: HTMLVideoElement): Cue[] {
	for (const track of video.textTracks) {
		if (!isSubtitleTrack(track)) continue;
		if (track.language.startsWith('ja') || track.mode === 'disabled' || !track.cues?.length) continue;
		const cues = [...track.cues].map((cue) => ({
			start: cue.startTime * 1000,
			end: cue.endTime * 1000,
			text: stripMarkup('text' in cue && typeof cue.text === 'string' ? cue.text : ''),
		}));
		return cues.filter((cue) => cue.text).sort((a, b) => a.start - b.start);
	}
	return [];
}

/**
 * Fetch from the player's own frame first: the subtitle host already allows this origin, and it often
 * checks the Origin or Referer. Fall back to the userscript manager with the frame as Referer.
 */
async function downloadLikeThePlayer(url: string, http: HttpGet): Promise<Uint8Array | undefined> {
	try {
		const response = await fetchAsPage(url);
		if (response.ok) return new Uint8Array(await response.arrayBuffer());
	} catch {
		// blocked by CORS or the page's CSP
	}
	const response = await http(url, { headers: { Referer: location.href }, responseType: 'arraybuffer' });
	return response.status === 200 ? new Uint8Array(response.body as ArrayBuffer) : undefined;
}

/**
 * A Firefox content script's own fetch() doesn't send the page's Origin and Referer, and hosts such as
 * reanime's answer it with 404. `content.fetch` (Firefox content scripts, so the extension build) sends the
 * request as the page does; elsewhere the script runs in the page and fetch() already does.
 *
 * Cookies go along to the page's own host only, as with the player's own requests: sites that keep their
 * subtitles behind a login or a Cloudflare check need them, and other hosts often answer CORS with `*`,
 * which refuses requests that carry cookies.
 */
function fetchAsPage(url: string): Promise<Response> {
	const content = (globalThis as { content?: { fetch?: typeof fetch } }).content;
	if (typeof content?.fetch === 'function') return content.fetch(url, { credentials: 'same-origin' });
	return fetch(url, { credentials: 'same-origin' });
}

/**
 * The English subtitle files among `urls` (given in load order), judged by their URLs; or the one unlabelled
 * subtitle file. Newest first: after the player switches episodes, the previous episode's files are older.
 */
export function englishSubtitleUrls(urls: string[]): string[] {
	const subtitleFiles = urls.filter((url) => SUBTITLE_FILE.test(url) && !NOT_SUBTITLES.test(url));
	const candidates = [...new Set(subtitleFiles.reverse())];
	const fileName = (url: string) => safeDecodeUri(url.split(/[?#]/)[0].split('/').pop() ?? '');
	const english = candidates.filter((url) => ENGLISH.test(fileName(url)));
	if (english.length > 0) return english;

	const unlabelled = candidates.filter((url) => !OTHER_LANGUAGE.test(fileName(url)));
	return unlabelled.length === 1 ? unlabelled : [];
}

/** URLs this frame fetched since `sinceMs` (a `performance.now()` time), in load order. */
export function loadedResourceUrls(sinceMs: number): string[] {
	return performance
		.getEntriesByType('resource')
		.filter((entry) => entry.startTime >= sinceMs)
		.map((entry) => entry.name);
}

const HIDE_CLASS = 'anisub-hide-site-subs';

// Subtitle layers of common players; native track rendering is hidden through ::cue.
const SITE_SUBTITLE_CSS = `
.${HIDE_CLASS} video::cue { color: transparent !important; background: transparent !important; text-shadow: none !important; }
.${HIDE_CLASS} :is(.art-subtitle, .vjs-text-track-display, .plyr__captions, .jw-captions, .jw-text-track-container,
	.shaka-text-container, .media-captions, .vds-captions, media-captions, .dplayer-subtitle, .fp-captions,
	[class*="captions-display"], [class*="subtitle-layer"], [class*="subtitles-container"]) { visibility: hidden !important; }
`;

let cssAdded = false;

/**
 * Hides the site's own subtitle rendering while AniSub shows the same English lines next to the Japanese,
 * so the viewer reads both together instead of two blocks at opposite ends of the video.
 */
export class SiteSubtitleHider {
	private readonly video: HTMLVideoElement;
	private hiddenCanvases: HTMLCanvasElement[] = [];
	/** Caption boxes without a class, found by `hideElementsShowing`; kept so `show()` can restore them. */
	private readonly hiddenBoxes: HTMLElement[] = [];
	private active = false;
	private readonly learnedStyle = document.createElement('style');
	private readonly learnedSelectors = new Set<string>();
	private searchesLeft = 12;

	constructor(video: HTMLVideoElement) {
		this.video = video;
	}

	/**
	 * Players with their own caption markup (custom classes AniSub doesn't know) are found by looking for an
	 * element that shows exactly the English line AniSub is showing; its class is then hidden for good.
	 * Runs for the first few lines only, so a page without such markup isn't searched forever.
	 */
	hideElementsShowing(text: string) {
		if (!this.active || this.searchesLeft <= 0) return;
		this.searchesLeft--;

		const wanted = compact(text);
		if (wanted.length < 4) return;
		const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const start = compact(node.textContent ?? '').slice(0, 12);
			const parent = node.parentElement;
			if (!start || !parent || !wanted.startsWith(start) || parent.closest('.anisub-root')) continue;

			// the outermost element that holds just this line is the caption box
			let box: HTMLElement = parent;
			while (box.parentElement && compact(box.parentElement.textContent ?? '') === wanted) box = box.parentElement;
			if (compact(box.textContent ?? '') !== wanted) continue;
			this.learn(box);
			return;
		}
	}

	private learn(box: HTMLElement) {
		const className = [...box.classList].find((name) => !name.startsWith('anisub'));
		const selector = className ? `.${CSS.escape(className)}` : undefined;
		if (!selector) {
			// without a class to hide through the stylesheet, the box itself is hidden while AniSub is
			this.hiddenBoxes.push(box);
			hideElement(box);
			return;
		}
		this.learnedSelectors.add(selector);
		this.learnedStyle.textContent = `.${HIDE_CLASS} :is(${[...this.learnedSelectors].join(', ')}) { visibility: hidden !important; }`;
		if (!this.learnedStyle.isConnected) (document.head ?? document.documentElement).append(this.learnedStyle);
	}

	hide() {
		if (!cssAdded) {
			addStyle(SITE_SUBTITLE_CSS);
			cssAdded = true;
		}
		document.documentElement.classList.add(HIDE_CLASS);
		this.active = true;
		for (const box of this.hiddenBoxes) hideElement(box);
		this.hideSubtitleCanvases();
	}

	/** Canvas renderers (libass) are added late, so this runs again on each layout pass. */
	refresh() {
		if (this.active) this.hideSubtitleCanvases();
	}

	show() {
		this.active = false;
		document.documentElement.classList.remove(HIDE_CLASS);
		for (const element of [...this.hiddenCanvases, ...this.hiddenBoxes]) element.style.removeProperty('visibility');
		this.hiddenCanvases = [];
	}

	/**
	 * A canvas lying over the video is a subtitle renderer (the video itself is never a canvas here). Renderers
	 * often cover only the picture, which is much smaller than the video's box when letterboxed in portrait.
	 */
	private hideSubtitleCanvases() {
		const video = this.video.getBoundingClientRect();
		for (const canvas of document.querySelectorAll('canvas')) {
			if (this.hiddenCanvases.includes(canvas)) continue;
			if (!isKnownRenderer(canvas) && !liesOverVideo(canvas.getBoundingClientRect(), video)) continue;
			hideElement(canvas);
			this.hiddenCanvases.push(canvas);
		}
	}
}

const hideElement = (element: HTMLElement) => element.style.setProperty('visibility', 'hidden', 'important');

// libass-wasm / JASSUB, used by ArtPlayer's libass plugin and others
const isKnownRenderer = (canvas: HTMLCanvasElement) =>
	/libass|jassub|subtitles-octopus/i.test(`${canvas.className} ${canvas.parentElement?.className ?? ''}`);

/** Mostly inside the video's box, and at least a quarter of its size. */
function liesOverVideo(rect: DOMRect, video: DOMRect): boolean {
	const overlap =
		Math.max(0, Math.min(rect.right, video.right) - Math.max(rect.left, video.left)) *
		Math.max(0, Math.min(rect.bottom, video.bottom) - Math.max(rect.top, video.top));
	const area = rect.width * rect.height;
	return area > 0 && overlap >= 0.8 * area && area >= 0.25 * video.width * video.height;
}

/** Text without any whitespace, so line breaks rendered as <br> or spaces compare equal. */
const compact = (text: string) => text.replace(/\s+/g, '');
