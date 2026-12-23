// What the offline copy saves (GET /api/offline, read by #lib/offline/download.svelte.ts): every app screen, every
// place and area page in both forms (on its own and in the sheet's iframe), one rendition of every photo those pages
// and the screens show, the static maps, and the platform pages' stylesheet and fonts. The app's own build files and
// static files are already in the service worker's precache.
//
// Not saved: the city map's tiles (one city is hundreds of OpenStreetMap tiles, and bulk downloads are against the
// tile servers' usage policy), and screens for one date, city or answer: they open from the saved screens, and a
// reload of one offline goes to its saved parent (fallbackPath in the service worker). Each screen's HTML carries the
// whole content model (about 1 MB), so saving those too would add a few hundred MB of copies.
import fs from 'node:fs';
import path from 'node:path';
import { mediaUrl, areaMediaUrl } from '@atr/shared/content';
import type { ContentPayload } from '../content/types.ts';
import type { OfflineManifest } from '../offline/plan.ts';
import { frameArgs } from '../features/routemap/frames.ts';
import { mapBlock, type ContentFiles } from './maps.ts';
import type { Credit } from './platform.js';

/** The app screens saved, in the order they are fetched (the ones used on the road first). */
export const APP_PAGES = [
	'/',
	'/today',
	'/trip/itinerary',
	'/trip/calendar',
	'/trip/map',
	'/trip/so-far',
	'/places',
	'/places/answers',
	'/money',
	'/prep',
	'/prep/todo',
	'/prep/bag',
	'/prep/offline',
	'/decide',
	'/decide/swipe',
	'/decide/duels',
	'/decide/board',
	'/decide/calls',
	'/decide/areas',
	'/decide/holidays',
] as const;

export type { OfflineManifest };

export interface ManifestDeps {
	/** The size of a file on disk, or null when it is missing. */
	size?: (file: string) => number | null;
	/** The files under the /assets folder, as paths relative to it. */
	assets?: () => string[];
}

const enc = encodeURIComponent;

/** About this much per place or area page (measured: 30 to 90 kB). */
const ITEM_PAGE_BYTES = 60_000;
/** About this much per static map (1200 × 720 WebP). */
const MAP_BYTES = 150_000;

function fileSize(file: string): number | null {
	try {
		const st = fs.statSync(file);
		return st.isFile() ? st.size : null;
	} catch {
		return null;
	}
}

function listFiles(dir: string, base = dir): string[] {
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return [];
	}
	return entries.flatMap((e) => {
		const p = path.join(dir, e.name);
		return e.isDirectory()
			? listFiles(p, base)
			: [path.relative(base, p).split(path.sep).join('/')];
	});
}

/** The files of a folder (recursive), relative to it, with `/` separators. */
export const filesUnder = (dir: string): string[] => listFiles(dir).sort();

/**
 * The rendition of a photo to save: the one the pages put in `src` (the first width of 1280 or more, else the
 * largest), else the largest that exists on disk. Null when no rendition is on disk.
 */
export function photoWidth(credit: Credit, exists: (width: number) => boolean): number | null {
	const widths = (credit.widths?.length ? credit.widths : [1280]).slice().sort((a, b) => a - b);
	const pick = widths.find((w) => w >= 1280) ?? widths.at(-1);
	if (pick !== undefined && exists(pick)) return pick;
	return [...widths].reverse().find(exists) ?? null;
}

export function offlineManifest(
	files: ContentFiles,
	payload: ContentPayload,
	version: string,
	deps: ManifestDeps = {},
): OfflineManifest {
	const size = deps.size ?? fileSize;
	let bytes = 0;
	const out = new Set<string>();

	const photos = (
		mediaDir: string,
		credits: readonly Credit[],
		url: (file: string, width: number) => string,
	): void => {
		for (const c of credits) {
			if (c.file === undefined || c.file === '') continue;
			const file = c.file;
			const on = (w: number): number | null =>
				size(path.join(mediaDir, `${file}-${String(w)}.webp`));
			const w = photoWidth(c, (x) => on(x) !== null);
			if (w === null) continue;
			const u = url(file, w);
			if (!out.has(u)) bytes += on(w) ?? 0;
			out.add(u);
		}
	};

	const pages: string[] = [...APP_PAGES];
	let maps = 0;
	for (const p of files.places) {
		pages.push(`/place/${enc(p.id)}`, `/place/${enc(p.id)}?embed=1`);
		photos(p._meta.mediaDir, p._meta.credits, (f, w) => mediaUrl(p.id, f, w));
		const block = mapBlock(p);
		const located = typeof p.location?.lat === 'number' && typeof p.location.lng === 'number';
		if (located && block !== null && block.embed !== false) {
			out.add(`/map/${enc(p.id)}.webp`);
			maps++;
		}
	}
	for (const a of files.areas) {
		pages.push(`/area/${enc(a.id)}`, `/area/${enc(a.id)}?embed=1`);
		photos(a._meta.mediaDir, a._meta.credits, (f, w) => areaMediaUrl(a.country, f, w));
		if (typeof a.lat === 'number' && typeof a.lng === 'number') {
			out.add(`/area-map/${enc(a.id)}.webp`);
			maps++;
		}
	}
	for (const [key, frame] of Object.entries(frameArgs(payload))) {
		if (frame === null) continue;
		out.add(`/route-map/${enc(key)}.webp`);
		maps++;
	}
	for (const f of deps.assets?.() ?? []) out.add(`/assets/${f.split('/').map(enc).join('/')}`);
	out.add('/embed/place.css');
	out.add('/embed/place.js');

	// Every screen's HTML carries the content model; place and area pages and maps are estimated.
	bytes += APP_PAGES.length * JSON.stringify(payload).length;
	bytes += (pages.length - APP_PAGES.length) * ITEM_PAGE_BYTES;
	bytes += maps * MAP_BYTES;

	return { version, content: payload.version, pages, files: [...out], bytes };
}
