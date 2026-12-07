import assert from 'node:assert/strict';
import { test } from 'node:test';

/** A stand-in for Firefox's extension storage, shared by "frames" like the real one. */
function fakeBrowser(initial: Record<string, unknown>) {
	const stored: Record<string, unknown> = structuredClone(initial);
	const listeners: ((changes: Record<string, StorageChange>, area: string) => void)[] = [];
	const announce = (changes: Record<string, StorageChange>) => {
		// like Firefox, change events arrive after the write's promise, on a later task
		setTimeout(() => listeners.forEach((listener) => listener(changes, 'local')));
	};
	return {
		stored,
		/** A write from another frame or the options page. */
		writeElsewhere(key: string, value: unknown) {
			const oldValue = stored[key];
			stored[key] = value;
			announce({ [key]: { oldValue, newValue: value } });
		},
		storage: {
			local: {
				get: async () => structuredClone(stored),
				set: async (items: Record<string, unknown>) => {
					const changes: Record<string, StorageChange> = {};
					for (const [key, value] of Object.entries(items)) {
						changes[key] = { oldValue: stored[key], newValue: value };
						stored[key] = structuredClone(value);
					}
					announce(changes);
				},
				remove: async (key: string) => {
					const oldValue = stored[key];
					delete stored[key];
					announce({ [key]: { oldValue } });
				},
			},
			onChanged: { addListener: (listener: (typeof listeners)[number]) => listeners.push(listener) },
		},
		runtime: {
			sendMessage: async (message: { url: string }) => ({ status: 200, headers: 'content-type: application/json', body: { echoed: message.url } }),
		},
	};
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const fake = fakeBrowser({ settings: { position: 'top' }, apiKey: 'abc' });
Object.assign(globalThis, { browser: fake, window: {} });
const gm = await import('./gm.ts');
await gm.loadValues();

test('values saved earlier are readable synchronously once loaded', () => {
	assert.deepEqual(gm.GM_getValue('settings'), { position: 'top' });
	assert.equal(gm.GM_getValue('missing', 7), 7);
	assert.deepEqual(gm.GM_listValues().sort(), ['apiKey', 'settings']);
});

test('quick successive writes keep the newest value, in memory and in storage', async () => {
	gm.GM_setValue('offset', 1);
	gm.GM_setValue('offset', 2);
	gm.GM_setValue('offset', 3);
	await settle();
	assert.equal(gm.GM_getValue('offset'), 3);
	assert.equal(fake.stored.offset, 3);
});

test('a write from another frame updates memory and reaches change listeners', async () => {
	const seen: unknown[] = [];
	gm.GM_addValueChangeListener('settings', (_key, _old, value, remote) => seen.push([value, remote]));
	fake.writeElsewhere('settings', { position: 'bottom' });
	await settle();
	assert.deepEqual(gm.GM_getValue('settings'), { position: 'bottom' });
	assert.deepEqual(seen, [[{ position: 'bottom' }, true]]);
});

test('deleting removes the value from memory and storage', async () => {
	gm.GM_deleteValue('apiKey');
	await settle();
	assert.equal(gm.GM_getValue('apiKey', ''), '');
	assert.equal('apiKey' in fake.stored, false);
});

test('values read back are copies, so changing them does not change what is saved', () => {
	gm.GM_setValue('cache', { a: 1 });
	const copy = gm.GM_getValue<Record<string, number>>('cache');
	copy.a = 2;
	assert.deepEqual(gm.GM_getValue('cache'), { a: 1 });
});

test('requests go through the background script and come back in GM_xmlhttpRequest form', async () => {
	const response = await new Promise<{ status: number; response: unknown; responseHeaders: string }>((resolve, reject) =>
		gm.GM_xmlhttpRequest({ url: 'https://jimaku.cc/api/x', responseType: 'json', onload: resolve, onerror: reject }),
	);
	assert.equal(response.status, 200);
	assert.deepEqual(response.response, { echoed: 'https://jimaku.cc/api/x' });
	assert.equal(response.responseHeaders, 'content-type: application/json');
});
