// The few WebExtension APIs the extension build uses (Firefox's promise-based `browser` namespace).

type StorageChange = { oldValue?: unknown; newValue?: unknown };

declare const browser: {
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
			addListener(callback: (message: unknown) => Promise<unknown> | undefined): void;
		};
	};
};

interface Window {
	/** Firefox content scripts: the page's own window, without the content script's wrapper. */
	wrappedJSObject?: Window & typeof globalThis;
}
