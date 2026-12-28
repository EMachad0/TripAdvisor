// Who is asking? For endpoints whose answer depends on a real session. The guard in hooks.server.ts only looks for a
// token cookie; here Convex checks the token.
import type { RequestEvent } from '@sveltejs/kit';
import { createConvexHttpClient } from 'convex-svelte/sveltekit';
import { api } from '#convex/_generated/api.js';
import { accessErrorCode } from '#lib/access-error.js';
import type { Me } from '#lib/members.js';
import { clearAuthCookies, clearJwtCookies } from './auth-cookies.js';

export type MemberAnswer =
	| { kind: 'in'; me: Me }
	/** Signed out, expired or revoked. The stale cookies go with it. */
	| { kind: 'out' }
	/** Not known right now: Convex or the sign-in service did not answer, or the token was stale. */
	| { kind: 'unknown' };

export async function memberOf({
	cookies,
	fetch,
	url,
}: Pick<RequestEvent, 'cookies' | 'fetch' | 'url'>): Promise<MemberAnswer> {
	try {
		return { kind: 'in', me: await createConvexHttpClient().query(api.members.me, {}) };
	} catch (error) {
		if (accessErrorCode(error) !== 'Unauthenticated') {
			console.warn('member: members.me failed', error);
			return { kind: 'unknown' };
		}
	}
	// Convex refused the token. Only the session itself says whether the visitor is signed out.
	const session = await fetch('/api/auth/get-session', { headers: { origin: url.origin } }).catch(
		() => null,
	);
	if (session?.status === 401 || (session?.ok === true && (await session.json()) === null)) {
		clearAuthCookies(cookies);
		return { kind: 'out' };
	}
	// The next request gets a fresh token from hooks.server.ts.
	clearJwtCookies(cookies);
	return { kind: 'unknown' };
}

const REFUSALS = {
	out: { status: 401, error: 'signed out' },
	unknown: { status: 503, error: 'unavailable' },
} as const;

/** The JSON answer for a visitor who is not (known to be) signed in. */
export function refusal(kind: keyof typeof REFUSALS): Response {
	const { status, error } = REFUSALS[kind];
	return Response.json({ error }, { status, headers: { 'cache-control': 'private, no-store' } });
}
