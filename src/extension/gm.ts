import { extension } from './api.ts';
import { decodeBinary, type GetRequest, type GetResponse } from './messages.ts';

/*
 * The userscript-manager functions AniSub uses, built on WebExtension APIs. The extension build resolves
 * imports of '$' to this file, so the rest of AniSub runs unchanged.
 *
 * GM_getValue must answer synchronously, but extension storage is asynchronous. So the content script
 * loads all values once with loadValues() before starting, keeps them in memory, writes through to storage,
 * and picks up other frames' writes from storage.onChanged.
 */

type ChangeListener = (key: string, oldValue: unknown, newValue: unknown, remote: boolean) => void;

const values: Record<string, unknown> = {};
const listeners = new Map<string, ChangeListener[]>();
// writes from this frame that storage.onChanged hasn't reported back yet, per key
const pendingWrites = new Map<string, number>();

export async function loadValues() {
	Object.assign(values, await extension.storage.local.get(null));
	extension.storage.onChanged.addListener(onStorageChanged);
}

function onStorageChanged(changes: Record<string, StorageChange>, area: string) {
	if (area !== 'local') return;
	for (const [key, { oldValue, newValue }] of Object.entries(changes)) {
		const pending = pendingWrites.get(key) ?? 0;
		if (pending > 0) {
			// our own write coming back; the memory copy may already hold a newer value
			pendingWrites.set(key, pending - 1);
			continue;
		}
		if (newValue === undefined) delete values[key];
		else values[key] = newValue;
		for (const callback of listeners.get(key) ?? []) callback(key, oldValue, newValue, true);
	}
}

function write(key: string, value: unknown) {
	pendingWrites.set(key, (pendingWrites.get(key) ?? 0) + 1);
	const done = value === undefined ? extension.storage.local.remove(key) : extension.storage.local.set({ [key]: value });
	done.catch((error) => {
		pendingWrites.set(key, (pendingWrites.get(key) ?? 1) - 1);
		console.error('[AniSub] could not save', key, error);
	});
}

const clone = <T>(value: T): T => (value === undefined ? value : structuredClone(value));

export function GM_getValue<T>(key: string, fallback?: T): T {
	return key in values ? clone(values[key] as T) : (fallback as T);
}

export function GM_setValue(key: string, value: unknown) {
	const oldValue = values[key];
	values[key] = clone(value);
	write(key, values[key]);
	for (const callback of listeners.get(key) ?? []) callback(key, oldValue, value, false);
}

export function GM_deleteValue(key: string) {
	const oldValue = values[key];
	delete values[key];
	write(key, undefined);
	for (const callback of listeners.get(key) ?? []) callback(key, oldValue, undefined, false);
}

export function GM_listValues(): string[] {
	return Object.keys(values);
}

export function GM_addValueChangeListener(key: string, callback: ChangeListener) {
	listeners.set(key, [...(listeners.get(key) ?? []), callback]);
	return key;
}

/** The extension has its options page instead of a menu. */
export function GM_registerMenuCommand(caption: string, _callback?: unknown, _options?: unknown) {
	return caption;
}

type XhrDetails = {
	url: string;
	headers?: Record<string, string>;
	responseType?: GetRequest['responseType'];
	onload?: (response: { status: number; response: unknown; responseHeaders: string }) => void;
	onerror?: (error: unknown) => void;
	ontimeout?: () => void;
	method?: string;
	timeout?: number;
};

export function GM_xmlhttpRequest(details: XhrDetails) {
	const request: GetRequest = {
		type: 'anisub-get',
		url: details.url,
		headers: details.headers ?? {},
		responseType: details.responseType ?? 'json',
	};
	(extension.runtime.sendMessage(request) as Promise<GetResponse>).then(
		(result) => {
			if ('error' in result) details.onerror?.(result.error);
			else details.onload?.({ status: result.status, response: decodeBinary(result.body), responseHeaders: result.headers });
		},
		(error) => details.onerror?.(error),
	);
}

export const unsafeWindow: Window & typeof globalThis = window.wrappedJSObject ?? window;
