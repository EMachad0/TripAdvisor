// What a download fetches, given what the offline copy already holds (pure, tested in plan.test.ts).
import { offlineKey, OFFLINE_META_PATH } from '../../service-worker/strategy.ts';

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
}

export const keyOf = (u: string): string => offlineKey(new URL(u, 'https://offline.invalid'));

export function planDownload(
	manifest: { pages: readonly string[]; files: readonly string[] },
	have: ReadonlySet<string>,
): Plan {
	const wanted = new Set<string>();
	const fetch: PlanItem[] = [];
	let kept = 0;
	for (const url of manifest.pages) {
		const key = keyOf(url);
		if (wanted.has(key)) continue;
		wanted.add(key);
		fetch.push({ url, key, page: true });
	}
	for (const url of manifest.files) {
		const key = keyOf(url);
		if (wanted.has(key)) continue;
		wanted.add(key);
		if (have.has(key)) kept++;
		else fetch.push({ url, key, page: false });
	}
	const stale = [...have].filter((k) => !wanted.has(k) && k !== OFFLINE_META_PATH);
	return { fetch, kept, stale };
}

/** "240 MB", "1.2 GB", "800 kB". */
export function formatBytes(n: number): string {
	if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
	if (n >= 1e6) return `${String(Math.round(n / 1e6))} MB`;
	return `${String(Math.max(1, Math.round(n / 1e3)))} kB`;
}
