/** A GET that the content script asks the background script to make, since only it is free of the page's CORS rules. */
export type GetRequest = {
	type: 'anisub-get';
	url: string;
	headers: Record<string, string>;
	responseType: 'json' | 'arraybuffer';
};

/** The background script's answer: the body is parsed JSON (or null) or an ArrayBuffer; error means no response. */
export type GetResponse = { status: number; headers: string; body: unknown } | { error: string };
