import { extension } from './api.ts';
import { encodeBinary, type GetRequest, type GetResponse } from './messages.ts';

// Makes AniSub's downloads (Jimaku, the furigana dictionary, the site's own subtitle files) for the content scripts.

extension.runtime.onMessage.addListener((message, _sender, sendResponse) => {
	const request = message as GetRequest;
	if (request?.type !== 'anisub-get') return undefined;
	get(request).then(sendResponse);
	return true;
});

async function get({ url, headers, responseType, timeoutMs }: GetRequest): Promise<GetResponse> {
	const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
	try {
		const response = await fetch(url, { headers, credentials: 'omit', signal });
		const headerText = [...response.headers].map(([name, value]) => `${name}: ${value}`).join('\r\n');
		return { status: response.status, headers: headerText, body: await readBody(response, responseType) };
	} catch (error) {
		return { error: String(error), timedOut: signal?.aborted };
	}
}

async function readBody(response: Response, responseType: GetRequest['responseType']): Promise<unknown> {
	if (responseType === 'arraybuffer') return encodeBinary(await response.arrayBuffer());
	try {
		return await response.json();
	} catch {
		return null;
	}
}
