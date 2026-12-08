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
	/** Set the timing so `cue`, one of the cues `syncLines` returned, starts now. */
	syncToLine(cue: Cue): void;
	updateSettings(change: Partial<Settings>): void;
	setApiKey(key: string): void;
};

// Sized like Android video players (mpvKt): 40 px controls in compact rows, a bottom sheet on tall videos
// and a side panel on wide, short ones (a phone in landscape), so the sheet fits without much scrolling.
const SHEET_CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans JP", sans-serif; }
.layer { position: absolute; inset: 0; pointer-events: none; container-type: size; }
.button {
	pointer-events: auto; position: absolute; top: 8px; left: 8px; width: 40px; height: 40px;
	border-radius: 50%; border: 1.5px solid rgba(255,255,255,0.8); background: rgba(16,16,16,0.66); color: #fff;
	font: 700 20px/37px "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", sans-serif; text-align: center;
	cursor: pointer; padding: 0; transition: opacity 0.25s; -webkit-tap-highlight-color: transparent;
}
/* a 48 px touch target around the smaller visible circle */
.button::before { content: ""; position: absolute; inset: -5px; border-radius: 50%; }
.button.hidden { opacity: 0; pointer-events: none; }
.button.problem { border-color: #f6c343; }
@container (min-height: 500px) { .button { width: 48px; height: 48px; font-size: 24px; line-height: 45px; } }
.toast {
	position: absolute; left: 50%; bottom: 18%; transform: translateX(-50%); max-width: 90%;
	padding: 6px 12px; border-radius: 8px; background: rgba(16,16,16,0.88); color: #fff; font-size: 14px;
	line-height: 1.35; text-align: center; transition: opacity 0.3s; pointer-events: none;
}
.toast.hidden, .sheet:not([hidden]) ~ .toast { opacity: 0; }
.sheet {
	pointer-events: auto; position: absolute; left: 50%; bottom: 0; transform: translateX(-50%);
	width: min(100%, 520px); max-height: 92%; overflow-y: auto; overscroll-behavior: contain;
	background: #1c1b1a; color: #f2f0e5; border-radius: 12px 12px 0 0; padding: 4px 10px 8px;
	font-size: 14px; line-height: 1.3; box-shadow: 0 -4px 20px rgba(0,0,0,0.5); scrollbar-width: thin;
}
/* wide, short video: a panel along the right edge, full height, like a player's side sheet */
@container (max-height: 520px) and (min-width: 480px) {
	.sheet {
		left: auto; right: 0; top: 0; bottom: 0; transform: none; width: min(380px, 62%); max-height: none;
		border-radius: 12px 0 0 12px; box-shadow: -4px 0 20px rgba(0,0,0,0.5);
	}
}
.sheet[hidden] { display: none; }
.head {
	position: sticky; top: -4px; z-index: 1; display: flex; align-items: center; gap: 6px;
	margin: -4px -10px 2px; padding: 4px 4px 4px 10px; background: rgb(28,27,26);
}
.head .title { flex: 1; min-width: 0; font-weight: 650; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.chip { font-size: 12px; padding: 2px 8px; border-radius: 999px; background: #343331; white-space: nowrap; }
.chip.loaded { background: #24837b; } .chip.choose, .chip.not-found { background: #ad8301; } .chip.error { background: #af3029; }
.message { font-size: 13px; color: #cecdc3; margin: 0 0 6px; }
/* every row: a 64 px label column, then one control filling the rest, so all controls share both edges */
.row { display: grid; grid-template-columns: 64px minmax(0, 1fr); align-items: center; column-gap: 8px; padding: 2px 0; }
.row .label { color: #9f9d96; font-size: 12px; font-weight: 600; letter-spacing: 0.02em; }
.row .controls { display: flex; gap: 8px; min-width: 0; }
/* a row that opens a panel: label, current value, chevron */
button.nav {
	display: grid; grid-template-columns: 64px minmax(0, 1fr) 20px; align-items: center; column-gap: 8px;
	width: 100%; height: 36px; margin: 1px 0; padding: 0; border: 0; border-radius: 8px; background: transparent;
	color: #f2f0e5; font-size: 14px; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent;
}
button.nav:active { background: #282726; }
button.nav .label { color: #9f9d96; font-size: 12px; font-weight: 600; letter-spacing: 0.02em; }
button.nav .value { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
button.nav .value.muted { font-weight: 400; color: #cecdc3; }
button.nav svg { width: 20px; height: 20px; color: #9f9d96; }
.divider { height: 1px; background: #2a2928; margin: 4px 0; }
button.action, .group > button {
	min-width: 0; height: 40px; padding: 0 8px; border-radius: 8px; border: 1px solid #575653;
	background: #282726; color: #f2f0e5; font-size: 14px; cursor: pointer; white-space: nowrap;
	-webkit-tap-highlight-color: transparent;
}
button.action.on, .group > button.on { background: #24837b; border-color: #24837b; }
/* segmented control: equal segments sharing borders, filling the space it gets */
.group { display: flex; flex: 1 1 0; min-width: 0; }
.group > button { flex: 1 1 0; border-radius: 0; margin-left: -1px; }
.group > button:first-child { border-radius: 8px 0 0 8px; margin-left: 0; }
.group > button:last-child { border-radius: 0 8px 8px 0; }
.group > .readout { flex-grow: 1.6; font-variant-numeric: tabular-nums; cursor: default; background: #1c1b1a; }
.group.narrow { flex: 0 0 88px; }
/* separate on/off buttons, equal width */
.toggles { display: flex; flex: 1 1 0; min-width: 0; gap: 6px; }
.toggles > button { flex: 1 1 0; padding: 0 4px; font-size: 13px; }
/* a search box or field with its button */
.bar { display: flex; gap: 8px; padding: 3px 0; }
button.icon {
	width: 40px; height: 40px; flex: 0 0 40px; display: grid; place-items: center; padding: 0; border: 0;
	border-radius: 50%; background: transparent; color: #f2f0e5; cursor: pointer;
}
button.icon svg { width: 22px; height: 22px; }
input[type=search], input[type=text] {
	flex: 1 1 160px; min-width: 0; height: 40px; padding: 0 10px; border-radius: 8px; border: 1px solid #575653;
	background: #100f0f; color: #f2f0e5; font-size: 16px;
}
.list { width: 100%; display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
.list button {
	text-align: left; min-height: 40px; padding: 5px 10px; border-radius: 8px; border: 1px solid #343331;
	background: #282726; color: #f2f0e5; font-size: 14px; cursor: pointer; overflow-wrap: anywhere;
}
.list button.current { border-color: #24837b; background: #1f3f3c; }
.list button:disabled { opacity: 0.5; cursor: default; }
.list small { display: block; color: #9f9d96; font-size: 12px; }
.sync-lines button { font-family: "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", sans-serif; font-size: 15px; }
`;

// 24 px Material-style outline icons
const ICONS = {
	close: 'M6 6l12 12M18 6L6 18',
	back: 'M15 5l-7 7 7 7',
	chevron: 'M9 5l7 7-7 7',
	up: 'M6 15l6-6 6 6',
	down: 'M6 9l6 6 6-6',
};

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

function icon(name: keyof typeof ICONS): SVGSVGElement {
	const ns = 'http://www.w3.org/2000/svg';
	const svg = document.createElementNS(ns, 'svg');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('aria-hidden', 'true');
	const path = document.createElementNS(ns, 'path');
	path.setAttribute('d', ICONS[name]);
	path.setAttribute('fill', 'none');
	path.setAttribute('stroke', 'currentColor');
	path.setAttribute('stroke-width', '2');
	path.setAttribute('stroke-linecap', 'round');
	path.setAttribute('stroke-linejoin', 'round');
	svg.append(path);
	return svg;
}

/** A sheet row: a short label, then its controls side by side. */
function row(label: string, ...controls: Child[]): HTMLDivElement {
	return h('div', { class: 'row' }, h('div', { class: 'label' }, label), h('div', { class: 'controls' }, ...controls));
}

/** A row that opens another panel, showing the current value. */
function navRow(label: string, value: string, onclick: () => void, options: { muted?: boolean; name?: string } = {}) {
	return h('button', { class: 'nav', 'aria-label': options.name ?? label, onclick },
		h('span', { class: 'label' }, label),
		h('span', { class: options.muted ? 'value muted' : 'value' }, value),
		icon('chevron'),
	); // fmt: skip
}

/** Buttons drawn as one segmented control; `narrow` is a fixed 88 px wide, for two short buttons such as A− A+. */
function group(buttons: HTMLButtonElement[], narrow = false): HTMLDivElement {
	return h('div', { class: narrow ? 'group narrow' : 'group' }, ...buttons);
}

/** A segment that only shows a value, such as the current offset. */
function readout(text: string): HTMLButtonElement {
	return h('button', { class: 'readout', tabindex: '-1', 'aria-disabled': 'true' }, text);
}

/** `label` is the accessible name when the visible text is abbreviated. */
function button(content: string | Node, onclick: () => void, options: { on?: boolean; label?: string } = {}): HTMLButtonElement {
	return h('button', { class: options.on ? 'action on' : 'action', 'aria-label': options.label, onclick }, content);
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

// Move up / Move down: steps of 2 % of the video height, up to 40 % either way
const RAISE_STEP = 2;
const RAISE_MAX = 40;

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
	// numbers of the latest search and file-list request; answers to older ones are dropped
	private seriesRequest = 0;
	private filesRequest = 0;
	private head: HTMLElement | undefined;
	private readonly statusMessage = h('p', { class: 'message' });
	private lastActivity = 0;
	private toastTimer = 0;
	private rect: DOMRect | undefined;
	private visibilityTimer = 0;
	private controlsShown = false;

	private onControlsShown: (shown: boolean) => void = () => {};

	constructor(video: HTMLVideoElement, actions: UiActions, state: UiState) {
		this.video = video;
		this.actions = actions;
		this.state = state;

		this.host.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
		const layer = h('div', { class: 'layer' }, this.button, this.sheet, this.toastBox);
		this.shadow.append(h('style', {}, SHEET_CSS), layer);

		const signal = this.listeners.signal;
		for (const type of ISOLATED_EVENTS) {
			this.host.addEventListener(type, (event) => event.stopPropagation(), { signal });
		}
		this.button.addEventListener('click', () => this.toggleSheet(), { signal });

		// show the button briefly whenever the viewer touches or moves over the video, like player controls
		for (const type of ['pointermove', 'pointerdown', 'touchstart']) {
			document.addEventListener(type, (event) => this.noteActivity(event), { signal, capture: true, passive: true });
		}
		for (const type of ['play', 'pause']) video.addEventListener(type, () => this.updateButton(), { signal });
		this.visibilityTimer = window.setInterval(() => this.updateButton(), 500);
		this.lastActivity = Date.now();
		this.render(state);
	}

	/**
	 * Report when the 字 button appears or hides, starting now. It shows at the same moments players show their
	 * controls (pause, a touch on the video), so the subtitles can move above the control bar meanwhile.
	 */
	watchControls(callback: (shown: boolean) => void) {
		this.onControlsShown = callback;
		callback(this.controlsShown);
	}

	/** Called by the overlay after layout so pointer activity can be matched against the video box. */
	setRect(rect: DOMRect) {
		this.rect = rect;
	}

	/**
	 * Show a new state. The main panel is redrawn; the other panels keep what the viewer typed and the
	 * results shown, and only their head and message change, unless their results no longer apply.
	 */
	render(state: UiState) {
		const previous = this.state;
		this.state = state;
		const problem = state.status === 'error' || state.status === 'not-found' || state.status === 'choose';
		this.button.classList.toggle('problem', problem);
		this.updateButton();

		const seriesStale = state.title !== previous.title;
		const filesStale = state.entryName !== previous.entryName || state.episode !== previous.episode;
		if (seriesStale) this.seriesResults = undefined;
		if (filesStale) this.fileResults = undefined;

		if (this.sheet.hidden) return;
		const panelStale = (this.panel === 'series' && seriesStale) || (this.panel === 'files' && filesStale);
		if (this.panel === 'main' || panelStale) this.renderSheet();
		else this.head?.replaceWith(this.renderHead());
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

	/** Visible while paused, while the sheet is open, or shortly after the viewer touched the video. */
	private updateButton() {
		const recentlyActive = Date.now() - this.lastActivity < HIDE_AFTER_MS;
		const visible = this.video.paused || this.isOpen() || recentlyActive;
		this.button.classList.toggle('hidden', !visible);
		if (visible !== this.controlsShown) {
			this.controlsShown = visible;
			this.onControlsShown(visible);
		}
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
		const body = {
			main: () => this.mainPanel(),
			series: () => this.seriesPanel(),
			files: () => this.filesPanel(),
			sync: () => this.syncPanel(),
		}[this.panel]();
		this.sheet.replaceChildren(this.renderHead(), this.statusMessage, ...body);
	}

	/** The sticky head (title, episode, status) and the status message under it. */
	private renderHead(): HTMLElement {
		const state = this.state;
		const episode = state.episode === undefined ? '' : ` — Ep ${state.episode}`;
		const back =
			this.panel === 'main'
				? null
				: h('button', { class: 'icon', 'aria-label': 'Back', onclick: () => this.openPanel('main') }, icon('back'));
		this.head = h(
			'div',
			{ class: 'head' },
			back,
			h('div', { class: 'title' }, `${state.title || 'Unknown series'}${episode}`),
			h('span', { class: `chip ${state.status}` }, STATUS_LABEL[state.status]),
			h('button', { class: 'icon', 'aria-label': 'Close', onclick: () => this.toggleSheet() }, icon('close')),
		);
		this.statusMessage.textContent = state.message;
		this.statusMessage.hidden = !state.message;
		return this.head;
	}

	private mainPanel(): Node[] {
		const { settings, offsetMs } = this.state;
		const update = (change: Partial<Settings>) => () => this.actions.updateSettings(change);
		const seconds = `${offsetMs >= 0 ? '+' : '−'}${Math.abs(offsetMs / 1000).toFixed(2)}s`;
		const fontScale = (delta: number) => Math.min(2.5, Math.max(0.5, round(settings.fontScale + delta)));
		const raise = (delta: number) => Math.min(RAISE_MAX, Math.max(-RAISE_MAX, settings.raise + delta));

		const rows: Node[] = [
			navRow('Series', this.state.entryName ?? '—', () => this.openPanel('series'), { name: 'Change series' }),
			navRow('File', this.state.fileName ?? '—', () => this.openPanel('files'), { muted: true, name: 'Change file' }),
			h('div', { class: 'divider' }),
			row('Episode',
				group([
					button('−', () => this.actions.changeEpisode(-1), { label: 'Previous episode' }),
					readout(String(this.state.episode ?? '?')),
					button('+', () => this.actions.changeEpisode(1), { label: 'Next episode' }),
				]),
			),
			row('Timing',
				group([
					button('−1s', () => this.actions.shiftOffset(-1000)),
					button('−¼', () => this.actions.shiftOffset(-250), { label: '−¼s' }),
					readout(seconds),
					button('+¼', () => this.actions.shiftOffset(250), { label: '+¼s' }),
					button('+1s', () => this.actions.shiftOffset(1000)),
				]),
			),
			navRow('', 'Sync to a spoken line', () => this.openPanel('sync'), { muted: true, name: 'Sync to line' }),
			h('div', { class: 'divider' }),
			row('Place',
				group([
					button('Top', update({ position: 'top', raise: 0 }), { on: settings.position === 'top' }),
					button('Bottom', update({ position: 'bottom', raise: 0 }), { on: settings.position === 'bottom' }),
				]),
				group([
					button(icon('up'), update({ raise: raise(RAISE_STEP) }), { label: 'Move up' }),
					button(icon('down'), update({ raise: raise(-RAISE_STEP) }), { label: 'Move down' }),
				], true),
			),
			row('Text',
				group([
					button('ふりがな', update({ readings: 'furigana' }), { on: settings.readings === 'furigana' }),
					button('Romaji', update({ readings: 'romaji' }), { on: settings.readings === 'romaji' }),
					button('Off', update({ readings: 'off' }), { on: settings.readings === 'off' }),
				]),
				group([
					button('A−', update({ fontScale: fontScale(-0.1) }), { label: 'Smaller' }),
					button('A+', update({ fontScale: fontScale(0.1) }), { label: 'Larger' }),
				], true),
			),
			row('Show',
				h('div', { class: 'toggles' },
					button('Subs', update({ enabled: !settings.enabled }), { on: settings.enabled, label: 'Subs on' }),
					button('English', update({ english: !settings.english }), { on: settings.english }),
					button('Align EN', update({ alignEnglish: !settings.alignEnglish }), { on: settings.alignEnglish, label: 'EN follows JP' }),
					button('Box', update({ background: !settings.background }), { on: settings.background, label: 'Background' }),
				),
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
		return h('div', { class: 'bar' }, input, button('Save key', save, { on: true }));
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
			const request = ++this.seriesRequest;
			list.replaceChildren(h('p', { class: 'message' }, 'Searching…'));
			try {
				const results = await this.actions.searchSeries(input.value.trim());
				if (request === this.seriesRequest) showResults(results);
			} catch (error) {
				if (request === this.seriesRequest) list.replaceChildren(h('p', { class: 'message' }, String((error as Error).message)));
			}
		};
		input.addEventListener('keydown', (event) => {
			if (event.key === 'Enter') void search();
		});
		if (this.seriesResults) showResults(this.seriesResults);
		else void search();

		return [h('div', { class: 'bar' }, input, button('Search', () => void search(), { on: true })), list];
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
				...files.map(({ file, reason, unsupported }) =>
					h('button', {
						class: file.name === this.state.fileName ? 'current' : '',
						disabled: unsupported,
						onclick: () => this.pickFile(file),
					}, file.name, reason ? h('small', {}, reason) : null),
				),
			); // fmt: skip
		};
		if (this.fileResults) showFiles(this.fileResults);
		else {
			const request = ++this.filesRequest;
			this.actions.listFiles().then(
				(files) => {
					if (request === this.filesRequest) showFiles(files);
				},
				(error: Error) => {
					if (request === this.filesRequest) list.replaceChildren(h('p', { class: 'message' }, error.message));
				},
			);
		}

		const picker = h('input', { type: 'file', accept: '.srt,.ass,.ssa,.vtt,.zip', style: 'display:none' });
		picker.addEventListener('change', () => {
			const file = picker.files?.[0];
			if (!file) return;
			this.panel = 'main';
			this.actions.loadLocalFile(file);
		});

		return [list, h('div', { class: 'bar' }, button('Load file from device…', () => picker.click()), picker)];
	}

	private pickFile(file: JimakuFile) {
		this.panel = 'main';
		this.actions.chooseFile(file);
	}

	/** "Sync to line": the viewer taps the line at the moment she hears it; the offset follows from the tap time. */
	private syncPanel(): Node[] {
		const { cues, current } = this.actions.syncLines();
		const list = h('div', { class: 'list sync-lines' });
		const buttons = cues.map((cue, index) =>
			h('button', { class: index === current ? 'current' : '', onclick: () => this.tapLine(cue) },
				cue.text.replace(/\n/g, ' '),
				h('small', {}, formatTime(cue.start)),
			),
		); // fmt: skip
		list.append(...buttons);

		// scroll the sheet (the list grows to its full height) so the line before the one due now sits under the head
		requestAnimationFrame(() => {
			const target = buttons[Math.max(0, current - 1)];
			if (target) this.sheet.scrollTop = target.offsetTop - (this.head?.offsetHeight ?? 0);
		});

		return [h('p', { class: 'message' }, 'Play the video and tap a line the moment you hear it.'), list];
	}

	private tapLine(cue: Cue) {
		this.actions.syncToLine(cue);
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
