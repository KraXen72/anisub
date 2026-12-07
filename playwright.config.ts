import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Brave is the browser on the development machine; any Chromium works (set BROWSER_PATH).
const BRAVE = 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const executablePath = process.env.BROWSER_PATH ?? (existsSync(BRAVE) ? BRAVE : undefined);

const browser = {
	headless: !process.env.HEADED,
	launchOptions: {
		executablePath,
		args: [
			'--mute-audio',
			'--autoplay-policy=no-user-gesture-required',
			// WINDOW_POSITION=x,y opens headed windows there, e.g. on a second monitor
			...(process.env.WINDOW_POSITION ? [`--window-position=${process.env.WINDOW_POSITION}`] : []),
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
