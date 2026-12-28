// The offline copy: downloads everything GET /api/offline lists into the service worker's OFFLINE_CACHE, so the
// installed app opens every screen, place and area page, photo and map with no network.
//
//   - Automatic (`start` and `auto`, from the (app) layout): whenever the app opens online, comes back online, comes
//     back to the front or gets new content, and the copy is not up to date, it updates quietly: after the screen
//     has loaded and the browser is idle, two low-priority requests at a time, nothing shown but the header's
//     cloud (OfflineIndicator.svelte). On mobile data the photos wait for Wi-Fi.
//   - By hand (Prep → Offline, "Sync now"): everything, photos included, four at a time, with progress, Stop and
//     the screen kept on.
//   - Runs in the page, not the worker; one download at a time per tab, and it keeps going while you move around.
//   - Its requests carry BYPASS_HEADER, so the worker does not keep a second copy in its runtime cache.
//   - Pages are fetched again only when the build or the content changed (their HTML changes with nothing else);
//     photos, maps and fonts only when missing, so a stopped download carries on and an update fetches only what
//     is new.
//   - Before the files, it waits for the live queries (trip.all, route.current, feedback.state) once, so the
//     offline mirror (#lib/sync/mirror.ts) holds the bookings and route even for screens never opened here.
//   - It asks the browser to keep the site's storage (navigator.storage.persist).
//   - Automatic updates are off under test automation (navigator.webdriver) unless localStorage `atr-offline-auto`
//     is `on`; `off` turns them off anywhere.
import { version } from '$app/env';
import { getConvexClient } from 'convex-svelte';
import type { FunctionReference } from 'convex/server';
import { api } from '#convex/_generated/api.js';
import { savedShell } from '#lib/components/shell/refresh.svelte.js';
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
import {
	isPhoto,
	keyOf,
	planDownload,
	removable,
	type OfflineManifest,
	type PlanItem,
} from './plan.ts';

/** Files fetched at once: by hand, and in the background. */
const PARALLEL = 4;
const PARALLEL_QUIET = 2;
/** An automatic update starts this long after the trigger, once the browser is idle. */
const AUTO_DELAY_MS = 4000;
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

/** Whether automatic updates may run on this device (see the header). */
function autoAllowed(): boolean {
	try {
		const flag = localStorage.getItem('atr-offline-auto');
		if (flag === 'on') return true;
		if (flag === 'off') return false;
	} catch {
		// private mode: the default
	}
	return !navigator.webdriver;
}

/** Mobile data or Data Saver (Chrome on Android says which): photos wait for Wi-Fi. */
function metered(): boolean {
	const c = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } })
		.connection;
	return c?.saveData === true || c?.type === 'cellular';
}

/** Resolves when the browser is idle (at most `ms` later). */
const idle = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		if ('requestIdleCallback' in window)
			requestIdleCallback(
				() => {
					resolve();
				},
				{ timeout: ms },
			);
		else setTimeout(resolve, 200);
	});

/** What the header's cloud shows. */
export type CopyStatus = 'none' | 'saving' | 'synced' | 'waiting' | 'stale';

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
	#autoTimer: ReturnType<typeof setTimeout> | undefined;
	#content = '';
	#started = false;

	/** Up to date: complete, for this build and this content. */
	upToDate(content: string): boolean {
		const m = this.meta;
		return m !== null && m.complete && m.content === content && m.version === version;
	}

	status(content: string): CopyStatus {
		if (this.running) return 'saving';
		if (this.meta === null) return 'none';
		if (this.upToDate(content)) return 'synced';
		const m = this.meta;
		if (m.waiting > 0 && m.failed === 0 && m.content === content && m.version === version)
			return 'waiting';
		return 'stale';
	}

	/**
	 * Keep the copy up to date on its own (once per tab): now, and whenever the app comes back online or to the
	 * front. `content` gives the content version the app shows.
	 */
	start(content: () => string): void {
		if (this.#started || !this.supported) return;
		this.#started = true;
		const kick = (): void => {
			this.auto(content());
		};
		addEventListener('online', kick);
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') kick();
		});
		void this.load().then(kick);
	}

	/** Schedule a quiet update if the copy is not up to date for `content` (new content calls this too). */
	auto(content: string): void {
		this.#content = content;
		if (!this.supported || !autoAllowed()) return;
		clearTimeout(this.#autoTimer);
		this.#autoTimer = setTimeout(() => void this.#autoRun(), AUTO_DELAY_MS);
	}

	async #autoRun(): Promise<void> {
		if (this.running || !navigator.onLine) return;
		if (!this.loaded) await this.load();
		if (this.upToDate(this.#content)) return;
		// On mobile data with only photos missing, there is nothing to do until Wi-Fi.
		if (metered() && this.status(this.#content) === 'waiting') return;
		await idle(10_000);
		// Checked again after the wait: a download by hand may have started, or the network gone.
		if (this.#busy()) return;
		await this.save({ quiet: true });
	}

	#busy(): boolean {
		return this.running || !navigator.onLine;
	}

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
		if (res.redirected) throw new Stop('You are signed out. Sign in again, then sync.');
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

	/** Download what is missing or changed. `quiet`: the automatic update (see the header). */
	async save({ quiet = false }: { quiet?: boolean } = {}): Promise<void> {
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
		let waiting = 0;
		try {
			manifest = await this.#fetchManifest(signal);
			this.manifest = manifest;
			if (manifest.version !== version) {
				// A new build is out: the worker updates and the next start saves under it.
				if (quiet) return;
				throw new Stop('The app was just updated. Reload the page, then sync again.');
			}
			this.persisted = await navigator.storage.persist().catch(() => false);
			lock =
				!quiet && 'wakeLock' in navigator
					? await navigator.wakeLock.request('screen').catch(() => null)
					: null;
			const before = this.meta;

			await Promise.all([api.trip.all, api.route.current, api.feedback.state].map(firstResult));

			cache = await caches.open(OFFLINE_CACHE);
			const have = new Set(
				(await cache.keys()).map((r) => {
					const u = new URL(r.url);
					return u.pathname + u.search;
				}),
			);
			for (const k of have) savedKeys.add(k);
			const plan = planDownload(manifest, have, {
				refreshPages: before?.version !== manifest.version || before.content !== manifest.content,
				...(quiet && metered() ? { skip: isPhoto } : {}),
			});
			waiting = plan.waiting;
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
							priority: quiet ? 'low' : 'auto',
							signal,
						});
						if (res.redirected && new URL(res.url).pathname === '/login')
							throw new Stop('You were signed out. Sign in again, then sync.');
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
								'The phone is out of space for the copy. Free some space, then sync again.',
							);
						if (attempt === 0) {
							await sleep(2000);
							continue;
						}
						this.failed++;
						if (++failedInRow >= GIVE_UP_AFTER)
							throw new Stop(
								'The connection dropped. What was saved is kept and the rest comes next time.',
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
				await Promise.all(Array.from({ length: quiet ? PARALLEL_QUIET : PARALLEL }, worker));
			} catch (error) {
				abort.abort();
				throw error;
			}
			for (const k of removable(plan.stale, (await savedShell()) === version)) {
				await cache.delete(keyUrl(k));
				savedKeys.delete(k);
			}
			finished = true;
		} catch (error) {
			if (error instanceof Stop) this.error = error.message;
			else if (!signal.aborted) {
				console.warn('offline: download failed', error);
				this.error = 'The download failed. What was saved is kept and the rest comes next time.';
			}
		} finally {
			if (manifest !== null && cache !== null) {
				const meta: OfflineMeta = {
					version: manifest.version,
					content: manifest.content,
					savedAt: new Date().toISOString(),
					complete: finished && this.failed === 0 && waiting === 0,
					pages: [
						...new Set(
							manifest.pages
								.filter((p) => savedKeys.has(keyOf(p)))
								.map((p) => new URL(p, location.origin).pathname),
						),
					],
					saved: savedKeys.size - (savedKeys.has(OFFLINE_META_PATH) ? 1 : 0),
					failed: this.failed,
					waiting,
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
