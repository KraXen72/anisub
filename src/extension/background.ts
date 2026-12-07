import type { GetRequest, GetResponse } from './messages.ts';

// Makes AniSub's downloads (Jimaku, the furigana dictionary, the site's own subtitle files) for the content scripts.

browser.runtime.onMessage.addListener((message) => {
	const request = message as GetRequest;
	if (request?.type !== 'anisub-get') return undefined;
	return get(request);
});

async function get({ url, headers, responseType }: GetRequest): Promise<GetResponse> {
	try {
		const response = await fetch(url, { headers, credentials: 'omit' });
		const headerText = [...response.headers].map(([name, value]) => `${name}: ${value}`).join('\r\n');
		return { status: response.status, headers: headerText, body: await readBody(response, responseType) };
	} catch (error) {
		return { error: String(error) };
	}
}

async function readBody(response: Response, responseType: GetRequest['responseType']): Promise<unknown> {
	if (responseType === 'arraybuffer') return response.arrayBuffer();
	try {
		return await response.json();
	} catch {
		return null;
	}
}
