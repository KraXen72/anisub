// Ads and previews are short; episodes are not.
const MIN_DURATION_SECONDS = 60;

const isEpisodeVideo = (video: HTMLVideoElement) =>
	(video.duration > MIN_DURATION_SECONDS || video.duration === Infinity) && video.isConnected;

/** The video to subtitle: the largest episode-length video, preferring one that is playing. */
export function findMainVideo(doc: Document = document): HTMLVideoElement | undefined {
	const candidates = [...doc.querySelectorAll('video')].filter(isEpisodeVideo);
	const area = (video: HTMLVideoElement) => video.clientWidth * video.clientHeight;
	const playingFirst = (video: HTMLVideoElement) => (video.paused ? 0 : 1);
	return candidates.sort((a, b) => playingFirst(b) - playingFirst(a) || area(b) - area(a))[0];
}

/**
 * Call `onVideo` when an episode-length video shows up or a different one becomes the main video.
 *
 * Media events don't bubble, but they do pass through the capture phase of the document,
 * so one capturing listener sees every video's metadata load without observing DOM mutations.
 */
export function watchForVideo(onVideo: (video: HTMLVideoElement) => void, doc: Document = document): () => void {
	let current: HTMLVideoElement | undefined;
	const check = () => {
		const video = findMainVideo(doc);
		if (!video || video === current) return;
		current = video;
		onVideo(video);
	};

	const events = ['loadedmetadata', 'durationchange', 'play'];
	for (const type of events) doc.addEventListener(type, check, true);
	check();
	return () => {
		for (const type of events) doc.removeEventListener(type, check, true);
	};
}
