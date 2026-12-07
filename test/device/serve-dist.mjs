/**
 * Serve dist/ to a USB-connected phone: http://localhost:8800/anisub.user.js on the phone reaches this
 * computer through `adb reverse`. Then `node test/device/firefox-android.mjs install
 * http://localhost:8800/anisub.user.js?v=<anything new>` installs the current build in Violentmonkey.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT ?? 8800);
const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.xpi': 'application/x-xpinstall', '.json': 'application/json' };

createServer((request, response) => {
	// the query string only defeats caches; keep the path inside dist/
	const path = normalize(decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)).replace(/^([/\\])+/, '');
	if (path.startsWith('..')) return response.writeHead(403).end();
	try {
		const body = readFileSync(join(DIST, path));
		response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
		response.end(body);
	} catch {
		response.writeHead(404).end();
	}
}).listen(PORT, () => {
	execFileSync('adb', ['reverse', `tcp:${PORT}`, `tcp:${PORT}`]);
	console.log(`serving dist/ on http://localhost:${PORT}/ (also on the phone, through adb reverse)`);
});
