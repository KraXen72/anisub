/**
 * Publish a new AniSub version as a GitHub release with the userscript and the Firefox extension.
 *
 *   pnpm release [--patch | --major] [--no-edit] [--yes]
 *   pnpm release --resume [--yes]
 *
 * Steps: bump the version in package.json (minor by default), run the tests, build both variants, edit the
 * release notes (pre-filled with the commits since the last release), commit and tag, then push and create
 * the release after a final confirmation. --resume finishes an interrupted push or upload of the tagged
 * version without bumping or rebuilding. --no-edit keeps the pre-filled notes; --yes skips the confirmations.
 *
 * With AMO_JWT_ISSUER and AMO_JWT_SECRET set (API keys from addons.mozilla.org), the extension is also signed
 * by Mozilla as an unlisted add-on, which Firefox needs before it installs an extension for good.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const flags = new Set(process.argv.slice(2));
const REPOSITORY = 'KraXen72/anisub';
// Violentmonkey checks this address for updates; GitHub serves the newest release's file there
const UPDATE_URL = `https://github.com/${REPOSITORY}/releases/latest/download/anisub.user.js`;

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

function bumpVersion() {
	const [major, minor, patch] = readVersion().split('.').map(Number);
	const next = flags.has('--major') ? `${major + 1}.0.0` : flags.has('--patch') ? `${major}.${minor}.${patch + 1}` : `${major}.${minor + 1}.0`;
	const path = join(root, 'package.json');
	writeFileSync(path, readFileSync(path, 'utf8').replace(/"version": "[^"]+"/, `"version": "${next}"`));
	return next;
}

const notesPath = (tag) => join(root, 'dist', `release-notes-${tag}.md`);

/** Pre-fill the notes with commit subjects since the last tag, then let the user edit them. */
async function writeReleaseNotes(tag) {
	const lastTag = spawnSync('git', ['describe', '--tags', '--abbrev=0'], { cwd: root, encoding: 'utf8' }).stdout.trim();
	const commits = run('git', ['log', '--format=- %s', lastTag ? `${lastTag}..HEAD` : 'HEAD'], { capture: true });
	const path = notesPath(tag);
	writeFileSync(path, `${commits}\n`);
	if (flags.has('--no-edit')) return;

	// the editor command may include arguments, e.g. `code --wait`
	const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === 'win32' ? 'notepad' : 'vi');
	spawnSync(`${editor} "${path}"`, { shell: true, stdio: 'inherit' });
	// GUI editors may return before the file is saved
	await ask(`Release notes: ${path}\nSave them, then press Enter to continue (Ctrl+C stops). `);
	if (!readFileSync(path, 'utf8').trim()) throw new Error('the release notes are empty');
}

/** Sign the extension through addons.mozilla.org when API keys are available; returns the file to publish. */
function signExtension(version) {
	const unsigned = join(root, 'dist', `anisub-${version}.xpi`);
	if (!process.env.AMO_JWT_ISSUER || !process.env.AMO_JWT_SECRET) {
		console.log('AMO_JWT_ISSUER/AMO_JWT_SECRET not set: publishing the unsigned extension');
		return unsigned;
	}
	const signedDir = join(root, 'dist', 'signed');
	run('pnpm', ['dlx', 'web-ext', 'sign', '--channel', 'unlisted', '--source-dir', 'dist/extension', '--artifacts-dir', 'dist/signed']);
	const signed = readdirSync(signedDir).find((name) => name.endsWith('.xpi') && name.includes(version));
	if (!signed) throw new Error(`web-ext sign left no .xpi for ${version} in ${signedDir}`);
	return join(signedDir, signed);
}

function assets(version) {
	const signed = existsSync(join(root, 'dist', 'signed'))
		? readdirSync(join(root, 'dist', 'signed')).find((name) => name.endsWith('.xpi') && name.includes(version))
		: undefined;
	const extension = signed ? join(root, 'dist', 'signed', signed) : join(root, 'dist', `anisub-${version}.xpi`);
	return [join(root, 'dist', 'anisub.user.js'), extension];
}

/** Push the branch and tag, then create the release or (when resuming) re-upload its files. */
async function publish(tag, version) {
	const branch = run('git', ['branch', '--show-current'], { capture: true });
	await confirm(`Push ${branch} and ${tag}, and publish the release on ${REPOSITORY}?`);
	run('git', ['push', 'origin', branch, tag]);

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
	const version = bumpVersion();
	const tag = `v${version}`;
	console.log(`releasing ${tag}`);
	run('pnpm', ['build'], { env: { ANISUB_UPDATE_URL: UPDATE_URL } });
	run('pnpm', ['build:extension']);
	signExtension(version);
	await writeReleaseNotes(tag);

	run('git', ['commit', '--quiet', '-m', `Release ${tag}`, '--', 'package.json']);
	run('git', ['tag', '-a', tag, '-F', notesPath(tag)]);
	await publish(tag, version);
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
