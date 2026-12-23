// Keeping an open tab fresh without ever getting in the way of a tap. Convex data is live already; this is about
// content (cards, answers) and about new builds of the app:
//   - content: returning to the tab (focus, visibilitychange), coming back online and once a minute while the tab is
//     in front, ask which content is current and fetch only what changed (#lib/content/store.svelte.ts). It runs
//     beside Kit's router, never through it: refreshAll() makes every link tap wait for the server until it settles.
//     New cards raise the "✨ N new cards from the curator" toast;
//   - a new build: the service worker installs it in the background, and the app moves to it at the next change of
//     section, which then opens the saved new shell. The page never reloads by itself.
// Screens hold both while a sheet, an edit or a gesture is open with `holdRefresh()`.
import { beforeNavigate } from '$app/navigation';
import { version } from '$app/env';
import { updated } from '$app/state';
import { get } from 'svelte/store';
import { toast } from 'svelte-sonner';
import { newCardsMessage } from '#lib/content/derive.js';
import { contentStore } from '#lib/content/store.svelte.js';
import { pendingCount } from '#lib/sync/write.js';
import { activeTab } from './tabs';

let holds = 0;
let waiting: (() => void)[] = [];

/** Hold background refreshes (a sheet or edit is open). Call the returned function to release; idempotent. */
export function holdRefresh(): () => void {
	holds++;
	let released = false;
	return () => {
		if (released) return;
		released = true;
		holds--;
		if (holds > 0) return;
		const ready = waiting;
		waiting = [];
		for (const go of ready) go();
	};
}

/** True while a screen holds refreshes. */
export const refreshHeld = (): boolean => holds > 0;

/** Resolves once no screen holds refreshes. */
export const refreshFree = (): Promise<void> =>
	refreshHeld() ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve();

/** Minimum time between two looks for new content. */
const MIN_GAP_MS = 5000;
/** How often a tab in front looks by itself. */
const EVERY_MS = 60_000;

/** The build whose shell the service worker in charge has saved, or null when it does not say. */
export function savedShell(): Promise<string | null> {
	const worker = navigator.serviceWorker.controller;
	if (worker === null) return Promise.resolve(null);
	return new Promise((resolve) => {
		const channel = new MessageChannel();
		const timer = setTimeout(() => {
			resolve(null);
		}, 5000);
		channel.port1.onmessage = (event: MessageEvent<unknown>) => {
			clearTimeout(timer);
			resolve(typeof event.data === 'string' ? event.data : null);
		};
		worker.postMessage('saved-shell', [channel.port2]);
	});
}

/**
 * Wire the refresh in the (app) layout. `ids` returns the current content ids (places and `area:<id>`), read
 * reactively so the toast follows every update.
 */
export function useContentRefresh(ids: () => readonly string[]): void {
	let last = Date.now();
	let previous: readonly string[] | null = null;

	const refresh = (): void => {
		if (document.hidden || refreshHeld()) return;
		const t = Date.now();
		if (t - last < MIN_GAP_MS) return;
		last = t;
		void contentStore.refresh();
	};

	$effect(() => {
		const now = ids();
		const message = newCardsMessage(previous, now);
		previous = now;
		if (message !== null) toast(message);
	});

	$effect(() => {
		const timer = setInterval(refresh, EVERY_MS);
		window.addEventListener('focus', refresh);
		window.addEventListener('online', refresh);
		document.addEventListener('visibilitychange', refresh);
		return () => {
			clearInterval(timer);
			window.removeEventListener('focus', refresh);
			window.removeEventListener('online', refresh);
			document.removeEventListener('visibilitychange', refresh);
		};
	});
	useNewBuild();
}

function useNewBuild(): void {
	/** A newer build is saved on this device, whole. */
	let ready = false;

	$effect(() => {
		if (!('serviceWorker' in navigator)) return;
		const sw = navigator.serviceWorker;
		const look = (): void => {
			void savedShell().then((v) => {
				ready = v !== null && v !== version;
			});
		};
		look();
		sw.addEventListener('controllerchange', look);
		return () => {
			sw.removeEventListener('controllerchange', look);
		};
	});

	// Kit's version poll saw a deploy: have the browser fetch the new worker now.
	$effect(() => {
		if (!updated.current || !('serviceWorker' in navigator)) return;
		void navigator.serviceWorker
			.getRegistration()
			.then((r) => r?.update())
			.catch(() => undefined);
	});

	beforeNavigate((nav) => {
		if (!ready || nav.type !== 'link' || nav.willUnload || nav.to === null) return;
		if (refreshHeld() || get(pendingCount) > 0) return;
		if (activeTab(nav.to.url.pathname) === activeTab(nav.from?.url.pathname ?? '/')) return;
		nav.cancel();
		location.href = nav.to.url.href;
	});
}
