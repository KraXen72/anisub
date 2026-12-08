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

/**
 * Values this frame wrote that storage.onChanged hasn't reported back yet, per key and oldest first, as
 * `serialize()` text. Browsers report some writes never (Chromium skips writes that change nothing), so a
 * report matching a later write also clears the earlier ones, and a report matching none is someone else's.
 */
const pendingWrites = new Map<string, string[]>();

// stands for a removed key, which JSON can't express
const DELETED = '\u0000deleted';
const serialize = (value: unknown) => (value === undefined ? DELETED : JSON.stringify(value));

export async function loadValues() {
	Object.assign(values, await extension.storage.local.get(null));
	extension.storage.onChanged.addListener(onStorageChanged);
}

function onStorageChanged(changes: Record<string, StorageChange>, area: string) {
	if (area !== 'local') return;
	for (const [key, { oldValue, newValue }] of Object.entries(changes)) {
		if (takeOwnWrite(key, serialize(newValue))) continue;
		if (newValue === undefined) delete values[key];
		else values[key] = newValue;
		for (const callback of listeners.get(key) ?? []) callback(key, oldValue, newValue, true);
	}
}

/**
 * Whether a reported change is this frame's own write coming back (the memory copy may already hold a
 * newer value then); forgets that write and the ones before it.
 */
function takeOwnWrite(key: string, reported: string): boolean {
	const pending = pendingWrites.get(key) ?? [];
	const index = pending.indexOf(reported);
	if (index < 0) return false;
	pendingWrites.set(key, pending.slice(index + 1));
	return true;
}

function write(key: string, value: unknown) {
	const serialized = serialize(value);
	pendingWrites.set(key, [...(pendingWrites.get(key) ?? []), serialized]);
	const done = value === undefined ? extension.storage.local.remove(key) : extension.storage.local.set({ [key]: value });
	done.catch((error) => {
		const pending = pendingWrites.get(key) ?? [];
		const index = pending.indexOf(serialized);
		if (index >= 0) pending.splice(index, 1);
		console.error('[AniSub] could not save', key, error);
	});
}

const clone = <T>(value: T): T => (value === undefined ? value : structuredClone(value));

export function GM_getValue<T>(key: string, fallback?: T): T {
	return key in values ? clone(values[key] as T) : (fallback as T);
}

export function GM_setValue(key: string, value: unknown) {
	const oldValue = values[key];
	const unchanged = key in values && serialize(oldValue) === serialize(value);
	values[key] = clone(value);
	if (unchanged) return;
	write(key, values[key]);
	for (const callback of listeners.get(key) ?? []) callback(key, oldValue, value, false);
}

export function GM_deleteValue(key: string) {
	if (!(key in values)) return;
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
		timeoutMs: details.timeout,
	};
	(extension.runtime.sendMessage(request) as Promise<GetResponse>).then(
		(result) => {
			if ('error' in result && result.timedOut) details.ontimeout?.();
			else if ('error' in result) details.onerror?.(result.error);
			else details.onload?.({ status: result.status, response: decodeBinary(result.body), responseHeaders: result.headers });
		},
		(error) => details.onerror?.(error),
	);
}

export const unsafeWindow: Window & typeof globalThis = window.wrappedJSObject ?? window;
