// For each frame: its videos as [duration, time, paused, text tracks], whether AniSub's overlay is there, and what it shows.
// Run: playwright-cli -s=brave run-code --filename=scripts/brave/state.js
async (page) =>
	Promise.all(
		page.frames().map(async (frame) => [
			frame.url().slice(0, 90),
			await frame
				.evaluate(() => ({
					videos: [...document.querySelectorAll('video')].map((video) => [Math.round(video.duration), Math.round(video.currentTime), video.paused, video.textTracks.length]),
					overlay: !!document.querySelector('.anisub-root'),
					status: document.querySelector('.anisub-status')?.textContent,
					japanese: document.querySelector('.anisub-line')?.textContent,
					english: document.querySelector('.anisub-english')?.textContent,
				}))
				.catch((error) => String(error).slice(0, 80)),
		]),
	);
