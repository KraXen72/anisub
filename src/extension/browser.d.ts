// The few WebExtension APIs the extension build uses: Firefox's `browser` namespace, or `chrome` in Chromium,
// whose Manifest V3 methods return the same promises.

type StorageChange = { oldValue?: unknown; newValue?: unknown };

type ExtensionApi = {
	storage: {
		local: {
			get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
			set(items: Record<string, unknown>): Promise<void>;
			remove(keys: string | string[]): Promise<void>;
		};
		onChanged: {
			addListener(callback: (changes: Record<string, StorageChange>, areaName: string) => void): void;
		};
	};
	runtime: {
		sendMessage(message: unknown): Promise<unknown>;
		onMessage: {
			// returning true keeps the channel open until sendResponse is called; both browsers support this form
			addListener(callback: (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => boolean | undefined): void;
		};
	};
};

declare var browser: ExtensionApi | undefined;
declare var chrome: ExtensionApi | undefined;

/** Which browser this extension build is for, set by scripts/build-extension.mjs. */
declare const __ANISUB_BROWSER__: 'firefox' | 'chromium';

interface Window {
	/** Firefox content scripts: the page's own window, without the content script's wrapper. */
	wrappedJSObject?: Window & typeof globalThis;
}
