// BitChord: the renderer writes styles every frame for every moving syllable,
// letter and dot - gradient wipe, glow, spring transform and scale. A write
// that changes nothing still dirties style and repaints the element, so
// writes are cached per element and the paint-bound values are quantized to
// steps the eye can't see. Fewer invalidations is less main-thread work per
// frame, which is what "smooth" actually costs.

const caches = new WeakMap<HTMLElement, Map<string, string>>();

/** Rounds [value] to a multiple of [step], so a slow sweep reuses its last write. */
export function quantize(value: number, step: number): number {
	return Math.round(value / step) * step;
}

/** Sets a style property only when it actually changed since the last call. */
export function setStyle(element: HTMLElement, property: string, value: string): void {
	let cache = caches.get(element);
	if (!cache) {
		cache = new Map();
		caches.set(element, cache);
	}
	if (cache.get(property) === value) return;
	cache.set(property, value);
	if (property.startsWith('--')) {
		element.style.setProperty(property, value);
	} else {
		(element.style as unknown as Record<string, string>)[property] = value;
	}
}
