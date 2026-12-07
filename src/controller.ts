import type { Segment } from './furigana/align.ts';
import { annotate, type Tokenize } from './furigana/annotate.ts';
import { loadTokenizer } from './furigana/dictionary.ts';
import type { PageInfo } from './frames.ts';
import { ACTIVE_ATTRIBUTE } from './fullscreen.ts';
import { gmHttp } from './gm.ts';
import { JimakuClient, JimakuError, type JimakuEntry, type JimakuFile } from './jimaku/api.ts';
import { fileKind, rankFiles, sourceSignature, subtitleFromZip } from './jimaku/files.ts';
import { normalizeTitle, rankEntries, seriesKey } from './jimaku/match.ts';
import { downloadFile, resolveEntry, resolveFile, type LoadedFile } from './jimaku/resolve.ts';
import { Overlay } from './overlay.ts';
import type { Settings, Store } from './store.ts';
import { decodeSubtitle } from './subtitles/decode.ts';
import { parseSubtitle, type Cue } from './subtitles/parse.ts';
import { activeCueIndices, estimateOffset, lastStartedIndex, offsetFromTap, subtitleTime } from './timing.ts';
import { Ui, type Status, type UiActions, type UiState } from './ui.ts';

/** Runs in the frame that holds the episode video: loads subtitles, renders them and owns the UI. */
export class Controller {
	private readonly video: HTMLVideoElement;
	private readonly store: Store;
	private readonly client: JimakuClient;
	private readonly overlay: Overlay;
	private readonly ui: Ui;
	private readonly listeners = new AbortController();

	private page: PageInfo | undefined;
	private key = '';
	private entry: JimakuEntry | undefined;
	private episode: number | undefined;
	private file: LoadedFile | undefined;
	private cues: Cue[] = [];
	private segments: Segment[][] = [];
	private offsetMs = 0;
	private status: Status = 'loading';
	private message = '';
	private needsKey = false;
	private loadRun = 0;
	private frame = 0;
	private destroyed = false;

	constructor(video: HTMLVideoElement, store: Store) {
		this.video = video;
		this.store = store;
		this.client = new JimakuClient(gmHttp, () => store.apiKey(), store.responseCache());

		const settings = store.settings();
		this.overlay = new Overlay(video, displayOptions(settings));
		this.ui = new Ui(video, this.actions, this.uiState());
		this.overlay.root.append(this.ui.host);
		this.overlay.onLayout = (rect) => this.ui.setRect(rect);
		document.documentElement.setAttribute(ACTIVE_ATTRIBUTE, '');

		const signal = this.listeners.signal;
		for (const type of ['timeupdate', 'seeked', 'ratechange', 'play']) {
			video.addEventListener(type, () => this.renderNow(), { signal });
		}
		this.tick();
	}

	/** New info from the top page (first load, or the site switched episodes without reloading). */
	setPage(page: PageInfo) {
		const previous = this.page;
		this.page = page;
		const sameEpisode =
			previous &&
			previous.detection.title === page.detection.title &&
			previous.detection.episode === page.detection.episode &&
			previous.pageKey === page.pageKey;
		if (sameEpisode) return;
		void this.guard(() => this.load());
	}

	/** The video started playing a different source (next episode in the same player). */
	reloadForNewSource() {
		if (this.page) void this.guard(() => this.load());
	}

	applySettings(settings: Settings) {
		this.overlay.setOptions(displayOptions(settings));
		this.renderNow(true);
		this.refreshUi();
	}

	destroy() {
		this.destroyed = true;
		cancelAnimationFrame(this.frame);
		this.listeners.abort();
		this.ui.destroy();
		this.overlay.destroy();
		document.documentElement.removeAttribute(ACTIVE_ATTRIBUTE);
	}

	/** Any unexpected error removes AniSub from the page instead of risking the player. */
	private async guard(work: () => Promise<void>) {
		try {
			await work();
		} catch (error) {
			if (error instanceof JimakuError) {
				this.needsKey = error.kind === 'no-key' || error.kind === 'bad-key';
				this.setStatus('error', error.message);
				return;
			}
			console.error('[AniSub]', error);
			this.setStatus('error', `something went wrong (${(error as Error).message})`);
		}
	}

	// ── loading ────────────────────────────────────────────────────────────

	/** Work out series and episode, then load the matching subtitle file without any UI if possible. */
	private async load() {
		const page = this.page;
		if (!page) return;
		const run = ++this.loadRun;
		const isCurrent = () => run === this.loadRun && !this.destroyed;

		this.clearSubtitles();
		const { detection } = page;
		const aliasKey = this.store.alias(page.pageKey);
		this.key = aliasKey ?? seriesKey(detection.title);
		this.episode = detection.episode === undefined ? undefined : detection.episode + this.store.episodeShift(this.key, page.host);
		this.entry = undefined;

		if (!this.store.settings().enabled) return this.setStatus('off', 'Subtitles are turned off.');
		if (!detection.title) return this.setStatus('choose', 'Couldn’t tell which anime this is: tap 字 → Change series');

		this.setStatus('loading', `Looking for ${detection.title}…`);
		const saved = this.store.series(this.key);
		if (saved) {
			this.entry = { id: saved.entryId, name: saved.entryName };
		} else {
			const { entry } = await resolveEntry(this.client, detection.title, detection.anilistId);
			if (!isCurrent()) return;
			if (!entry) return this.setStatus('choose', `Which anime is “${detection.title}”? Tap 字 → Change series`);
			this.entry = entry;
			// only remember automatic matches when the page was unambiguous
			if (detection.confident) this.store.setSeries(this.key, { entryId: entry.id, entryName: entry.name });
		}

		if (this.episode === undefined) {
			return this.setStatus('choose', 'Which episode is this? Tap 字 and set the episode');
		}
		await this.loadEpisodeFile(isCurrent);
	}

	private async loadEpisodeFile(isCurrent: () => boolean) {
		if (!this.entry) return;
		this.setStatus('loading', `Loading ${this.entry.name} ep ${this.episode}…`);
		const signature = this.store.signature(this.entry.id);
		const result = await resolveFile(this.client, this.entry.id, this.episode, signature);
		if (!isCurrent()) return;
		if (result.status === 'none') return this.setStatus('not-found', result.message);

		if (!signature) this.store.setSignature(this.entry.id, result.file.signature);
		await this.useFile(result.file);
	}

	/** Parse a downloaded or local file, apply timing, and start furigana in the background. */
	private async useFile(file: LoadedFile) {
		const cues = parseSubtitle(file.text, { dropSigns: this.store.settings().dropSigns });
		if (cues.length === 0) return this.setStatus('not-found', `${file.name} has no Japanese lines`);

		this.file = file;
		this.cues = cues;
		this.segments = cues.map((cue) => annotate(cue.text, null));
		this.offsetMs = this.savedOffset() ?? this.autoSyncOffset() ?? 0;
		this.needsKey = false;
		this.setStatus('loaded', '');
		this.greet();
		this.renderNow(true);
		void this.addFurigana(cues);
		this.retryAutoSyncLater();
	}

	private savedOffset(): number | undefined {
		return this.page ? this.store.offset(this.key, this.page.host) : undefined;
	}

	/** Tokenize every line once, in small batches so playback stays smooth, then redraw with readings. */
	private async addFurigana(cues: Cue[]) {
		let tokenize: Tokenize;
		try {
			tokenize = await loadTokenizer();
		} catch (error) {
			console.warn('[AniSub] furigana dictionary failed to load', error);
			if (this.cues === cues) this.ui.toast('Furigana unavailable (dictionary download failed)');
			return;
		}

		const annotated: Segment[][] = [];
		for (let start = 0; start < cues.length; start += 40) {
			for (const cue of cues.slice(start, start + 40)) annotated.push(annotate(cue.text, tokenize));
			await new Promise((resolve) => setTimeout(resolve, 0));
			if (this.cues !== cues) return;
		}
		this.segments = annotated;
		this.renderNow(true);
	}

	private greet() {
		if (!this.entry || this.store.greeted(this.key)) return;
		this.store.setGreeted(this.key);
		this.ui.toast(`Japanese subs: ${this.entry.name} ep ${this.episode ?? '?'} ✓ (tap 字 to change)`);
	}

	private clearSubtitles() {
		this.file = undefined;
		this.cues = [];
		this.segments = [];
		this.overlay.showLines('', []);
	}

	// ── automatic timing from the site's own English subtitles ─────────────

	/**
	 * If the player exposes English subtitle cues, estimate how far the Japanese file is shifted.
	 * Only used when she hasn't set an offset for this series on this site.
	 */
	private autoSyncOffset(): number | undefined {
		if (!this.store.settings().autoSync || this.savedOffset() !== undefined) return undefined;

		const englishStarts: number[] = [];
		for (const track of this.video.textTracks) {
			if (track.kind !== 'subtitles' && track.kind !== 'captions') continue;
			if (track.language.startsWith('ja') || track.mode === 'disabled' || !track.cues) continue;
			for (const cue of track.cues) englishStarts.push(cue.startTime * 1000);
			if (englishStarts.length > 0) break;
		}

		const estimate = estimateOffset(this.cues.map((cue) => cue.start), englishStarts);
		if (!estimate || estimate.confidence < 0.5) return undefined;
		return estimate.offsetMs;
	}

	/** Players often load their subtitle cues a little after the video starts. */
	private retryAutoSyncLater() {
		const cues = this.cues;
		setTimeout(() => {
			if (this.cues !== cues || this.offsetMs !== 0) return;
			const offset = this.autoSyncOffset();
			if (offset === undefined) return;
			this.offsetMs = offset;
			this.renderNow(true);
			this.refreshUi();
		}, 8000);
	}

	// ── rendering ──────────────────────────────────────────────────────────

	private tick = () => {
		this.frame = requestAnimationFrame(this.tick);
		if (!this.video.paused) this.renderNow();
	};

	private renderNow(force = false) {
		if (this.cues.length === 0) return;
		const time = subtitleTime(this.video.currentTime, this.offsetMs);
		const active = activeCueIndices(this.cues, time);
		if (force) this.overlay.invalidate();
		this.overlay.showLines(active.join(','), active.map((index) => this.segments[index]));
	}

	// ── status and UI ──────────────────────────────────────────────────────

	private setStatus(status: Status, message: string) {
		this.status = status;
		this.message = message;
		const showInOverlay = status === 'error' || status === 'not-found' || status === 'choose';
		this.overlay.setStatus(showInOverlay ? message : '');
		this.refreshUi();
	}

	private refreshUi() {
		this.ui.render(this.uiState());
	}

	private uiState(): UiState {
		return {
			title: this.page?.detection.title ?? '',
			episode: this.episode,
			status: this.status,
			message: this.message,
			entryName: this.entry?.name,
			fileName: this.file?.name,
			offsetMs: this.offsetMs,
			settings: this.store.settings(),
			needsKey: this.needsKey || !this.store.apiKey(),
		};
	}

	private saveOffset(offsetMs: number) {
		this.offsetMs = Math.round(offsetMs);
		if (this.page) this.store.setOffset(this.key, this.page.host, this.offsetMs);
		this.renderNow(true);
		this.refreshUi();
	}

	private readonly actions: UiActions = {
		searchSeries: async (query) => rankEntries(query, await this.client.search(query)),

		chooseSeries: (entry) => {
			const page = this.page;
			if (!page) return;
			// a hand-picked series sticks for this site's pages of the show and for the title on any site
			const chosenKey = normalizeTitle(entry.name);
			this.store.setAlias(page.pageKey, chosenKey);
			this.store.setSeries(chosenKey, { entryId: entry.id, entryName: entry.name });
			this.store.setSeries(seriesKey(page.detection.title), { entryId: entry.id, entryName: entry.name });
			void this.guard(() => this.load());
		},

		listFiles: async () => {
			if (!this.entry) return [];
			const files = await this.client.files(this.entry.id, this.episode);
			return rankFiles(files, this.episode, this.store.signature(this.entry.id));
		},

		chooseFile: (file: JimakuFile) => {
			void this.guard(async () => {
				if (!this.entry) return;
				this.setStatus('loading', `Loading ${file.name}…`);
				const loaded = await downloadFile(this.client, file, this.episode, this.store.signature(this.entry.id));
				if (!loaded) return this.setStatus('not-found', `${file.name} has no subtitle for ep ${this.episode}`);
				this.store.setSignature(this.entry.id, loaded.signature);
				await this.useFile(loaded);
			});
		},

		loadLocalFile: (file: File) => {
			void this.guard(async () => {
				const bytes = new Uint8Array(await file.arrayBuffer());
				if (fileKind(file.name) === 'zip') {
					const inner = subtitleFromZip(bytes, this.episode);
					if (!inner) return this.setStatus('not-found', `${file.name} has no subtitle for ep ${this.episode}`);
					return this.useFile({ name: inner.name, text: decodeSubtitle(inner.bytes), signature: sourceSignature(inner.name) });
				}
				await this.useFile({ name: file.name, text: decodeSubtitle(bytes), signature: sourceSignature(file.name) });
			});
		},

		changeEpisode: (delta) => {
			const page = this.page;
			if (!page) return;
			const detected = page.detection.episode;
			const next = Math.max(1, (this.episode ?? detected ?? 0) + delta);
			if (detected !== undefined) this.store.setEpisodeShift(this.key, page.host, next - detected);
			this.episode = next;
			const run = ++this.loadRun;
			this.clearSubtitles();
			void this.guard(() => this.loadEpisodeFile(() => run === this.loadRun && !this.destroyed));
		},

		shiftOffset: (deltaMs) => this.saveOffset(this.offsetMs + deltaMs),

		syncLines: () => {
			const time = subtitleTime(this.video.currentTime, this.offsetMs);
			return { cues: this.cues, current: Math.max(0, lastStartedIndex(this.cues, time) + 1) };
		},

		syncToLine: (index) => {
			const cue = this.cues[index];
			if (cue) this.saveOffset(offsetFromTap(cue, this.video.currentTime));
		},

		updateSettings: (change) => {
			const settings = this.store.updateSettings(change);
			this.applySettings(settings);
			if ('enabled' in change) {
				if (settings.enabled) void this.guard(() => this.load());
				else {
					this.clearSubtitles();
					this.setStatus('off', 'Subtitles are turned off.');
				}
			}
		},

		setApiKey: (key) => {
			this.store.setApiKey(key);
			this.needsKey = false;
			void this.guard(() => this.load());
		},
	};
}

function displayOptions(settings: Settings) {
	return {
		position: settings.position,
		fontScale: settings.fontScale,
		furigana: settings.furigana,
		background: settings.background,
		visible: settings.enabled,
	};
}
