/**
 * Drives Firefox for Android on a USB-connected phone: runs JavaScript in page frames through Firefox's remote
 * debugging protocol, and taps, types and takes screenshots through adb.
 *
 * Needs adb on PATH and "Remote debugging via USB" switched on in Firefox's settings.
 *
 *   node test/device/firefox-android.mjs tabs                    list open tabs
 *   node test/device/firefox-android.mjs open <url>              open a URL in Firefox
 *   node test/device/firefox-android.mjs eval "<js>" [frame]     run JS (may use await) in the selected tab,
 *                                                                or in its frame whose URL contains [frame]
 *   node test/device/firefox-android.mjs eval-file <file.js> [frame]  the same, with the script read from a file
 *                                                                (no shell quoting to get wrong)
 *   node test/device/firefox-android.mjs frames                  list the selected tab's frames
 *   node test/device/firefox-android.mjs tap-element "<css>" [frame]  tap an element with a real touch
 *   node test/device/firefox-android.mjs tap-text "<regex>"      tap native UI text (Firefox menus, dialogs)
 *   node test/device/firefox-android.mjs shot <file.png>         screenshot
 *   node test/device/firefox-android.mjs install <url>           install or update a userscript in Violentmonkey
 *   node test/device/firefox-android.mjs addon <file.xpi>        load an extension until Firefox restarts
 *
 * FIREFOX_TAB=<part of a URL> picks a tab other than the selected one. Set FIREFOX_PACKAGE for builds other than
 * Nightly (org.mozilla.firefox for release).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'node:net';

const PACKAGE = process.env.FIREFOX_PACKAGE ?? 'org.mozilla.fenix';
const PORT = Number(process.env.FIREFOX_RDP_PORT ?? 6000);

export function adb(...args) {
	return execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** Forward a local TCP port to Firefox's debugger socket on the phone. */
function forwardDebuggerSocket() {
	adb('forward', `tcp:${PORT}`, `localabstract:${PACKAGE}/firefox-debugger-socket`);
}

/**
 * A minimal client for Firefox's remote debugging protocol: packets are `<length>:<json>`, each request is
 * answered by the actor it was sent to, in order; packets with a known event `type` are events instead.
 */
export class Connection {
	#socket;
	#buffer = Buffer.alloc(0);
	#pending = new Map();
	#listeners = new Set();
	// events nobody waited for yet, e.g. a result that arrives in the same chunk as the request's reply
	#unclaimed = [];

	static async open() {
		forwardDebuggerSocket();
		const connection = new Connection();
		await connection.#connect();
		return connection;
	}

	#connect() {
		return new Promise((resolve, reject) => {
			this.#socket = connect(PORT, '127.0.0.1');
			this.#socket.on('error', reject);
			this.#socket.on('data', (chunk) => this.#receive(chunk));
			// the root actor greets first; Firefox may ask on the phone to allow the connection
			const timer = setTimeout(() => allowConnectionPrompt(), 1500);
			this.#pending.set('root', [
				(hello) => {
					clearTimeout(timer);
					resolve(hello);
				},
			]);
		});
	}

	#receive(chunk) {
		this.#buffer = Buffer.concat([this.#buffer, chunk]);
		for (;;) {
			const colon = this.#buffer.indexOf(':');
			if (colon < 0) return;
			const length = Number(this.#buffer.subarray(0, colon).toString());
			if (this.#buffer.length < colon + 1 + length) return;
			const packet = JSON.parse(this.#buffer.subarray(colon + 1, colon + 1 + length).toString('utf8'));
			this.#buffer = this.#buffer.subarray(colon + 1 + length);
			this.#dispatch(packet);
		}
	}

	#dispatch(packet) {
		for (const listener of this.#listeners) {
			if (listener(packet)) return;
		}
		const waiting = this.#pending.get(packet.from);
		// replies have no `type`; packets with one are events
		if (packet.type) {
			this.#keepUnclaimed(packet);
			return;
		}
		const resolve = waiting?.shift();
		if (resolve) resolve(packet);
		else this.#keepUnclaimed(packet);
	}

	#keepUnclaimed(packet) {
		this.#unclaimed.push(packet);
		if (this.#unclaimed.length > 200) this.#unclaimed.shift();
	}

	/** Send a request and wait for the actor's reply. */
	request(packet) {
		return new Promise((resolve, reject) => {
			const waiting = this.#pending.get(packet.to) ?? [];
			waiting.push((reply) => (reply.error ? reject(new Error(`${reply.error}: ${reply.message}`)) : resolve(reply)));
			this.#pending.set(packet.to, waiting);
			const body = Buffer.from(JSON.stringify(packet), 'utf8');
			this.#socket.write(`${body.length}:`);
			this.#socket.write(body);
		});
	}

	/** Wait for the first packet `match` accepts; it is not treated as a reply. */
	waitFor(match, timeoutMs = 30_000) {
		const earlier = this.#unclaimed.findIndex(match);
		if (earlier >= 0) return Promise.resolve(this.#unclaimed.splice(earlier, 1)[0]);
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#listeners.delete(listener);
				reject(new Error('timed out waiting for a debugger event'));
			}, timeoutMs);
			const listener = (packet) => {
				if (!match(packet)) return false;
				clearTimeout(timer);
				this.#listeners.delete(listener);
				resolve(packet);
				return true;
			};
			this.#listeners.add(listener);
		});
	}

	close() {
		this.#socket.end();
	}
}

/** Firefox asks on the phone before accepting a debugger connection, unless that prompt is turned off. */
function allowConnectionPrompt() {
	try {
		tapText('^(OK|Allow|Accept)$');
	} catch {
		// no prompt shown
	}
}

/** A page or frame that JavaScript can run in. */
class Target {
	constructor(connection, form) {
		this.connection = connection;
		this.url = form.url;
		this.consoleActor = form.consoleActor;
	}

	/**
	 * Run `source` as the body of an async function in the page and return its result as JSON.
	 * Errors thrown in the page are rethrown here with their message.
	 */
	async evaluate(source) {
		const slot = `__firefoxAndroidResult${Date.now()}${Math.random().toString(36).slice(2)}`;
		const wrapped = `(async () => { ${source} })().then(
			(value) => { window.${slot} = JSON.stringify({ value: value === undefined ? null : value }); },
			(error) => { window.${slot} = JSON.stringify({ error: String(error && error.stack || error) }); })`;
		await this.#run(wrapped);

		for (let attempt = 0; attempt < 600; attempt++) {
			const text = await this.#run(`(() => { const r = window.${slot}; if (r) delete window.${slot}; return r ?? ''; })()`);
			if (text) {
				const result = JSON.parse(text);
				if (result.error) throw new Error(result.error);
				return result.value;
			}
			await sleep(100);
		}
		throw new Error('page script did not finish within 60 s');
	}

	/** Evaluate an expression and return its value as a string (long strings are fetched in full). */
	async #run(text) {
		const { resultID } = await this.connection.request({ to: this.consoleActor, type: 'evaluateJSAsync', text });
		const reply = await this.connection.waitFor((packet) => packet.type === 'evaluationResult' && packet.resultID === resultID);
		if (reply.exceptionMessage) throw new Error(reply.exceptionMessage);
		return this.#gripToString(reply.result);
	}

	async #gripToString(grip) {
		if (typeof grip === 'string') return grip;
		if (grip && grip.type === 'longString') {
			const { substring } = await this.connection.request({ to: grip.actor, type: 'substring', start: 0, end: grip.length });
			return substring;
		}
		if (grip && typeof grip === 'object' && grip.type === 'undefined') return '';
		return String(grip);
	}
}

/** The selected tab (or the newest one whose URL contains `urlPart`) and all its frames. */
export async function attach(urlPart) {
	const connection = await Connection.open();
	const { tabs } = await connection.request({ to: 'root', type: 'listTabs' });
	// the selected tab if it fits, else the newest matching one (tabs are listed oldest first)
	const matching = urlPart ? tabs.filter((candidate) => candidate.url.includes(urlPart)) : tabs;
	const tab = matching.find((candidate) => candidate.selected) ?? (urlPart ? matching.at(-1) : undefined);
	if (!tab) {
		connection.close();
		throw new Error(`no tab ${urlPart ? `with "${urlPart}" in its URL` : 'selected'}`);
	}
	return attachTab(connection, tab);
}

async function attachTab(connection, tab) {
	const watcher = await connection.request({ to: tab.actor, type: 'getWatcher', isServerTargetSwitchingEnabled: true });
	const frames = [];
	const collect = (packet) => {
		if (packet.type === 'target-available-form' && packet.target?.consoleActor) frames.push(new Target(connection, packet.target));
		return packet.type === 'target-available-form';
	};
	const listener = connection.waitFor((packet) => (collect(packet), false), 3000).catch(() => {});
	await connection.request({ to: watcher.actor, type: 'watchTargets', targetType: 'frame' });
	await listener;

	return {
		connection,
		frames,
		/** The top page, or the first frame whose URL contains `urlPart`. */
		frame(urlPart) {
			const found = urlPart ? frames.find((target) => target.url.includes(urlPart)) : frames[0];
			if (!found) throw new Error(`no frame with "${urlPart}" in its URL; frames: ${frames.map((target) => target.url).join(', ')}`);
			return found;
		},
		close: () => connection.close(),
	};
}

export async function listTabs() {
	const connection = await Connection.open();
	const { tabs } = await connection.request({ to: 'root', type: 'listTabs' });
	connection.close();
	return tabs.map(({ url, title, selected }) => ({ url, title, selected }));
}

// pages this harness opened, so it can retire their tabs later without touching the phone owner's own tabs
const OPENED_FILE = join(tmpdir(), 'anisub-device-opened-pages.json');
// a retired harness tab shows this page, so it can be told apart from the owner's blank tabs
const RETIRED_URL = 'about:blank#anisub-harness';
const pageOf = (url) => URL.canParse(url) ? new URL(url).origin + new URL(url).pathname : url;
const openedPages = () => (existsSync(OPENED_FILE) ? JSON.parse(readFileSync(OPENED_FILE, 'utf8')) : []);
const isHarnessTab = (tab, pages = openedPages()) => tab.url === RETIRED_URL || pages.includes(pageOf(tab.url));

/**
 * Open a URL in Firefox. When a tab the harness opened is the one on screen, the URL loads there; otherwise
 * Firefox opens a new tab. Neither the debugger nor a page can close a tab, so reusing one keeps tabs from piling up.
 */
export async function openUrl(url) {
	const reused = await navigateVisibleHarnessTab(url);
	await retireOpenedTabs();
	if (!reused) adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, PACKAGE);
	writeFileSync(OPENED_FILE, JSON.stringify([...new Set([...openedPages(), pageOf(url)])]));
}

/** Load `url` in the harness tab that is on screen, if there is one; returns whether it did. */
async function navigateVisibleHarnessTab(url) {
	if (!isFirefoxInFront()) return false;
	const pages = openedPages();
	const connection = await Connection.open();
	try {
		const { tabs } = await connection.request({ to: 'root', type: 'listTabs' });
		for (const tab of tabs.filter((candidate) => isHarnessTab(candidate, pages))) {
			const session = await attachTab(connection, tab);
			const top = session.frames[0];
			const visible = await Promise.race([top?.evaluate(`return document.visibilityState === 'visible'`).catch(() => false), sleep(5000)]);
			if (!visible) continue;
			await pauseFrames(session);
			await top.evaluate(`setTimeout(() => location.assign(${JSON.stringify(url)}), 0);`);
			return true;
		}
		return false;
	} finally {
		connection.close();
	}
}

/** Pause every video in the tab's web frames and leave fullscreen, waiting at most 10 s. */
async function pauseFrames(session) {
	const webFrames = session.frames.filter((frame) => /^https?:/.test(frame.url));
	const pauseAll = Promise.all(webFrames.map((frame) => frame.evaluate(PAUSE).catch(() => {})));
	await Promise.race([pauseAll, sleep(10_000)]);
}

/**
 * Pause the videos in background tabs this harness opened, leave fullscreen, and blank those tabs. A video
 * still playing fullscreen when Firefox leaves its tab turns into picture-in-picture, and an old tab of the
 * same page would otherwise be found by attach() instead of the new one. The tab on screen is left alone:
 * openUrl() may have just loaded the next page in it.
 */
export async function retireOpenedTabs() {
	const pages = openedPages();
	if (pages.length === 0) return;
	const listing = await Connection.open();
	const { tabs } = await listing.request({ to: 'root', type: 'listTabs' });
	listing.close();
	const retiring = tabs.map((tab, index) => ({ tab, index })).filter(({ tab }) => pages.includes(pageOf(tab.url)));

	for (const { index } of retiring) {
		// actors belong to the connection that listed them, so each tab is listed again on its own connection
		const connection = await Connection.open();
		const { tabs: current } = await connection.request({ to: 'root', type: 'listTabs' });
		if (!current[index] || !pages.includes(pageOf(current[index].url))) {
			connection.close();
			continue;
		}
		const session = await attachTab(connection, current[index]);
		try {
			const top = session.frames[0];
			const visible = await Promise.race([top?.evaluate(`return document.visibilityState === 'visible'`).catch(() => false), sleep(5000)]);
			if (visible) continue;
			await pauseFrames(session);
			const blank = top?.evaluate(`setTimeout(() => location.replace(${JSON.stringify(RETIRED_URL)}), 0);`).catch(() => {});
			await Promise.race([blank, sleep(5000)]);
			// Firefox may hand the next URL to a tab that already shows it: let the blanking finish first
			await sleep(1500);
		} finally {
			session.close();
		}
	}
}

export const PAUSE = `for (const video of document.querySelectorAll('video')) video.pause();
	if (document.fullscreenElement) await document.exitFullscreen();`;
/** Install or update a userscript with Violentmonkey: open its URL, then confirm Violentmonkey's install page. */
export async function installUserscript(url) {
	await openUrl(url);
	for (let attempt = 0; attempt < 20; attempt++) {
		await sleep(1000);
		try {
			// Violentmonkey's button reads e.g. "Reinstall (Ctrl-Enter)"; Firefox's own notices may also start with "Update"
			return tapText('^(Install|Reinstall|Update)\\s*\\(Ctrl-Enter\\)$');
		} catch {
			// the install page is still loading
		}
	}
	throw new Error('Violentmonkey did not offer to install ' + url);
}

/**
 * Load an extension as a temporary add-on (until Firefox restarts), as `web-ext run` does: copy it to the
 * phone, where Firefox can read it, and ask Firefox's add-on actor to install it.
 */
export async function installTemporaryAddon(xpiFile) {
	const devicePath = '/data/local/tmp/anisub-test.xpi';
	adb('push', xpiFile, devicePath);
	adb('shell', 'chmod', '644', devicePath);
	const connection = await Connection.open();
	try {
		const { addonsActor } = await connection.request({ to: 'root', type: 'getRoot' });
		const { addon } = await connection.request({ to: addonsActor, type: 'installTemporaryAddon', addonPath: devicePath });
		await dismissAddedNotice();
		return addon.id;
	} finally {
		connection.close();
	}
}

/** Firefox shows "<name> was added" with an OK button after an install, over every tab until dismissed. */
async function dismissAddedNotice() {
	for (let attempt = 0; attempt < 8; attempt++) {
		await sleep(1000);
		const screen = adb('shell', 'uiautomator', 'dump', '/sdcard/anisub-ui.xml') && adb('shell', 'cat', '/sdcard/anisub-ui.xml');
		if (!/ was added"/.test(screen)) continue;
		tapText('^OK$');
		return;
	}
}

export function screenshot(file) {
	const png = execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 });
	writeFileSync(file, png);
	return file;
}

/** Tap native UI (Firefox's own menus and dialogs) by its visible text or accessibility label. */
export function tapText(pattern) {
	// read the screen only while Firefox is in front, so a match can never be another app's button
	requireFirefoxInFront();
	adb('shell', 'uiautomator', 'dump', '/sdcard/anisub-ui.xml');
	const xml = adb('shell', 'cat', '/sdcard/anisub-ui.xml');
	const regex = new RegExp(pattern, 'i');
	// a pattern that matches empty text would tap the first unlabeled element, often the whole window
	if (regex.test('')) throw new Error(`${pattern} matches empty text; give a pattern for a visible label`);
	for (const [node] of xml.matchAll(/<node [^>]*>/g)) {
		const text = (/ text="([^"]*)"/.exec(node) ?? [])[1] ?? '';
		const description = (/content-desc="([^"]*)"/.exec(node) ?? [])[1] ?? '';
		if (!regex.test(text) && !regex.test(description)) continue;
		const [left, top, right, bottom] = (/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node) ?? []).slice(1).map(Number);
		tap(Math.round((left + right) / 2), Math.round((top + bottom) / 2));
		return text || description;
	}
	throw new Error(`no on-screen text matches ${pattern}`);
}

/** Taps go to whatever app is in front, so every tap first checks that it is Firefox. */
export function tap(x, y) {
	requireFirefoxInFront();
	adb('shell', 'input', 'tap', String(x), String(y));
}

export function isFirefoxInFront() {
	const windows = adb('shell', 'dumpsys', 'window');
	const focus = /mCurrentFocus=Window\{[^}]*\}/.exec(windows)?.[0] ?? '';
	return focus.includes(`${PACKAGE}/`);
}

/** Stop rather than touch anything when another app is in front: the phone is someone's own phone. */
export function requireFirefoxInFront() {
	if (!isFirefoxInFront()) throw new Error('Firefox is not in front; not touching the screen');
}

/**
 * Tap the centre of an element with a real touch, which (unlike element.click()) counts as a user gesture,
 * so it can start fullscreen or playback. Coordinates come from the page's position on the screen.
 */
export async function tapElement(target, selector) {
	// a selector starting with "js:" is an expression that returns the element, e.g. to reach into a shadow root
	const lookup = selector.startsWith('js:') ? selector.slice(3) : `document.querySelector(${JSON.stringify(selector)})`;
	const point = await target.evaluate(`
		const element = ${lookup};
		if (!element) throw new Error(${JSON.stringify(`no element for ${selector}`)});
		const box = element.getBoundingClientRect();
		const scale = window.devicePixelRatio;
		return {
			x: Math.round((window.mozInnerScreenX + box.left + box.width / 2) * scale),
			y: Math.round((window.mozInnerScreenY + box.top + box.height / 2) * scale),
		};`);
	tap(point.x, point.y);
	return point;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main([command, ...args]) {
	if (command === 'tabs') return console.log(await listTabs());
	if (command === 'open') return await openUrl(args[0]);
	if (command === 'shot') return console.log(screenshot(args[0] ?? 'phone.png'));
	if (command === 'tap-text') return console.log(`tapped ${tapText(args[0])}`);
	if (command === 'addon') return console.log(`installed ${await installTemporaryAddon(args[0])}`);
	if (command === 'install') return console.log(`tapped ${await installUserscript(args[0])}`);

	const session = await attach(process.env.FIREFOX_TAB);
	try {
		if (command === 'frames') console.log(session.frames.map((target) => target.url));
		else if (command === 'eval') console.log(JSON.stringify(await session.frame(args[1]).evaluate(args[0]), null, 2));
		else if (command === 'eval-file') console.log(JSON.stringify(await session.frame(args[1]).evaluate(readFileSync(args[0], 'utf8')), null, 2));
		else if (command === 'tap-element') console.log(await tapElement(session.frame(args[1]), args[0]));
		else console.log('commands: tabs, open, eval, eval-file, frames, tap-element, tap-text, shot, install, addon');
	} finally {
		session.close();
	}
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1].replace(/\\/g, '/').replace(/^(?=[A-Z]:)/, '/')}`) {
	main(process.argv.slice(2)).then(
		() => process.exit(0),
		(error) => {
			console.error(error.message);
			process.exit(1);
		},
	);
}
