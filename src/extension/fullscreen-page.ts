import { installFullscreenPatch } from '../fullscreen.ts';

// Chromium build: a content script in the page's own JavaScript world, where players call requestFullscreen.
// Chromium has no wrappedJSObject or exportFunction, so the isolated content script can't patch the page.
installFullscreenPatch();
