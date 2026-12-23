// What a download fetches, given what the offline copy already holds (pure, tested in plan.test.ts).
import { isLeftover, offlineKey, OFFLINE_META_PATH } from '../../service-worker/strategy.ts';

/** GET /api/offline (built by #lib/server/offline.ts). */
export interface OfflineManifest {
	/** The app build that answered: the download refuses to mix builds. */
	version: string;
	/** The content version (ContentPayload.version). */
	content: string;
	/** Pages to save, refreshed on every download. */
	pages: string[];
	/** Photos, maps, styles and fonts: kept once saved (a photo's file name changes when the photo does). */
	files: string[];
	/** About how many bytes the copy takes, for the button's label. */
	bytes: number;
}

export interface PlanItem {
	/** What to fetch. */
	url: string;
	/** Where it is kept in the offline copy (offlineKey). */
	key: string;
	/** A page: fetched again on every download, stamped with the build. */
	page: boolean;
}

export interface Plan {
	/** To fetch, pages first, in the manifest's order. */
	fetch: PlanItem[];
	/** Files already saved and still wanted (photos, maps: their names change when they do). */
	kept: number;
	/** Saved keys nothing wants any more (a photo or a card that was removed): deleted after a full download. */
	stale: string[];
	/** Files left for later by `skip` (photos on mobile data). */
	waiting: number;
}

export interface PlanOptions {
	/**
	 * Fetch every page again (the build or the content changed since the copy). Otherwise only missing pages are
	 * fetched: a page's HTML only changes with the build or the content.
	 */
	refreshPages?: boolean;
	/** Files not to fetch this time (kept if saved, not counted as stale). */
	skip?: (url: string) => boolean;
}

/** Photos: what waits for Wi-Fi on mobile data. */
export const isPhoto = (url: string): boolean => /^\/(media|area-media)\//.test(url);

export const keyOf = (u: string): string => offlineKey(new URL(u, 'https://offline.invalid'));

export function planDownload(
	manifest: { pages: readonly string[]; files: readonly string[] },
	have: ReadonlySet<string>,
	{ refreshPages = true, skip }: PlanOptions = {},
): Plan {
	const wanted = new Set<string>();
	const fetch: PlanItem[] = [];
	let kept = 0;
	let waiting = 0;
	for (const url of manifest.pages) {
		const key = keyOf(url);
		if (wanted.has(key)) continue;
		wanted.add(key);
		if (!refreshPages && have.has(key)) kept++;
		else fetch.push({ url, key, page: true });
	}
	for (const url of manifest.files) {
		const key = keyOf(url);
		if (wanted.has(key)) continue;
		wanted.add(key);
		if (have.has(key)) kept++;
		else if (skip?.(url) === true) waiting++;
		else fetch.push({ url, key, page: false });
	}
	const stale = [...have].filter((k) => !wanted.has(k) && k !== OFFLINE_META_PATH);
	return { fetch, kept, stale, waiting };
}

/**
 * The stale keys that may go. A worker from before the app shell still answers with the app screens saved here, so
 * they stay until this build's own worker is in charge (it deletes them as it takes over).
 */
export const removable = (stale: readonly string[], ownWorker: boolean): string[] =>
	stale.filter((k) => ownWorker || !isLeftover(new URL(k, 'https://offline.invalid')));

/** "240 MB", "1.2 GB", "800 kB". */
export function formatBytes(n: number): string {
	if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
	if (n >= 1e6) return `${String(Math.round(n / 1e6))} MB`;
	return `${String(Math.max(1, Math.round(n / 1e3)))} kB`;
}
