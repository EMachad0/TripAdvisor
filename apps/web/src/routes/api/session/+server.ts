// GET /api/session: is this browser still signed in, and as whom? The one definitive answer the app acts on:
//   200 {role, username}   signed in
//   401                    signed out, expired or revoked (the stale cookies go with it)
//   503                    not known right now (Convex or the sign-in service did not answer, or the token was stale)
// The app itself reads members.me live over the socket and asks here when it has no saved answer yet, or when the
// socket says Unauthenticated, which after an offline start may only mean that its token has not arrived.
import { createConvexHttpClient } from 'convex-svelte/sveltekit';
import { api } from '#convex/_generated/api.js';
import { accessErrorCode } from '#lib/access-error.js';
import { clearAuthCookies, clearJwtCookies } from '#lib/server/auth-cookies.js';
import type { RequestHandler } from './$types';

const answer = (body: unknown, status = 200): Response =>
	Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export const GET: RequestHandler = async ({ cookies, fetch, url }) => {
	try {
		return answer(await createConvexHttpClient().query(api.members.me, {}));
	} catch (error) {
		if (accessErrorCode(error) !== 'Unauthenticated') {
			console.warn('session: members.me failed', error);
			return answer({ error: 'unavailable' }, 503);
		}
	}
	// Convex refused the token. Only the session itself says whether the visitor is signed out.
	const session = await fetch('/api/auth/get-session', { headers: { origin: url.origin } }).catch(
		() => null,
	);
	const gone = session?.status === 401 || (session?.ok === true && (await session.json()) === null);
	if (gone) {
		clearAuthCookies(cookies);
		return answer({ error: 'signed out' }, 401);
	}
	// The next request gets a fresh token from hooks.server.ts.
	clearJwtCookies(cookies);
	return answer({ error: 'unavailable' }, 503);
};
