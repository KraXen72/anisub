import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Point this at wherever the built file is published (a gist raw URL, a repo release, …)
// so Violentmonkey can update the script automatically.
const updateUrl = process.env.ANISUB_UPDATE_URL ?? 'https://example.invalid/anisub.user.js';

export default defineConfig({
	plugins: [
		monkey({
			entry: 'src/main.ts',
			userscript: {
				name: 'AniSub',
				namespace: 'anisub',
				version,
				description: 'Japanese subtitles with furigana from Jimaku on top of any anime site',
				match: ['*://*/*'],
				'run-at': 'document-start',
				// '*': the site's own subtitle files come from whatever host its player uses
				connect: ['jimaku.cc', 'cdn.jsdelivr.net', '*'],
				grant: [
					'GM_xmlhttpRequest',
					'GM_getValue',
					'GM_setValue',
					'GM_deleteValue',
					'GM_listValues',
					'GM_addValueChangeListener',
					'GM_registerMenuCommand',
				],
				updateURL: updateUrl,
				downloadURL: updateUrl,
			},
			build: {
				fileName: 'anisub.user.js',
			},
		}),
	],
});
