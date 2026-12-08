<#
.SYNOPSIS
In the Brave started by launch.ps1: optionally open an episode page and click the site's poster, then seek the
episode video, play it muted and print what AniSub shows every 2 seconds next to the site's own active cues.

.EXAMPLE
pwsh scripts/brave/play.ps1 -Url https://anikoto.cz/watch/sakamoto-days-sfdxz/ep-2 -Click '#player .play' -Seek 300
pwsh scripts/brave/play.ps1 -Seek 600 -Samples 10
#>
param(
	# page to open; without it, the current page is used
	[string]$Url,
	# CSS selector of a poster or play button to click before the video exists
	[string]$Click,
	[int]$Seek = 300,
	# how many 2-second samples to print
	[int]$Samples = 4
)
$ErrorActionPreference = 'Stop'
$options = @{ url = $Url; click = $Click; seek = $Seek; samples = $Samples } | ConvertTo-Json -Compress

$code = @'
async (page) => {
	const options = OPTIONS;
	if (options.url) {
		await page.goto(options.url, { waitUntil: 'domcontentloaded' });
		await page.waitForTimeout(3000);
	}
	if (options.click) await page.locator(options.click).first().click({ timeout: 10000 }).catch(() => {});

	const hasEpisode = () => [...document.querySelectorAll('video')].some((video) => video.duration > 60);
	// a frame that is still loading can leave evaluate() waiting for a long time
	const timeLimit = () => new Promise((resolve) => setTimeout(() => resolve(false), 2000));
	let frame;
	for (let attempt = 0; attempt < 30 && !frame; attempt++) {
		for (const candidate of page.frames()) {
			const found = await Promise.race([candidate.evaluate(hasEpisode).catch(() => false), timeLimit()]);
			if (found) frame = candidate;
		}
		if (!frame) await page.waitForTimeout(1000);
	}
	if (!frame) return 'no episode video in any frame';

	await frame.evaluate((seconds) => {
		const video = [...document.querySelectorAll('video')].find((candidate) => candidate.duration > 60);
		video.muted = true;
		video.currentTime = seconds;
		void video.play();
	}, options.seek);

	const samples = [frame.url()];
	for (let sample = 0; sample < options.samples; sample++) {
		await page.waitForTimeout(2000);
		samples.push(await frame.evaluate(() => {
			const video = [...document.querySelectorAll('video')].find((candidate) => candidate.duration > 60);
			const siteCues = [...video.textTracks].flatMap((track) => [...(track.activeCues ?? [])].map((cue) => cue.text));
			return {
				time: Math.round(video.currentTime),
				status: document.querySelector('.anisub-status')?.textContent || undefined,
				japanese: document.querySelector('.anisub-line')?.textContent,
				english: [...document.querySelectorAll('.anisub-english')].map((row) => row.textContent).join(' / ') || undefined,
				site: siteCues.join(' / ') || undefined,
			};
		}));
	}
	return samples;
}
'@.Replace('OPTIONS', $options)

$file = Join-Path ([IO.Path]::GetTempPath()) 'anisub-brave-play.js'
Set-Content -Path $file -Value $code
playwright-cli -s=brave run-code --filename=$file
