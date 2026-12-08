/** Run once <html> exists: scripts that start at document start can run before the parser creates it. */
export function withRootElement(callback: (root: HTMLElement) => void) {
	if (document.documentElement) {
		callback(document.documentElement);
		return;
	}
	const observer = new MutationObserver(() => {
		if (!document.documentElement) return;
		observer.disconnect();
		callback(document.documentElement);
	});
	observer.observe(document, { childList: true });
}

/** Add CSS to the document as early as possible, even before <head> exists. */
export function addStyle(css: string) {
	const style = document.createElement('style');
	style.textContent = css;
	withRootElement((root) => (document.head ?? root).append(style));
}
