import type { JimakuEntry, JimakuFile } from './jimaku/api.ts';
import type { RankedFile } from './jimaku/files.ts';
import type { ScoredEntry } from './jimaku/match.ts';
import type { Settings } from './store.ts';
import type { Cue } from './subtitles/parse.ts';

export type Status = 'loading' | 'loaded' | 'choose' | 'not-found' | 'error' | 'off';

/** Everything the bottom sheet shows. */
export type UiState = {
	title: string;
	episode?: number;
	status: Status;
	message: string;
	entryName?: string;
	fileName?: string;
	offsetMs: number;
	settings: Settings;
	/** Show the API key field (key missing or rejected). */
	needsKey: boolean;
};

/** What the sheet can ask the controller to do. */
export type UiActions = {
	searchSeries(query: string): Promise<ScoredEntry[]>;
	chooseSeries(entry: JimakuEntry): void;
	listFiles(): Promise<RankedFile<JimakuFile>[]>;
	chooseFile(file: JimakuFile): void;
	loadLocalFile(file: File): void;
	changeEpisode(delta: number): void;
	shiftOffset(deltaMs: number): void;
	/** Cues and the index of the line due now, for "Sync to line". */
	syncLines(): { cues: Cue[]; current: number };
	syncToLine(index: number): void;
	updateSettings(change: Partial<Settings>): void;
	setApiKey(key: string): void;
};

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans JP", sans-serif; }
.layer { position: absolute; inset: 0; pointer-events: none; }
.button {
	pointer-events: auto; position: absolute; top: 10px; left: 10px; width: 48px; height: 48px;
	border-radius: 50%; border: 2px solid rgba(255,255,255,0.85); background: rgba(16,16,16,0.72); color: #fff;
	font: 700 24px/44px "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", sans-serif; text-align: center;
	cursor: pointer; padding: 0; transition: opacity 0.25s; -webkit-tap-highlight-color: transparent;
}
.button.hidden { opacity: 0; pointer-events: none; }
.button.problem { border-color: #f6c343; }
.toast {
	position: absolute; left: 50%; bottom: 18%; transform: translateX(-50%); max-width: 90%;
	padding: 8px 14px; border-radius: 10px; background: rgba(16,16,16,0.88); color: #fff; font-size: 15px;
	line-height: 1.35; text-align: center; transition: opacity 0.3s; pointer-events: none;
}
.toast.hidden { opacity: 0; }
.sheet {
	pointer-events: auto; position: absolute; left: 50%; bottom: 0; transform: translateX(-50%);
	width: min(100%, 600px); max-height: 88%; overflow-y: auto; overscroll-behavior: contain;
	background: #1c1b1a; color: #f2f0e5; border-radius: 14px 14px 0 0; padding: 12px 14px 16px;
	font-size: 16px; line-height: 1.35; box-shadow: 0 -4px 24px rgba(0,0,0,0.5);
}
.sheet[hidden] { display: none; }
.head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.head .title { flex: 1; font-weight: 700; font-size: 17px; overflow-wrap: anywhere; }
.chip { font-size: 13px; padding: 2px 8px; border-radius: 999px; background: #343331; white-space: nowrap; }
.chip.loaded { background: #24837b; } .chip.choose, .chip.not-found { background: #ad8301; } .chip.error { background: #af3029; }
.message { font-size: 14px; color: #cecdc3; margin: 0 0 8px; }
.row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 8px 0; border-top: 1px solid #343331; }
.row .label { flex: 1 1 120px; min-width: 0; color: #cecdc3; font-size: 14px; overflow-wrap: anywhere; }
.row .label b { color: #f2f0e5; font-weight: 600; }
button.action {
	min-width: 44px; min-height: 44px; padding: 0 12px; border-radius: 8px; border: 1px solid #575653;
	background: #282726; color: #f2f0e5; font-size: 15px; cursor: pointer;
}
button.action.on { background: #24837b; border-color: #24837b; }
button.close { min-width: 44px; min-height: 44px; border: 0; background: transparent; color: #f2f0e5; font-size: 22px; cursor: pointer; }
input[type=search], input[type=text] {
	flex: 1 1 200px; min-height: 44px; padding: 0 10px; border-radius: 8px; border: 1px solid #575653;
	background: #100f0f; color: #f2f0e5; font-size: 16px;
}
.list { width: 100%; max-height: 40vh; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }
.list button {
	text-align: left; min-height: 44px; padding: 6px 10px; border-radius: 8px; border: 1px solid #343331;
	background: #282726; color: #f2f0e5; font-size: 15px; cursor: pointer; overflow-wrap: anywhere;
}
.list button.current { border-color: #24837b; background: #1f3f3c; }
.list button:disabled { opacity: 0.5; cursor: default; }
.list small { display: block; color: #9f9d96; font-size: 12px; }
.sync-lines { max-height: 50vh; }
.sync-lines button { font-family: "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", sans-serif; font-size: 17px; }
.offset { min-width: 72px; text-align: center; font-variant-numeric: tabular-nums; }
`;

type Child = Node | string | null | undefined | false;

/** Tiny element builder: h('button', { class: 'action', onclick }, 'text'). */
function h<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	props: Record<string, unknown> = {},
	...children: Child[]
): HTMLElementTagNameMap[K] {
	const element = document.createElement(tag);
	for (const [name, value] of Object.entries(props)) {
		if (value === undefined || value === false) continue;
		if (name.startsWith('on')) element.addEventListener(name.slice(2), value as EventListener);
		else if (name === 'class') element.className = String(value);
		else element.setAttribute(name, value === true ? '' : String(value));
	}
	element.append(...children.filter((child): child is Node | string => Boolean(child)));
	return element;
}

const STATUS_LABEL: Record<Status, string> = {
	loading: 'loading…',
	loaded: 'loaded',
	choose: 'choose',
	'not-found': 'not found',
	error: 'problem',
	off: 'off',
};

// Events that must not reach the player or the site's keyboard shortcuts.
const ISOLATED_EVENTS = [
	'click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend',
	'keydown', 'keyup', 'keypress', 'wheel',
]; // fmt: skip

const HIDE_AFTER_MS = 3000;

type Panel = 'main' | 'series' | 'files' | 'sync';

/** The 字 button, toast and bottom sheet, in a shadow root so site CSS can't reach them. */
export class Ui {
	readonly host = document.createElement('div');
	private readonly shadow = this.host.attachShadow({ mode: 'open' });
	private readonly button = h('button', { class: 'button', 'aria-label': 'AniSub: Japanese subtitles' }, '字');
	private readonly toastBox = h('div', { class: 'toast hidden', role: 'status' });
	private readonly sheet = h('div', { class: 'sheet', hidden: true, role: 'dialog', 'aria-label': 'AniSub' });
	private readonly video: HTMLVideoElement;
	private readonly actions: UiActions;
	private readonly listeners = new AbortController();
	private state: UiState;
	private panel: Panel = 'main';
	private seriesResults: ScoredEntry[] | undefined;
	private fileResults: RankedFile<JimakuFile>[] | undefined;
	private lastActivity = 0;
	private toastTimer = 0;
	private rect: DOMRect | undefined;
	private visibilityTimer = 0;

	constructor(video: HTMLVideoElement, actions: UiActions, state: UiState) {
		this.video = video;
		this.actions = actions;
		this.state = state;

		this.host.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
		const layer = h('div', { class: 'layer' }, this.button, this.toastBox, this.sheet);
		this.shadow.append(h('style', {}, CSS), layer);

		const signal = this.listeners.signal;
		for (const type of ISOLATED_EVENTS) {
			this.host.addEventListener(type, (event) => event.stopPropagation(), { signal });
		}
		this.button.addEventListener('click', () => this.toggleSheet(), { signal });

		// show the button briefly whenever she touches or moves over the video, like player controls
		for (const type of ['pointermove', 'pointerdown', 'touchstart']) {
			document.addEventListener(type, (event) => this.noteActivity(event), { signal, capture: true, passive: true });
		}
		for (const type of ['play', 'pause']) video.addEventListener(type, () => this.updateButton(), { signal });
		this.visibilityTimer = window.setInterval(() => this.updateButton(), 500);
		this.lastActivity = Date.now();
		this.render(state);
	}

	/** Called by the overlay after layout so pointer activity can be matched against the video box. */
	setRect(rect: DOMRect) {
		this.rect = rect;
	}

	render(state: UiState) {
		this.state = state;
		const problem = state.status === 'error' || state.status === 'not-found' || state.status === 'choose';
		this.button.classList.toggle('problem', problem);
		this.updateButton();
		if (!this.sheet.hidden && this.panel !== 'sync') this.renderSheet();
	}

	toast(message: string) {
		this.toastBox.textContent = message;
		this.toastBox.classList.remove('hidden');
		clearTimeout(this.toastTimer);
		this.toastTimer = window.setTimeout(() => this.toastBox.classList.add('hidden'), 5000);
		this.lastActivity = Date.now();
		this.updateButton();
	}

	isOpen() {
		return !this.sheet.hidden;
	}

	destroy() {
		clearInterval(this.visibilityTimer);
		clearTimeout(this.toastTimer);
		this.listeners.abort();
		this.host.remove();
	}

	/** Visible while paused, while the sheet is open, or shortly after she touched the video. */
	private updateButton() {
		const recentlyActive = Date.now() - this.lastActivity < HIDE_AFTER_MS;
		const visible = this.video.paused || this.isOpen() || recentlyActive;
		this.button.classList.toggle('hidden', !visible);
	}

	private noteActivity(event: Event) {
		const point = 'touches' in event ? (event as TouchEvent).touches[0] : (event as PointerEvent);
		const rect = this.rect;
		if (!point || !rect) return;
		const inside =
			point.clientX >= rect.left && point.clientX <= rect.right && point.clientY >= rect.top && point.clientY <= rect.bottom;
		if (!inside) return;
		this.lastActivity = Date.now();
		this.updateButton();
	}

	private toggleSheet() {
		this.sheet.hidden = !this.sheet.hidden;
		this.panel = 'main';
		if (!this.sheet.hidden) this.renderSheet();
		this.updateButton();
	}

	private openPanel(panel: Panel) {
		this.panel = panel;
		this.renderSheet();
	}

	private renderSheet() {
		const state = this.state;
		const episode = state.episode === undefined ? '' : ` — Ep ${state.episode}`;
		const head = h(
			'div',
			{ class: 'head' },
			h('div', { class: 'title' }, `${state.title || 'Unknown series'}${episode}`),
			h('span', { class: `chip ${state.status}` }, STATUS_LABEL[state.status]),
			h('button', { class: 'close', 'aria-label': 'Close', onclick: () => this.toggleSheet() }, '✕'),
		);
		const message = state.message ? h('p', { class: 'message' }, state.message) : null;

		const body = {
			main: () => this.mainPanel(),
			series: () => this.seriesPanel(),
			files: () => this.filesPanel(),
			sync: () => this.syncPanel(),
		}[this.panel]();
		this.sheet.replaceChildren(head, message ?? '', ...body);
	}

	private mainPanel(): Node[] {
		const { settings, offsetMs } = this.state;
		const action = (label: string, onclick: () => void, on = false) =>
			h('button', { class: on ? 'action on' : 'action', onclick }, label);
		const seconds = `${offsetMs >= 0 ? '+' : '−'}${Math.abs(offsetMs / 1000).toFixed(2)} s`;

		const rows: Node[] = [
			h('div', { class: 'row' },
				h('div', { class: 'label' }, 'Series: ', h('b', {}, this.state.entryName ?? '—')),
				action('Change series', () => this.openPanel('series')),
			),
			h('div', { class: 'row' },
				h('div', { class: 'label' }, 'Episode: ', h('b', {}, String(this.state.episode ?? '?'))),
				action('−', () => this.actions.changeEpisode(-1)),
				action('+', () => this.actions.changeEpisode(1)),
			),
			h('div', { class: 'row' },
				h('div', { class: 'label' }, 'File: ', h('b', {}, this.state.fileName ?? '—')),
				action('Change file', () => this.openPanel('files')),
			),
			h('div', { class: 'row' },
				h('div', { class: 'label' }, 'Timing'),
				action('−1s', () => this.actions.shiftOffset(-1000)),
				action('−¼s', () => this.actions.shiftOffset(-250)),
				h('span', { class: 'offset' }, seconds),
				action('+¼s', () => this.actions.shiftOffset(250)),
				action('+1s', () => this.actions.shiftOffset(1000)),
				action('Sync to line', () => this.openPanel('sync')),
			),
			h('div', { class: 'row' },
				h('div', { class: 'label' }, 'Show'),
				action('Top', () => this.actions.updateSettings({ position: 'top' }), settings.position === 'top'),
				action('Bottom', () => this.actions.updateSettings({ position: 'bottom' }), settings.position === 'bottom'),
				action('A−', () => this.actions.updateSettings({ fontScale: Math.max(0.5, round(settings.fontScale - 0.1)) })),
				action('A+', () => this.actions.updateSettings({ fontScale: Math.min(2.5, round(settings.fontScale + 0.1)) })),
			),
			h('div', { class: 'row' },
				h('div', { class: 'label' }, 'Readings'),
				action('ふりがな', () => this.actions.updateSettings({ readings: 'furigana' }), settings.readings === 'furigana'),
				action('Romaji', () => this.actions.updateSettings({ readings: 'romaji' }), settings.readings === 'romaji'),
				action('Off', () => this.actions.updateSettings({ readings: 'off' }), settings.readings === 'off'),
			),
			h('div', { class: 'row' },
				h('div', { class: 'label' }, 'Options'),
				action('Background', () => this.actions.updateSettings({ background: !settings.background }), settings.background),
				action('English', () => this.actions.updateSettings({ english: !settings.english }), settings.english),
				action('EN follows JP', () => this.actions.updateSettings({ alignEnglish: !settings.alignEnglish }), settings.alignEnglish),
				action('Subs on', () => this.actions.updateSettings({ enabled: !settings.enabled }), settings.enabled),
			),
		]; // fmt: skip

		if (this.state.needsKey) rows.unshift(this.apiKeyRow());
		return rows;
	}

	private apiKeyRow(): Node {
		const input = h('input', { type: 'text', placeholder: 'Jimaku API key', autocomplete: 'off', spellcheck: 'false' });
		const save = () => {
			if (input.value.trim()) this.actions.setApiKey(input.value.trim());
		};
		return h('div', { class: 'row' }, input, h('button', { class: 'action on', onclick: save }, 'Save key'));
	}

	private seriesPanel(): Node[] {
		const input = h('input', { type: 'search', placeholder: 'Search Jimaku', value: this.state.title });
		const list = h('div', { class: 'list' });
		const showResults = (results: ScoredEntry[]) => {
			this.seriesResults = results;
			if (results.length === 0) {
				list.replaceChildren(h('p', { class: 'message' }, 'No results. Try the Japanese or romaji title.'));
				return;
			}
			list.replaceChildren(
				...results.slice(0, 20).map(({ entry }) =>
					h('button', { onclick: () => this.pickSeries(entry) },
						entry.name,
						h('small', {}, [entry.english_name, entry.japanese_name].filter(Boolean).join(' · ')),
					),
				),
			); // fmt: skip
		};
		const search = async () => {
			list.replaceChildren(h('p', { class: 'message' }, 'Searching…'));
			try {
				showResults(await this.actions.searchSeries(input.value.trim()));
			} catch (error) {
				list.replaceChildren(h('p', { class: 'message' }, String((error as Error).message)));
			}
		};
		input.addEventListener('keydown', (event) => {
			if (event.key === 'Enter') void search();
		});
		if (this.seriesResults) showResults(this.seriesResults);
		else void search();

		return [
			h('div', { class: 'row' }, input, h('button', { class: 'action on', onclick: () => void search() }, 'Search')),
			list,
			h('div', { class: 'row' }, h('button', { class: 'action', onclick: () => this.openPanel('main') }, '‹ Back')),
		];
	}

	private pickSeries(entry: JimakuEntry) {
		this.seriesResults = undefined;
		this.fileResults = undefined;
		this.panel = 'main';
		this.actions.chooseSeries(entry);
	}

	private filesPanel(): Node[] {
		const list = h('div', { class: 'list' }, h('p', { class: 'message' }, 'Loading files…'));
		const showFiles = (files: RankedFile<JimakuFile>[]) => {
			this.fileResults = files;
			if (files.length === 0) {
				list.replaceChildren(h('p', { class: 'message' }, 'No files for this episode on Jimaku.'));
				return;
			}
			list.replaceChildren(
				...files.map(({ file, reason }) =>
					h('button', {
						class: file.name === this.state.fileName ? 'current' : '',
						disabled: reason === '.rar/.7z archives are not supported' || reason === 'not a text subtitle file',
						onclick: () => this.pickFile(file),
					}, file.name, reason ? h('small', {}, reason) : null),
				),
			); // fmt: skip
		};
		if (this.fileResults) showFiles(this.fileResults);
		else {
			this.actions.listFiles().then(showFiles, (error: Error) => {
				list.replaceChildren(h('p', { class: 'message' }, error.message));
			});
		}

		const picker = h('input', { type: 'file', accept: '.srt,.ass,.ssa,.vtt,.zip', style: 'display:none' });
		picker.addEventListener('change', () => {
			const file = picker.files?.[0];
			if (!file) return;
			this.panel = 'main';
			this.actions.loadLocalFile(file);
		});

		return [
			list,
			h('div', { class: 'row' },
				h('button', { class: 'action', onclick: () => this.openPanel('main') }, '‹ Back'),
				h('button', { class: 'action', onclick: () => picker.click() }, 'Load file from device…'),
				picker,
			),
		]; // fmt: skip
	}

	private pickFile(file: JimakuFile) {
		this.panel = 'main';
		this.actions.chooseFile(file);
	}

	/** "Sync to line": she taps the line at the moment she hears it; the offset follows from the tap time. */
	private syncPanel(): Node[] {
		const { cues, current } = this.actions.syncLines();
		const list = h('div', { class: 'list sync-lines' });
		const buttons = cues.map((cue, index) =>
			h('button', { class: index === current ? 'current' : '', onclick: () => this.tapLine(index) },
				cue.text.replace(/\n/g, ' '),
				h('small', {}, formatTime(cue.start)),
			),
		); // fmt: skip
		list.append(...buttons);

		// scroll the list (not the page) so the line due now is near the top
		requestAnimationFrame(() => {
			const target = buttons[Math.max(0, current - 1)];
			if (target) list.scrollTop = target.offsetTop - list.offsetTop;
		});

		return [
			h('p', { class: 'message' }, 'Play the video and tap a line the moment you hear it.'),
			list,
			h('div', { class: 'row' }, h('button', { class: 'action', onclick: () => this.openPanel('main') }, '‹ Back')),
		];
	}

	private tapLine(index: number) {
		this.actions.syncToLine(index);
		this.panel = 'main';
		this.renderSheet();
	}
}

const round = (value: number) => Math.round(value * 10) / 10;

function formatTime(ms: number): string {
	const totalSeconds = Math.max(0, Math.floor(ms / 1000));
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = String(totalSeconds % 60).padStart(2, '0');
	return `${minutes}:${seconds}`;
}
