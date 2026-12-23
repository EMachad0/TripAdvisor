// How long the screen waits before it says the connection is the problem.

/** Something the traveler waits for (a page, a map, the sign-in) is called slow after this long. */
export const SLOW_MS = 4000;

interface Watched {
	onseen: () => void;
	onslow: () => void;
	timer: ReturnType<typeof setTimeout> | undefined;
}

const watched = new WeakMap<Element, Watched>();
let observer: IntersectionObserver | null = null;

/** One observer for every photo on the page: Places alone has hundreds. */
function sharedObserver(): IntersectionObserver {
	observer ??= new IntersectionObserver((entries) => {
		for (const e of entries) {
			const w = watched.get(e.target);
			if (w === undefined) continue;
			clearTimeout(w.timer);
			w.timer = e.isIntersecting ? setTimeout(w.onslow, SLOW_MS) : undefined;
			if (e.isIntersecting) w.onseen();
		}
	});
	return observer;
}

/**
 * Calls `onseen` when `el` comes on screen and `onslow` once it has been there for SLOW_MS: a lazy photo further down
 * has not started to load, so its wait has not started either. Returns the way to stop watching.
 */
export function watchWait(el: Element, onseen: () => void, onslow: () => void): () => void {
	const o = sharedObserver();
	const w: Watched = { onseen, onslow, timer: undefined };
	watched.set(el, w);
	o.observe(el);
	return () => {
		clearTimeout(w.timer);
		watched.delete(el);
		o.unobserve(el);
	};
}
