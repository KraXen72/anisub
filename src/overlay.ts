import type { Segment } from './furigana/align.ts';
import { addStyle } from './root-element.ts';
import { controlsTop } from './player-controls.ts';

// Overlay CSS lives in the page (light DOM) so dictionary extensions like Yomitan can scan the text.
// Class names are prefixed and every property the site might override is set explicitly.
const OVERLAY_CSS = `
.anisub-root {
	position: fixed !important; z-index: 2147483646 !important; pointer-events: none !important;
	margin: 0 !important; padding: 0 !important; border: 0 !important; box-sizing: border-box !important;
	display: block !important; overflow: visible !important; contain: layout;
}
/* centred by auto margins: with left: 50% the block could only use half the width before wrapping */
.anisub-lines {
	position: absolute; left: 0; right: 0; margin: 0 auto; width: fit-content; max-width: 94%;
	display: flex; flex-direction: column; align-items: center; gap: 0.05em;
	padding: 0.1em 0.5em; border-radius: 0.3em; box-sizing: border-box;
	font-family: "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic UI", Meiryo, sans-serif;
	font-weight: 600; line-height: 1.2; letter-spacing: 0.02em; text-align: center; color: #fff;
}
/* the viewer's own up/down adjustment (--anisub-raise, set by layout) */
.anisub-lines { translate: 0 calc(-1 * var(--anisub-raise, 0px)); }
.anisub-lines:empty, .anisub-lines[hidden] { display: none !important; }
.anisub-lines.anisub-background { background: rgba(0, 0, 0, 0.62); }
.anisub-lines.anisub-top { top: 3%; }
/* low, but above the player's control bar on small inline players */
.anisub-lines.anisub-bottom { bottom: max(5%, 44px); }
/* without the site's English lines in the block, sit above where burned-in subtitles usually are */
.anisub-lines.anisub-bottom.anisub-above-hardsubs { bottom: max(18%, 80px); }
/* --anisub-controls: how far the player's control bar and seek bar reach into the picture (set by layout) */
.anisub-lines.anisub-bottom.anisub-above-controls { bottom: max(5%, 44px, var(--anisub-controls, 0px)); }
.anisub-lines.anisub-bottom.anisub-above-hardsubs.anisub-above-controls { bottom: max(18%, 80px, var(--anisub-controls, 0px)); }
/* English lines wrap only at the block's width, keeping the block wide and short */
.anisub-line, .anisub-english {
	pointer-events: auto; user-select: text; -webkit-user-select: text; cursor: text; white-space: normal;
	text-shadow: 0 0 0.12em #000, 0 0 0.12em #000, 0.04em 0.04em 0.1em #000;
}
/* the Japanese line never wraps: one line plus its readings; fitLines shrinks it when it is wider than the video */
.anisub-line { white-space: nowrap; -webkit-text-stroke: 0.025em rgba(0, 0, 0, 0.7); }
.anisub-english {
	color: #f3d36b; font-size: 0.72em; font-weight: 500; line-height: 1.3;
	font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
.anisub-line ruby { ruby-position: over; ruby-align: center; }
.anisub-line rt {
	font-size: 0.5em; font-weight: 500; line-height: 1; text-shadow: 0 0 0.15em #000, 0 0 0.15em #000;
	user-select: none; -webkit-user-select: none; -webkit-text-stroke: 0;
}
.anisub-line rp { display: none; }
/* romaji readings are wider than kana, so words get a little room and a Latin font */
.anisub-romaji .anisub-line ruby { margin: 0 0.12em; }
.anisub-romaji .anisub-line rt { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; font-size: 0.42em; letter-spacing: 0; }
.anisub-status {
	pointer-events: auto; position: absolute; left: 50%; top: 4%; transform: translateX(-50%);
	max-width: 92%; padding: 0.3em 0.7em; border-radius: 0.4em; background: rgba(20, 20, 20, 0.85);
	color: #fff; font: 600 15px/1.35 system-ui, sans-serif; text-align: center;
}
.anisub-status:empty { display: none; }
`;

// Taps on the subtitles must not reach the player, where they would pause or toggle controls.
const PLAYER_GESTURES = ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend'];

let styleAdded = false;

// share of the video width the subtitle block may use (max-width in the CSS above)
const BLOCK_WIDTH = 0.94;

export type DisplayOptions = {
	position: 'top' | 'bottom';
	/** Move up by this % of the picture height (negative: down). */
	raise: number;
	fontScale: number;
	readings: 'furigana' | 'romaji' | 'off';
	background: boolean;
	visible: boolean;
};

/**
 * Draws subtitles over a video as one block: the site's English line on top, the Japanese line below,
 * so both are read together. Keeps itself aligned with the video's box, including in fullscreen.
 */
export class Overlay {
	readonly root = document.createElement('div');
	private readonly lines = document.createElement('div');
	private readonly status = document.createElement('div');
	private readonly listeners = new AbortController();
	private readonly resizeObserver: ResizeObserver;
	private readonly video: HTMLVideoElement;
	private options: DisplayOptions;
	private shownKey = '';
	private lastRect = '';
	private frame = 0;
	private controlsShown = false;
	private controlsMeasuredAt = 0;

	/** Called after each layout pass with the video's on-screen box. */
	onLayout: (rect: DOMRect) => void = () => {};

	constructor(video: HTMLVideoElement, options: DisplayOptions) {
		this.video = video;
		this.options = options;
		if (!styleAdded) {
			addStyle(OVERLAY_CSS);
			styleAdded = true;
		}

		this.root.className = 'anisub-root';
		this.lines.lang = 'ja';
		this.lines.className = 'anisub-lines anisub-above-hardsubs';
		this.status.className = 'anisub-status';
		this.root.append(this.lines, this.status);

		const signal = this.listeners.signal;
		for (const type of PLAYER_GESTURES) {
			this.lines.addEventListener(type, (event) => event.stopPropagation(), { signal });
			this.status.addEventListener(type, (event) => event.stopPropagation(), { signal });
		}

		this.resizeObserver = new ResizeObserver(() => this.layout());
		this.resizeObserver.observe(video);
		for (const type of ['scroll', 'resize', 'orientationchange', 'fullscreenchange', 'webkitfullscreenchange']) {
			window.addEventListener(type, () => this.layout(), { signal, capture: true, passive: true });
			document.addEventListener(type, () => this.layout(), { signal, capture: true, passive: true });
		}

		this.setOptions(options);
		this.layout();
		this.loop();
	}

	setOptions(options: DisplayOptions) {
		this.options = options;
		this.lines.classList.toggle('anisub-top', options.position === 'top');
		this.lines.classList.toggle('anisub-bottom', options.position === 'bottom');
		this.lines.classList.toggle('anisub-background', options.background);
		this.lines.classList.toggle('anisub-romaji', options.readings === 'romaji');
		this.lines.hidden = !options.visible;
		this.shownKey = '';
		this.lastRect = '';
		this.layout();
	}

	/**
	 * Show these lines; `key` identifies the set so unchanged lines are not rebuilt (keeps text selection stable).
	 * English lines come first, matching the reading order: meaning above, Japanese below.
	 */
	showLines(key: string, japanese: Segment[][], english: string[] = []) {
		if (key === this.shownKey) return;
		this.shownKey = key;
		const englishRows = english.map((text) => {
			const row = document.createElement('div');
			row.className = 'anisub-english';
			row.lang = 'en';
			row.textContent = text;
			return row;
		});
		this.lines.replaceChildren(...englishRows, ...japanese.map((segments) => this.renderLine(segments)));
		this.fitLines();
	}

	/** Shrink any Japanese line that is wider than the block can get, so it stays on one line. */
	private fitLines() {
		const japaneseLines = this.lines.querySelectorAll<HTMLElement>('.anisub-line');
		if (japaneseLines.length === 0 || this.lines.hidden) return;

		const padding = parseFloat(getComputedStyle(this.lines).paddingLeft) * 2;
		const available = this.root.getBoundingClientRect().width * BLOCK_WIDTH - padding;
		for (const line of japaneseLines) {
			line.style.fontSize = '';
			const range = document.createRange();
			range.selectNodeContents(line);
			const natural = range.getBoundingClientRect().width;
			if (natural > available && available > 0) line.style.fontSize = `${(available / natural).toFixed(3)}em`;
		}
	}

	/** Whether the site's English lines are part of the block; without them the block clears burned-in subtitles. */
	setEnglishShown(shown: boolean) {
		this.lines.classList.toggle('anisub-above-hardsubs', !shown);
	}

	/** While the player's controls are probably on screen, lift bottom subtitles above the control bar and seek bar. */
	setControlsShown(shown: boolean) {
		this.controlsShown = shown;
		this.lines.classList.toggle('anisub-above-controls', shown);
		this.reserveControlsSpace();
	}

	/** Make the next showLines call rebuild the lines, e.g. after furigana or the offset changed. */
	invalidate() {
		this.shownKey = '\u0000';
	}

	/** One-line message such as an error; empty string hides it. */
	setStatus(message: string) {
		this.status.textContent = message ? `AniSub: ${message}` : '';
	}

	destroy() {
		cancelAnimationFrame(this.frame);
		this.resizeObserver.disconnect();
		this.listeners.abort();
		this.root.remove();
	}

	private renderLine(segments: Segment[]): HTMLElement {
		const line = document.createElement('div');
		line.className = 'anisub-line';
		for (const segment of segments) {
			if (!segment.reading || this.options.readings === 'off') {
				line.append(segment.text);
				continue;
			}
			// <rp> keeps copied text readable as 食(た)べ物 in apps that ignore ruby
			const ruby = document.createElement('ruby');
			const open = document.createElement('rp');
			const reading = document.createElement('rt');
			const close = document.createElement('rp');
			open.textContent = '(';
			reading.textContent = segment.reading;
			close.textContent = ')';
			ruby.append(segment.text, open, reading, close);
			line.append(ruby);
		}
		return line;
	}

	/** Follow the video every frame while it plays; layout is cheap when nothing moved. */
	private loop = () => {
		this.frame = requestAnimationFrame(this.loop);
		if (!this.video.paused) this.layout();
		// players fade their controls in, and some change their layout while shown
		if (this.controlsShown && performance.now() - this.controlsMeasuredAt > CONTROLS_REMEASURE_MS) this.reserveControlsSpace();
	};

	/** Put the overlay over the video picture, inside the fullscreen element when there is one. */
	layout() {
		const container = this.container();
		if (!container) {
			this.root.remove();
			return;
		}
		if (this.root.parentNode !== container) container.append(this.root);

		const box = this.video.getBoundingClientRect();
		const key = `${box.left},${box.top},${box.width},${box.height},${this.video.videoWidth}`;
		if (key === this.lastRect) return;
		this.lastRect = key;

		const rect = pictureRect(this.video, box);
		const style = this.root.style;
		style.setProperty('left', `${rect.left}px`, 'important');
		style.setProperty('top', `${rect.top}px`, 'important');
		style.setProperty('width', `${rect.width}px`, 'important');
		style.setProperty('height', `${rect.height}px`, 'important');
		const fontSize = Math.max(14, rect.height * 0.05 * this.options.fontScale);
		style.setProperty('font-size', `${fontSize}px`, 'important');
		style.setProperty('--anisub-raise', `${(rect.height * this.options.raise) / 100}px`);
		this.reserveControlsSpace();
		this.fitLines();
		this.onLayout(rect);
	}

	/**
	 * Set how far bottom subtitles move up while the player's controls show (--anisub-controls): the usual height of a
	 * control bar, or more when the player's visible control bar reaches higher.
	 */
	private reserveControlsSpace() {
		this.controlsMeasuredAt = performance.now();
		const box = this.video.getBoundingClientRect();
		const picture = pictureRect(this.video, box);
		const usual = controlsOverlap(box, picture);

		const top = this.controlsShown ? controlsTop(this.video, box, this.root) : undefined;
		const measured = top === undefined ? 0 : Math.min(picture.bottom - top + CONTROLS_GAP_PX, picture.height * CONTROLS_MAX_SHARE);
		this.root.style.setProperty('--anisub-controls', `${Math.round(Math.max(usual, measured))}px`);
	}

	/**
	 * Where the overlay must live to be visible: the fullscreen element if it contains the video,
	 * otherwise the page. When the video element itself is fullscreen, nothing can be drawn over it.
	 */
	private container(): Element | undefined {
		const fullscreen = document.fullscreenElement ?? (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement;
		if (!fullscreen) return document.body ?? document.documentElement;
		if (fullscreen === this.video) return undefined;
		if (fullscreen.contains(this.video)) return fullscreen;
		return document.body ?? document.documentElement;
	}
}

// players draw their control bar and seek bar along the bottom of the video element, about this tall
const CONTROLS_SHARE = 0.2;
const CONTROLS_MIN_PX = 52;
const CONTROLS_GAP_PX = 6;
// a measured control bar never pushes the subtitles above this share of the picture
const CONTROLS_MAX_SHARE = 0.6;
const CONTROLS_REMEASURE_MS = 500;

/**
 * How far the player's controls reach up into the picture, in px. In a letterboxed picture (portrait fullscreen)
 * the controls sit in the black bar below it and overlap nothing.
 */
function controlsOverlap(box: DOMRect, picture: DOMRect): number {
	const controlsHeight = Math.max(CONTROLS_MIN_PX, box.height * CONTROLS_SHARE);
	const barBelowPicture = box.bottom - picture.bottom;
	return Math.max(0, Math.round(controlsHeight - barBelowPicture + CONTROLS_GAP_PX));
}

/**
 * The part of the video element the picture fills. In fullscreen on a screen with a different shape the picture
 * is letterboxed; subtitles belong on the picture, not in the black bars.
 */
function pictureRect(video: HTMLVideoElement, box: DOMRect): DOMRect {
	const { videoWidth, videoHeight } = video;
	if (!videoWidth || !videoHeight || getComputedStyle(video).objectFit !== 'contain') return box;

	const scale = Math.min(box.width / videoWidth, box.height / videoHeight);
	const width = videoWidth * scale;
	const height = videoHeight * scale;
	return new DOMRect(box.left + (box.width - width) / 2, box.top + (box.height - height) / 2, width, height);
}
