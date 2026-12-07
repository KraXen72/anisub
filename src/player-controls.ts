// an element counts as part of the control bar when it spans at least this share of the video's width,
// reaches into this share at the bottom, and starts below this share from the top (taller ones cover the video)
const MIN_WIDTH_SHARE = 0.5;
const BOTTOM_SHARE = 0.15;
const MIN_TOP_SHARE = 0.3;

/**
 * The top edge of the player's visible control bar in viewport px, or undefined when none is visible.
 *
 * Players draw their seek bar and buttons as wide elements along the bottom of the player, so this looks for
 * visible, wide elements there. Some mobile layouts stack two rows of controls, about half the video's height.
 */
export function controlsTop(video: HTMLVideoElement, box: DOMRect, ignore: Element): number | undefined {
	let top: number | undefined;
	for (const element of playerElement(video, box).querySelectorAll('*')) {
		if (element === video || ignore.contains(element)) continue;

		const rect = element.getBoundingClientRect();
		if (!liesAlongBottom(rect, box)) continue;
		if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;

		top = Math.min(top ?? rect.top, rect.top);
	}
	return top;
}

/** The outermost ancestor of the video that is no larger than the video: the player, with its controls inside. */
function playerElement(video: HTMLVideoElement, box: DOMRect): Element {
	let player: Element = video;
	for (let parent = video.parentElement; parent; parent = parent.parentElement) {
		const rect = parent.getBoundingClientRect();
		if (rect.width > box.width + 2 || rect.height > box.height + 2) break;
		player = parent;
	}
	return player;
}

function liesAlongBottom(rect: DOMRect, box: DOMRect): boolean {
	const wide = rect.width >= box.width * MIN_WIDTH_SHARE;
	const insideSideways = rect.left >= box.left - 2 && rect.right <= box.right + 2;
	const reachesBottom = rect.bottom >= box.bottom - box.height * BOTTOM_SHARE;
	const startsLow = rect.top >= box.top + box.height * MIN_TOP_SHARE;
	return wide && insideSideways && reachesBottom && startsLow && rect.height > 0;
}
