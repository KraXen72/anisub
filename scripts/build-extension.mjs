/**
 * Build AniSub as a browser extension, for Firefox and for Chromium browsers (Brave, Chrome, Edge):
 *
 *   dist/extension/            Firefox, to load unpacked or sign;  dist/anisub-<version>.xpi
 *   dist/extension-chromium/   Chromium, to load unpacked;         dist/anisub-<version>-chromium.zip
 *
 * The extension runs the same code as the userscript; imports of '$' (the userscript-manager API) resolve to
 * src/extension/gm.ts, which implements it with WebExtension APIs.
 */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version, description } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

// every site: AniSub looks for videos on any page, and downloads the site's own subtitle files
const CONTENT_SCRIPT = { matches: ['<all_urls>'], run_at: 'document_start', all_frames: true, match_about_blank: true };

const common = {
	name: 'AniSub',
	version,
	description: description ?? 'Japanese subtitles with furigana from Jimaku on top of any anime site',
	options_ui: { page: 'options.html', open_in_tab: true },
};

const TARGETS = {
	firefox: {
		outDir: join(root, 'dist', 'extension'),
		archive: join(root, 'dist', `anisub-${version}.xpi`),
		entries: { 'content.js': 'content.ts', 'background.js': 'background.ts', 'options.js': 'options.ts' },
		manifest: {
			manifest_version: 2,
			...common,
			browser_specific_settings: {
				gecko: {
					id: 'anisub@anisub.extension',
					// the first versions that know data_collection_permissions
					strict_min_version: '140.0',
					// page titles go to Jimaku as search terms
					data_collection_permissions: { required: ['websiteContent'] },
				},
				gecko_android: { strict_min_version: '142.0' },
			},
			permissions: ['storage', '<all_urls>'],
			background: { scripts: ['background.js'] },
			content_scripts: [{ ...CONTENT_SCRIPT, js: ['content.js'] }],
		},
	},
	chromium: {
		outDir: join(root, 'dist', 'extension-chromium'),
		archive: join(root, 'dist', `anisub-${version}-chromium.zip`),
		entries: {
			'content.js': 'content.ts',
			'fullscreen-page.js': 'fullscreen-page.ts',
			'background.js': 'background.ts',
			'options.js': 'options.ts',
		},
		manifest: {
			manifest_version: 3,
			...common,
			permissions: ['storage'],
			host_permissions: ['<all_urls>'],
			background: { service_worker: 'background.js' },
			content_scripts: [
				// the fullscreen patch has to run in the page's own JavaScript world
				{ ...CONTENT_SCRIPT, js: ['fullscreen-page.js'], world: 'MAIN' },
				{ ...CONTENT_SCRIPT, js: ['content.js'] },
			],
		},
	},
};

/** Bundle one entry point into a single classic script (content scripts can't be ES modules). */
async function bundle(target, outDir, entry, fileName) {
	await build({
		configFile: false,
		logLevel: 'warn',
		define: { __ANISUB_BROWSER__: JSON.stringify(target) },
		resolve: { alias: { $: join(root, 'src', 'extension', 'gm.ts') } },
		build: {
			outDir,
			emptyOutDir: false,
			minify: false,
			lib: { entry: join(root, 'src', 'extension', entry), formats: ['iife'], name: 'AniSub', fileName: () => fileName },
		},
	});
}

async function buildTarget(target, { outDir, archive, entries, manifest }) {
	rmSync(outDir, { recursive: true, force: true });
	mkdirSync(outDir, { recursive: true });
	for (const [fileName, entry] of Object.entries(entries)) await bundle(target, outDir, entry, fileName);
	copyFileSync(join(root, 'src', 'extension', 'options.html'), join(outDir, 'options.html'));
	copyFileSync(join(root, 'LICENSE'), join(outDir, 'LICENSE'));
	writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, '\t'));

	const files = Object.fromEntries(readdirSync(outDir).map((name) => [name, readFileSync(join(outDir, name))]));
	writeFileSync(archive, zipSync(files));
	console.log(`built ${outDir} and ${archive}`);
}

for (const [target, settings] of Object.entries(TARGETS)) await buildTarget(target, settings);
