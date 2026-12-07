import { collectPageFacts } from './detect/page.ts';
import { detect, type Detection } from './detect/title.ts';
import { pageKey } from './store.ts';

/** What the top page says is playing, sent to the frame that holds the video. */
export type PageInfo = { detection: Detection; url: string; host: string; pageKey: string };

type Message = { anisub: 'hello' } | { anisub: 'page'; info: PageInfo };

const isMessage = (data: unknown): data is Message =>
	typeof data === 'object' && data !== null && 'anisub' in data && typeof data.anisub === 'string';

function pageInfoFor(doc: Document, url: string): PageInfo {
	const detection = detect(collectPageFacts(doc, url));
	return { detection, url, host: new URL(url).hostname.replace(/^www\./, ''), pageKey: pageKey(url) };
}

/** Calls `onChange` whenever the page's URL or title changes, e.g. when a single-page site switches episodes. */
function watchPageChanges(onChange: () => void): () => void {
	const snapshot = () => `${location.href}\n${document.title}`;
	let last = snapshot();
	const timer = setInterval(() => {
		const current = snapshot();
		if (current === last) return;
		last = current;
		onChange();
	}, 1000);
	return () => clearInterval(timer);
}

/**
 * Top frame: answer video frames that ask what is playing, and tell them again when the page changes.
 *
 * Frames talk with `postMessage` because it works between cross-origin frames and stays inside one tab.
 * GM value listeners would also cross origins, but they fire in every tab, so two tabs would mix up their episodes.
 */
export function servePageInfo() {
	const videoFrames = new Set<MessageEventSource>();
	let watching = false;

	const send = (target: MessageEventSource) => {
		const message: Message = { anisub: 'page', info: pageInfoFor(document, location.href) };
		(target as Window).postMessage(message, '*');
	};

	window.addEventListener('message', (event) => {
		if (!isMessage(event.data) || event.data.anisub !== 'hello' || !event.source) return;
		if (event.source === window) return;

		videoFrames.add(event.source);
		send(event.source);
		if (watching) return;

		// detection only runs once a frame with a video asks, so pages without video pay nothing
		watching = true;
		watchPageChanges(() => {
			for (const frame of videoFrames) send(frame);
		});
	});
}

/**
 * Video frame: get the page info from the top frame (or this document when it is the top frame) and follow changes.
 * Without an answer from the top frame, falls back to this frame's referrer and title.
 */
export function watchPageInfo(onInfo: (info: PageInfo) => void): () => void {
	if (window.top === window) {
		onInfo(pageInfoFor(document, location.href));
		return watchPageChanges(() => onInfo(pageInfoFor(document, location.href)));
	}

	let answered = false;
	const onMessage = (event: MessageEvent) => {
		if (event.source !== window.top || !isMessage(event.data) || event.data.anisub !== 'page') return;
		answered = true;
		onInfo(event.data.info);
	};
	window.addEventListener('message', onMessage);

	const hello: Message = { anisub: 'hello' };
	let attempts = 0;
	const retry = setInterval(() => {
		if (answered) return clearInterval(retry);
		attempts++;
		if (attempts <= 3) {
			window.top?.postMessage(hello, '*');
			return;
		}
		clearInterval(retry);
		onInfo(fallbackPageInfo());
	}, 1000);
	window.top?.postMessage(hello, '*');

	return () => {
		clearInterval(retry);
		window.removeEventListener('message', onMessage);
	};
}

/** The embed's referrer is usually the episode page URL; its title sometimes names the file. */
function fallbackPageInfo(): PageInfo {
	const url = document.referrer || location.href;
	const info = pageInfoFor(document, url);
	return { ...info, detection: { ...info.detection, confident: false } };
}
