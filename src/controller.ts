import type { Segment } from './furigana/align.ts';
import { annotate, type Tokenize } from './furigana/annotate.ts';
import { loadTokenizer } from './furigana/dictionary.ts';
import type { PageInfo } from './frames.ts';
import { ACTIVE_ATTRIBUTE } from './fullscreen.ts';
import { gmHttp } from './gm.ts';
import { JimakuClient, JimakuError, type JimakuEntry, type JimakuFile } from './jimaku/api.ts';
import { fileKind, sourceSignature, subtitleFromZip } from './jimaku/files.ts';
import { normalizeTitle, rankEntries, seriesKey } from './jimaku/match.ts';
import { downloadFile, episodeFiles, resolveEntry, resolveFile, type LoadedFile } from './jimaku/resolve.ts';
import { Overlay } from './overlay.ts';
import type { Settings, Store } from './store.ts';
import { decodeSubtitle } from './subtitles/decode.ts';
import { parseSubtitle, type Cue } from './subtitles/parse.ts';
import { activeCueIndices, estimateOffset, lastStartedIndex, offsetFromTap, subtitleTime } from './timing.ts';
import { englishSubtitleUrls, loadedResourceUrls, loadSiteSubtitles, SiteSubtitleHider } from './site-subtitles.ts';
import { Ui, type Status, type UiActions, type UiState } from './ui.ts';
import { alignToJapanese } from './align.ts';

// Share of the site's lines that must have a Japanese line starting within 400 ms after shifting.
const AUTO_SYNC_MIN_CONFIDENCE = 0.4;
// the player may fetch the new episode's subtitles shortly before AniSub hears about the switch
const SOURCE_SWITCH_MARGIN_MS = 10_000;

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
	/** The site's own subtitle lines (video time), shown above the Japanese and used for auto-sync. */
	private englishCues: Cue[] = [];
	/** When the page or player last switched episodes (`performance.now()`); site subtitle files from before belong to the old one. */
	private episodeStartedAt = 0;
	private settings: Settings;
	private readonly hider: SiteSubtitleHider;
	private offsetMs = 0;
	private lastEnglishKey = '';
	private alignedEnglish: { english: Cue[]; japanese: Cue[]; offsetMs: number; cues: Cue[] } | undefined;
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

		this.settings = store.settings();
		this.overlay = new Overlay(video, displayOptions(this.settings));
		this.hider = new SiteSubtitleHider(video);
		this.ui = new Ui(video, this.actions, this.uiState());
		this.overlay.root.append(this.ui.host);
		this.overlay.onLayout = (rect) => {
			this.ui.setRect(rect);
			this.hider.refresh();
		};
		this.ui.watchControls((shown) => this.overlay.setControlsShown(shown));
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
		if (previous) this.episodeStartedAt = performance.now();
		void this.guard(() => this.load());
	}

	/**
	 * The video started playing a different source: usually the next episode in the same player, when it
	 * `replacedSource`; otherwise the video's first source, which arrived after AniSub started.
	 */
	reloadForNewSource(replacedSource: boolean) {
		if (replacedSource) this.episodeStartedAt = performance.now();
		if (this.page) void this.guard(() => this.load());
	}

	applySettings(settings: Settings) {
		const romajiChanged = (settings.readings === 'romaji') !== (this.settings.readings === 'romaji');
		this.settings = settings;
		this.overlay.setOptions(displayOptions(settings));
		this.updateEnglish();
		this.renderNow(true);
		this.refreshUi();
		if (romajiChanged && this.cues.length > 0) void this.addFurigana(this.cues);
	}

	destroy() {
		this.destroyed = true;
		cancelAnimationFrame(this.frame);
		this.listeners.abort();
		this.hider.show();
		this.ui.destroy();
		this.overlay.destroy();
		document.documentElement.removeAttribute(ACTIVE_ATTRIBUTE);
	}

	/** Show the site's English lines in our block (hiding the site's own) only while Japanese lines are loaded. */
	private updateEnglish() {
		const shown = this.settings.english && this.englishCues.length > 0 && this.cues.length > 0;
		this.overlay.setEnglishShown(shown);
		if (shown) this.hider.hide();
		else this.hider.show();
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
		this.offsetMs = this.savedOffset() ?? 0;
		this.needsKey = false;
		this.setStatus('loaded', '');
		this.greet();
		this.renderNow(true);
		void this.addFurigana(cues);
		void this.readSiteSubtitles(cues);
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

		const style = this.settings.readings === 'romaji' ? 'romaji' : 'kana';
		const annotated: Segment[][] = [];
		for (let start = 0; start < cues.length; start += 40) {
			for (const cue of cues.slice(start, start + 40)) annotated.push(annotate(cue.text, tokenize, style));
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
		this.englishCues = [];
		this.updateEnglish();
		this.overlay.showLines('', []);
	}

	/**
	 * Read the site's subtitle lines, show them above the Japanese, and line up the Japanese file with them.
	 * The timing estimate is only applied when the viewer hasn't set an offset for this series on this site, and it is
	 * not saved, so each episode gets its own.
	 *
	 * Players often load subtitles after the video starts, so this reads again a few times. Some load a signs-only
	 * file before the full one, so a later read that finds new files replaces the lines when it has more of them.
	 */
	private async readSiteSubtitles(cues: Cue[]) {
		let filesRead: string | undefined;
		let linesRead = 0;
		for (const delayMs of [0, 4000, 10_000, 25_000]) {
			await new Promise((resolve) => setTimeout(resolve, delayMs));
			if (this.cues !== cues || this.destroyed) return;

			const urls = englishSubtitleUrls(loadedResourceUrls(this.episodeStartedAt - SOURCE_SWITCH_MARGIN_MS));
			const files = urls.join(' ');
			if (files === filesRead) continue;
			const siteCues = await loadSiteSubtitles(this.video, gmHttp, urls).catch(() => []);
			if (siteCues.length <= linesRead || this.cues !== cues) continue;

			filesRead = files;
			linesRead = siteCues.length;
			this.englishCues = siteCues;
			this.updateEnglish();
			this.autoSync(cues, siteCues);
			this.renderNow(true);
		}
	}

	private autoSync(cues: Cue[], siteCues: Cue[]) {
		if (!this.settings.autoSync || this.savedOffset() !== undefined) return;
		const estimate = estimateOffset(
			cues.map((cue) => cue.start),
			siteCues.map((cue) => cue.start),
		);
		if (!estimate) return;

		console.info(`[AniSub] auto-sync: offset ${estimate.offsetMs} ms, ${Math.round(estimate.confidence * 100)}% of site lines matched`);
		if (estimate.confidence < AUTO_SYNC_MIN_CONFIDENCE) return;
		this.offsetMs = estimate.offsetMs;
		this.refreshUi();
	}

	private tick = () => {
		this.frame = requestAnimationFrame(this.tick);
		if (!this.video.paused) this.renderNow();
	};

	private renderNow(force = false) {
		if (this.cues.length === 0) return;
		const videoTime = this.video.currentTime * 1000;
		const active = activeCueIndices(this.cues, subtitleTime(this.video.currentTime, this.offsetMs));
		const showEnglish = this.settings.english && this.englishCues.length > 0;
		const siteLines = showEnglish ? activeCueIndices(this.englishCues, videoTime) : [];

		const siteKey = siteLines.join(',');
		if (siteLines.length > 0 && siteKey !== this.lastEnglishKey) {
			// give the player a moment to draw its own copy of the line, then hide it
			const text = this.englishCues[siteLines[0]].text;
			setTimeout(() => this.hider.hideElementsShowing(text), 300);
		}
		this.lastEnglishKey = siteKey;

		const englishCues = showEnglish ? this.englishForDisplay() : [];
		const english = activeCueIndices(englishCues, videoTime);
		if (force) this.overlay.invalidate();
		this.overlay.showLines(
			`${active.join(',')}|${english.join(',')}`,
			active.map((index) => this.segments[index]),
			english.map((index) => englishCues[index].text),
		);
	}

	/** The site's English lines, re-split to change together with the Japanese ones when that option is on. */
	private englishForDisplay(): Cue[] {
		if (!this.settings.alignEnglish) return this.englishCues;
		const cached = this.alignedEnglish;
		if (cached && cached.english === this.englishCues && cached.japanese === this.cues && cached.offsetMs === this.offsetMs) {
			return cached.cues;
		}

		// the Japanese cues are in subtitle time; the English ones in video time
		const japaneseInVideoTime = this.cues.map((cue) => ({ ...cue, start: cue.start - this.offsetMs, end: cue.end - this.offsetMs }));
		const cues = alignToJapanese(this.englishCues, japaneseInVideoTime);
		this.alignedEnglish = { english: this.englishCues, japanese: this.cues, offsetMs: this.offsetMs, cues };
		return cues;
	}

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
			return episodeFiles(this.client, this.entry.id, this.episode, this.store.signature(this.entry.id));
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
		raise: settings.raise,
		fontScale: settings.fontScale,
		readings: settings.readings,
		background: settings.background,
		visible: settings.enabled,
	};
}
