import { EXTENSION_ATTRIBUTE, startAniSub } from '../app.ts';
import { installFullscreenPatch } from '../fullscreen.ts';
import { gmKeyValue } from '../gm.ts';
import { Store } from '../store.ts';
import { withRootElement } from '../root-element.ts';
import { loadValues } from './gm.ts';

// browser-extension entry point; the userscript starts from src/main.ts

// must run before the player's scripts grab a reference to requestFullscreen, so before waiting for storage;
// the Chromium build patches from fullscreen-page.ts instead
if (__ANISUB_BROWSER__ === 'firefox') installFullscreenPatch();
// tell a userscript copy of AniSub, if also installed, to leave this page alone
withRootElement((root) => root.setAttribute(EXTENSION_ATTRIBUTE, ''));

loadValues().then(
	() => startAniSub(new Store(gmKeyValue), 'extension'),
	(error) => console.error('[AniSub] could not read saved settings; not starting', error),
);
