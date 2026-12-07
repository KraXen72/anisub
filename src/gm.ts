import { GM_deleteValue, GM_getValue, GM_listValues, GM_setValue, GM_xmlhttpRequest } from '$';
import type { HttpGet, HttpResponse } from './jimaku/api.ts';
import type { KeyValue } from './store.ts';

/** Userscript storage; shared by every frame and site the script runs on. */
export const gmKeyValue: KeyValue = {
	get: (key, fallback) => GM_getValue(key, fallback),
	set: (key, value) => GM_setValue(key, value),
	remove: (key) => GM_deleteValue(key),
	keys: () => GM_listValues(),
};

/** GET through the userscript manager, which is not bound by the page's CORS or CSP rules. */
export const gmHttp: HttpGet = (url, { headers, responseType }) => {
	const { promise, resolve, reject } = Promise.withResolvers<HttpResponse>();
	GM_xmlhttpRequest({
		method: 'GET',
		url,
		headers,
		responseType,
		timeout: 60_000,
		onload: (response) => {
			let body: unknown = response.response;
			// some managers hand back JSON as text
			if (responseType === 'json' && typeof body === 'string') {
				try {
					body = JSON.parse(body);
				} catch {
					body = null;
				}
			}
			resolve({ status: response.status, body, headers: parseHeaders(response.responseHeaders) });
		},
		onerror: () => reject(new Error(`request failed: ${url}`)),
		ontimeout: () => reject(new Error(`request timed out: ${url}`)),
	});
	return promise;
};

function parseHeaders(raw: string): Record<string, string> {
	const headers: Record<string, string> = {};
	for (const line of raw.split(/\r?\n/)) {
		const separator = line.indexOf(':');
		if (separator > 0) headers[line.slice(0, separator).trim().toLowerCase()] = line.slice(separator + 1).trim();
	}
	return headers;
}

/** Download raw bytes through the userscript manager. */
export async function gmDownload(url: string): Promise<ArrayBuffer> {
	const response = await gmHttp(url, { headers: {}, responseType: 'arraybuffer' });
	if (response.status !== 200) throw new Error(`download failed (${response.status}): ${url}`);
	return response.body as ArrayBuffer;
}
