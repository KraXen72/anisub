import { unsafeWindow } from '$';
import { withRootElement } from './root-element.ts';

/** Set on <html> while AniSub shows subtitles in this frame; the fullscreen patch only acts then. */
export const ACTIVE_ATTRIBUTE = 'data-anisub-active';
const PARENT_CLASS = 'anisub-fullscreen-parent';
// set on the page's HTMLVideoElement.prototype, so a second copy of AniSub (userscript and extension) doesn't patch again
const PATCHED_MARKER = '__anisubFullscreenPatched';

/**
 * When a player fullscreens the <video> element itself, nothing can be drawn on top of it.
 * This replaces the video's requestFullscreen variants so they fullscreen the video's parent instead.
 * Runs in the page's JavaScript world, because that's where players call requestFullscreen.
 * Written as plain ES5-style code so it can also be injected as a <script> text.
 */
function patchVideoFullscreen(win: Window & typeof globalThis, activeAttribute: string, parentClass: string) {
	const proto = win.HTMLVideoElement.prototype as unknown as Record<string, unknown>;
	const names = ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen', 'mozRequestFullScreen'];
	for (const name of names) {
		const original = proto[name];
		if (typeof original !== 'function') continue;

		proto[name] = function (this: HTMLVideoElement, ...args: unknown[]) {
			const parent = this.parentElement as (HTMLElement & Record<string, unknown>) | null;
			const active = win.document.documentElement.hasAttribute(activeAttribute);
			const request: unknown = parent && (parent.requestFullscreen ?? parent.webkitRequestFullscreen);
			if (!active || !parent || typeof request !== 'function') return original.apply(this, args);

			parent.classList.add(parentClass);
			return request.apply(parent, args);
		};
	}
}

const FULLSCREEN_CSS = `
.${PARENT_CLASS}:fullscreen { width: 100% !important; height: 100% !important; max-width: none !important; max-height: none !important; background: #000 !important; }
.${PARENT_CLASS}:fullscreen > video { width: 100% !important; height: 100% !important; max-width: none !important; max-height: none !important; object-fit: contain !important; }
`;

/**
 * Install the fullscreen patch in the page world, using whichever route this userscript manager allows:
 * running directly in the page, Firefox's exportFunction from a content script, or an inline <script> tag.
 */
export function installFullscreenPatch() {
	try {
		const pageWindow = unsafeWindow as Window & typeof globalThis;
		const pagePrototype = pageWindow.HTMLVideoElement.prototype as unknown as Record<string, unknown>;
		if (pagePrototype[PATCHED_MARKER]) return;
		pagePrototype[PATCHED_MARKER] = true;

		if (pageWindow === window) {
			patchVideoFullscreen(pageWindow, ACTIVE_ATTRIBUTE, PARENT_CLASS);
		} else if (typeof exportFunction === 'function') {
			patchFromFirefoxContentScript(pageWindow);
		} else {
			const script = document.createElement('script');
			script.textContent = `(${patchVideoFullscreen.toString()})(window, ${JSON.stringify(ACTIVE_ATTRIBUTE)}, ${JSON.stringify(PARENT_CLASS)});`;
			withRootElement((root) => {
				root.append(script);
				script.remove();
			});
		}
	} catch (error) {
		console.warn('[AniSub] fullscreen patch failed', error);
	}

	document.addEventListener('fullscreenchange', () => {
		if (document.fullscreenElement) return;
		for (const element of document.querySelectorAll(`.${PARENT_CLASS}`)) element.classList.remove(PARENT_CLASS);
	});
	addStyle(FULLSCREEN_CSS);
}

declare function exportFunction<T extends (...args: never[]) => unknown>(
	fn: T,
	target: object,
	options?: { defineAs?: string },
): T;

/** Firefox content scripts see the page through Xray wrappers; exportFunction makes a function callable by the page. */
function patchFromFirefoxContentScript(pageWindow: Window & typeof globalThis) {
	const proto = pageWindow.HTMLVideoElement.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
	const names = ['requestFullscreen', 'mozRequestFullScreen'];
	for (const name of names) {
		const original = proto[name];
		if (typeof original !== 'function') continue;

		const replacement = function (this: HTMLVideoElement, ...args: unknown[]) {
			const parent = this.parentElement;
			const active = document.documentElement.hasAttribute(ACTIVE_ATTRIBUTE);
			if (!active || !parent) return original.apply(this, args);

			parent.classList.add(PARENT_CLASS);
			// call the page's own method so the page gets a promise from its own world
			const pageParent = (parent as HTMLElement & { wrappedJSObject?: HTMLElement }).wrappedJSObject ?? parent;
			return pageParent.requestFullscreen();
		};
		exportFunction(replacement, proto, { defineAs: name });
	}
}

/** Add CSS to the document as early as possible, even before <head> exists. */
export function addStyle(css: string) {
	const style = document.createElement('style');
	style.textContent = css;
	withRootElement((root) => (document.head ?? root).append(style));
}
