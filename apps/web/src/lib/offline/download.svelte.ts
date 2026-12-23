// The offline copy: downloads what GET /api/offline lists into the service worker's OFFLINE_CACHE, so the installed app
// opens every place and area page, photo and map with no network.
//
//   - Automatic (`start` and `auto`, from the (app) layout): whenever the app opens online, comes back online, comes
//     back to the front or gets new content, it looks whether anything on the list changed (an empty 304 when not) and
//     fetches that quietly: when the browser is idle, a file or two at a time, stepping back while the traveler does
//     something (quiet.ts), nothing shown but the header's cloud (OfflineIndicator.svelte). On mobile data the photos
//     wait for Wi-Fi.
//   - By hand (Prep → Offline, "Sync now"): everything, photos included, four at a time, with progress, Stop and
//     the screen kept on.
//   - Every saved file carries a tag of its bytes (saved-tags.ts): only files with another tag on the list are fetched,
//     so a stopped download carries on and one changed card costs one page. Nearest first (order.ts).
//   - Nothing is deleted before what replaces it is saved, and the record is written last.
//   - Files the server does not give are remembered and asked for again later (missing.ts).
//   - Runs in the page, not the worker; one download at a time per tab, and it keeps going while you move around.
//   - Its requests carry BYPASS_HEADER, so the worker does not keep a second copy in its runtime cache, and skip the
//     browser's HTTP cache, which would keep one too.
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
import { layoutRouteModel } from '#lib/content/derive.js';
import { contentStore } from '#lib/content/store.svelte.js';
import { tripJourney } from '#lib/features/routemap/trip-legs.js';
import { asLeg, type TripAll } from '#lib/features/trip/types.js';
import { fetchWhole, retrying, Final } from '#lib/net/patient.js';
import {
	BYPASS_HEADER,
	cacheable,
	OFFLINE_CACHE,
	OFFLINE_FORMAT,
	OFFLINE_META_PATH,
	PAGES_CACHE,
	readRecord,
	requestedWidth,
	RUNTIME_CACHE,
	TAG_HEADER,
	WAITING_CHANNEL,
	WIDTH_HEADER,
	type Miss,
	type OfflineMeta,
	type WaitNote,
} from '../../service-worker/strategy.ts';
import { missed, retryDue, tooSoon } from './missing.ts';
import { nearestFirst } from './order.ts';
import {
	keyOf,
	oldWorkerNeeds,
	planDownload,
	removable,
	weigh,
	type OfflineManifest,
	type Plan,
	type PlanItem,
} from './plan.ts';
import { Quiet } from './quiet.ts';
import { savedTags, tagged } from './saved-tags.ts';

/** Files fetched at once: by hand, and in the background. */
const PARALLEL = 4;
const PARALLEL_QUIET = 2;
/** In the background, a second file only while files take less than this: on a thin link two are too much to stop. */
const QUICK_MS = 1000;
/** An automatic update starts this long after the trigger, once the browser is idle. */
const AUTO_DELAY_MS = 4000;
/** After this many failures in a row the connection is taken as lost and the download stops. */
const GIVE_UP_AFTER = 10;
/** An up-to-date copy is compared with the server's list at most this often (a new renderer changes no version). */
const CHECK_EVERY_MS = 3_600_000;
/**
 * A run that ended with files the server did not give (a deploy, mostly) is followed by another after this long, a few
 * times for the same content.
 */
const FOLLOW_UP_MS = 60_000;
const FOLLOW_UPS = 3;
/** Without room, and with the same content, it is not worth trying again before this. */
const NO_ROOM_PAUSE_MS = 3_600_000;
/** The server draws a map on the first request for it and says nothing meanwhile. */
const MAP_IDLE_MS = 60_000;
/** Left free for the app itself: a new build, visited photos. */
const RESERVE_BYTES = 30_000_000;
/** How long to wait for each live query before going on without it. */
const QUERY_WAIT_MS = 10_000;

/** A failure that ends the whole download, with what to tell the traveler. */
class Stop extends Final {}
/** The browser has no room for another file. */
class Full extends Error {}
/** The server answered, with an error. */
class Refused extends Error {
	readonly status: number;
	constructor(status: number) {
		super(String(status));
		this.status = status;
	}
}

const sleep = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		setTimeout(resolve, ms);
	});

/** The first result of `query`, or undefined after an error or QUERY_WAIT_MS. */
function firstResult<T>(
	query: FunctionReference<'query', 'public', Record<string, never>, T>,
): Promise<T | undefined> {
	return new Promise((resolve) => {
		let unsubscribe: (() => void) | null = null;
		let settled = false;
		const finish = (value?: T): void => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			queueMicrotask(() => unsubscribe?.());
			resolve(value);
		};
		const timer = setTimeout(finish, QUERY_WAIT_MS);
		try {
			unsubscribe = getConvexClient().onUpdate(query, {}, finish, () => {
				finish();
			});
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

type Connection = { type?: string; saveData?: boolean; effectiveType?: string } | undefined;
const connection = (): Connection =>
	(navigator as Navigator & { connection?: Connection }).connection;

/** Mobile data or Data Saver (Chrome on Android says which): photos wait for Wi-Fi. */
function metered(): boolean {
	const c = connection();
	return c?.saveData === true || c?.type === 'cellular';
}

/** Bytes the browser still lets this site store, less the reserve; null when it does not say. */
async function roomLeft(): Promise<number | null> {
	try {
		const { quota, usage } = await navigator.storage.estimate();
		return quota === undefined ? null : quota - (usage ?? 0) - RESERVE_BYTES;
	} catch {
		return null;
	}
}

/** The phone may already have the bytes from opening the page or photo. */
async function alreadyHere({ url, key, kind, tag }: PlanItem): Promise<Response | null> {
	if (kind === 'photo') return (await caches.match(url, { cacheName: RUNTIME_CACHE })) ?? null;
	if (kind !== 'page' || tag === undefined) return null;
	const page = await caches.match(keyUrl(key), { cacheName: PAGES_CACHE });
	return page?.headers.get(TAG_HEADER) === tag ? page : null;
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
export type CopyStatus = 'none' | 'saving' | 'synced' | 'waiting' | 'full' | 'unsaved' | 'stale';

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

	/** The download or check under way. `running` is only set once there is something to fetch, or by hand. */
	#task: { quiet: boolean; abort: AbortController; end: Promise<void> } | null = null;
	#autoTimer: ReturnType<typeof setTimeout> | undefined;
	#content = '';
	#followUps = 0;
	#started = false;
	readonly #quiet = new Quiet();

	/**
	 * Up to date: complete, for this content. The app's build does not matter, because no saved file depends on it; a
	 * new page renderer shows in the tags at the next check. The content has to be on the device as well: without it
	 * no screen opens offline, whatever files are here.
	 */
	upToDate(content: string): boolean {
		return this.#hasFiles(content) && contentStore.onDevice;
	}
	#hasFiles(content: string): boolean {
		return this.meta !== null && this.meta.complete && this.meta.content === content;
	}

	status(content: string): CopyStatus {
		if (this.running) return 'saving';
		const m = this.meta;
		if (m === null) return 'none';
		if (this.#hasFiles(content)) return contentStore.onDevice ? 'synced' : 'unsaved';
		if (m.noRoom !== undefined) return 'full';
		return m.waiting > 0 && m.failed === 0 && m.content === content ? 'waiting' : 'stale';
	}

	/** Files the server does not have for now; the copy is complete without them. */
	get missing(): number {
		return Object.values(this.meta?.missing ?? {}).filter((m) => m.settled).length;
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
		const touched = (): void => {
			this.#quiet.touched();
		};
		for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove', 'scroll', 'popstate'])
			addEventListener(type, touched, { capture: true, passive: true });
		new BroadcastChannel(WAITING_CHANNEL).onmessage = (e: MessageEvent<WaitNote>) => {
			this.#quiet.note(e.data);
		};
		void this.load().then(kick);
	}

	/** Schedule a quiet look for `content` (new content calls this too). */
	auto(content: string): void {
		if (content !== this.#content) this.#followUps = 0;
		this.#content = content;
		if (!this.supported || !autoAllowed()) return;
		clearTimeout(this.#autoTimer);
		this.#autoTimer = setTimeout(() => void this.#autoRun(), AUTO_DELAY_MS);
	}

	#followUp(): void {
		if ((this.meta?.failed ?? 0) === 0 || !autoAllowed() || this.#followUps >= FOLLOW_UPS) return;
		this.#followUps++;
		clearTimeout(this.#autoTimer);
		this.#autoTimer = setTimeout(() => void this.#autoRun(), FOLLOW_UP_MS);
	}

	async #autoRun(): Promise<void> {
		if (this.#busy()) return;
		if (!this.loaded) await this.load();
		if (!this.#worthALook(Date.now())) return;
		await idle(10_000);
		// Checked again after the wait: a download by hand may have started, or the network gone.
		if (this.#busy()) return;
		await this.save({ quiet: true });
	}

	#worthALook(now: number): boolean {
		const m = this.meta;
		if (m?.content !== this.#content) return true;
		if (m.noRoom !== undefined && now - Date.parse(m.noRoom.at) < NO_ROOM_PAUSE_MS) return false;
		// On mobile data with only photos missing, there is nothing to do until Wi-Fi.
		const settled = m.complete || (this.status(m.content) === 'waiting' && metered());
		const checked = Date.parse(m.checkedAt ?? '');
		return !settled || retryDue(m, now) || !(now - checked < CHECK_EVERY_MS);
	}

	#busy(): boolean {
		return this.#task !== null || !navigator.onLine;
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
			const res = await caches.match(keyUrl(OFFLINE_META_PATH), { cacheName: OFFLINE_CACHE });
			this.meta = res === undefined ? null : readRecord(await res.json());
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
			this.manifest = (await this.#fetchManifest()) ?? this.manifest;
		} catch {
			// offline or signed out: the page says so when Save is pressed
		}
	}

	/** The server's list, or null when it is still the one `etag` names. */
	async #fetchManifest(signal?: AbortSignal, etag?: string): Promise<OfflineManifest | null> {
		return retrying(
			async () => {
				signal?.throwIfAborted();
				const { res, body } = await fetchWhole('/api/offline', {
					cache: 'no-store',
					headers: etag === undefined ? {} : { 'if-none-match': etag },
					...(signal ? { signal } : {}),
				});
				if (res.status === 304) return null;
				if (res.status === 401 || res.redirected)
					throw new Stop('You are signed out. Sign in again, then sync.');
				if (!res.ok)
					throw new Error(`The site answered ${String(res.status)}. Try again in a minute.`);
				const manifest = JSON.parse(new TextDecoder().decode(body)) as OfflineManifest;
				this.#etag = res.headers.get('etag');
				return manifest;
			},
			{ tries: 2, baseMs: 2000 },
		);
	}
	/** The ETag of the manifest last fetched. */
	#etag: string | null = null;

	stop(): void {
		if (!this.running) return;
		this.stopping = true;
		this.#task?.abort.abort();
	}

	/** Forget the copy on this device (the screens you open still save themselves as before). */
	async remove(): Promise<void> {
		if (this.running) return;
		await this.#end();
		await caches.delete(OFFLINE_CACHE);
		this.meta = null;
		this.error = null;
		await this.load();
	}

	/** End what is under way and wait until it is over. */
	async #end(): Promise<void> {
		this.#task?.abort.abort();
		await this.#task?.end;
	}

	/** Download what is missing or changed. `quiet`: the automatic update (see the header). */
	async save({ quiet = false }: { quiet?: boolean } = {}): Promise<void> {
		if (!this.supported || this.running || (quiet && this.#task !== null)) return;
		if (!quiet) {
			this.running = true;
			await this.#end();
		}
		this.stopping = false;
		this.error = null;
		this.done = 0;
		this.total = 0;
		this.failed = 0;
		const abort = new AbortController();
		const end = this.#run(quiet, abort)
			.catch((error: unknown) => {
				if (abort.signal.aborted && !(error instanceof Stop)) return;
				console.warn('offline: download failed', error);
				if (!quiet || this.running)
					this.error =
						error instanceof Stop
							? error.message
							: 'The download failed. What was saved is kept and the rest comes next time.';
			})
			.finally(async () => {
				await this.load();
				this.#task = null;
				this.running = false;
				this.stopping = false;
				if (!abort.signal.aborted) this.#followUp();
			});
		this.#task = { quiet, abort, end };
		await end;
	}

	async #run(quiet: boolean, abort: AbortController): Promise<void> {
		const { signal } = abort;
		const before = this.meta;
		const retry = before !== null && retryDue(before, Date.now());
		// Without a file it is not the copy the server's 304 speaks of: the worker drops a page the server no longer has,
		// another tab may have removed the copy, and the browser may clear it.
		const known =
			quiet && before?.complete === true && !retry && (await this.#filesSaved()) >= before.saved
				? before.etag
				: undefined;
		const manifest = await this.#fetchManifest(signal, known);
		if (manifest === null) {
			if (before !== null) await this.#record({ ...before, checkedAt: new Date().toISOString() });
			return;
		}
		const etag = this.#etag;
		this.manifest = manifest;
		if (manifest.version !== version) {
			// A new build is out: the worker updates and the next start saves under it.
			if (quiet) return;
			throw new Stop('The app was just updated. Reload the page, then sync again.');
		}
		this.persisted = await navigator.storage.persist().catch(() => false);
		const lock =
			!quiet && 'wakeLock' in navigator
				? await navigator.wakeLock.request('screen').catch(() => null)
				: null;
		try {
			await this.#download(manifest, etag, quiet, abort);
		} finally {
			await lock?.release().catch(() => undefined);
		}
	}

	/** How many files the copy holds. */
	async #filesSaved(): Promise<number> {
		const keys = await (await caches.open(OFFLINE_CACHE)).keys();
		return keys.filter((r) => new URL(r.url).pathname !== OFFLINE_META_PATH).length;
	}

	async #record(meta: OfflineMeta): Promise<void> {
		const cache = await caches.open(OFFLINE_CACHE);
		await cache.put(keyUrl(OFFLINE_META_PATH), Response.json(meta)).catch(() => undefined);
	}

	/** Nearest first, or the list's own order when the trip cannot be read. */
	async #rank(): Promise<((item: PlanItem) => number) | undefined> {
		const [trip, route] = await Promise.all([
			firstResult(api.trip.all),
			firstResult(api.route.current),
			firstResult(api.feedback.state),
		]);
		const content = contentStore.payload;
		if (content === null) return undefined;
		try {
			const legs = ((trip as TripAll | undefined)?.legs ?? []).map(asLeg);
			const { countries } = layoutRouteModel(content, route?.countries, null);
			return nearestFirst(content, tripJourney(legs, countries, content, Date.now()));
		} catch (error) {
			console.warn('offline: could not order the download', error);
			return undefined;
		}
	}

	async #download(
		manifest: OfflineManifest,
		etag: string | null,
		quiet: boolean,
		abort: AbortController,
	): Promise<void> {
		const rank = await this.#rank();
		const cache = await caches.open(OFFLINE_CACHE);
		const keys = (await cache.keys()).map((r) => {
			const u = new URL(r.url);
			return u.pathname + u.search;
		});
		const saved = await savedTags(
			cache,
			keys.filter((k) => k !== OFFLINE_META_PATH),
			keyUrl,
		);
		const missing = this.meta?.missing ?? {};
		const now = Date.now();
		const mobile = quiet && metered();
		const plan = planDownload(manifest, saved, {
			waits: (i) => mobile && i.kind === 'photo',
			tooSoon: (i) => quiet && tooSoon(missing[i.key], i.tag, now),
			...(rank === undefined ? {} : { rank }),
			room: await roomLeft(),
		});
		this.total = plan.fetch.length + plan.kept;
		this.done = plan.kept;
		if (plan.fetch.length > 0) this.running = true;

		const result = await this.#fetchAll(plan, missing, saved, cache, quiet, abort);

		const wanted = new Set([...manifest.pages, ...manifest.files].map(keyOf));
		const misses = Object.fromEntries(
			Object.entries(result.missing).filter(([k]) => wanted.has(k)),
		);
		const unsettled = Object.values(misses).filter((m) => !m.settled).length;
		const noRoom = [...plan.noRoom, ...result.noRoom];
		let cleaned = false;
		if (result.stopped === null) {
			const open = [...plan.waiting, ...noRoom, ...result.failed];
			for (const key of Object.keys(misses)) open.push({ key } as PlanItem);
			let stale = removable(plan.stale, open);
			cleaned = true;
			// Not what the worker in charge still answers with, when it is not this build's yet.
			if (stale.some(oldWorkerNeeds) && (await savedShell()) !== version) {
				stale = stale.filter((k) => !oldWorkerNeeds(k));
				cleaned = false;
			}
			for (const k of stale) {
				await cache.delete(keyUrl(k));
				saved.delete(k);
			}
		}
		const failed = result.failed.length + unsettled;
		const complete =
			result.stopped === null && failed === 0 && plan.waiting.length === 0 && noRoom.length === 0;
		const at = new Date().toISOString();
		await this.#record({
			format: OFFLINE_FORMAT,
			version: manifest.version,
			content: manifest.content,
			savedAt: at,
			checkedAt: at,
			complete,
			pages: manifest.pages.filter((p) => saved.has(keyOf(p))),
			saved: saved.size,
			failed,
			waiting: plan.waiting.length,
			...(complete && cleaned && etag !== null ? { etag } : {}),
			...(Object.keys(misses).length > 0 ? { missing: misses } : {}),
			...(noRoom.length > 0 ? { noRoom: { bytes: weigh(noRoom, manifest.each), at } } : {}),
		});
		if (result.stopped !== null) throw result.stopped;
	}

	/** Fetch and save the plan's files. Never rejects: `stopped` says why it ended early. */
	async #fetchAll(
		plan: Plan,
		before: Readonly<Record<string, Miss>>,
		saved: Map<string, string | null>,
		cache: Cache,
		quiet: boolean,
		abort: AbortController,
	): Promise<{
		failed: PlanItem[];
		missing: Record<string, Miss>;
		noRoom: PlanItem[];
		stopped: Error | null;
	}> {
		const { signal } = abort;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local to this call, never rendered
		const missing = new Map(Object.entries(before));
		let failed: PlanItem[] = [];
		/** Failures since the last answer: when the server is down, none of them says anything about its file. */
		let row: PlanItem[] = [];
		let next = 0;
		let quick = false;

		const store = async (item: PlanItem, res: Response, body: BodyInit): Promise<void> => {
			const out = tagged(body, res.headers, item.tag);
			out.headers.delete('content-encoding');
			out.headers.delete('content-length');
			const w = requestedWidth(new URL(item.url, location.origin));
			if (w !== null) out.headers.set(WIDTH_HEADER, String(w));
			try {
				await cache.put(keyUrl(item.key), out);
			} catch (error) {
				if (error instanceof DOMException && error.name === 'QuotaExceededError') throw new Full();
				throw error;
			}
			saved.set(item.key, out.headers.get(TAG_HEADER));
			missing.delete(item.key);
		};
		const get = async (item: PlanItem): Promise<void> => {
			const here = await alreadyHere(item);
			if (here !== null) {
				await store(item, here, await here.blob());
				return;
			}
			const { res, body } = await fetchWhole(
				item.url,
				{
					headers: { [BYPASS_HEADER]: '1' },
					cache: 'no-store',
					priority: quiet ? 'low' : 'auto',
					signal: quiet ? AbortSignal.any([signal, this.#quiet.signal]) : signal,
				},
				item.kind === 'map' ? MAP_IDLE_MS : undefined,
			);
			if (res.status === 401 || (res.redirected && new URL(res.url).pathname === '/login'))
				throw new Stop('You were signed out. Sign in again, then sync.');
			if (!cacheable(res)) throw new Refused(res.status);
			// During a deploy the old server still answers now and then, after the new one gave the list. Its file is not
			// the one on the list, so the copy is not up to date yet: asked for again at the next look.
			const got = res.headers.get(TAG_HEADER);
			if (item.tag !== undefined && got !== item.tag) {
				failed.push(item);
				this.failed++;
				// Without a tag it is from a server before tags, and nothing would tell later that it is an old one.
				if (got === null) return;
			}
			await store(item, res, body);
		};
		const one = async (item: PlanItem): Promise<void> => {
			for (let attempt = 0; ;) {
				if (quiet) await this.#quiet.free(signal);
				const givesWay = this.#quiet.signal;
				const start = performance.now();
				try {
					await get(item);
					// A slow map says that the server was drawing it, not that the link is thin.
					if (item.kind !== 'map') quick = performance.now() - start < QUICK_MS;
					row = [];
					return;
				} catch (error) {
					if (error instanceof Stop || error instanceof Full || signal.aborted) throw error;
					// Somebody waited for the network: the same file again, later.
					if (quiet && givesWay.aborted) continue;
					const status = error instanceof Refused ? error.status : null;
					const down = status === null || status >= 500;
					if (down && attempt++ === 0) {
						await sleep(2000);
						continue;
					}
					if (status === null) failed.push(item);
					else missing.set(item.key, missed(missing.get(item.key), status, item.tag, Date.now()));
					this.failed++;
					if (!down) {
						row = [];
						return;
					}
					row.push(item);
					if (row.length < GIVE_UP_AFTER) return;
					for (const { key } of row) {
						const old = before[key];
						if (old === undefined) missing.delete(key);
						else missing.set(key, old);
					}
					failed = [...new Set([...failed, ...row])];
					throw new Stop(
						'The connection dropped. What was saved is kept and the rest comes next time.',
					);
				}
			}
		};
		const worker = async (extra: boolean): Promise<void> => {
			while (next < plan.fetch.length) {
				signal.throwIfAborted();
				if (extra && !quick) {
					await sleep(500);
					continue;
				}
				const item = plan.fetch[next++];
				if (item === undefined) return;
				await one(item);
				this.done++;
			}
		};
		let stopped: unknown = null;
		await Promise.all(
			Array.from({ length: quiet ? PARALLEL_QUIET : PARALLEL }, (_, i) =>
				worker(quiet && i > 0).catch((error: unknown) => {
					stopped ??= error;
					abort.abort();
				}),
			),
		);
		const full = stopped instanceof Full;
		return {
			failed,
			missing: Object.fromEntries(missing),
			// The browser said no: that is the end of this copy for now, not a failure of each file left.
			noRoom: full ? plan.fetch.filter((i) => !this.#isSaved(saved, i)) : [],
			stopped: stopped === null || full ? null : (stopped as Error),
		};
	}

	#isSaved(saved: ReadonlyMap<string, string | null>, { key, tag }: PlanItem): boolean {
		const has = saved.get(key);
		return has !== undefined && (has === null || tag === undefined || has === tag);
	}
}

/** The offline copy of this device (one per tab). */
export const offlineCopy = new OfflineCopy();
