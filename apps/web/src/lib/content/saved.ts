// The content saved on this device: the sections of the last complete update, in IndexedDB. An update puts each new
// section in as it arrives (so a dropped connection never loses one) and only then moves the `current` record to
// them, in one transaction: a reader sees the old content or the new, never a mix.
//
// Its own database, not a store in `atr-sync`: a tab of an older build holds that one open without letting go, and
// a version upgrade would wait for the tab to close.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
	joinContent,
	SECTIONS,
	type ContentManifest,
	type SectionData,
	type SectionName,
} from './sections.ts';
import type { ContentPayload } from './types.ts';

export const CONTENT_DB = 'atr-content';

interface SectionRow {
	/** `<section>/<hash>` */
	key: string;
	data: unknown;
}

interface ContentDB extends DBSchema {
	sections: { key: string; value: SectionRow };
	current: { key: string; value: ContentManifest };
}

/** Where content is kept between starts. */
export interface SavedContent {
	/** The last complete content, or null when none is saved. */
	load(): Promise<ContentPayload | null>;
	/** Which content is saved. */
	manifest(): Promise<ContentManifest | null>;
	has(name: SectionName, hash: string): Promise<boolean>;
	put(name: SectionName, hash: string, data: unknown): Promise<void>;
	/** Make `manifest` the saved content (all its sections are in) and drop the sections it does not use. */
	commit(manifest: ContentManifest): Promise<void>;
	clear(): Promise<void>;
}

const CURRENT = 'current';
const keyOf = (name: SectionName, hash: string): string => `${name}/${hash}`;

function join(manifest: ContentManifest, rows: readonly unknown[]): ContentPayload | null {
	if (rows.some((r) => r === undefined)) return null;
	const data = Object.fromEntries(SECTIONS.map((s, i) => [s, rows[i]]));
	return joinContent(manifest.version, data as unknown as SectionData);
}

function overDb(db: IDBPDatabase<ContentDB>): SavedContent {
	return {
		async load() {
			const tx = db.transaction(['current', 'sections']);
			const manifest = await tx.objectStore('current').get(CURRENT);
			if (manifest === undefined) return null;
			const rows = await Promise.all(
				SECTIONS.map((s) => tx.objectStore('sections').get(keyOf(s, manifest.sections[s]))),
			);
			return join(
				manifest,
				rows.map((r) => r?.data),
			);
		},
		manifest: async () => (await db.get('current', CURRENT)) ?? null,
		has: async (name, hash) => (await db.getKey('sections', keyOf(name, hash))) !== undefined,
		async put(name, hash, data) {
			await db.put('sections', { key: keyOf(name, hash), data });
		},
		async commit(manifest) {
			const tx = db.transaction(['current', 'sections'], 'readwrite');
			const used = new Set(SECTIONS.map((s) => keyOf(s, manifest.sections[s])));
			for (const key of await tx.objectStore('sections').getAllKeys()) {
				if (!used.has(key)) await tx.objectStore('sections').delete(key);
			}
			await tx.objectStore('current').put(manifest, CURRENT);
			await tx.done;
		},
		async clear() {
			const tx = db.transaction(['current', 'sections'], 'readwrite');
			await tx.objectStore('current').clear();
			await tx.objectStore('sections').clear();
			await tx.done;
		},
	};
}

/** Kept in memory only: where IndexedDB cannot open (private mode, blocked storage), and in tests. */
export function memoryContent(): SavedContent {
	const sections = new Map<string, unknown>();
	let current: ContentManifest | null = null;
	return {
		load: () => {
			const m = current;
			return Promise.resolve(
				m === null
					? null
					: join(
							m,
							SECTIONS.map((s) => sections.get(keyOf(s, m.sections[s]))),
						),
			);
		},
		manifest: () => Promise.resolve(current),
		has: (name, hash) => Promise.resolve(sections.has(keyOf(name, hash))),
		put: (name, hash, data) => {
			sections.set(keyOf(name, hash), data);
			return Promise.resolve();
		},
		commit: (manifest) => {
			const used = new Set(SECTIONS.map((s) => keyOf(s, manifest.sections[s])));
			for (const key of sections.keys()) if (!used.has(key)) sections.delete(key);
			current = manifest;
			return Promise.resolve();
		},
		clear: () => {
			sections.clear();
			current = null;
			return Promise.resolve();
		},
	};
}

/** Opens (and on first use creates) the database; memory when it cannot. */
export async function openSavedContent(): Promise<SavedContent> {
	try {
		const db = await openDB<ContentDB>(CONTENT_DB, 1, {
			upgrade(d) {
				d.createObjectStore('sections', { keyPath: 'key' });
				d.createObjectStore('current');
			},
			// A later version of the database must not wait for this tab.
			blocking(_current, _blocked, event) {
				(event.target as IDBDatabase | null)?.close();
			},
		});
		return overDb(db);
	} catch (error) {
		console.warn('content: IndexedDB unavailable, nothing is kept on this device', error);
		return memoryContent();
	}
}
