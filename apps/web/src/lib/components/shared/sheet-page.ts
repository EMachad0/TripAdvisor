// What the place sheet's iframe holds: the card's page, nothing yet, or something that is not it (the browser's own
// error page, the offline page, a server error). An iframe fires `load` for all of them and never `error`.
export type FrameState = 'waiting' | 'ready' | 'failed';

/** The stylesheet every platform page links (place, area, "doesn't exist any more"); error pages do not. */
const PAGE_STYLES = '/assets/atr.css';

/** The parts of an iframe this reads (tests pass their own). */
export interface FrameLike {
	readonly contentDocument: Document | null;
}

/**
 * `loaded`: the iframe has fired its load event. Before that a page counts as ready as soon as its text and its
 * stylesheet are there: on a dying link the photos, or even place.js, may never arrive.
 */
export function frameState(frame: FrameLike, loaded: boolean): FrameState {
	const doc = frame.contentDocument;
	// The browser's error page is another origin, so its document is out of reach.
	if (doc === null) return 'failed';
	const url = new URL(doc.URL);
	// The empty document an iframe starts with says nothing about the page.
	if (url.protocol === 'about:') return 'waiting';
	// Signed out meanwhile: the sign-in form, which leads back to the page.
	if (!/^\/(place|area)\//.test(url.pathname)) return loaded ? 'ready' : 'waiting';
	const parsed = doc.readyState !== 'loading';
	if (doc.querySelector(`link[href="${PAGE_STYLES}"]`) === null)
		return parsed ? 'failed' : 'waiting';
	if (loaded) return 'ready';
	const styled = [...doc.styleSheets].some((s) => s.href?.endsWith(PAGE_STYLES) === true);
	return parsed && styled ? 'ready' : 'waiting';
}
