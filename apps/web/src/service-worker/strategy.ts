// What the service worker does with each request (pure, tested in strategy.test.ts). Plan section 11.1.

/** Cache names. A precache per build version; pages and runtime responses outlive versions. */
export const PRECACHE_PREFIX = 'precache-';
export const PAGES_CACHE = 'pages';
export const RUNTIME_CACHE = 'runtime';
/** Older builds whose precache is kept, so a page saved under an older build still finds its scripts offline. */
export const KEEP_VERSIONS = 3;
/** Media, maps and other runtime responses kept at most (oldest dropped first). */
export const RUNTIME_MAX_ENTRIES = 400;
/** How long a page or media request waits for the network before a saved copy answers (lie-fi on the road). */
export const NETWORK_TIMEOUT_MS = 5000;
/** Header the worker adds to a saved page: the build it belongs to. */
export const VERSION_HEADER = 'x-atr-sw-version';

/**
 * The offline copy (Prep → Offline): every screen, place and area page, photo and map, saved on purpose by the
 * download in #lib/offline/download.svelte.ts. Never trimmed and kept across builds; cleared on sign-out.
 */
export const OFFLINE_CACHE = 'offline';
/** The download's own requests carry this header: the worker lets them through (no second copy in `runtime`). */
export const BYPASS_HEADER = 'x-atr-offline';
/** Header on a saved photo: the width it was saved at. */
export const WIDTH_HEADER = 'x-atr-width';
/** Where the offline copy keeps its record (OfflineMeta, JSON) inside OFFLINE_CACHE. */
export const OFFLINE_META_PATH = '/__offline/meta.json';

/** The record of the offline copy. */
export interface OfflineMeta {
	/** The app build the pages were saved under: its precache is kept while the copy exists. */
	version: string;
	/** The content version (ContentPayload.version) the copy holds. */
	content: string;
	/** ISO time the download finished (or stopped). */
	savedAt: string;
	/** False when the download was stopped, some files failed or photos wait for Wi-Fi. */
	complete: boolean;
	/** The saved pages, in the manifest's order (the app screens first). */
	pages: string[];
	/** Files saved (pages, photos, maps, styles). */
	saved: number;
	/** Files that could not be saved. */
	failed: number;
	/** Photos left for Wi-Fi (an automatic update on mobile data). */
	waiting: number;
}

export type Strategy =
	/** Not handled: the browser goes to the network as if there were no worker. */
	| 'skip'
	/** In this build's precache: cache first. */
	| 'precache'
	/** A hashed build file, maybe of an older build: any cache, else network. */
	| 'immutable'
	/** A page navigation or its `__data.json`: network first, saved copy offline. */
	| 'page'
	/** Media, maps, content pages and the rest: network first with a saved copy. */
	| 'runtime';

export interface RequestFacts {
	url: URL;
	method: string;
	/** `navigate` for a page load. */
	mode: string;
	/** A Range request (video seeking): never cached. */
	range: boolean;
	/** Sent by the offline download (BYPASS_HEADER): straight to the network. */
	bypass?: boolean;
}

/**
 * Paths never answered from a cache: sign-in, sign-out, health and ops endpoints, the deploy check, and the city map's
 * tiles (/tiles: one pan asks for dozens; in the 400-entry runtime cache they would push out the saved media, maps and
 * content pages. The server keeps every tile and the browser's HTTP cache holds them a week).
 */
const NEVER = ['/api', '/login', '/logout', '/healthz', '/ops', '/_app/version.json', '/tiles'];

/** `/login`, `/login/__data.json` and `/api/auth/x` match; `/loginx` does not. */
const under = (path: string, p: string): boolean => path === p || path.startsWith(`${p}/`);

export function isDataRequest(url: URL): boolean {
	return url.pathname.endsWith('/__data.json') || url.pathname === '/__data.json';
}

export function strategyOf(
	req: RequestFacts,
	origin: string,
	precached: ReadonlySet<string>,
): Strategy {
	if (req.method !== 'GET' || req.range || req.bypass === true || req.url.origin !== origin)
		return 'skip';
	const path = req.url.pathname;
	if (NEVER.some((p) => under(path, p))) return 'skip';
	if (precached.has(path)) return 'precache';
	if (path.startsWith('/_app/immutable/')) return 'immutable';
	if (req.mode === 'navigate' || isDataRequest(req.url)) return 'page';
	return 'runtime';
}

/** Whether a network answer may be saved: a plain same-origin 200 that was not redirected (to /login, say). */
export function cacheable(res: {
	ok: boolean;
	status: number;
	redirected: boolean;
	type: string;
}): boolean {
	return res.ok && res.status === 200 && !res.redirected && res.type === 'basic';
}

/**
 * The precache names to keep: the current one plus the newest others, up to KEEP_VERSIONS in all. `names` is in
 * creation order (CacheStorage.keys()).
 */
export function precachesToKeep(
	names: readonly string[],
	current: string,
	keep = KEEP_VERSIONS,
	pinned: readonly string[] = [],
): string[] {
	const others = names.filter((n) => n.startsWith(PRECACHE_PREFIX) && n !== current);
	const newest = others.slice(Math.max(0, others.length - (keep - 1)));
	// A pinned build (the one the offline copy was saved under) stays however many builds came after it.
	const held = others.filter((n) => pinned.includes(n) && !newest.includes(n));
	return [...held, ...newest, current];
}

export const versionOfCache = (name: string): string => name.slice(PRECACHE_PREFIX.length);

/** Saved page paths worth listing on the offline page (navigations, not data). */
export function savedPagePaths(urls: readonly string[]): string[] {
	const paths = new Set<string>();
	for (const u of urls) {
		const url = new URL(u);
		if (isDataRequest(url)) continue;
		paths.add(url.pathname + url.search);
	}
	return [...paths].sort();
}

const escapeHtml = (s: string): string =>
	s.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`);

/** The page shown for a navigation with no network and no saved copy. */
export function offlineHtml(saved: readonly string[]): string {
	const list =
		saved.length === 0
			? '<p>No pages are saved on this device yet. Open them once while online.</p>'
			: `<p>Saved on this device:</p><ul>${saved
					.map((p) => `<li><a href="${escapeHtml(p)}">${escapeHtml(p)}</a></li>`)
					.join('')}</ul>`;
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Offline · Asia Trip</title><style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:2rem auto;padding:0 1rem;line-height:1.5}a{color:inherit}</style></head><body><h1>You are offline</h1><p>This page is not saved on this device.</p>${list}<p><a href="">Try again</a></p></body></html>`;
}

/** `/media/<id>/<name>-<w>.webp` and `/area-media/<country>/<name>-<w>.webp`: a photo in one of its widths. */
const SIZED_PHOTO = /^(\/(?:media|area-media)\/[^/]+\/.+)-(\d+)\.webp$/;

/** The width a photo URL asks for, or null when it is not a sized photo. */
export function requestedWidth(url: URL): number | null {
	const m = SIZED_PHOTO.exec(url.pathname);
	return m?.[2] === undefined ? null : Number(m[2]);
}

/**
 * The key a response is kept under in OFFLINE_CACHE (a path, resolved against the origin). One copy of each photo
 * answers every width it is asked in, so a photo's width is dropped; so is the query (`?v=` on route maps, the
 * `x-sveltekit-invalidated` of data requests), except `?embed=1` on a place or area page (the sheet's variant).
 */
export function offlineKey(url: URL): string {
	const photo = SIZED_PHOTO.exec(url.pathname);
	if (photo?.[1] !== undefined) return `${photo[1]}.webp`;
	const embedded =
		/^\/(place|area)\/[^/]+$/.test(url.pathname) && url.searchParams.get('embed') === '1';
	return embedded ? `${url.pathname}?embed=1` : url.pathname;
}

/**
 * Where a page that is not saved goes while offline: its nearest saved ancestor (`/today/2027-01-30` → `/today`,
 * `/places/answers/<id>` → `/places/answers`), or the first saved page under it (`/trip` → `/trip/itinerary`).
 * Never `/` and never itself: a place that is not saved shows the offline page instead of the home screen.
 */
export function fallbackPath(path: string, saved: readonly string[]): string | null {
	const set = new Set(saved);
	const under = saved.find((p) => p.startsWith(`${path}/`));
	if (under !== undefined) return under;
	let p = path.replace(/\/+$/, '');
	for (;;) {
		const cut = p.lastIndexOf('/');
		if (cut <= 0) return null;
		p = p.slice(0, cut);
		if (set.has(p)) return p;
	}
}
