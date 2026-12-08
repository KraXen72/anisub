/**
 * Fixture "anime sites" for end-to-end tests. One server answers on two ports, so pages on
 * http://127.0.0.1:8701 (the site) embed players from http://localhost:8702 (a cross-origin embed host).
 *
 *   /site/bare?ep=3              video directly in the page
 *   /site/iframe?player=…&ep=3   title on the page, player in a cross-origin iframe
 *                                player: native | videojs | plyr | artplayer | hls
 *                                fs: container | video   (what the player's fullscreen button fullscreens)
 *                                track=1                 add a softsub English track (2 s earlier than the JP file)
 *                                blob=1                  (artplayer) the English track comes from a blob URL, so it can only be
 *                                                        read from ArtPlayer's metadata text track
 *                                signs=1                 the player downloads a signs-only English file, then 5 s later the full one,
 *                                                        and draws them itself (no text track), as libass players do
 *   /site/spa?ep=3               single-page site whose "Next episode" button swaps episodes without reloading
 *   /site/preroll?ep=3           embed plays a 15 s ad before the episode
 *   /site/multi?ep=3             a muted 15 s preview video next to the main player
 *   /site/title?t=…              video page with a custom <title>
 *   /site/session?ep=3           video in the page; its English file at /media/en_session.vtt needs the site's session cookie
 *
 * Usage: node test/serve.mjs  (or import { startServer })
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { clipEnglishVtt } from './harness/jimaku-mock.ts';
import { createServer } from 'node:http';

const SITE_PORT = 8701;
const EMBED_PORT = 8702;
export const SITE = `http://127.0.0.1:${SITE_PORT}`;
export const EMBED = `http://localhost:${EMBED_PORT}`;

const media = fileURLToPath(new URL('./media/', import.meta.url));

const CDN = {
	videojs: ['https://cdn.jsdelivr.net/npm/video.js@8.23.4/dist/video.min.js', 'https://cdn.jsdelivr.net/npm/video.js@8.23.4/dist/video-js.min.css'],
	plyr: ['https://cdn.jsdelivr.net/npm/plyr@3.8.5/dist/plyr.polyfilled.min.js', 'https://cdn.jsdelivr.net/npm/plyr@3.8.5/dist/plyr.css'],
	artplayer: ['https://cdn.jsdelivr.net/npm/artplayer@5.4.0/dist/artplayer.js'],
	hls: ['https://cdn.jsdelivr.net/npm/hls.js@1.7.4/dist/hls.min.js'],
};

const page = (title, body, head = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title}</title><meta property="og:site_name" content="FixtureAnime">${head}
<style>body{margin:0;background:#111;color:#eee;font:16px sans-serif}main{max-width:1000px;margin:auto;padding:12px}
.player{position:relative;width:100%;aspect-ratio:16/9;background:#000}.player video{width:100%;height:100%;display:block}
iframe{width:100%;aspect-ratio:16/9;border:0;display:block}button{font-size:16px;padding:8px 14px;margin:6px 4px}</style>
</head><body><main>${body}</main></body></html>`;

const episodeTitle = (ep) => `Watch Sousou no Frieren Episode ${ep} English Sub | FixtureAnime`;

function embedUrl(query) {
	const params = new URLSearchParams(query);
	return `${EMBED}/embed?${params}`;
}

/** The embedded player page; `fs` decides whether its fullscreen button targets the container or the <video>. */
function embed(query) {
	const player = query.get('player') ?? 'native';
	const fullscreenTarget = query.get('fs') ?? 'container';
	const track = query.get('track') ? `<track kind="subtitles" srclang="en" label="English" src="/media/en.vtt" default>` : '';
	const source = query.get('src') ?? '/media/clip.mp4';
	const preroll = query.get('preroll');

	const nativeVideo = `<div class="player" id="player"><video id="video" controls muted playsinline crossorigin="anonymous" src="${source}">${track}</video>
<button id="fs" style="position:absolute;right:8px;bottom:40px;z-index:5">⛶</button></div>`;
	const fullscreenScript = `<script>
document.getElementById('fs')?.addEventListener('click', () => {
	const target = ${fullscreenTarget === 'video' ? "document.getElementById('video')" : "document.getElementById('player')"};
	if (document.fullscreenElement) document.exitFullscreen(); else target.requestFullscreen();
});
</script>`;

	if (player === 'native' && preroll) {
		return page('Player', `<div class="player" id="player"><video id="video" muted playsinline autoplay src="/media/ad.mp4"></video></div>
<script>const v=document.getElementById('video');v.addEventListener('ended',()=>{v.src='${source}';v.controls=true;v.play()},{once:true});</script>`);
	}
	const signsScript = query.get('signs') ? `<script>fetch('/media/en_signs.vtt'); setTimeout(() => fetch('/media/en.vtt'), 5000);</script>` : '';
	if (player === 'native') return page('Player', nativeVideo + fullscreenScript + signsScript);
	if (player === 'hls') {
		return page('Player', `<div class="player" id="player"><video id="video" controls muted playsinline>${track}</video>
<button id="fs" style="position:absolute;right:8px;bottom:40px;z-index:5">⛶</button></div>
<script src="${CDN.hls[0]}"></script>
<script>const v=document.getElementById('video');if(Hls.isSupported()){const h=new Hls();h.loadSource('/media/clip.m3u8');h.attachMedia(v)}else v.src='/media/clip.m3u8';</script>${fullscreenScript}`);
	}
	if (player === 'videojs') {
		return page('Player', `<video id="video" class="video-js vjs-16-9" controls muted playsinline preload="auto" crossorigin="anonymous"><source src="${source}" type="video/mp4">${track}</video>
<script src="${CDN.videojs[0]}"></script><script>window.player = videojs('video', { fluid: true });</script>`, `<link rel="stylesheet" href="${CDN.videojs[1]}">`);
	}
	if (player === 'plyr') {
		return page('Player', `<video id="video" controls muted playsinline crossorigin="anonymous" src="${source}">${track}</video>
<script src="${CDN.plyr[0]}"></script><script>window.player = new Plyr('#video', { muted: true });</script>`, `<link rel="stylesheet" href="${CDN.plyr[1]}">`);
	}
	if (player === 'artplayer' && query.get('blob')) {
		// as anihoshi does: the player fetches the file under a URL AniSub can't recognise, then hands ArtPlayer a blob
		return page('Player', `<div id="art" style="width:100%;aspect-ratio:16/9"></div>
<script src="${CDN.artplayer[0]}"></script><script>
fetch('/media/subtitle?id=1').then((response) => response.blob()).then((blob) => {
	window.art = new Artplayer({ container: '#art', url: '${source}', muted: true, fullscreen: true, setting: true,
		subtitle: { url: URL.createObjectURL(blob), type: 'vtt', name: 'English' } });
});
</script>`);
	}
	if (player === 'artplayer') {
		return page('Player', `<div id="art" style="width:100%;aspect-ratio:16/9"></div>
<script src="${CDN.artplayer[0]}"></script><script>window.art = new Artplayer({ container: '#art', url: '${source}', muted: true, fullscreen: true, setting: true${query.get('track') ? ", subtitle: { url: '/media/en.vtt', type: 'vtt' }" : ''} });</script>`);
	}
	return page('Player', `unknown player ${player}`);
}

function site(path, query) {
	const ep = Number(query.get('ep') ?? 3);
	const embedQuery = new URLSearchParams(query);
	embedQuery.delete('ep');

	if (path === '/site/bare') {
		return page(episodeTitle(ep), `<h1>Sousou no Frieren Episode ${ep}</h1><div class="player" id="player"><video id="video" controls muted playsinline src="/media/clip.mp4"></video>
<button id="fs" style="position:absolute;right:8px;bottom:40px;z-index:5">⛶</button></div>
<script>document.getElementById('fs').onclick=()=>document.getElementById('${query.get('fs') === 'video' ? 'video' : 'player'}').requestFullscreen()</script>`);
	}
	if (path === '/site/session') {
		// like a site behind a login or a Cloudflare check: its own subtitle file needs the session cookie
		return page(episodeTitle(ep), `<h1>Sousou no Frieren Episode ${ep}</h1><div class="player" id="player"><video id="video" controls muted playsinline src="/media/clip.mp4"></video></div>
<script>document.cookie = 'session=ok; path=/'; fetch('/media/en_session.vtt');</script>`);
	}
	if (path === '/site/title') {
		return page(query.get('t') ?? '', `<div class="player"><video id="video" controls muted playsinline src="/media/clip.mp4"></video></div>`);
	}
	if (path === '/site/iframe' || path === '/site/preroll') {
		if (path === '/site/preroll') embedQuery.set('preroll', '1');
		return page(episodeTitle(ep), `<h1>Sousou no Frieren</h1><iframe id="embed" allow="fullscreen; autoplay" allowfullscreen src="${embedUrl(embedQuery)}"></iframe>
<ul class="episodes">${[1, 2, 3, 4, 5].map((n) => `<li class="${n === ep ? 'active' : ''}"><a href="?ep=${n}">${n}</a></li>`).join('')}</ul>`);
	}
	if (path === '/site/multi') {
		return page(episodeTitle(ep), `<h1>Sousou no Frieren</h1><video id="preview" muted autoplay loop playsinline width="240" src="/media/ad.mp4"></video>
<iframe id="embed" allow="fullscreen" allowfullscreen src="${embedUrl(embedQuery)}"></iframe>`);
	}
	if (path === '/site/spa') {
		return page(episodeTitle(ep), `<h1 id="heading">Sousou no Frieren Episode ${ep}</h1><iframe id="embed" allow="fullscreen" allowfullscreen src="${embedUrl(embedQuery)}"></iframe>
<button id="next">Next episode</button>
<script>
let ep = ${ep};
document.getElementById('next').onclick = () => {
	ep++;
	history.pushState({}, '', '?ep=' + ep);
	document.title = ${JSON.stringify(episodeTitle('__EP__'))}.replace('__EP__', ep);
	document.getElementById('heading').textContent = 'Sousou no Frieren Episode ' + ep;
	document.getElementById('embed').src = ${JSON.stringify(embedUrl(embedQuery))} + '&episode=' + ep;
};
</script>`);
	}
	return undefined;
}

const TYPES = { '.mp4': 'video/mp4', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.vtt': 'text/vtt' };

function serveMedia(name, request, response) {
	if (name === 'en_signs.vtt') {
		response.writeHead(200, { 'content-type': 'text/vtt', 'access-control-allow-origin': '*' });
		return response.end('WEBVTT\n\n00:00:00.000 --> 00:00:20.000\nSIGN: Station\n');
	}
	if (name === 'en_session.vtt') {
		const hasSession = /(?:^|;\s*)session=ok(?:;|$)/.test(request.headers.cookie ?? '');
		response.writeHead(hasSession ? 200 : 403, { 'content-type': 'text/vtt' });
		return response.end(hasSession ? englishVtt : 'no session');
	}
	if (name === 'en.vtt' || name === 'subtitle') {
		response.writeHead(200, { 'content-type': 'text/vtt', 'access-control-allow-origin': '*' });
		return response.end(englishVtt);
	}
	const path = media + name.replace(/[^\w.-]/g, '');
	if (!existsSync(path)) {
		response.writeHead(404);
		return response.end();
	}

	// byte ranges, so the browser can seek
	const size = statSync(path).size;
	const type = TYPES[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream';
	const range = /bytes=(\d*)-(\d*)/.exec(request.headers.range ?? '');
	const headers = { 'content-type': type, 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' };
	if (!range) {
		response.writeHead(200, { ...headers, 'content-length': size });
		return createReadStream(path).pipe(response);
	}
	const start = range[1] ? Number(range[1]) : 0;
	const end = range[2] ? Number(range[2]) : size - 1;
	response.writeHead(206, { ...headers, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}` });
	createReadStream(path, { start, end }).pipe(response);
}

let englishVtt = clipEnglishVtt(2000);

/** Start both ports; `vtt` is the English track served at /media/en.vtt. */
export async function startServer({ vtt } = {}) {
	if (vtt) englishVtt = vtt;
	const handler = (request, response) => {
		const url = new URL(request.url, 'http://x');
		if (url.pathname.startsWith('/media/')) return serveMedia(url.pathname.slice(7), request, response);
		const html = url.pathname === '/embed' ? embed(url.searchParams) : site(url.pathname, url.searchParams);
		if (!html) {
			response.writeHead(404);
			return response.end('not found');
		}
		response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
		response.end(html);
	};
	const servers = [createServer(handler), createServer(handler)];
	await Promise.all([
		new Promise((resolve) => servers[0].listen(SITE_PORT, resolve)),
		new Promise((resolve) => servers[1].listen(EMBED_PORT, resolve)),
	]);
	return () => Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('serve.mjs')) {
	await startServer();
	console.log(`fixture site on ${SITE}/site/iframe?player=native&ep=3 (embeds from ${EMBED})`);
}
