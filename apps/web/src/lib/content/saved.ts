// The content saved on this device: the sections of the last complete update, in IndexedDB. An update puts each new
// section in as it arrives (so a dropped connection never loses one) and only then moves the `current` record to
// them, in one transaction: a reader sees the old content or the new, never a mix.
//
// The page reads and writes it through `openSavedContent`, which carries on in memory when the browser cannot read or
// store it (a full disk, a damaged database, private mode), so a storage fault never keeps the app shut. The service
// worker uses `contentOnDisk` itself: there, "saved" has to mean on the device.
//
// Its own database, not a store in `atr-sync`: a tab of an older build holds that one open without letting go, and
// a version upgrade would wait for the tab to close.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { inTime, NoAnswer } from '#lib/sync/in-time.js';
import {
	joinContent,
	SECTIONS,
	type ContentManifest,
	type SectionData,
	type SectionName,
} from './sections.ts';
import type { ContentPayload } from './types.ts';

export const CONTENT_DB = 'atr-content';
/** Opening takes milliseconds; past this the browser is not going to answer. */
const OPEN_MS = 5000;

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
	/** Which content is saved; null too when one of its sections is not there. */
	manifest(): Promise<ContentManifest | null>;
	has(name: SectionName, hash: string): Promise<boolean>;
	/** A section's data, or undefined. */
	get(name: SectionName, hash: string): Promise<unknown>;
	put(name: SectionName, hash: string, data: unknown): Promise<void>;
	/** Make `manifest` the saved content and drop the sections it does not use. Rejects with Incomplete. */
	commit(manifest: ContentManifest): Promise<void>;
	clear(): Promise<void>;
}

/** A manifest cannot be committed: one of its sections is not saved (an update in another tab dropped it). */
export class Incomplete extends Error {}

const CURRENT = 'current';
const keyOf = (name: SectionName, hash: string): string => `${name}/${hash}`;
const keysOf = (manifest: ContentManifest): string[] =>
	SECTIONS.map((s) => keyOf(s, manifest.sections[s]));

function join(manifest: ContentManifest, rows: readonly unknown[]): ContentPayload | null {
	if (rows.some((r) => r === undefined)) return null;
	const data = Object.fromEntries(SECTIONS.map((s, i) => [s, rows[i]]));
	return joinContent(manifest.version, data as unknown as SectionData);
}

type Database = IDBPDatabase<ContentDB>;

/** The content in IndexedDB. Every call rejects when the browser cannot read or store it. */
export function contentOnDisk(): SavedContent {
	let opened: Promise<Database> | null = null;
	const open = (): Promise<Database> => {
		opened ??= inTime(
			openDB<ContentDB>(CONTENT_DB, 1, {
				upgrade(d) {
					d.createObjectStore('sections', { keyPath: 'key' });
					d.createObjectStore('current');
				},
				// A later version of the database must not wait for this tab.
				blocking(_current, _blocked, event) {
					opened = null;
					(event.target as IDBDatabase | null)?.close();
				},
				terminated() {
					opened = null;
				},
			}),
			OPEN_MS,
			'opening the saved content',
		);
		return opened;
	};
	/** The browser may close a connection at any time, so a task that fails runs once more over a new one. */
	const using = async <T>(task: (db: Database) => Promise<T>): Promise<T> => {
		const first = open();
		try {
			return await task(await first);
		} catch (error) {
			// No answer: `opened` stays as it is, so later calls fail at once instead of waiting again.
			if (error instanceof Incomplete || error instanceof NoAnswer) throw error;
			if (opened === first) opened = null;
			first.then(
				(db) => {
					db.close();
				},
				() => undefined,
			);
			return task(await open());
		}
	};
	return {
		load: () =>
			using(async (db) => {
				const tx = db.transaction(['current', 'sections']);
				const manifest = await tx.objectStore('current').get(CURRENT);
				if (manifest === undefined) return null;
				const rows = await Promise.all(
					keysOf(manifest).map((key) => tx.objectStore('sections').get(key)),
				);
				return join(
					manifest,
					rows.map((r) => r?.data),
				);
			}),
		manifest: () =>
			using(async (db) => {
				const tx = db.transaction(['current', 'sections']);
				const manifest = await tx.objectStore('current').get(CURRENT);
				if (manifest === undefined) return null;
				const saved = await tx.objectStore('sections').getAllKeys();
				return keysOf(manifest).every((key) => saved.includes(key)) ? manifest : null;
			}),
		has: (name, hash) =>
			using(async (db) => (await db.getKey('sections', keyOf(name, hash))) !== undefined),
		get: (name, hash) => using(async (db) => (await db.get('sections', keyOf(name, hash)))?.data),
		put: (name, hash, data) =>
			using(async (db) => {
				await db.put('sections', { key: keyOf(name, hash), data });
			}),
		commit: (manifest) =>
			using(async (db) => {
				const tx = db.transaction(['current', 'sections'], 'readwrite');
				const sections = tx.objectStore('sections');
				const saved = await sections.getAllKeys();
				const used = keysOf(manifest);
				if (used.some((key) => !saved.includes(key))) {
					await tx.done;
					throw new Incomplete(manifest.version);
				}
				for (const key of saved) if (!used.includes(key)) await sections.delete(key);
				await tx.objectStore('current').put(manifest, CURRENT);
				await tx.done;
			}),
		clear: () =>
			using(async (db) => {
				const tx = db.transaction(['current', 'sections'], 'readwrite');
				await tx.objectStore('current').clear();
				await tx.objectStore('sections').clear();
				await tx.done;
			}),
	};
}

/** Content kept in memory only. */
export function memoryContent(): SavedContent {
	const sections = new Map<string, unknown>();
	let current: ContentManifest | null = null;
	return {
		load: () =>
			Promise.resolve(
				current === null
					? null
					: join(
							current,
							keysOf(current).map((key) => sections.get(key)),
						),
			),
		manifest: () => Promise.resolve(current),
		has: (name, hash) => Promise.resolve(sections.has(keyOf(name, hash))),
		get: (name, hash) => Promise.resolve(sections.get(keyOf(name, hash))),
		put: (name, hash, data) => {
			sections.set(keyOf(name, hash), data);
			return Promise.resolve();
		},
		commit: (manifest) => {
			const used = keysOf(manifest);
			if (used.some((key) => !sections.has(key)))
				return Promise.reject(new Incomplete(manifest.version));
			for (const key of sections.keys()) if (!used.includes(key)) sections.delete(key);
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

/**
 * The saved content as the page uses it: on `disk`, and in memory for as long as the disk does not work. A fault costs
 * a download, never the app: what cannot be read is fetched again (and written over what was damaged), what cannot be
 * stored is shown all the same. Only `commit` can reject, with Incomplete.
 */
export function openSavedContent(disk: SavedContent = contentOnDisk()): SavedContent {
	const memory = memoryContent();
	/** The disk failed to read, or did not take the last update: memory is what counts. */
	let faulty = false;
	const orMemory = async <T>(onDisk: () => Promise<T>, inMemory: () => Promise<T>): Promise<T> => {
		if (!faulty) {
			try {
				return await onDisk();
			} catch (error) {
				console.warn('content: could not read the saved copy', error);
				faulty = true;
			}
		}
		return inMemory();
	};
	const store = async (manifest: ContentManifest): Promise<void> => {
		for (const s of SECTIONS) {
			const hash = manifest.sections[s];
			const data = await memory.get(s, hash);
			// Not there because storing it failed, or an update in another tab dropped it; or there and damaged.
			if (data !== undefined && (faulty || !(await disk.has(s, hash))))
				await disk.put(s, hash, data);
		}
		await disk.commit(manifest);
	};
	return {
		load: () =>
			orMemory(
				() => disk.load(),
				() => memory.load(),
			),
		manifest: () =>
			orMemory(
				() => disk.manifest(),
				() => memory.manifest(),
			),
		has: async (name, hash) =>
			(await memory.has(name, hash)) ||
			orMemory(
				() => disk.has(name, hash),
				() => Promise.resolve(false),
			),
		get: async (name, hash) =>
			(await memory.get(name, hash)) ??
			orMemory(
				() => disk.get(name, hash),
				() => Promise.resolve(undefined),
			),
		async put(name, hash, data) {
			await memory.put(name, hash, data);
			// `commit` tries again, and knows what to do when that fails too.
			await disk.put(name, hash, data).catch(() => undefined);
		},
		async commit(manifest) {
			try {
				await store(manifest);
				faulty = false;
				// All of it at hand (a first download, a repair): keep it, in case the disk still cannot read it back.
				await memory.commit(manifest).catch(() => memory.clear());
			} catch (error) {
				if (error instanceof Incomplete) throw error;
				console.warn('content: could not be stored, it stays in memory', error);
				for (const s of SECTIONS) {
					const hash = manifest.sections[s];
					if (await memory.has(s, hash)) continue;
					const data = await disk.get(s, hash).catch(() => undefined);
					if (data !== undefined) await memory.put(s, hash, data);
				}
				faulty = true;
				await memory.commit(manifest);
			}
		},
		async clear() {
			faulty = false;
			await memory.clear();
			await disk.clear();
		},
	};
}
