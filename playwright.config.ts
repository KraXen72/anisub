import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Brave is the browser on the development machine; any Chromium works (set BROWSER_PATH).
const BRAVE = 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const executablePath = process.env.BROWSER_PATH ?? (existsSync(BRAVE) ? BRAVE : undefined);

export default defineConfig({
	testDir: 'test/e2e',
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
	use: {
		// a tablet in landscape, like her Lenovo Tab
		...devices['Galaxy Tab S4 landscape'],
		headless: !process.env.HEADED,
		launchOptions: {
			executablePath,
			args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
		},
	},
});
