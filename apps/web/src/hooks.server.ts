// Server hooks (plan section 6): refresh the 15-minute Convex JWT from the 400-day session (the SSR JWT gap,
// spike S9), publish the content index at boot, hand the token to createConvexHttpClient, send signed-out visitors to /login,
// and put the boot frame in the app's pages.
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { CONTENT_TOKEN } from '$app/env/private';
import { PUBLIC_CONVEX_SITE_URL } from '$app/env/public';
import { error, redirect } from '@sveltejs/kit';
import { getToken } from '@mmailaender/convex-better-auth-svelte/sveltekit';
import { withServerConvexToken } from 'convex-svelte/sveltekit/server';
import {
	applySetCookies,
	clearAuthCookies,
	hasCookie,
	JWT_COOKIES,
	SESSION_COOKIES,
} from '#lib/server/auth-cookies.js';
import bootFrame from '#lib/components/shell/boot-frame.html?raw';
import { answers401, isPublicPath } from '#lib/server/auth-guard.js';
import { contentCache, type LoadedContent } from '#lib/server/content.js';
import { startContentPublisher } from '#lib/server/content-publish.js';
import { sectionsOf } from '#lib/server/content-sections.js';
import { offlineList } from '#lib/server/offline-list.js';
import { isAppRoute, shellHtml } from '#lib/server/shell-html.js';

/** Compress new content before anyone asks for it. */
const warm = ({ payload }: LoadedContent): void => {
	sectionsOf(payload)
		.warm()
		.catch((e: unknown) => {
			console.warn('content: could not compress the sections', e);
		});
};

/** Tagging every page is a second or more of work on a small server: not while it starts and answers its first requests. */
const LIST_AFTER_MS = 5000;
const listSoon = (): void => {
	setTimeout(() => {
		offlineList().catch((e: unknown) => {
			console.warn('offline: could not list the copy', e);
		});
	}, LIST_AFTER_MS).unref();
};

/** Boot: read the content once and publish its index to Convex (retried until the backend accepts it). */
export const init: ServerInit = () => {
	const cache = contentCache();
	warm(cache.get());
	cache.onChange(warm);
	listSoon();
	cache.onChange(listSoon);
	if (CONTENT_TOKEN === undefined) {
		console.warn(
			'CONTENT_TOKEN is not set: content sync is off, so id-checked writes fail with NoContent',
		);
		return;
	}
	startContentPublisher({
		cache,
		target: { siteUrl: PUBLIC_CONVEX_SITE_URL, token: CONTENT_TOKEN },
	});
};

/**
 * A session cookie without a Convex JWT: ask Better Auth for a fresh JWT with the session cookie forwarded.
 * Returns false when the session may still be good but no JWT came back (Better Auth busy or unreachable).
 */
async function refreshConvexJwt(event: Parameters<Handle>[0]['event']): Promise<boolean> {
	if (event.url.pathname.startsWith('/api/auth/')) return true;
	if (!hasCookie(event.cookies, SESSION_COOKIES) || hasCookie(event.cookies, JWT_COOKIES))
		return true;
	const response = await event
		.fetch('/api/auth/convex/token', {
			headers: { origin: event.url.origin },
		})
		.catch(() => null);
	if (response?.ok === true) {
		applySetCookies(event.cookies, response);
		return true;
	}
	// The session is gone (signed out elsewhere, expired, revoked): drop the stale cookie instead of asking again.
	if (response?.status === 401) {
		clearAuthCookies(event.cookies);
		return true;
	}
	return false;
}

export const handle: Handle = async ({ event, resolve }) => {
	// App screens have no server data any more. Only a tab of a build from before that asks for some; an error (not a
	// 404, which that build would take for a missing page) makes it load the page anew, which is this build.
	if (event.isDataRequest && isAppRoute(event.route.id)) return new Response(null, { status: 410 });
	const refreshed = await refreshConvexJwt(event);
	const token = getToken(event.cookies);
	event.locals.token = token;
	if (token === undefined && !isPublicPath(event.url.pathname)) {
		// A signed-in visitor whose JWT could not be refreshed right now: say so instead of showing the sign-in form.
		if (!refreshed) error(503, 'The sign-in service did not answer. Reload in a few seconds.');
		if (answers401(event.url.pathname))
			return Response.json(
				{ error: 'signed out' },
				{ status: 401, headers: { 'cache-control': 'private, no-store' } },
			);
		const target = `${event.url.pathname}${event.url.search}`;
		redirect(303, target === '/' ? '/login' : `/login?redirectTo=${encodeURIComponent(target)}`);
	}
	const app = isAppRoute(event.route.id);
	const response = await withServerConvexToken(token, () =>
		resolve(event, app ? { transformPageChunk: ({ html }) => shellHtml(html, bootFrame) } : {}),
	);
	// 203 shows like a 200, but the service worker of a build from before the shell saves only a 200. It must not save
	// this page over the complete one it has: without the shell's scripts, which that worker does not fetch ahead, the
	// phone would have no app offline until the new build is installed. /app-shell is what the new worker saves.
	if (app && event.route.id !== '/app-shell' && response.status === 200)
		return new Response(response.body, { status: 203, headers: response.headers });
	return response;
};
