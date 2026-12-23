// What a download fetches, given what the offline copy already holds (pure, tested in plan.test.ts).
import { isLeftover, offlineKey, OFFLINE_META_PATH } from '../../service-worker/strategy.ts';

export type Kind = 'page' | 'map' | 'photo' | 'style';

/** GET /api/offline (built by #lib/server/offline.ts). */
export interface OfflineManifest {
	/** The app build that answered: the download refuses to mix builds. */
	version: string;
	/** The content version (ContentPayload.version). */
	content: string;
	/** Place and area pages. */
	pages: string[];
	/** Photos, maps, styles and fonts. */
	files: string[];
	/** By address: which bytes it has now. A photo has none: its name changes when the photo does. */
	tags: Record<string, string>;
	/** Average bytes of one page, map and photo. */
	each: { page: number; map: number; photo: number };
	/** About how many bytes the copy takes, for the button's label. */
	bytes: number;
}

export interface PlanItem {
	/** What to fetch. */
	url: string;
	/** Where it is kept in the offline copy (offlineKey). */
	key: string;
	kind: Kind;
	tag: string | undefined;
}

/**
 * The tag of each saved key. null: saved before files had tags, and its bytes do not say whether it is current (a
 * map); it counts as current, and is refreshed when it is opened.
 */
export type SavedTags = ReadonlyMap<string, string | null>;

export interface Plan {
	/** To fetch, in order. */
	fetch: PlanItem[];
	/** Files already saved and current. */
	kept: number;
	/** Saved keys nothing wants any more (a photo or a card that was removed). */
	stale: string[];
	/** Photos left for Wi-Fi. */
	waiting: PlanItem[];
	/** Files the server did not give lately, left for a later time. */
	missing: PlanItem[];
	/** Files the phone has no room for. */
	noRoom: PlanItem[];
}

export interface PlanOptions {
	/** Files to leave for Wi-Fi. */
	waits?: (item: PlanItem) => boolean;
	/** Files not worth asking for yet (missing.ts). */
	tooSoon?: (item: PlanItem) => boolean;
	/** Where a file comes in the queue, smallest first (order.ts). */
	rank?: (item: PlanItem) => number;
	/** Bytes the browser still lets the site store, or null when it does not say. */
	room?: number | null;
}

export function kindOf(url: string): Kind {
	if (/^\/(place|area)\//.test(url)) return 'page';
	if (/^\/(media|area-media)\//.test(url)) return 'photo';
	return /^\/(map|area-map|route-map)\//.test(url) ? 'map' : 'style';
}

export const keyOf = (u: string): string => offlineKey(new URL(u, 'https://offline.invalid'));

/** About how many bytes a list of files takes (styles are too few to matter). */
export const weigh = (items: readonly PlanItem[], each: OfflineManifest['each']): number =>
	items.reduce((sum, i) => sum + (i.kind === 'style' ? 0 : each[i.kind]), 0);

export function planDownload(
	manifest: Pick<OfflineManifest, 'pages' | 'files' | 'tags' | 'each'>,
	saved: SavedTags,
	{ waits, tooSoon, rank, room = null }: PlanOptions = {},
): Plan {
	const wanted = new Set<string>();
	const plan: Plan = { fetch: [], kept: 0, stale: [], waiting: [], missing: [], noRoom: [] };
	for (const url of [...manifest.pages, ...manifest.files]) {
		const item: PlanItem = { url, key: keyOf(url), kind: kindOf(url), tag: manifest.tags[url] };
		if (wanted.has(item.key)) continue;
		wanted.add(item.key);
		const has = saved.get(item.key);
		const current =
			has !== undefined && (has === null || item.tag === undefined || has === item.tag);
		if (current) plan.kept++;
		else if (waits?.(item) === true) plan.waiting.push(item);
		else if (tooSoon?.(item) === true) plan.missing.push(item);
		else plan.fetch.push(item);
	}
	if (rank !== undefined) {
		const at = new Map(plan.fetch.map((i) => [i, rank(i)]));
		plan.fetch.sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0));
	}
	if (room !== null) {
		// What is replaced frees its old bytes: only new files need room.
		let left = room;
		const fits = plan.fetch.filter((i) => {
			if (saved.has(i.key)) return true;
			const bytes = weigh([i], manifest.each);
			if (bytes > left) {
				plan.noRoom.push(i);
				return false;
			}
			left -= bytes;
			return true;
		});
		plan.fetch = fits;
	}
	plan.stale = [...saved.keys()].filter((k) => !wanted.has(k) && k !== OFFLINE_META_PATH);
	return plan;
}

/** The card a file belongs to. Area photos are kept by country, so all areas count as one. */
function ownerOf(key: string): string {
	const [, kind = '', id = ''] = key.split(/[/?]/);
	if (kind === 'place' || kind === 'media') return `place ${id}`;
	if (kind === 'map') return `place ${id.replace(/\.webp$/, '')}`;
	return kind.startsWith('area') ? 'areas' : key;
}

/**
 * The stale keys that may go: not those of a card that still waits for a file, because its old page may show the
 * old photo, and the new photo is not here yet.
 */
export function removable(stale: readonly string[], unsaved: readonly { key: string }[]): string[] {
	const open = new Set(unsaved.map((i) => ownerOf(i.key)));
	return stale.filter((k) => !open.has(ownerOf(k)));
}

/**
 * Whether an older worker still answers with this saved entry: the app screens (before the app shell) and the sheet's
 * own copies of pages. They stay until this build's own worker is in charge.
 */
export const oldWorkerNeeds = (key: string): boolean =>
	key.includes('?') || isLeftover(new URL(key, 'https://offline.invalid'));

/** "240 MB", "1.2 GB", "800 kB". */
export function formatBytes(n: number): string {
	if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
	if (n >= 1e6) return `${String(Math.round(n / 1e6))} MB`;
	return `${String(Math.max(1, Math.round(n / 1e3)))} kB`;
}
