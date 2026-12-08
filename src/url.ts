/** Decode a URL component, or return it unchanged when it holds a stray `%` that isn't an escape. */
export function safeDecodeUri(component: string): string {
	try {
		return decodeURIComponent(component);
	} catch {
		return component;
	}
}
