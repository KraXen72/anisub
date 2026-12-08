/** The WebExtension API of the browser the extension runs in: `browser` in Firefox, `chrome` in Chromium. */
// a bare `browser` reference (unlike globalThis.browser) also finds the stand-in the browser tests wrap around the script.
// A page element with id="browser" shows up as a global `browser` in Chromium, so check that it is the API.
export const extension = (typeof browser !== 'undefined' && browser?.storage ? browser : chrome) as ExtensionApi;
