// What the offline copy saves (GET /api/offline, read by #lib/offline/download.svelte.ts): every place and area page
// once (the worker makes the sheet's form of it), one rendition of every photo those pages and the screens show, the
// static maps, and the platform pages' stylesheet and fonts. The app screens need nothing here: the service worker's
// precache holds the app shell, which opens all of them, and the content they show is kept in IndexedDB
// (#lib/content/saved.ts).
//
// Each address whose bytes can change has a tag; the phone fetches again only what has another tag than the bytes it
// saved. A page's tag is a hash of its rendered HTML (offline-list.ts), so nothing printed on it can be forgotten; a
// map's comes from its point and zoom, a style's or font's from its bytes. Photos have none: a changed photo gets a new
// name.
//
// Not saved: the city map's tiles (one city is hundreds of OpenStreetMap tiles, and bulk downloads are against the
// tile servers' usage policy).
import fs from 'node:fs';
import path from 'node:path';
import { mediaUrl, areaMediaUrl } from '@atr/shared/content';
import type { ContentPayload } from '../content/types.ts';
import type { OfflineManifest } from '../offline/plan.ts';
import { frameArgs } from '../features/routemap/frames.ts';
import { embeddedMapKey, mapKey, type ContentFiles } from './maps.ts';
import type { Credit } from './platform.js';
import { tagOf } from './tag.ts';

export type { OfflineManifest };

export interface ManifestDeps {
	/** The size of a file on disk, or null when it is missing. */
	size?: (file: string) => number | null;
	/** The files under the /assets folder and the embed glue: their address and what decides their bytes. */
	styles?: ReadonlyMap<string, string | Uint8Array>;
	/** The tag of each page, by address (pageTags in offline-list.ts). */
	pageTags?: ReadonlyMap<string, string>;
}

const enc = encodeURIComponent;

/** About this much per place or area page (measured: 32 kB on average). */
const PAGE_BYTES = 32_000;
/** About this much per static map (1200 × 720 WebP; measured: 121 kB on average). */
const MAP_BYTES = 121_000;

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
	const pages: string[] = [];
	const out = new Set<string>();
	const tags: Record<string, string> = {};
	let photoBytes = 0;
	let photoCount = 0;
	let maps = 0;

	const page = (url: string): void => {
		pages.push(url);
		const tag = deps.pageTags?.get(url);
		if (tag !== undefined) tags[url] = tag;
	};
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
			if (out.has(u)) continue;
			out.add(u);
			photoBytes += on(w) ?? 0;
			photoCount++;
		}
	};
	const map = (url: string, key: string | null): void => {
		if (key === null) return;
		out.add(url);
		tags[url] = tagOf(key);
		maps++;
	};

	for (const p of files.places) {
		page(`/place/${enc(p.id)}`);
		photos(p._meta.mediaDir, p._meta.credits, (f, w) => mediaUrl(p.id, f, w));
		map(`/map/${enc(p.id)}.webp`, embeddedMapKey(files, 'place', p.id));
	}
	for (const a of files.areas) {
		page(`/area/${enc(a.id)}`);
		photos(a._meta.mediaDir, a._meta.credits, (f, w) => areaMediaUrl(a.country, f, w));
		map(`/area-map/${enc(a.id)}.webp`, embeddedMapKey(files, 'area', a.id));
	}
	for (const [key, frame] of Object.entries(frameArgs(payload))) {
		if (frame === null) continue;
		const { lat, lng, zoom, width, height } = frame.args;
		map(`/route-map/${enc(key)}.webp`, mapKey(lat, lng, zoom, width, height));
	}
	for (const [url, bytes] of deps.styles ?? []) {
		out.add(url);
		tags[url] = tagOf(bytes);
	}

	return {
		version,
		content: payload.version,
		pages,
		files: [...out],
		tags,
		each: {
			page: PAGE_BYTES,
			map: MAP_BYTES,
			photo: photoCount === 0 ? 0 : Math.round(photoBytes / photoCount),
		},
		bytes: pages.length * PAGE_BYTES + maps * MAP_BYTES + photoBytes,
	};
}
