import { GM_addValueChangeListener, GM_registerMenuCommand } from '$';
import { Controller } from './controller.ts';
import { servePageInfo, watchPageInfo } from './frames.ts';
import { installFullscreenPatch } from './fullscreen.ts';
import { gmKeyValue } from './gm.ts';
import { Store, type Settings } from './store.ts';
import { watchForVideo } from './video.ts';

const store = new Store(gmKeyValue);

// must run before the player's scripts grab a reference to requestFullscreen
installFullscreenPatch();

if (window.top === window) {
	servePageInfo();
	registerMenu();
}

let controller: Controller | undefined;
let stopPageInfo: (() => void) | undefined;

watchForVideo((video) => {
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
			source = video.currentSrc;
			current.reloadForNewSource();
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

/** Settings for the person setting AniSub up, kept out of her way in the Violentmonkey menu. */
function registerMenu() {
	GM_registerMenuCommand('AniSub: set Jimaku API key', () => {
		const key = window.prompt('Jimaku API key (from jimaku.cc → Account):', store.apiKey());
		if (key !== null) store.setApiKey(key);
	});

	const toggles: { key: keyof Settings; label: string }[] = [
		{ key: 'dropSigns', label: 'hide signs and songs in .ass files' },
		{ key: 'autoSync', label: 'auto-sync from the site’s English subs' },
	];
	for (const { key, label } of toggles) {
		const register = () => {
			const on = store.settings()[key];
			GM_registerMenuCommand(
				`AniSub: ${label}: ${on ? 'ON' : 'OFF'}`,
				() => {
					store.updateSettings({ [key]: !store.settings()[key] });
					register();
				},
				{ id: `anisub-${key}`, autoClose: false },
			);
		};
		register();
	}

	GM_registerMenuCommand('AniSub: forget saved series, files and timing', () => {
		if (!window.confirm('Forget all saved series choices, file choices and timing adjustments?')) return;
		store.forgetSeriesData();
	});
}
