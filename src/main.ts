import { GM_registerMenuCommand } from '$';
import { startAniSub } from './app.ts';
import { installFullscreenPatch } from './fullscreen.ts';
import { gmKeyValue } from './gm.ts';
import { FORGET_QUESTION, SETUP_TOGGLES, Store } from './store.ts';

// userscript entry point; the browser extension starts from src/extension/content.ts

const store = new Store(gmKeyValue);

// must run before the player's scripts grab a reference to requestFullscreen
installFullscreenPatch();

if (window.top === window) registerMenu();
startAniSub(store, 'userscript');

/** Settings for the person setting AniSub up, kept out of the viewer's way in the Violentmonkey menu. */
function registerMenu() {
	GM_registerMenuCommand('AniSub: set Jimaku API key', () => {
		const key = window.prompt('Jimaku API key (from jimaku.cc → Account):', store.apiKey());
		if (key !== null) store.setApiKey(key);
	});

	for (const { key, label } of SETUP_TOGGLES) {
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
		if (!window.confirm(FORGET_QUESTION)) return;
		store.forgetSeriesData();
	});
}
