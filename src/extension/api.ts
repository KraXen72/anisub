/** The WebExtension API of the browser the extension runs in: `browser` in Firefox, `chrome` in Chromium. */
// a bare `browser` reference (unlike globalThis.browser) also finds the stand-in the browser tests wrap around the script
export const extension = (typeof browser !== 'undefined' ? browser : chrome) as ExtensionApi;
