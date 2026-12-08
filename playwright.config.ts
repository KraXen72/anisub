import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Brave is the browser on the development machine; any Chromium works (set BROWSER_PATH).
const BRAVE = 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const executablePath = process.env.BROWSER_PATH ?? (existsSync(BRAVE) ? BRAVE : undefined);

/** A setting from the environment, or else from .env, so per-machine settings such as the window position stick. */
function setting(name: string): string | undefined {
	if (process.env[name]) return process.env[name];
	if (!existsSync('.env')) return undefined;
	return new RegExp(`^${name}=(.+)$`, 'm').exec(readFileSync('.env', 'utf8'))?.[1]?.trim();
}
/**
 * True when a connected screen contains the point, so a window placed on a monitor that is switched off
 * doesn't open out of sight. Only checked on Windows; elsewhere the position is used as given.
 */
function isOnScreen(position: string): boolean {
	if (process.platform !== 'win32') return true;
	const [x, y] = position.split(',').map(Number);
	const script = `Add-Type -AssemblyName System.Windows.Forms; [bool]([System.Windows.Forms.Screen]::AllScreens | Where-Object { $_.Bounds.Contains(${x}, ${y}) })`;
	try {
		return execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim() === 'True';
	} catch {
		return false;
	}
}

const wantedPosition = setting('WINDOW_POSITION');
const windowPosition = wantedPosition && isOnScreen(wantedPosition) ? wantedPosition : undefined;

const browser = {
	headless: !process.env.HEADED,
	launchOptions: {
		executablePath,
		args: [
			'--mute-audio',
			'--autoplay-policy=no-user-gesture-required',
			// WINDOW_POSITION=x,y (environment or .env) opens headed windows there, e.g. on a second monitor
			...(windowPosition ? [`--window-position=${windowPosition}`] : []),
		],
	},
};

export default defineConfig({
	timeout: 60_000,
	expect: { timeout: 15_000 },
	fullyParallel: false,
	workers: 1,
	reporter: [['list']],
	webServer: {
		command: 'node test/serve.mjs',
		url: 'http://127.0.0.1:8701/site/bare',
		reuseExistingServer: true,
	},
	projects: [
		{
			// local fixture sites: deterministic, run on every change
			name: 'fixtures',
			testDir: 'test/e2e',
			// a tablet in landscape, the main target device
			use: { ...devices['Galaxy Tab S4 landscape'], ...browser },
		},
		{
			// real streaming sites: skipped site by site when a site is gone or changed.
			// Headed unless HEADLESS=1: some players refuse to play in a headless browser.
			name: 'live',
			testDir: 'test/live',
			use: { viewport: { width: 1280, height: 800 }, bypassCSP: true, ...browser, headless: Boolean(process.env.HEADLESS) },
		},
	],
});
