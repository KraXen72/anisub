/** A GET that the content script asks the background script to make, since only it is free of the page's CORS rules. */
export type GetRequest = {
	type: 'anisub-get';
	url: string;
	headers: Record<string, string>;
	responseType: 'json' | 'arraybuffer';
	/** Give up after this long; no limit when missing or 0, as with GM_xmlhttpRequest. */
	timeoutMs?: number;
};

/**
 * The background script's answer: the body is parsed JSON (or null) or binary data; error means no response,
 * and `timedOut` that the request ran past its `timeoutMs`.
 * Firefox passes an ArrayBuffer through as it is. Chromium turns messages into JSON, which would drop an
 * ArrayBuffer, so the Chromium build sends binary data as base64 text instead.
 */
export type GetResponse = { status: number; headers: string; body: unknown } | { error: string; timedOut?: boolean };

type Base64Body = { base64: string };

export function encodeBinary(buffer: ArrayBuffer): ArrayBuffer | Base64Body {
	if (__ANISUB_BROWSER__ !== 'chromium') return buffer;

	const bytes = new Uint8Array(buffer);
	let text = '';
	// String.fromCharCode takes its bytes as arguments, so convert in slices that fit the argument limit
	for (let start = 0; start < bytes.length; start += 0x8000) {
		text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
	}
	return { base64: btoa(text) };
}

/** Undo encodeBinary(); other bodies come back unchanged. */
export function decodeBinary(body: unknown): unknown {
	if (!body || typeof body !== 'object' || !('base64' in body)) return body;

	const text = atob((body as Base64Body).base64);
	const bytes = new Uint8Array(text.length);
	for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index);
	return bytes.buffer;
}
