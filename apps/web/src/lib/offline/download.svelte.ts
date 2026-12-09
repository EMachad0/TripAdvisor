// The offline copy (Prep → Offline): downloads everything GET /api/offline lists into the service worker's
// OFFLINE_CACHE, so the installed app opens every screen, place and area page, photo and map with no network.
//
//   - Runs in the page, not the worker, so it shows progress and can be stopped; one download at a time per tab,
//     and it keeps going while you move around the app (module state).
//   - Its requests carry BYPASS_HEADER, so the worker does not keep a second copy in its runtime cache.
//   - Pages are fetched again on every download; photos, maps and fonts only when missing, so "Save" after a
//     stopped or failed download carries on where it left off, and an update only fetches what is new.
//   - Before the files, it waits for the live queries (trip.all, route.current, feedback.state) once, so the
//     offline mirror (#lib/sync/mirror.ts) holds the bookings and route even for screens never opened here.
//   - It asks the browser to keep the site's storage (navigator.storage.persist) and keeps the screen on.
import { version } from '$app/env';
import { getConvexClient } from 'convex-svelte';
import type { FunctionReference } from 'convex/server';
import { api } from '#convex/_generated/api.js';
import {
	BYPASS_HEADER,
	cacheable,
	OFFLINE_CACHE,
	OFFLINE_META_PATH,
	requestedWidth,
	VERSION_HEADER,
	WIDTH_HEADER,
	type OfflineMeta,
} from '../../service-worker/strategy.ts';
import { keyOf, planDownload, type OfflineManifest, type PlanItem } from './plan.ts';

/** Files fetched at once. */
const PARALLEL = 4;
/** After this many failures in a row the connection is taken as lost and the download stops. */
const GIVE_UP_AFTER = 25;
/** How long to wait for each live query before going on without it. */
const QUERY_WAIT_MS = 10_000;

/** A failure that ends the whole download, with what to tell the traveler. */
class Stop extends Error {}

const sleep = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		setTimeout(resolve, ms);
	});

/** Resolves once `query` has a first result (or an error, or after QUERY_WAIT_MS). */
function firstResult(query: FunctionReference<'query'>): Promise<void> {
	return new Promise((resolve) => {
		let unsubscribe: (() => void) | null = null;
		let settled = false;
		const finish = (): void => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			queueMicrotask(() => unsubscribe?.());
			resolve();
		};
		const timer = setTimeout(finish, QUERY_WAIT_MS);
		try {
			unsubscribe = getConvexClient().onUpdate(query, {}, finish, finish);
		} catch {
			finish();
		}
	});
}

const keyUrl = (key: string): URL => new URL(key, location.origin);

class OfflineCopy {
	/** The record of the saved copy, or null when this device has none. */
	meta = $state<OfflineMeta | null>(null);
	/** The current download's manifest (its `bytes` sizes the button), or null before the first check. */
	manifest = $state<OfflineManifest | null>(null);
	running = $state(false);
	stopping = $state(false);
	done = $state(0);
	total = $state(0);
	failed = $state(0);
	/** Why the last download stopped, when it did not finish. */
	error = $state<string | null>(null);
	/** Bytes this site uses on the device (all caches and the database), when the browser says. */
	usage = $state<number | null>(null);
	/** Whether the browser promised to keep the storage (not cleared when space runs low). */
	persisted = $state<boolean | null>(null);
	loaded = $state(false);

	#abort: AbortController | null = null;

	/** Whether this browser can keep an offline copy at all. */
	get supported(): boolean {
		return typeof caches !== 'undefined' && 'serviceWorker' in navigator;
	}

	/** Read the saved record and the storage numbers. */
	async load(): Promise<void> {
		if (!this.supported) {
			this.loaded = true;
			return;
		}
		try {
			const res = await (await caches.open(OFFLINE_CACHE)).match(keyUrl(OFFLINE_META_PATH));
			this.meta = res === undefined ? null : ((await res.json()) as OfflineMeta);
		} catch {
			this.meta = null;
		}
		try {
			this.usage = (await navigator.storage.estimate()).usage ?? null;
			this.persisted = await navigator.storage.persisted();
		} catch {
			// no StorageManager: the numbers stay unknown
		}
		this.loaded = true;
	}

	/** Fetch the manifest (for its size) without downloading. Quiet when offline. */
	async check(): Promise<void> {
		try {
			this.manifest = await this.#fetchManifest();
		} catch {
			// offline or signed out: the page says so when Save is pressed
		}
	}

	async #fetchManifest(signal?: AbortSignal): Promise<OfflineManifest> {
		const res = await fetch('/api/offline', { cache: 'no-store', ...(signal ? { signal } : {}) });
		if (res.redirected) throw new Stop('You are signed out. Sign in again, then save.');
		if (!res.ok) throw new Stop(`The site answered ${String(res.status)}. Try again in a minute.`);
		return (await res.json()) as OfflineManifest;
	}

	stop(): void {
		if (!this.running) return;
		this.stopping = true;
		this.#abort?.abort();
	}

	/** Forget the copy on this device (the screens you open still save themselves as before). */
	async remove(): Promise<void> {
		if (this.running) return;
		await caches.delete(OFFLINE_CACHE);
		this.meta = null;
		this.error = null;
		await this.load();
	}

	async save(): Promise<void> {
		if (this.running || !this.supported) return;
		this.running = true;
		this.stopping = false;
		this.error = null;
		this.done = 0;
		this.total = 0;
		this.failed = 0;
		const abort = new AbortController();
		this.#abort = abort;
		const { signal } = abort;
		let lock: WakeLockSentinel | null = null;
		let manifest: OfflineManifest | null = null;
		let cache: Cache | null = null;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local to this call, never rendered
		const savedKeys = new Set<string>();
		let finished = false;
		try {
			manifest = await this.#fetchManifest(signal);
			this.manifest = manifest;
			if (manifest.version !== version)
				throw new Stop('The app was just updated. Reload the page, then save again.');
			this.persisted = await navigator.storage.persist().catch(() => false);
			lock =
				'wakeLock' in navigator
					? await navigator.wakeLock.request('screen').catch(() => null)
					: null;

			await Promise.all([api.trip.all, api.route.current, api.feedback.state].map(firstResult));

			cache = await caches.open(OFFLINE_CACHE);
			const have = new Set(
				(await cache.keys()).map((r) => {
					const u = new URL(r.url);
					return u.pathname + u.search;
				}),
			);
			for (const k of have) savedKeys.add(k);
			const plan = planDownload(manifest, have);
			this.total = plan.fetch.length + plan.kept;
			this.done = plan.kept;

			const store = cache;
			const build = manifest.version;
			let next = 0;
			let failedInRow = 0;
			const one = async (item: PlanItem): Promise<void> => {
				for (let attempt = 0; ; attempt++) {
					try {
						const res = await fetch(item.url, {
							headers: { [BYPASS_HEADER]: '1' },
							cache: item.page ? 'no-store' : 'default',
							signal,
						});
						if (res.redirected && new URL(res.url).pathname === '/login')
							throw new Stop('You were signed out. Sign in again, then save.');
						if (!cacheable(res)) {
							this.failed++;
							return;
						}
						const headers = new Headers(res.headers);
						headers.delete('content-encoding');
						headers.delete('content-length');
						if (item.page) headers.set(VERSION_HEADER, build);
						const w = requestedWidth(new URL(item.url, location.origin));
						if (w !== null) headers.set(WIDTH_HEADER, String(w));
						await store.put(
							keyUrl(item.key),
							new Response(await res.blob(), { status: 200, headers }),
						);
						savedKeys.add(item.key);
						failedInRow = 0;
						return;
					} catch (error) {
						if (error instanceof Stop || signal.aborted) throw error;
						if (error instanceof DOMException && error.name === 'QuotaExceededError')
							throw new Stop(
								'The phone is out of space for the copy. Free some space, then save again.',
							);
						if (attempt === 0) {
							await sleep(2000);
							continue;
						}
						this.failed++;
						if (++failedInRow >= GIVE_UP_AFTER)
							throw new Stop(
								'The connection dropped. What was saved is kept: press Save to carry on.',
							);
						return;
					}
				}
			};
			const worker = async (): Promise<void> => {
				while (next < plan.fetch.length) {
					signal.throwIfAborted();
					const item = plan.fetch[next++];
					if (item === undefined) return;
					await one(item);
					this.done++;
				}
			};
			try {
				await Promise.all(Array.from({ length: PARALLEL }, worker));
			} catch (error) {
				abort.abort();
				throw error;
			}
			for (const k of plan.stale) {
				await cache.delete(keyUrl(k));
				savedKeys.delete(k);
			}
			finished = true;
		} catch (error) {
			if (error instanceof Stop) this.error = error.message;
			else if (!signal.aborted) {
				console.warn('offline: download failed', error);
				this.error = 'The download failed. What was saved is kept: press Save to carry on.';
			}
		} finally {
			if (manifest !== null && cache !== null) {
				const meta: OfflineMeta = {
					version: manifest.version,
					content: manifest.content,
					savedAt: new Date().toISOString(),
					complete: finished && this.failed === 0,
					pages: [
						...new Set(
							manifest.pages
								.filter((p) => savedKeys.has(keyOf(p)))
								.map((p) => new URL(p, location.origin).pathname),
						),
					],
					saved: savedKeys.size - (savedKeys.has(OFFLINE_META_PATH) ? 1 : 0),
					failed: this.failed,
				};
				await cache.put(keyUrl(OFFLINE_META_PATH), Response.json(meta)).catch(() => undefined);
			}
			await lock?.release().catch(() => undefined);
			this.#abort = null;
			this.running = false;
			this.stopping = false;
			await this.load();
		}
	}
}

/** The offline copy of this device (one per tab). */
export const offlineCopy = new OfflineCopy();
