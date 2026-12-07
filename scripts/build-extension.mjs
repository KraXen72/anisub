/**
 * Build AniSub as a Firefox extension: dist/extension/ (to load unpacked) and dist/anisub-<version>.xpi.
 * The extension runs the same code as the userscript; imports of '$' (the userscript-manager API) resolve to
 * src/extension/gm.ts, which implements it with WebExtension APIs.
 */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(root, 'dist', 'extension');
const { version, description } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const manifest = {
	manifest_version: 2,
	name: 'AniSub',
	version,
	description: description ?? 'Japanese subtitles with furigana from Jimaku on top of any anime site',
	browser_specific_settings: {
		gecko: { id: 'anisub@anisub.extension', strict_min_version: '128.0' },
		gecko_android: { strict_min_version: '128.0' },
	},
	// every site: AniSub looks for videos on any page, and downloads the site's own subtitle files
	permissions: ['storage', '<all_urls>'],
	background: { scripts: ['background.js'] },
	content_scripts: [
		{
			matches: ['<all_urls>'],
			js: ['content.js'],
			run_at: 'document_start',
			all_frames: true,
			match_about_blank: true,
		},
	],
	options_ui: { page: 'options.html', open_in_tab: true },
};

/** Bundle one entry point into a single classic script (content scripts can't be ES modules). */
async function bundle(entry, fileName) {
	await build({
		configFile: false,
		logLevel: 'warn',
		resolve: { alias: { $: join(root, 'src', 'extension', 'gm.ts') } },
		build: {
			outDir,
			emptyOutDir: false,
			minify: false,
			lib: { entry: join(root, 'src', 'extension', entry), formats: ['iife'], name: 'AniSub', fileName: () => fileName },
		},
	});
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
await bundle('content.ts', 'content.js');
await bundle('background.ts', 'background.js');
await bundle('options.ts', 'options.js');
copyFileSync(join(root, 'src', 'extension', 'options.html'), join(outDir, 'options.html'));
copyFileSync(join(root, 'LICENSE'), join(outDir, 'LICENSE'));
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, '\t'));

const files = Object.fromEntries(readdirSync(outDir).map((name) => [name, readFileSync(join(outDir, name))]));
const xpi = join(root, 'dist', `anisub-${version}.xpi`);
writeFileSync(xpi, zipSync(files));
console.log(`built ${outDir} and ${xpi}`);
