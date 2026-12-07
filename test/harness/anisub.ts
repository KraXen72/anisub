/**
 * Runs the built userscript in a Playwright browser context, the way a userscript manager would:
 * in every frame at document start, with GM_* functions backed by Node.
 *
 * - GM storage lives in Node and is shared by all frames and pages of the context, like Violentmonkey's.
 *   Each frame gets a snapshot before the script starts; writes go to Node and are pushed to every frame,
 *   firing GM_addValueChangeListener callbacks.
 * - GM_xmlhttpRequest runs in Node (no CORS). `mock` can answer requests, e.g. to stand in for Jimaku.
 *
 * `builds: ['extension']` runs the Firefox-extension build instead, with a stand-in for the `browser` API on the
 * same Node storage and requests; listing both builds runs both, as for someone who installed both.
 */
import { readFileSync } from 'node:fs';
import type { BrowserContext, Frame } from '@playwright/test';

export type MockResponse = { status: number; body: string | Uint8Array; headers?: Record<string, string> };
export type Mock = (url: string, headers?: Record<string, string>) => MockResponse | undefined | Promise<MockResponse | undefined>;

export type AniSubHarness = {
	values: Map<string, unknown>;
	/** Every GM_xmlhttpRequest URL, in order. */
	requests: string[];
};

const SCRIPT_PATH = new URL('../../dist/anisub.user.js', import.meta.url);
const EXTENSION_PATH = new URL('../../dist/extension/content.js', import.meta.url);
const DICTIONARY = new URL('../../node_modules/kuromoji/dict/', import.meta.url);

/** Serve the furigana dictionary from node_modules instead of the CDN, so tests are fast and offline. */
export const localDictionary: Mock = (url) => {
	const match = /cdn\.jsdelivr\.net\/npm\/kuromoji@0\.1\.2\/dict\/([\w.]+)$/.exec(url);
	if (!match) return undefined;
	return { status: 200, body: new Uint8Array(readFileSync(new URL(match[1], DICTIONARY))) };
};

export async function installAniSub(
	context: BrowserContext,
	options: { values?: Record<string, unknown>; mocks?: Mock[]; builds?: ('userscript' | 'extension')[] } = {},
): Promise<AniSubHarness> {
	const values = new Map<string, unknown>(Object.entries(options.values ?? {}));
	const requests: string[] = [];
	const mocks = options.mocks ?? [];

	const broadcast = async (key: string, oldValue: unknown, newValue: unknown) => {
		const frames: Frame[] = context.pages().flatMap((page) => page.frames());
		await Promise.all(
			frames.map((frame) =>
				frame
					.evaluate(([k, o, n]) => (window as unknown as { __anisubChanged?: Function }).__anisubChanged?.(k, o, n), [key, oldValue, newValue] as const)
					.catch(() => undefined),
			),
		);
	};

	await context.exposeBinding('__anisubGM', async (_source, operation: string, ...args: unknown[]) => {
		switch (operation) {
			case 'snapshot':
				return Object.fromEntries(values);
			case 'set': {
				const [key, value] = args as [string, unknown];
				const old = values.get(key);
				values.set(key, value);
				void broadcast(key, old, value);
				return null;
			}
			case 'delete': {
				const [key] = args as [string];
				const old = values.get(key);
				values.delete(key);
				void broadcast(key, old, undefined);
				return null;
			}
			case 'xhr': {
				const [url, headers] = args as [string, Record<string, string>];
				requests.push(url);
				for (const mock of mocks) {
					const mocked = await mock(url, headers);
					if (mocked) return encodeResponse(mocked.status, mocked.headers ?? {}, mocked.body);
				}
				try {
					const response = await fetch(url, { headers });
					const body = new Uint8Array(await response.arrayBuffer());
					return encodeResponse(response.status, Object.fromEntries(response.headers), body);
				} catch {
					return { error: true };
				}
			}
		}
		throw new Error(`unknown GM operation ${operation}`);
	});

	for (const build of options.builds ?? ['userscript']) {
		const content = build === 'userscript' ? wrap(readFileSync(SCRIPT_PATH, 'utf8')) : wrapExtension(readFileSync(EXTENSION_PATH, 'utf8'));
		await context.addInitScript({ content });
	}
	return { values, requests };
}

function encodeResponse(status: number, headers: Record<string, string>, body: string | Uint8Array) {
	const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
	const headerText = Object.entries(headers)
		.map(([name, value]) => `${name}: ${value}`)
		.join('\r\n');
	return { status, headers: headerText, base64: Buffer.from(bytes).toString('base64') };
}

/** Wrap the userscript so its GM_* globals resolve to this shim. */
function wrap(script: string): string {
	return `(async () => {
	if (!window.__anisubGM) return;
	const values = await window.__anisubGM('snapshot');
	const listeners = new Map();
	window.__anisubMenu = [];
	const previousChanged = window.__anisubChanged;
	window.__anisubChanged = (key, oldValue, newValue) => {
		previousChanged?.(key, oldValue, newValue);
		if (newValue === undefined) delete values[key]; else values[key] = newValue;
		for (const callback of listeners.get(key) ?? []) callback(key, oldValue, newValue, true);
	};
	const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
	const GM_getValue = (key, fallback) => key in values ? clone(values[key]) : fallback;
	const GM_setValue = (key, value) => { values[key] = clone(value); window.__anisubGM('set', key, clone(value)); };
	const GM_deleteValue = (key) => { delete values[key]; window.__anisubGM('delete', key); };
	const GM_listValues = () => Object.keys(values);
	const GM_addValueChangeListener = (key, callback) => {
		listeners.set(key, [...(listeners.get(key) ?? []), callback]);
	};
	const GM_registerMenuCommand = (caption, callback, options) => {
		const id = options?.id ?? caption;
		window.__anisubMenu = window.__anisubMenu.filter((item) => item.id !== id).concat([{ id, caption, callback }]);
		return id;
	};
	const GM_xmlhttpRequest = (details) => {
		window.__anisubGM('xhr', details.url, details.headers ?? {}).then((result) => {
			if (result.error) return details.onerror?.({});
			const bytes = Uint8Array.from(atob(result.base64), (char) => char.charCodeAt(0));
			let response = bytes.buffer;
			if (details.responseType === 'json') {
				try { response = JSON.parse(new TextDecoder().decode(bytes)); } catch { response = null; }
			}
			details.onload?.({ status: result.status, response, responseHeaders: result.headers });
		}, () => details.onerror?.({}));
	};
	const unsafeWindow = window;
	${script}
})();`;
}

/** Give the extension's content script a `browser` object backed by the same Node bindings as the GM shim. */
function wrapExtension(script: string): string {
	return `(() => {
	if (!window.__anisubGM) return;
	const changeListeners = [];
	const previousChanged = window.__anisubChanged;
	window.__anisubChanged = (key, oldValue, newValue) => {
		previousChanged?.(key, oldValue, newValue);
		for (const listener of changeListeners) listener({ [key]: { oldValue, newValue } }, 'local');
	};
	const browser = {
		storage: {
			local: {
				get: () => window.__anisubGM('snapshot'),
				set: async (items) => { for (const [key, value] of Object.entries(items)) await window.__anisubGM('set', key, value); },
				remove: (key) => window.__anisubGM('delete', key),
			},
			onChanged: { addListener: (listener) => changeListeners.push(listener) },
		},
		runtime: {
			sendMessage: async (message) => {
				const result = await window.__anisubGM('xhr', message.url, message.headers);
				if (result.error) return { error: 'request failed' };
				const bytes = Uint8Array.from(atob(result.base64), (char) => char.charCodeAt(0));
				let body = bytes.buffer;
				if (message.responseType === 'json') {
					try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { body = null; }
				}
				return { status: result.status, headers: result.headers, body };
			},
		},
	};
	${script}
})();`;
}