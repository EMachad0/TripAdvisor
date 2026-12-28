// What the service worker does with each request (pure, tested in strategy.test.ts). docs/DECISIONS.md, "App shell".

/** Cache names. A precache per build version; pages and runtime responses outlive versions. */
export const PRECACHE_PREFIX = 'precache-';
/** Place and area pages saved by opening them. */
export const PAGES_CACHE = 'pages';
export const RUNTIME_CACHE = 'runtime';
/** Older builds whose precache is kept, so a tab still running one finds the scripts it has not loaded yet. */
export const KEEP_VERSIONS = 3;
/** Media, maps and other runtime responses kept at most (oldest dropped first). */
export const RUNTIME_MAX_ENTRIES = 400;
/** The page that answers every app screen (routes/app-shell), saved in the precache with the build. */
export const SHELL_PATH = '/app-shell';
/** A page nobody saved: give up once nothing arrives for this long, and say so. */
export const PAGE_IDLE_MS = 15_000;
/** Header the offline download adds to a saved page: the build it was saved under. */
export const VERSION_HEADER = 'x-atr-sw-version';

/**
 * The offline copy (Prep → Offline): every place and area page, photo and map, saved on purpose by the download in
 * #lib/offline/download.svelte.ts. Never trimmed and kept across builds; cleared on sign-out.
 */
export const OFFLINE_CACHE = 'offline';
/** The download's own requests carry this header: the worker lets them through (no second copy in `runtime`). */
export const BYPASS_HEADER = 'x-atr-offline';
/** Header on a saved photo: the width it was saved at. */
export const WIDTH_HEADER = 'x-atr-width';
/**
 * Header that says which bytes a saved answer holds: the server puts it on place and area pages (a hash of the HTML),
 * the download on every other file whose name does not change with its contents. GET /api/offline lists the same tags.
 */
export const TAG_HEADER = 'x-atr-tag';
/** The worker says here that somebody waits for the network ({@link WaitNote}); the automatic update then steps back. */
export const WAITING_CHANNEL = 'atr-waiting';
export interface WaitNote {
	id: string;
	waiting: boolean;
}
/** Where the offline copy keeps its record (OfflineMeta, JSON) inside OFFLINE_CACHE. */
export const OFFLINE_META_PATH = '/__offline/meta.json';

/** The shape of OfflineMeta. Raise it when an older build could not read the record, or this one an older record. */
export const OFFLINE_FORMAT = 1;

/** A file the server did not give (404, or an error again and again). */
export interface Miss {
	/** The tag asked for: with another one it is another file, and asked for at once. */
	tag?: string;
	/** Times asked. */
	n: number;
	/** The server is known not to have it: it no longer keeps the copy out of date. */
	settled: boolean;
	/** ISO time from which it is worth asking again. */
	next: string;
}

/** The record of the offline copy. Fields with `?` are missing in records of older builds. */
export interface OfflineMeta {
	/** OFFLINE_FORMAT of the build that wrote it; none means 1. */
	format?: number;
	/** The app build the pages were saved under. */
	version: string;
	/** The content version (ContentPayload.version) the copy holds. */
	content: string;
	/** ISO time the download finished (or stopped). */
	savedAt: string;
	/** False when the download was stopped, some files failed or photos wait for Wi-Fi. */
	complete: boolean;
	/** The saved pages, in the manifest's order. */
	pages: string[];
	/** Files saved (pages, photos, maps, styles). */
	saved: number;
	/** Files that could not be saved. */
	failed: number;
	/** Photos left for Wi-Fi (an automatic update on mobile data). */
	waiting: number;
	/** The ETag of the manifest a complete copy was made from. */
	etag?: string;
	/** ISO time the manifest was last compared. */
	checkedAt?: string;
	/** Files the server does not give, by key. */
	missing?: Record<string, Miss>;
	/** The phone has no room for the rest: about how many bytes are left out, and when that was found. */
	noRoom?: { bytes: number; at: string };
}

/** A saved record as this build reads it: null when there is none, or when its shape is another one. */
export function readRecord(raw: unknown): OfflineMeta | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const record = raw as OfflineMeta;
	return (record.format ?? 1) === OFFLINE_FORMAT ? record : null;
}

export type Strategy =
	/** Not handled: the browser goes to the network as if there were no worker. */
	| 'skip'
	/** In this build's precache: cache first. */
	| 'precache'
	/** A hashed build file, maybe of an older build: any cache, else network. */
	| 'immutable'
	/** An app screen: the saved shell, never the network while the shell is there. */
	| 'shell'
	/** `__data.json` of an app screen: only a tab of a build from before the shell asks. Refused, so it reloads. */
	| 'gone'
	/** A place or area page: the saved copy at once, refreshed behind it. */
	| 'page'
	/** Photos, maps, the pages' styles and the rest: the saved copy at once. */
	| 'file';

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

/** The first path segment of every app screen (a test keeps it in step with routes/(app)). */
export const APP_SECTIONS = ['/today', '/trip', '/places', '/decide', '/money', '/prep'] as const;

/** `/login`, `/login/__data.json` and `/api/auth/x` match; `/loginx` does not. */
const under = (path: string, p: string): boolean => path === p || path.startsWith(`${p}/`);

/** An app screen: `/` or anything under one of the sections. */
export const isAppPath = (path: string): boolean =>
	path === '/' || APP_SECTIONS.some((p) => under(path, p));

/** A place or area page: `/place/<id>`, `/area/<id>`. */
export const isCardPath = (path: string): boolean => /^\/(place|area)\/[^/]+$/.test(path);

const DATA = '/__data.json';
export const isDataRequest = (url: URL): boolean => url.pathname.endsWith(DATA);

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
	if (isDataRequest(req.url))
		return isAppPath(path.slice(0, -DATA.length) || '/') ? 'gone' : 'skip';
	if (isCardPath(path)) return 'page';
	if (req.mode !== 'navigate') return 'file';
	if (isAppPath(path)) return 'shell';
	// A photo or map opened on its own; anything else is not a page this worker knows.
	return path.endsWith('.webp') ? 'file' : 'skip';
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
): string[] {
	const others = names.filter((n) => n.startsWith(PRECACHE_PREFIX) && n !== current);
	return [...others.slice(Math.max(0, others.length - (keep - 1))), current];
}

/**
 * Whether a build before the shell saved this entry: an app screen's HTML (1 MB each, with that day's content in it)
 * or a data response. Nothing reads them any more.
 */
export function isLeftover(url: URL): boolean {
	return isDataRequest(url) || isAppPath(url.pathname);
}

/** The page shown for a page that is not saved when the network does not deliver it. */
export function offlineHtml(): string {
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Offline · Asia Trip</title><style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:2rem auto;padding:0 1rem;line-height:1.5}a{color:inherit}</style></head><body><h1>You are offline</h1><p>This page is not saved on this device, and the connection is not there or too slow to fetch it.</p><p><a href="">Try again</a></p><p><a href="/" target="_top">Open the app</a></p></body></html>`;
}

/** `/media/<id>/<name>-<w>.webp` and `/area-media/<country>/<name>-<w>.webp`: a photo in one of its widths. */
const SIZED_PHOTO = /^(\/(?:media|area-media)\/[^/]+\/.+)-(\d+)\.webp$/;

/** The sheet asks for a page with `?embed=1`. */
export const isSheet = (url: URL): boolean =>
	isCardPath(url.pathname) && url.searchParams.get('embed') === '1';
/** Where builds up to December 2026 kept the sheet's own copy of a page. Read while the plain page is not saved. */
export const oldSheetKey = (url: URL): string => `${url.pathname}?embed=1`;

/**
 * The page as the sheet shows it, made from the page as it opens on its own: the same HTML the server sends for
 * `?embed=1` (offline.test.ts compares them), so a phone saves and refreshes each page once.
 */
export const sheetHtml = (html: string): string =>
	html
		.replace('<html lang="en"', '<html lang="en" data-embed="1"')
		.replace(/(\shref="\/place\/[^"?#]+)(?=")/g, '$1?embed=1');

/** The width a photo URL asks for, or null when it is not a sized photo. */
export function requestedWidth(url: URL): number | null {
	const m = SIZED_PHOTO.exec(url.pathname);
	return m?.[2] === undefined ? null : Number(m[2]);
}

/**
 * The key a response is kept under in OFFLINE_CACHE (a path, resolved against the origin). One copy of each photo
 * answers every width it is asked in, so a photo's width is dropped; so is the query: `?v=` on route maps, and
 * `?embed=1` on a page, which the worker turns into the sheet's form itself (sheetHtml).
 */
export function offlineKey(url: URL): string {
	const photo = SIZED_PHOTO.exec(url.pathname);
	if (photo?.[1] !== undefined) return `${photo[1]}.webp`;
	return url.pathname;
}

const HOUR = 3_600_000;

/**
 * How old a saved file may get before it is fetched again behind its answer (null: never, its name changes when it
 * does). Maps are drawn again when a card moves; the pages' styles and script change with a deploy.
 */
export function refreshAfterMs(url: URL): number | null {
	const path = url.pathname;
	if (requestedWidth(url) !== null || path.endsWith('.woff2')) return null;
	return path.startsWith('/assets/') || path.startsWith('/embed/') ? HOUR / 6 : 24 * HOUR;
}

/** What the browser says about the link (Chrome only; the worker and the page both have it). */
export interface LinkFacts {
	type?: string;
	saveData?: boolean;
	effectiveType?: string;
}

/** A link worth spending on things nobody waits for (a sharper photo, a newer map). Unknown counts as good. */
export const goodLink = (c: LinkFacts | undefined): boolean =>
	c === undefined ||
	(c.saveData !== true &&
		c.type !== 'cellular' &&
		(c.effectiveType === undefined || c.effectiveType === '4g'));
