import { GM_addValueChangeListener } from '$';
import { Controller } from './controller.ts';
import { servePageInfo, watchPageInfo } from './frames.ts';
import type { Store, Settings } from './store.ts';
import { watchForVideo } from './video.ts';

/** Set on <html> by the browser-extension build; a userscript copy of AniSub then leaves the page to it. */
export const EXTENSION_ATTRIBUTE = 'data-anisub-extension';

export type Build = 'userscript' | 'extension';

/**
 * Start AniSub in this frame: share the page info from the top frame, and attach to each video that appears.
 * Call it after the fullscreen patch, which has to be in place before the player's own scripts run.
 */
export function startAniSub(store: Store, build: Build) {
	if (window.top === window) {
		servePageInfo();
		saveKeyFromSetupLink(store);
	}

	let controller: Controller | undefined;
	let stopPageInfo: (() => void) | undefined;

	watchForVideo((video) => {
		// someone who installed both keeps one overlay: the extension's
		if (build === 'userscript' && document.documentElement.hasAttribute(EXTENSION_ATTRIBUTE)) return;

		try {
			stopPageInfo?.();
			controller?.destroy();
			controller = new Controller(video, store);
			const current = controller;
			stopPageInfo = watchPageInfo((info) => current.setPage(info));

			// a new source in the same <video> usually means the next episode
			let source = video.currentSrc;
			video.addEventListener('loadedmetadata', () => {
				if (video.currentSrc === source || controller !== current) return;
				const replacedSource = source !== '';
				source = video.currentSrc;
				current.reloadForNewSource(replacedSource);
			});
		} catch (error) {
			console.error('[AniSub] could not start; leaving the page untouched', error);
			controller?.destroy();
			controller = undefined;
		}
	});

	GM_addValueChangeListener('settings', (_key, _old, settings) => {
		controller?.applySettings({ ...store.settings(), ...(settings as Partial<Settings>) });
	});
}

/**
 * Typing a 60-character key on a tablet is error-prone, so the key can also be set by opening a link with it
 * once (e.g. from a message): AniSub's setup page, `https://kraxen72.github.io/anisub/#anisub-key=<key>`, or
 * `https://jimaku.cc/#anisub-key=<key>`. Only these pages are trusted with this.
 *
 * Read when this script starts, before the extension build's storage has loaded: with both the userscript
 * and the extension installed, each copy has to read the key before either removes it from the address.
 */
const KEY_SETUP_PAGES = [
	{ hostname: 'jimaku.cc', pathPrefix: '/' },
	{ hostname: 'kraxen72.github.io', pathPrefix: '/anisub/' },
];
const onKeySetupPage = KEY_SETUP_PAGES.some(({ hostname, pathPrefix }) => location.hostname === hostname && location.pathname.startsWith(pathPrefix));
const setupKey = onKeySetupPage ? /^#anisub-key=([\w-]{20,})$/.exec(location.hash)?.[1] : undefined;

function saveKeyFromSetupLink(store: Store) {
	if (!setupKey) return;
	store.setApiKey(setupKey);

	// keep the key out of the address bar and history, once every copy of AniSub has started
	const removeKeyFromAddress = () => {
		if (location.hash.startsWith('#anisub-key=')) history.replaceState(null, '', location.pathname + location.search);
	};
	if (document.readyState === 'complete') removeKeyFromAddress();
	else window.addEventListener('load', removeKeyFromAddress, { once: true });

	const show = () => {
		// a second copy of AniSub (userscript and extension) saved the key too
		if (document.getElementById('anisub-key-saved')) return;
		const banner = document.createElement('div');
		banner.id = 'anisub-key-saved';
		banner.textContent = 'AniSub: Jimaku API key saved ✓ You can close this tab.';
		banner.style.cssText =
			'position:fixed;top:0;left:0;right:0;z-index:2147483647;padding:16px;background:#24837b;color:#fff;font:600 18px/1.4 system-ui,sans-serif;text-align:center';
		document.body.append(banner);
	};
	if (document.body) show();
	else document.addEventListener('DOMContentLoaded', show, { once: true });
}
