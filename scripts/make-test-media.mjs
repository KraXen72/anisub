/**
 * Generate the test clips in test/media with ffmpeg: a 3-minute clip with a running timestamp (MP4 + HLS)
 * and a 15-second red "ad". Usage: node scripts/make-test-media.mjs
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const media = fileURLToPath(new URL('../test/media/', import.meta.url));
mkdirSync(media, { recursive: true });

// drawtext needs an explicit font where fontconfig isn't set up (Windows)
const windowsFont = 'C\\:/Windows/Fonts/arial.ttf';
const font = process.platform === 'win32' ? `fontfile=${windowsFont}:` : '';

function ffmpeg(args) {
	const result = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { cwd: media, stdio: 'inherit' });
	if (result.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}`);
}

if (!existsSync(`${media}clip.mp4`)) {
	ffmpeg([
		'-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=10:duration=180',
		'-vf', `drawtext=${font}text='%{pts\\:hms}':fontsize=40:fontcolor=white:box=1:boxcolor=black@0.6:x=(w-tw)/2:y=h-60`,
		'-c:v', 'libx264', '-preset', 'veryfast', '-crf', '35', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'clip.mp4',
	]); // fmt: skip
}
if (!existsSync(`${media}clip.m3u8`)) {
	ffmpeg(['-i', 'clip.mp4', '-c', 'copy', '-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod', 'clip.m3u8']);
}
if (!existsSync(`${media}ad.mp4`)) {
	ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:size=640x360:rate=10:duration=15', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '40', '-pix_fmt', 'yuv420p', 'ad.mp4']);
}
console.log(`test media ready in ${media}`);
