// Getting Convex auth back after an offline start (slice L). The auth library hands `client.setAuth` a token fetcher
// once, at page start. When the page starts offline (from the service worker's saved copy) that fetch gives up, and
// the socket stays unauthenticated after the network returns: every replayed write meets Unauthenticated and live
// queries never start. This module remembers the library's own setAuth arguments so the runtime can hand them back
// once the socket is connected again (same fetcher, same callbacks, so the library's state machine and its deferred
// subscriptions carry on as after a normal start).
import type { ConvexClient } from 'convex/browser';

type SetAuthArgs = Parameters<ConvexClient['setAuth']>;

const remembered = new WeakMap<ConvexClient, SetAuthArgs>();
const patched = new WeakSet<ConvexClient>();

/**
 * Wrap `client.setAuth` to remember its last arguments. Idempotent per client.
 *
 * It also mends a race in Convex. The library calls setAuth at start and again when the session has arrived. When
 * the token of the first call comes in after the second call was made, Convex drops that token but still lets the
 * paused socket go on, and every query is sent before the socket is signed in: screens then see Unauthenticated
 * first. A fetch that a newer setAuth has replaced therefore never settles, and only the newest one lets the socket on.
 */
export function rememberAuth(client: ConvexClient): void {
	if (patched.has(client)) return;
	patched.add(client);
	const setAuth = client.setAuth.bind(client);
	client.setAuth = (...args: SetAuthArgs): void => {
		remembered.set(client, args);
		const [fetchToken, ...rest] = args;
		const replaced = (): boolean => remembered.get(client) !== args;
		const never = new Promise<never>(() => undefined);
		setAuth(
			async (options) => {
				try {
					const token = await fetchToken(options);
					return replaced() ? await never : token;
				} catch (error) {
					if (replaced()) return never;
					throw error;
				}
			},
			...rest,
		);
	};
}

/** True when the client holds no auth token (never set, or the token fetch failed). */
export function lacksAuth(client: ConvexClient): boolean {
	return !client.client.hasAuth();
}

/** Hand the remembered fetcher back to the client (it fetches a fresh token). False when there is none. */
export function reauthenticate(client: ConvexClient): boolean {
	const args = remembered.get(client);
	if (args === undefined) return false;
	client.setAuth(...args);
	return true;
}
