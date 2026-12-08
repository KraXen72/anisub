/**
 * Turn subtitle file bytes into text.
 * Handles UTF-8 (with or without BOM), UTF-16 (with or without BOM), Shift-JIS and EUC-JP.
 */
export function decodeSubtitle(bytes: Uint8Array): string {
	const bomEncoding = encodingFromBom(bytes);
	if (bomEncoding) return new TextDecoder(bomEncoding).decode(bytes);

	const utf16 = guessBomlessUtf16(bytes);
	if (utf16) return new TextDecoder(utf16).decode(bytes);

	// UTF-8 is strict enough that Japanese legacy encodings almost never decode as valid UTF-8.
	// EUC-JP goes before Shift-JIS: its kana bytes are valid Shift-JIS half-width katakana, while
	// Shift-JIS kana (0x82 lead bytes) are invalid EUC-JP.
	for (const encoding of ['utf-8', 'euc-jp', 'shift_jis']) {
		try {
			return new TextDecoder(encoding, { fatal: true }).decode(bytes);
		} catch {
			// try the next encoding
		}
	}
	return new TextDecoder('utf-8').decode(bytes);
}

function encodingFromBom(bytes: Uint8Array): string | null {
	if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
	if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
	if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
	return null;
}

/** Subtitle text is mostly ASCII digits and punctuation, so UTF-16 shows up as many zero bytes on one side. */
function guessBomlessUtf16(bytes: Uint8Array): string | null {
	const sampleLength = Math.min(bytes.length, 4000) & ~1;
	if (sampleLength < 8) return null;

	let zerosAtEven = 0;
	let zerosAtOdd = 0;
	for (let i = 0; i < sampleLength; i += 2) {
		if (bytes[i] === 0) zerosAtEven++;
		if (bytes[i + 1] === 0) zerosAtOdd++;
	}

	const pairs = sampleLength / 2;
	if (zerosAtOdd / pairs > 0.3 && zerosAtEven / pairs < 0.05) return 'utf-16le';
	if (zerosAtEven / pairs > 0.3 && zerosAtOdd / pairs < 0.05) return 'utf-16be';
	return null;
}
