/** A Jimaku entry (one anime or season), as returned by the search endpoint. */
export type JimakuEntry = {
	id: number;
	name: string;
	english_name?: string | null;
	japanese_name?: string | null;
	anilist_id?: number | null;
};

/** A downloadable file of an entry. */
export type JimakuFile = { name: string; url: string; size?: number };

export type HttpResponse = { status: number; body: unknown; headers: Record<string, string> };

/** Minimal GET used by the client; userscripts back it with GM_xmlhttpRequest to avoid CORS. */
export type HttpGet = (
	url: string,
	options: { headers: Record<string, string>; responseType: 'json' | 'arraybuffer' },
) => Promise<HttpResponse>;

/** Key-value cache with expiry; the userscript stores it in GM storage. */
export type ResponseCache = {
	get(key: string): unknown | undefined;
	set(key: string, value: unknown): void;
};

export type JimakuErrorKind = 'no-key' | 'bad-key' | 'rate-limited' | 'offline' | 'http';

/** A failed Jimaku request, with a one-line message suitable for the overlay. */
export class JimakuError extends Error {
	readonly kind: JimakuErrorKind;

	constructor(kind: JimakuErrorKind, message: string) {
		super(message);
		this.kind = kind;
	}
}

const API = 'https://jimaku.cc/api';
const CLIENT_ID = 'AniSub (userscript)';

/** Jimaku API client with response caching and one-request-at-a-time pacing. */
export class JimakuClient {
	private queue: Promise<unknown> = Promise.resolve();
	private readonly http: HttpGet;
	private readonly apiKey: () => string;
	private readonly cache: ResponseCache;
	private readonly minimumGapMs: number;

	constructor(http: HttpGet, apiKey: () => string, cache: ResponseCache, minimumGapMs = 250) {
		this.http = http;
		this.apiKey = apiKey;
		this.cache = cache;
		this.minimumGapMs = minimumGapMs;
	}

	/** Search anime entries by title. */
	async search(query: string): Promise<JimakuEntry[]> {
		const url = `${API}/entries/search?anime=true&query=${encodeURIComponent(query)}`;
		const entries = await this.getJson<JimakuEntry[]>(url);
		return entries.map(pickEntryFields);
	}

	/** Find the entries linked to an AniList anime id. */
	async searchByAnilistId(anilistId: number): Promise<JimakuEntry[]> {
		const entries = await this.getJson<JimakuEntry[]>(`${API}/entries/search?anilist_id=${anilistId}`);
		return entries.map(pickEntryFields);
	}

	/** List an entry's files; with `episode`, Jimaku returns files for that episode plus batch files. */
	async files(entryId: number, episode?: number): Promise<JimakuFile[]> {
		const episodeQuery = episode === undefined ? '' : `?episode=${episode}`;
		const files = await this.getJson<JimakuFile[]>(`${API}/entries/${entryId}/files${episodeQuery}`);
		return files.map((file) => ({ name: file.name, url: file.url, size: file.size }));
	}

	/** Download a file; downloads need no API key and are not cached. */
	async download(url: string): Promise<Uint8Array> {
		const response = await this.request(url, 'arraybuffer', false);
		return new Uint8Array(response.body as ArrayBuffer);
	}

	private async getJson<T>(url: string): Promise<T> {
		const cached = this.cache.get(url);
		if (cached !== undefined) return cached as T;

		const response = await this.request(url, 'json', true);
		this.cache.set(url, response.body);
		return response.body as T;
	}

	/** Run requests one after another with a small gap so a page never fires a burst at Jimaku. */
	private request(url: string, responseType: 'json' | 'arraybuffer', authorized: boolean) {
		const run = async () => {
			const result = await this.send(url, responseType, authorized);
			await sleep(this.minimumGapMs);
			return result;
		};
		const next = this.queue.then(run, run);
		this.queue = next.catch(() => undefined);
		return next;
	}

	private async send(
		url: string,
		responseType: 'json' | 'arraybuffer',
		authorized: boolean,
		retried = false,
	): Promise<HttpResponse> {
		const headers: Record<string, string> = { 'X-Client-Id': CLIENT_ID };
		if (authorized) {
			const key = this.apiKey().trim();
			if (!key) throw new JimakuError('no-key', 'Jimaku API key missing: set it in the Violentmonkey menu (AniSub settings)');
			headers.Authorization = key;
		}

		let response: HttpResponse;
		try {
			response = await this.http(url, { headers, responseType });
		} catch {
			throw new JimakuError('offline', 'Can’t reach jimaku.cc: check the internet connection');
		}

		if (response.status === 429 && !retried) {
			const waitSeconds = Number(response.headers['x-ratelimit-reset-after'] ?? 2);
			await sleep(Math.min(10, waitSeconds) * 1000 + 100);
			return this.send(url, responseType, authorized, true);
		}
		if (response.status === 401 || response.status === 403) {
			throw new JimakuError('bad-key', 'Jimaku API key rejected: check it in the Violentmonkey menu (AniSub settings)');
		}
		if (response.status === 429) throw new JimakuError('rate-limited', 'Jimaku is rate-limiting requests: try again in a minute');
		if (response.status === 0) throw new JimakuError('offline', 'Can’t reach jimaku.cc: check the internet connection');
		if (response.status >= 400) throw new JimakuError('http', `Jimaku error ${response.status}`);
		return response;
	}
}

/** Keep only the fields AniSub uses, so cached responses stay small. */
function pickEntryFields(entry: JimakuEntry): JimakuEntry {
	return {
		id: entry.id,
		name: entry.name,
		english_name: entry.english_name ?? null,
		japanese_name: entry.japanese_name ?? null,
		anilist_id: entry.anilist_id ?? null,
	};
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
