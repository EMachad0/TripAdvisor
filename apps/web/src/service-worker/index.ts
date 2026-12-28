// The service worker: the app opens from the device, and the network only ever updates it (docs/DECISIONS.md, "App
// shell").
//   - install: save this build whole in `precache-<version>`: the hashed files, the static files and the app shell.
//     File by file with retries, from an older precache where it has the same file, and on from where a broken-off
//     install stopped. Coming from a build that kept its content inside the pages, also the content and the member,
//     so the new build can open with no network from its first start;
//   - activate: keep the newest KEEP_VERSIONS precaches (for tabs still on an older build), drop what builds before
//     the shell saved, take over open tabs;
//   - fetch: an app screen is the saved shell, with no network wait; place and area pages, photos, maps and the
//     pages' styles answer from the saved copy at once and are refreshed behind it; without a saved copy, the
//     network. Sign-in, sign-out, health and ops endpoints are never cached;
//   - POST /logout forgets the saved content, pages, runtime responses, the offline copy and the offline query mirror
//     (the outbox is kept: it only replays for the owner).
import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';
import { self } from '$app/service-worker';
import { contentOnDisk } from '#lib/content/saved.js';
import { updateContent } from '#lib/content/update.js';
import { fetchWhole, Final, rebuilt, retrying } from '#lib/net/patient.js';
import { ME_KEY, openSyncDB } from '#lib/sync/db.js';
import {
	BYPASS_HEADER,
	cacheable,
	goodLink,
	isLeftover,
	isSheet,
	offlineHtml,
	offlineKey,
	oldSheetKey,
	OFFLINE_CACHE,
	OFFLINE_META_PATH,
	PAGE_IDLE_MS,
	PAGES_CACHE,
	PRECACHE_PREFIX,
	precachesToKeep,
	refreshAfterMs,
	requestedWidth,
	RUNTIME_CACHE,
	RUNTIME_MAX_ENTRIES,
	sheetHtml,
	SHELL_PATH,
	strategyOf,
	TAG_HEADER,
	WAITING_CHANNEL,
	WIDTH_HEADER,
	type LinkFacts,
	type WaitNote,
} from './strategy';

const PRECACHE = `${PRECACHE_PREFIX}${version}`;
const urlOf = (path: string): URL => new URL(path, self.registration.scope);
const IMMUTABLE = immutable.map((p) => urlOf(p.path));
const STATIC = [...assets, ...prerendered].map((p) => urlOf(p.path));
const SHELL = urlOf(SHELL_PATH);
const PRECACHED_PATHS = new Set([...IMMUTABLE, ...STATIC, SHELL].map((u) => u.pathname));

/** Files an install fetches at once: a bad link does worse with more. */
const INSTALL_PARALLEL = 3;
const INSTALL_TRIES = { tries: 5, baseMs: 1000 };

// ---- install

/** One file of this build from the network, patiently. A missing one ends the install: the server has moved on. */
async function fetchFile(url: URL, cache: RequestCache = 'no-cache'): Promise<Response> {
	return retrying(async () => {
		const whole = await fetchWhole(url, { priority: 'low', credentials: 'same-origin', cache });
		if (whole.res.status === 404) throw new Final(`${url.pathname} is not on the server any more`);
		if (!cacheable(whole.res))
			throw new Error(`${url.pathname} answered ${String(whole.res.status)}`);
		return rebuilt(whole);
	}, INSTALL_TRIES);
}

async function installBuild(): Promise<void> {
	const older = (await caches.keys()).filter(
		(n) => n.startsWith(PRECACHE_PREFIX) && n !== PRECACHE,
	);
	const cache = await caches.open(PRECACHE);
	const queue = [...IMMUTABLE, ...STATIC];
	const hashed = new Set(IMMUTABLE.map((u) => u.href));
	const next = async (): Promise<void> => {
		for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
			// Already here from an install that was broken off.
			if ((await cache.match(url)) !== undefined) continue;
			if (hashed.has(url.href)) {
				let res: Response | undefined;
				for (const name of older) res ??= await (await caches.open(name)).match(url);
				await cache.put(url, res ?? (await fetchFile(url, 'default')));
			} else {
				await cache.put(url, await fetchFile(url));
			}
		}
	};
	await Promise.all(Array.from({ length: INSTALL_PARALLEL }, next));
	// Last: a saved shell means the whole build is saved.
	if ((await cache.match(SHELL)) === undefined) {
		const shell = await fetchFile(SHELL);
		if (!(await shell.clone().text()).includes(JSON.stringify(version)))
			throw new Error('the server runs another build by now');
		await cache.put(SHELL, shell);
	}
}

/**
 * The first build with the shell takes over from one that kept its content in the saved pages. Those pages go when
 * this build takes over, so the content and the member come first; if the link does not deliver them, the install
 * fails, the old build stays in charge and the browser tries again later. Each is looked for on its own: an install
 * that broke off may have saved one and not the other.
 */
async function bringContent(): Promise<void> {
	if (self.registration.active === null) return;
	const saved = contentOnDisk();
	if ((await saved.manifest()) === null) {
		const result = await updateContent(saved, { tries: 5 });
		if (result === 'signed-out') return;
		if (result === 'failed') throw new Error('the content could not be saved');
	}
	await bringMember();
}

async function bringMember(): Promise<void> {
	const db = await openSyncDB();
	try {
		if ((await db.get('mirror', ME_KEY)) !== undefined) return;
		await retrying(async () => {
			const { res, body } = await fetchWhole('/api/session');
			if (res.status === 401) return;
			if (!res.ok) throw new Error(`/api/session answered ${String(res.status)}`);
			await db.put('mirror', {
				key: ME_KEY,
				value: JSON.parse(new TextDecoder().decode(body)),
				at: new Date().toISOString(),
			});
		}, INSTALL_TRIES);
	} finally {
		db.close();
	}
}

self.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			await installBuild();
			await bringContent();
			await self.skipWaiting();
		})(),
	);
});

// ---- activate

async function dropLeftovers(cacheName: string): Promise<void> {
	const cache = await caches.open(cacheName);
	for (const req of await cache.keys()) if (isLeftover(new URL(req.url))) await cache.delete(req);
}

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const names = await caches.keys();
			const keep = precachesToKeep(names, PRECACHE);
			for (const name of names) {
				if (name.startsWith(PRECACHE_PREFIX) && !keep.includes(name)) await caches.delete(name);
			}
			await dropLeftovers(PAGES_CACHE);
			if (await caches.has(OFFLINE_CACHE)) await dropLeftovers(OFFLINE_CACHE);
			await self.clients.claim();
		})(),
	);
});

// ---- fetch

const line = new BroadcastChannel(WAITING_CHANNEL);
/**
 * Say that somebody waits for the network, so that the offline copy's download gives way (#lib/offline/quiet.ts).
 * Returns what to call when it is over.
 */
function waiting(): () => void {
	const id = crypto.randomUUID();
	line.postMessage({ id, waiting: true } satisfies WaitNote);
	return () => {
		line.postMessage({ id, waiting: false } satisfies WaitNote);
	};
}

/** The offline copy of a request (any width of a photo), if it was saved. */
async function offlineCopy(url: URL): Promise<Response | undefined> {
	if (url.pathname === OFFLINE_META_PATH || !(await caches.has(OFFLINE_CACHE))) return undefined;
	return (await caches.open(OFFLINE_CACHE)).match(urlOf(offlineKey(url)));
}

async function trim(cache: Cache, max: number): Promise<void> {
	const keys = await cache.keys();
	for (const req of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(req);
}

function offlinePage(): Response {
	return new Response(offlineHtml(), {
		status: 503,
		headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
	});
}

let restoring: Promise<void> | null = null;

/** The app: this build's shell. Only without it (cleared by the browser) does the network answer, and it is saved again. */
async function appShell(event: FetchEvent): Promise<Response> {
	const shell = await (await caches.open(PRECACHE)).match(SHELL);
	if (shell !== undefined) return shell;
	restoring ??= installBuild()
		.catch((error: unknown) => {
			console.warn('sw: could not save the app again', error);
		})
		.finally(() => {
			restoring = null;
		});
	event.waitUntil(restoring);
	return wholePage(event.request);
}

/** A page from the network, whole or not at all: a body that stops half way would leave a page loading for ever. */
async function wholePage(req: Request, save?: (res: Response) => Promise<void>): Promise<Response> {
	const over = waiting();
	try {
		const whole = await fetchWhole(req, {}, PAGE_IDLE_MS);
		// A navigation's redirect (to /login) must go back to the browser as it is.
		if (whole.res.type === 'opaqueredirect') return whole.res;
		const res = rebuilt(whole);
		// Without room to save it, the page still opens.
		if (cacheable(whole.res)) await save?.(res.clone()).catch(() => undefined);
		return res;
	} catch {
		return offlinePage();
	} finally {
		over();
	}
}

/** Refreshes under way, by URL: one at a time each. */
const refreshing = new Set<string>();

/** Fetch something again behind the answer already given. Failing is fine: the saved copy stays. */
async function refreshBehind(
	url: URL,
	save: (res: Response) => Promise<void>,
	gone?: () => Promise<void>,
): Promise<void> {
	if (refreshing.has(url.href)) return;
	refreshing.add(url.href);
	try {
		const whole = await fetchWhole(url, {
			credentials: 'same-origin',
			cache: 'no-cache',
			priority: 'low',
		});
		if (cacheable(whole.res)) await save(rebuilt(whole));
		else if (whole.res.status === 404) await gone?.();
	} catch {
		// the link: next time
	} finally {
		refreshing.delete(url.href);
	}
}

/** The saved page as the sheet shows it. */
async function asSheet(page: Response): Promise<Response> {
	const headers = new Headers(page.headers);
	// The tag is of the page as it opens on its own.
	headers.delete(TAG_HEADER);
	return new Response(sheetHtml(await page.text()), { status: page.status, headers });
}

/**
 * A place or area page. It is saved once, as it opens on its own, and lives in one place: the offline copy when that
 * has it, else the visited pages. The sheet's form is made from it. Builds up to December 2026 saved the sheet's form
 * apart; it answers the sheet until the plain page is here.
 */
async function cardPage(event: FetchEvent): Promise<Response> {
	const url = new URL(event.request.url);
	const sheet = isSheet(url);
	const key = urlOf(offlineKey(url));
	const oldKey = urlOf(oldSheetKey(url));
	const names = (await caches.has(OFFLINE_CACHE)) ? [OFFLINE_CACHE, PAGES_CACHE] : [PAGES_CACHE];
	let home = PAGES_CACHE;
	let saved: Response | undefined;
	let old: Response | undefined;
	for (const name of names) {
		const cache = await caches.open(name);
		saved = await cache.match(key);
		if (saved !== undefined) {
			home = name;
			break;
		}
		if (!sheet || old !== undefined) continue;
		old = await cache.match(oldKey);
		if (old !== undefined) home = name;
	}
	const cache = await caches.open(home);
	const save = async (res: Response): Promise<void> => {
		await cache.put(key, res);
		for (const name of names) await (await caches.open(name)).delete(oldKey);
	};
	if (saved === undefined && old === undefined) {
		const page = await wholePage(new Request(key, { redirect: 'manual' }), save);
		return sheet && page.ok ? asSheet(page) : page;
	}
	event.waitUntil(
		refreshBehind(key, save, async () => {
			for (const name of names) {
				const c = await caches.open(name);
				await c.delete(key);
				await c.delete(oldKey);
			}
		}),
	);
	if (saved === undefined) return old ?? offlinePage();
	return sheet ? asSheet(saved) : saved;
}

const linkFacts = (): LinkFacts | undefined =>
	(self.navigator as WorkerNavigator & { connection?: LinkFacts }).connection;

/** Photos, maps, styles: the exact file if it was fetched before, else the offline copy, else the network. */
async function file(event: FetchEvent): Promise<Response> {
	const req = event.request;
	const url = new URL(req.url);
	const cache = await caches.open(RUNTIME_CACHE);
	const save = async (res: Response): Promise<void> => {
		await cache.put(url, res);
		await trim(cache, RUNTIME_MAX_ENTRIES);
	};
	const exact = await cache.match(url, { ignoreVary: true });
	const saved = exact ?? (await offlineCopy(url));
	if (saved === undefined) {
		const over = waiting();
		try {
			const res = await fetch(req);
			// Saved means that its last byte is here.
			if (cacheable(res))
				event.waitUntil(
					save(res.clone())
						.catch(() => undefined)
						.finally(over),
				);
			else over();
			return res;
		} catch (error) {
			over();
			throw error;
		}
	}
	if (goodLink(linkFacts()) && worthRefreshing(url, exact, saved))
		event.waitUntil(refreshBehind(url, save));
	return saved;
}

function worthRefreshing(url: URL, exact: Response | undefined, saved: Response): boolean {
	const want = requestedWidth(url);
	// The offline copy holds one width per photo: a sharper one for next time, where the screen asks for it.
	if (want !== null)
		return exact === undefined && Number(saved.headers.get(WIDTH_HEADER) ?? 0) < want;
	const after = refreshAfterMs(url);
	if (after === null) return false;
	const at = Date.parse(saved.headers.get('date') ?? '');
	return Number.isNaN(at) || Date.now() - at > after;
}

async function precached(req: Request): Promise<Response> {
	const cache = await caches.open(PRECACHE);
	return (await cache.match(req, { ignoreSearch: true, ignoreVary: true })) ?? fetch(req);
}

/** A hashed build file: whichever kept build has it, else the network (saved for next time). */
async function immutableFile(event: FetchEvent): Promise<Response> {
	const req = event.request;
	const hit = await caches.match(req, { ignoreVary: true });
	if (hit !== undefined) return hit;
	const res = await fetch(req);
	if (cacheable(res)) {
		const cache = await caches.open(PRECACHE);
		event.waitUntil(cache.put(req, res.clone()).catch(() => undefined));
	}
	return res;
}

/** Sign-out: nothing of this account stays readable on the device. */
async function forgetAccount(): Promise<void> {
	await Promise.all([
		caches.delete(PAGES_CACHE),
		caches.delete(RUNTIME_CACHE),
		caches.delete(OFFLINE_CACHE),
		contentOnDisk()
			.clear()
			.catch((error: unknown) => {
				console.warn('sw: could not clear the saved content', error);
			}),
	]);
	try {
		const db = await openSyncDB();
		await db.clear('mirror');
		db.close();
	} catch (error) {
		console.warn('sw: could not clear the offline mirror', error);
	}
}

/** Forget at once, and again when the answer is in: the page is alive until then and may still be saving. */
async function signOut(event: FetchEvent): Promise<Response> {
	await forgetAccount();
	const res = await fetch(event.request);
	await forgetAccount();
	return res;
}

self.addEventListener('fetch', (event) => {
	const req = event.request;
	const url = new URL(req.url);
	if (req.method === 'POST' && url.origin === self.location.origin && url.pathname === '/logout') {
		event.respondWith(signOut(event));
		return;
	}
	const strategy = strategyOf(
		{
			url,
			method: req.method,
			mode: req.mode,
			range: req.headers.has('range'),
			bypass: req.headers.has(BYPASS_HEADER),
		},
		self.location.origin,
		PRECACHED_PATHS,
	);
	switch (strategy) {
		case 'skip':
			return;
		case 'precache':
			event.respondWith(precached(req));
			return;
		case 'immutable':
			event.respondWith(immutableFile(event));
			return;
		case 'shell':
			event.respondWith(appShell(event));
			return;
		case 'gone':
			event.respondWith(new Response(null, { status: 410 }));
			return;
		case 'page':
			event.respondWith(cardPage(event));
			return;
		case 'file':
			event.respondWith(file(event));
			return;
	}
});

self.addEventListener('message', (event) => {
	if (event.data === 'forget-account') event.waitUntil(forgetAccount());
	// The page asks which build it would get if it started now (shell/refresh.svelte.ts).
	if (event.data === 'saved-shell') {
		const port = event.ports[0];
		event.waitUntil(
			(async () => {
				const shell = await (await caches.open(PRECACHE)).match(SHELL);
				port?.postMessage(shell === undefined ? null : version);
			})(),
		);
	}
});
