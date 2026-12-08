/**
 * Publish a new AniSub version: the Firefox extension on addons.mozilla.org (AMO), and a GitHub release with
 * the userscript and the Chromium extension.
 *
 *   pnpm release [--patch | --major] [--no-edit | --notes=<file>] [--yes] [--no-amo]
 *   pnpm release --resume [--yes] [--no-amo]
 *
 * Steps: bump the version in package.json (minor by default), run the tests, build all variants, edit the
 * release notes (pre-filled with the commits since the last release), commit and tag. After a final
 * confirmation: push, submit the version to AMO with its source code, and create the GitHub release.
 * --resume finishes an interrupted push, submission or upload of the tagged version without bumping or
 * rebuilding. --no-edit keeps the pre-filled notes; --notes=<file> uses that file's notes instead; --yes skips the
 * confirmations; --no-amo skips AMO.
 *
 * AMO needs API keys from https://addons.mozilla.org/developers/addon/api/key/ as WEB_EXT_API_KEY and
 * WEB_EXT_API_SECRET, in the environment or in .env. Mozilla reviews each version before Firefox users get it.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const flags = new Set(process.argv.slice(2));
// --notes=<file>: use these release notes as they are, without the editor
const notesFile = process.argv.find((arg) => arg.startsWith('--notes='))?.slice('--notes='.length);
const REPOSITORY = 'KraXen72/anisub';
// Violentmonkey checks this address for updates; GitHub serves the newest release's file there
const UPDATE_URL = `https://github.com/${REPOSITORY}/releases/latest/download/anisub.user.js`;
const AMO_URL = 'https://addons.mozilla.org/firefox/addon/anisub/';

if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

/** Run without a shell, so arguments reach the command literally. */
function run(command, args, { capture = false, env } = {}) {
	const result = spawnSync(command, args, {
		cwd: root,
		encoding: 'utf8',
		shell: process.platform === 'win32' && command === 'pnpm',
		stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
		env: { ...process.env, ...env },
	});
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(result.stderr?.trim() || `${command} ${args.join(' ')} failed (exit ${result.status})`);
	return result.stdout?.trim() ?? '';
}

const succeeds = (command, args) => spawnSync(command, args, { cwd: root, stdio: 'ignore' }).status === 0;

async function ask(question) {
	const prompt = createInterface({ input: process.stdin, output: process.stdout });
	const answer = await prompt.question(question);
	prompt.close();
	return answer;
}

async function confirm(question) {
	if (flags.has('--yes')) return;
	const answer = await ask(`${question} [y/N] `);
	if (!/^y(es)?$/i.test(answer.trim())) throw new Error('stopped');
}

function readVersion() {
	return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
}

function nextVersion() {
	const [major, minor, patch] = readVersion().split('.').map(Number);
	if (flags.has('--major')) return `${major + 1}.0.0`;
	if (flags.has('--patch')) return `${major}.${minor}.${patch + 1}`;
	return `${major}.${minor + 1}.0`;
}

function writeVersion(version) {
	const path = join(root, 'package.json');
	writeFileSync(path, readFileSync(path, 'utf8').replace(/"version": "[^"]+"/, `"version": "${version}"`));
}

/** Stop before bumping when the tag is taken here or on GitHub, e.g. by a release made on another machine. */
function requireFreeTag(tag) {
	const takenHere = succeeds('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`]);
	const takenRemotely = run('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], { capture: true }) !== '';
	if (takenHere || takenRemotely) throw new Error(`tag ${tag} already exists; pull, or pick another version with --patch or --major`);
}

const notesPath = (tag) => join(root, 'dist', `release-notes-${tag}.md`);

/** Pre-fill the notes with commit subjects since the last tag, then let the user edit them. */
async function writeReleaseNotes(tag) {
	const path = notesPath(tag);
	if (notesFile) {
		writeFileSync(path, readFileSync(notesFile, 'utf8'));
		return;
	}

	// only version tags: the amo-listed marker would otherwise be picked
	const lastTag = spawnSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*'], { cwd: root, encoding: 'utf8' }).stdout.trim();
	const commits = run('git', ['log', '--format=- %s', lastTag ? `${lastTag}..HEAD` : 'HEAD'], { capture: true });
	const firefox = useAmo ? `\n\nFirefox: ${AMO_URL} (after Mozilla's review). Setup: https://kraxen72.github.io/anisub/\n` : '\n';
	writeFileSync(path, `${commits}${firefox}`);
	if (flags.has('--no-edit')) return;

	// the editor command may include arguments, e.g. `code --wait`
	const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === 'win32' ? 'notepad' : 'vi');
	spawnSync(`${editor} "${path}"`, { shell: true, stdio: 'inherit' });
	// GUI editors may return before the file is saved
	await ask(`Release notes: ${path}\nSave them, then press Enter to continue (Ctrl+C stops). `);
	if (!readFileSync(path, 'utf8').trim()) throw new Error('the release notes are empty');
}

const useAmo = !flags.has('--no-amo');

function requireAmoKeys() {
	if (!useAmo || (process.env.WEB_EXT_API_KEY && process.env.WEB_EXT_API_SECRET)) return;
	throw new Error('set WEB_EXT_API_KEY and WEB_EXT_API_SECRET (AMO API keys) in .env, or pass --no-amo');
}

/**
 * Submit the built Firefox extension to AMO for public listing, with the tagged source code: AMO reviewers
 * need it because the extension's scripts are bundled. Returns at once; Mozilla signs the version after review.
 * A marker file records the submission, so --resume doesn't submit the same version twice.
 */
function submitToAmo(tag, version) {
	const marker = join(root, 'dist', `amo-submitted-${tag}`);
	if (!useAmo || existsSync(marker)) return;

	const source = `dist/anisub-${version}-source.zip`;
	run('git', ['archive', '--format=zip', '-o', source, tag]);
	// fails harmlessly while the tag doesn't exist yet
	succeeds('git', ['fetch', '--quiet', 'origin', 'tag', 'amo-listed']);
	const isFirstListing = !succeeds('git', ['rev-parse', '--verify', '--quiet', 'refs/tags/amo-listed']);
	run('pnpm', [
		'exec', 'web-ext', 'sign',
		'--channel', 'listed',
		'--source-dir', 'dist/extension',
		'--upload-source-code', source,
		'--approval-timeout', '0',
		// metadata is only needed (and only sent) for the add-on's first listed version
		...(isFirstListing ? ['--amo-metadata', 'scripts/amo-metadata.json'] : []),
	]);
	writeFileSync(marker, `${new Date().toISOString()}\n`);
	// the amo-listed tag marks the first listed version, so later releases (on any machine) skip the metadata
	if (isFirstListing) {
		run('git', ['tag', 'amo-listed', tag]);
		run('git', ['push', 'origin', 'amo-listed']);
	}
	console.log(`submitted ${tag} to AMO; it goes live at ${AMO_URL} after review`);
}

function assets(version) {
	return [join(root, 'dist', 'anisub.user.js'), join(root, 'dist', `anisub-${version}-chromium.zip`)];
}

/** Push the branch and tag, submit to AMO, then create the release or (when resuming) re-upload its files. */
async function publish(tag, version) {
	const branch = run('git', ['branch', '--show-current'], { capture: true });
	const destinations = useAmo ? `submit it to AMO, and publish the release on ${REPOSITORY}` : `publish the release on ${REPOSITORY}`;
	await confirm(`Push ${branch} and ${tag}, ${destinations}?`);
	run('git', ['push', 'origin', branch, tag]);
	submitToAmo(tag, version);

	const files = assets(version);
	if (succeeds('gh', ['release', 'view', tag, '--repo', REPOSITORY])) {
		run('gh', ['release', 'upload', tag, ...files, '--clobber', '--repo', REPOSITORY]);
	} else {
		run('gh', ['release', 'create', tag, ...files, '--repo', REPOSITORY, '--title', tag, '--notes-file', notesPath(tag), '--verify-tag']);
	}
	console.log(`published https://github.com/${REPOSITORY}/releases/tag/${tag}`);
}

async function release() {
	run('gh', ['auth', 'status'], { capture: true });
	requireAmoKeys();

	if (flags.has('--resume')) {
		const version = readVersion();
		const tag = `v${version}`;
		if (!succeeds('git', ['rev-parse', '--verify', `refs/tags/${tag}`])) throw new Error(`no local tag ${tag} to resume`);
		for (const file of assets(version)) if (!existsSync(file)) throw new Error(`missing ${file}; build it again`);
		if (!existsSync(notesPath(tag))) writeFileSync(notesPath(tag), `${tag}\n`);
		await publish(tag, version);
		return;
	}

	if (run('git', ['status', '--porcelain'], { capture: true })) throw new Error('commit or stash your changes first');

	run('pnpm', ['test']);
	const version = nextVersion();
	const tag = `v${version}`;
	requireFreeTag(tag);
	console.log(`releasing ${tag}`);
	await buildAndCommit(version, tag);
	await publish(tag, version);
}

/** Bump, build, write the notes, commit and tag; a failure before the commit puts package.json back. */
async function buildAndCommit(version, tag) {
	writeVersion(version);
	try {
		run('pnpm', ['build'], { env: { ANISUB_UPDATE_URL: UPDATE_URL } });
		run('pnpm', ['build:extension']);
		run('pnpm', ['exec', 'web-ext', 'lint', '--source-dir', 'dist/extension', '--warnings-as-errors']);
		await writeReleaseNotes(tag);
		run('git', ['commit', '--quiet', '-m', `Release ${tag}`, '--', 'package.json']);
	} catch (error) {
		run('git', ['checkout', '--', 'package.json']);
		throw error;
	}
	run('git', ['tag', '-a', tag, '-F', notesPath(tag)]);
}

if (flags.has('--help')) {
	console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^ \* ?/gm, ''));
} else {
	try {
		await release();
	} catch (error) {
		console.error(`release failed: ${error.message}`);
		process.exitCode = 1;
	}
}
